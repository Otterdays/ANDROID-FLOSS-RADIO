//! Song Radar: what many stations are playing right now.
//!
//! Most streams carry the current song title between the audio. The radar connects to a station for
//! a second or so, reads the first title and hangs up, then moves on to the next. Triton's stations
//! also publish their songs with start times, which costs far less to ask for, so those come first.
//!
//! It only runs while the page keeps asking, and never holds more than a few connections to one host.
use crate::audio;
use crate::stations::{now, Stream};
use futures_util::stream::{FuturesUnordered, StreamExt};
use regex::Regex;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;
use tokio::sync::Notify;
use url::Url;

const AT_ONCE: usize = 24;
const PER_HOST: usize = 6;
/// Seconds without a question from the page before the radar rests.
const PATIENCE: u64 = 30;
/// Seconds between checks of a station with a song on, the same while only watching in the background,
/// one the page is showing, and one without songs.
const AGAIN: u64 = 150;
const AGAIN_BACKGROUND: u64 = 300;
const HOT: u64 = 30;
const QUIET: u64 = 480;

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Song {
    pub artist: String,
    pub title: String,
    /// The song started no earlier than this; 0 when unknown.
    pub after: u64,
    /// When it ends; 0 when unknown.
    pub end: u64,
}

struct Spot {
    station: Stream,
    host: String,
    due: u64,
    checked: u64,
    song: Option<Song>,
    rev: u64,
    fails: u32,
    busy: bool,
    /// Whether Triton may know this station's songs.
    triton: bool,
}

#[derive(Serialize)]
pub struct Row {
    url: String,
    /// Sent the first time only; the page remembers it.
    station: Option<Stream>,
    song: Option<Song>,
    checked: u64,
}

#[derive(Serialize)]
pub struct Update {
    rev: u64,
    total: usize,
    checked: usize,
    bytes: u64,
    now: u64,
    rows: Vec<Row>,
}

#[derive(Default)]
struct Sky {
    spots: Vec<Spot>,
    index: HashMap<String, usize>,
    hot: HashSet<String>,
    rev: u64,
    running: bool,
    background: bool,
}

pub struct Radar {
    http: reqwest::Client,
    sky: Mutex<Sky>,
    asked: AtomicU64,
    bytes: AtomicU64,
    wake: Notify,
}

/// What one check of a station found.
enum Found {
    Song(Song),
    /// Connected, but no song: talk, an ad, or no title yet.
    Nothing,
    /// This stream can't carry titles in a way we can read.
    Never,
    Failed,
}

fn host_of(url: &str) -> String {
    let host = Url::parse(url).ok().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_default();
    // "1234.live.example.com" and "5678.live.example.com" are one service.
    let parts: Vec<&str> = host.split('.').collect();
    parts[parts.len().saturating_sub(2)..].join(".")
}

/// The station's name in Triton's system, from its stream address.
fn mount(url: &str) -> Option<String> {
    let u = Url::parse(url).ok()?;
    if !u.host_str()?.ends_with("streamtheworld.com") {
        return None;
    }
    let last = u.path_segments()?.next_back()?;
    let name = last.split('.').next()?;
    (!name.is_empty() && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')).then(|| name.to_string())
}

fn unescape(s: &str) -> String {
    s.replace("&apos;", "'").replace("&#39;", "'").replace("&quot;", "\"").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
}

/// Artist and title from what a station announces, or nothing when it isn't a song.
pub fn parse_song(text: &str, station: &str) -> Option<(String, String)> {
    static NOISE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(concat!(
            r"(?i)https?:|www\.|\.(com|org|net|fm)\b|\b(commercial|advert\w*|adwtag\w*|adcon|ad break|spot block|station will|be right back|right back|",
            r"unknown|untitled|no title|episode|ep\.? ?\d+|podcast|news|weather|traffic|talk (show|radio)|call us|text us|donate|listen(ing)? (live|to)|now playing|",
            r"station id|jingle|sweeper|liner|promo|legal id|imaging|bumper|stopset|unbranded|your home for|on air|airtime)\b|^\W*(ad|spot)\b|\b\d{2}[./-]\d{2}[./-]\d{2,4}\b"
        ))
        .unwrap()
    });
    static BLANKS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s+").unwrap());
    // iTunes-style tails: "Artist - Song - Album", "[3:21]"
    static LENGTH: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s*[\[(]\d+:\d\d[\])]\s*$").unwrap());
    let text = unescape(text).replace("Composer->", "").replace("Title->", "").replace(" – ", " - ").replace(" — ", " - ").replace('~', " - ");
    let text = BLANKS.replace_all(&text, " ");
    let text = LENGTH.replace(text.trim(), "");
    if NOISE.is_match(&text) || text.chars().count() > 160 {
        return None;
    }
    let (artist, title) = text.split_once(" - ")?;
    let tidy = |s: &str| s.trim_matches(|c: char| c.is_whitespace() || matches!(c, '-' | '"' | '*' | '|' | '_')).to_string();
    let (artist, title) = (tidy(artist), tidy(title));
    let letters = |s: &str| s.chars().filter(|c| c.is_alphanumeric()).count();
    if letters(&artist) < 2 || letters(&title) < 1 || !artist.chars().any(char::is_alphabetic) {
        return None;
    }
    // Between songs many stations announce themselves: "WXYZ - The Best Mix".
    let plain = |s: &str| s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect::<String>();
    let (a, t, own) = (plain(&artist), plain(&title), plain(station));
    let itself = |s: &str| s.len() > 3 && own.len() > 3 && (own.contains(s) && s.len() * 2 > own.len() || s.contains(&own));
    // Its call sign anywhere, except those that are also words in songs.
    static CALL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b[KW][A-Z]{3}\b").unwrap());
    let shout = text.to_uppercase();
    let call = CALL.find_iter(station).any(|c| !matches!(c.as_str(), "KISS" | "WAVE" | "WILD" | "WOLF" | "KING" | "WARM" | "WIND" | "WEST" | "WISH" | "KIND" | "WITH") && shout.contains(c.as_str()));
    (a != t && !call && !itself(&a) && !itself(&t)).then_some((artist, title))
}

/// The current entry of Triton's answer, if a song is on.
fn parse_triton(xml: &str, station: &str, now: u64) -> Option<Song> {
    let field = |name: &str| {
        let rest = xml.split_once(&format!("name=\"{name}\"><![CDATA["))?.1;
        Some(rest.split("]]>").next().unwrap_or("").trim().to_string())
    };
    let start = field("cue_time_start")?.parse::<u64>().ok()? / 1000;
    let length = field("cue_time_duration").and_then(|d| d.parse::<u64>().ok()).unwrap_or(0) / 1000;
    if length < 45 || start + length <= now || start > now + 60 {
        return None; // over, or a jingle
    }
    let (artist, title) = parse_song(&format!("{} - {}", field("track_artist_name")?, field("cue_title")?), station)?;
    Some(Song { artist, title, after: start, end: start + length })
}

impl Radar {
    pub fn new() -> Arc<Self> {
        Arc::new(Radar {
            http: reqwest::Client::builder()
                .user_agent("FLOSS-Radio/2.0")
                .connect_timeout(Duration::from_secs(6))
                .pool_max_idle_per_host(2)
                .build()
                .expect("http client"),
            sky: Mutex::default(),
            asked: AtomicU64::new(0),
            bytes: AtomicU64::new(0),
            wake: Notify::new(),
        })
    }

    /// Choose the stations to listen to, most wanted first. What is known about them is kept.
    pub fn aim(self: &Arc<Self>, stations: Vec<Stream>) -> usize {
        let mut sky = self.sky.lock().unwrap();
        let mut old: HashMap<String, Spot> = std::mem::take(&mut sky.spots).into_iter().map(|s| (s.station.url.clone(), s)).collect();
        sky.index.clear();
        for station in stations {
            if sky.index.contains_key(&station.url) {
                continue;
            }
            let spot = old.remove(&station.url).map(|s| Spot { station: station.clone(), ..s }).unwrap_or_else(|| Spot {
                host: host_of(&station.url),
                triton: mount(&station.url).is_some(),
                due: 0,
                checked: 0,
                song: None,
                rev: 0,
                fails: 0,
                busy: false,
                station: station.clone(),
            });
            let i = sky.spots.len();
            sky.index.insert(station.url, i);
            sky.spots.push(spot);
        }
        self.asked.store(now(), Ordering::Relaxed);
        if !sky.running {
            sky.running = true;
            tokio::spawn(self.clone().sweep());
        }
        self.wake.notify_one();
        sky.spots.len()
    }

    /// Everything that changed after `since`. Asking also keeps the radar running;
    /// `hot` are the stations on the page, which are checked more often.
    /// With `background`, songs are checked half as often, to save data.
    pub fn read(&self, since: u64, hot: Vec<String>, background: bool) -> Update {
        self.asked.store(now(), Ordering::Relaxed);
        let mut sky = self.sky.lock().unwrap();
        sky.background = background;
        sky.hot = hot.into_iter().take(60).collect();
        self.wake.notify_one();
        Update {
            rev: sky.rev,
            total: sky.spots.len(),
            checked: sky.spots.iter().filter(|s| s.checked > 0).count(),
            bytes: self.bytes.load(Ordering::Relaxed),
            now: now(),
            rows: sky
                .spots
                .iter()
                .filter(|s| s.rev > since && (since > 0 || s.song.is_some()))
                .map(|s| Row { url: s.station.url.clone(), station: s.song.is_some().then(|| s.station.clone()), song: s.song.clone(), checked: s.checked })
                .collect(),
        }
    }

    /// Check a few stations right now, just before tuning to one. Answers as soon as one still has the song
    /// it had before, and leaves out those that haven't answered by then.
    pub async fn confirm(self: &Arc<Self>, urls: Vec<String>) -> HashMap<String, Option<Song>> {
        let ask: Vec<(String, String, bool)> = {
            let sky = self.sky.lock().unwrap();
            urls.iter().take(8).filter_map(|u| sky.index.get(u)).map(|i| &sky.spots[*i]).map(|s| (s.station.url.clone(), s.station.name.clone(), s.triton)).collect()
        };
        let mut checks: FuturesUnordered<_> = ask
            .into_iter()
            .map(|(url, name, triton)| async move {
                let (found, triton) = self.check(&url, &name, triton).await;
                (url, found, triton)
            })
            .collect();
        let mut out = HashMap::new();
        let enough = tokio::time::sleep(Duration::from_millis(3000));
        tokio::pin!(enough);
        loop {
            let (url, found, triton) = tokio::select! {
                Some(x) = checks.next() => x,
                _ = &mut enough => break,
                else => break,
            };
            let mut sky = self.sky.lock().unwrap();
            let mut same = false;
            match &found {
                Found::Song(s) => {
                    let had = sky.index.get(&url).and_then(|i| sky.spots[*i].song.as_ref());
                    same = had.is_some_and(|h| (&h.artist, &h.title) == (&s.artist, &s.title));
                    out.insert(url.clone(), Some(s.clone()));
                }
                Found::Nothing => {
                    out.insert(url.clone(), None);
                }
                _ => {}
            }
            sky.note(&url, found, triton, now());
            if same {
                break;
            }
        }
        out
    }

    async fn sweep(self: Arc<Self>) {
        let mut busy = FuturesUnordered::new();
        loop {
            let awake = now().saturating_sub(self.asked.load(Ordering::Relaxed)) < PATIENCE;
            while awake && busy.len() < AT_ONCE {
                let next = self.sky.lock().unwrap().take_next(now());
                let Some((url, name, triton)) = next else { break };
                let me = self.clone();
                busy.push(async move {
                    let (found, triton) = me.check(&url, &name, triton).await;
                    me.sky.lock().unwrap().note(&url, found, triton, now());
                });
            }
            tokio::select! {
                Some(()) = busy.next(), if !busy.is_empty() => {}
                _ = self.wake.notified(), if !awake => {}
                _ = tokio::time::sleep(Duration::from_millis(500)), if awake => {}
            }
        }
    }

    async fn check(&self, url: &str, name: &str, triton: bool) -> (Found, bool) {
        let mut known = false;
        if let Some(m) = mount(url).filter(|_| triton) {
            let ask = format!("https://np.tritondigital.com/public/nowplaying?mountName={m}&numberToFetch=1&eventType=track");
            let answer = async { self.http.get(ask).timeout(Duration::from_secs(6)).send().await?.text().await };
            match answer.await {
                Ok(xml) => {
                    known = xml.contains("cue_title");
                    if let Some(song) = parse_triton(&xml, name, now()) {
                        return (Found::Song(song), true);
                    }
                }
                Err(_) => known = true, // try again another time
            }
        }
        let heard = tokio::time::timeout(Duration::from_secs(9), audio::title(&self.http, url, &self.bytes)).await;
        let found = match heard {
            Ok(Ok(Some(text))) => parse_song(&text, name).map_or(Found::Nothing, |(artist, title)| Found::Song(Song { artist, title, after: 0, end: 0 })),
            Ok(Ok(None)) => Found::Nothing,
            Ok(Err(audio::NoTitle::Never)) => Found::Never,
            _ => Found::Failed,
        };
        (found, known)
    }
}

impl Sky {
    /// The station to check next: the page's own first, then new ones in order, then the longest overdue.
    fn take_next(&mut self, now: u64) -> Option<(String, String, bool)> {
        let mut load: HashMap<&str, usize> = HashMap::new();
        for s in self.spots.iter().filter(|s| s.busy) {
            *load.entry(&s.host).or_default() += 1;
        }
        let rank = |i: usize, s: &Spot| {
            let hot = self.hot.contains(&s.station.url) && s.checked + HOT <= now;
            if s.busy || !(hot || s.due <= now) || load.get(s.host.as_str()).is_some_and(|n| *n >= PER_HOST) {
                return None;
            }
            Some(if hot { (0, s.checked) } else if s.checked == 0 { (1, i as u64) } else { (2, s.due) })
        };
        let (_, i) = self.spots.iter().enumerate().filter_map(|(i, s)| Some((rank(i, s)?, i))).min()?;
        let s = &mut self.spots[i];
        s.busy = true;
        Some((s.station.url.clone(), s.station.name.clone(), s.triton))
    }

    fn note(&mut self, url: &str, found: Found, triton: bool, now: u64) {
        let Some(&i) = self.index.get(url) else { return }; // no longer wanted
        let again = if self.background { AGAIN_BACKGROUND } else { AGAIN };
        let s = &mut self.spots[i];
        s.busy = false;
        s.triton &= triton;
        let before = std::mem::replace(&mut s.checked, now);
        s.fails = if matches!(found, Found::Failed) { s.fails + 1 } else { 0 };
        s.due = now
            + match &found {
                Found::Song(song) if song.end > 0 => (song.end + 8).saturating_sub(now).clamp(20, 2 * again),
                Found::Song(_) => again,
                Found::Nothing if s.song.is_some() => 60, // probably an ad after a song
                Found::Nothing => QUIET,
                Found::Never => 24 * 3600,
                Found::Failed => (120 << s.fails.min(6)).min(3600),
            };
        let song = match found {
            Found::Song(mut new) => {
                if new.after == 0 {
                    match &s.song {
                        Some(old) if (&old.artist, &old.title) == (&new.artist, &new.title) => (new.after, new.end) = (old.after, old.end),
                        _ => new.after = before, // it wasn't on at the last check
                    }
                }
                Some(new)
            }
            // One dropped connection doesn't mean the song is over.
            Found::Failed if s.fails == 1 => return,
            _ => None,
        };
        if song.is_some() || s.song.is_some() {
            s.song = song;
            self.rev += 1;
            s.rev = self.rev;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(text: &str) -> Option<String> {
        parse_song(text, "Mix 98.9 WXYZ").map(|(a, t)| format!("{a}|{t}"))
    }

    #[test]
    fn songs_and_noise() {
        assert_eq!(song("BOB SEGER                      - Her Strut   ").as_deref(), Some("BOB SEGER|Her Strut"));
        assert_eq!(song("Composer->Bax, Arnold - Title->Christmas Eve").as_deref(), Some("Bax, Arnold|Christmas Eve"));
        assert_eq!(song("LOS PRIMOS~MI CUCHI").as_deref(), Some("LOS PRIMOS|MI CUCHI"));
        assert_eq!(song("Simon &amp; Garfunkel - America [3:21]").as_deref(), Some("Simon & Garfunkel|America"));
        assert_eq!(song("Adele - 25").as_deref(), Some("Adele|25"));
        assert_eq!(song("Pearl Jam - Even Flow").as_deref(), Some("Pearl Jam|Even Flow"));
        for noise in [" - ", "Christmas Special", "ad|main - Commercial Break - https://x", "WXYZ - The Best Mix", "Mix 98.9 - More Music", "The Late Show - 98WXYZ",
            "ADWTAG_90000 5 - THIS STATION WILL CONTINUE", "Unknown - Track 1", "12 - 34", "KQNG - KQNGFM - Be Right Back"] {
            assert_eq!(song(noise), None, "{noise}");
        }
    }

    #[test]
    fn triton_gives_times() {
        let xml = |start: u64| format!(r#"<nowplaying-info mountName="WMMRFMAAC"><property name="cue_time_duration"><![CDATA[208267]]></property><property name="cue_time_start"><![CDATA[{}]]></property><property name="cue_title"><![CDATA[Happy X-Mas]]></property><property name="track_artist_name"><![CDATA[Shinedown]]></property></nowplaying-info>"#, start * 1000);
        let s = parse_triton(&xml(1000), "WMMR", 1100).unwrap();
        assert_eq!((s.artist.as_str(), s.after, s.end), ("Shinedown", 1000, 1208));
        assert!(parse_triton(&xml(1000), "WMMR", 1300).is_none());
        assert!(parse_triton("<nowplaying-info-list/>", "WMMR", 1300).is_none());
        assert_eq!(mount("https://playerservices.streamtheworld.com/api/livestream-redirect/WMMRFMAAC.aac").as_deref(), Some("WMMRFMAAC"));
        assert_eq!(mount("https://example.com/WMMRFMAAC.aac"), None);
    }

    fn sky(urls: &[&str]) -> Sky {
        let mut sky = Sky::default();
        for u in urls {
            sky.index.insert(u.to_string(), sky.spots.len());
            sky.spots.push(Spot { station: Stream { url: u.to_string(), ..Default::default() }, host: host_of(u), due: 0, checked: 0, song: None, rev: 0, fails: 0, busy: false, triton: false });
        }
        sky
    }
    fn heard(title: &str) -> Found {
        Found::Song(Song { artist: "A".into(), title: title.into(), after: 0, end: 0 })
    }

    #[test]
    fn checks_in_order_and_spares_hosts() {
        let urls: Vec<String> = (0..9).map(|i| format!("http://s{i}.one.com/")).chain(["http://two.com/".into()]).collect();
        let mut s = sky(&urls.iter().map(String::as_str).collect::<Vec<_>>());
        let got: Vec<String> = std::iter::from_fn(|| s.take_next(1000)).map(|n| n.0).collect();
        assert_eq!(got.len(), PER_HOST + 1);
        assert_eq!((got[0].as_str(), got[PER_HOST].as_str()), ("http://s0.one.com/", "http://two.com/"));
        s.note("http://two.com/", heard("x"), false, 1000);
        s.note("http://s0.one.com/", heard("x"), false, 1000);
        s.hot.insert("http://two.com/".into());
        assert_eq!(s.take_next(1031).unwrap().0, "http://two.com/"); // on the page: before new ones
    }

    #[test]
    fn remembers_when_songs_start_and_end() {
        let mut s = sky(&["u"]);
        s.note("u", heard("one"), false, 1000);
        assert_eq!(s.spots[0].song.as_ref().unwrap().after, 0); // may have been on for a while
        s.note("u", heard("one"), false, 1150);
        assert_eq!(s.spots[0].song.as_ref().unwrap().after, 0);
        s.note("u", heard("two"), false, 1300);
        assert_eq!(s.spots[0].song.as_ref().unwrap().after, 1150);
        s.note("u", Found::Failed, false, 1450);
        assert!(s.spots[0].song.is_some());
        s.note("u", Found::Failed, false, 1700);
        assert!(s.spots[0].song.is_none());
        assert_eq!(s.spots[0].rev, s.rev);
    }
}
