//! Station data: FCC broadcast licences, Radio Browser streams, and matching the two.
use crate::directory::{self, Listed, Probe};
use futures_util::StreamExt;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::PathBuf;
use std::sync::{Arc, LazyLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::sync::Mutex;

/// Renamed when its contents changed, so an older copy isn't read.
const LIST_CACHE: &str = "station_directory.json";
const MAX_AGE: u64 = 24 * 3600;
/// FCC list bundled with the app, used until a live download succeeds.
const SNAPSHOT: &[u8] = include_bytes!("../data/us_broadcast.json.gz");
const SNAPSHOT_TIME: u64 = 1_792_116_480; // 2026-10-15
const RB_FALLBACK: [&str; 3] = ["de1.api.radio-browser.info", "fi1.api.radio-browser.info", "de2.api.radio-browser.info"];

pub type Res<T> = Result<T, String>;

pub fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Broadcast {
    pub freq: String,
    pub call: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub city: String,
    #[serde(default)]
    pub country: String,
    #[serde(default)]
    pub owner: String,
    #[serde(default)]
    pub power: f64,
    pub lat: f64,
    pub lon: f64,
}

/// A Radio Browser record. Field names match the API and the on-disk cache.
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct RbStation {
    pub stationuuid: Option<String>,
    pub name: Option<String>,
    pub url: Option<String>,
    pub url_resolved: Option<String>,
    pub homepage: Option<String>,
    pub tags: Option<String>,
    pub codec: Option<String>,
    pub bitrate: Option<i64>,
    pub state: Option<String>,
    pub geo_lat: Option<f64>,
    pub geo_long: Option<f64>,
    pub votes: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub countrycode: Option<String>,
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Stream {
    pub name: String,
    pub url: String,
    pub codec: String,
    pub bitrate: i64,
    pub tags: String,
    pub homepage: String,
    pub uuid: String,
    pub votes: i64,
    pub country: String,
    pub state: String,
    pub via: String,
    /// The station's own one-line description, where known.
    pub about: String,
    pub miles: Option<f64>,
    pub lat: Option<f64>,
    pub lon: Option<f64>,
}

#[derive(Serialize)]
pub struct Placed {
    #[serde(flatten)]
    pub station: Broadcast,
    pub miles: f64,
    pub dir: &'static str,
    /// Rough relative reception in dB (power against distance), for ranking only.
    pub signal: f64,
    /// Best first.
    pub streams: Vec<Stream>,
    /// What the station calls itself, such as "Power 99".
    pub brand: String,
    /// Set when the stream belongs to the station or network this one repeats.
    pub relays: String,
}

#[derive(Serialize)]
pub struct SearchResult {
    pub place: String,
    pub lat: f64,
    pub lon: f64,
    pub miles: f64,
    pub broadcast: Vec<Placed>,
    pub streams: Vec<Stream>,
    pub warnings: Vec<String>,
    pub broadcast_updated: u64,
}

struct Cached<T> {
    rows: Arc<Vec<T>>,
    time: u64,
}

pub struct Stations {
    http: reqwest::Client,
    fcc_http: reqwest::Client,
    dir: PathBuf,
    fcc: Mutex<Option<Cached<Broadcast>>>,
    rb: Mutex<Option<Cached<RbStation>>>,
    hosts: Mutex<Vec<String>>,
    list: Mutex<Option<Cached<Listed>>>,
    probes: Mutex<Option<HashMap<String, Probe>>>,
    /// Themed searches of Radio Browser, by query.
    themed: Mutex<HashMap<String, (u64, Arc<Vec<Stream>>)>>,
    list_refresh: Mutex<u64>,
    /// The last place looked up: a search repeats when new streams turn up.
    located: Mutex<Option<(String, (f64, f64, String, String))>>,
    fcc_refresh: Mutex<u64>,
    rb_refresh: Mutex<u64>,
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

fn round(x: f64, places: i32) -> f64 {
    let k = 10f64.powi(places);
    (x * k).round() / k
}

pub fn miles_between(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    let (p1, p2) = (lat1.to_radians(), lat2.to_radians());
    let a = ((p2 - p1) / 2.0).sin().powi(2)
        + p1.cos() * p2.cos() * ((lon2 - lon1).to_radians() / 2.0).sin().powi(2);
    3958.8 * 2.0 * a.sqrt().min(1.0).asin()
}

fn compass(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> &'static str {
    let (p1, p2, dl) = (lat1.to_radians(), lat2.to_radians(), (lon2 - lon1).to_radians());
    let deg = (dl.sin() * p2.cos())
        .atan2(p1.cos() * p2.sin() - p1.sin() * p2.cos() * dl.cos())
        .to_degrees();
    ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][(((deg + 360.0) % 360.0 + 22.5) / 45.0) as usize % 8]
}

fn num(s: &str) -> f64 {
    s.split_whitespace().next().and_then(|x| x.parse().ok()).unwrap_or(0.0)
}

fn dms(sign: &str, d: &str, m: &str, s: &str) -> f64 {
    let v = num(d) + num(m) / 60.0 + num(s) / 3600.0;
    round(if matches!(sign, "S" | "W") { -v } else { v }, 5)
}

fn parse_fcc(text: &str) -> Vec<Broadcast> {
    text.lines()
        .filter_map(|line| {
            let f: Vec<&str> = line.split('|').map(str::trim).collect();
            if f.len() < 28 || !matches!(f[3], "FM" | "FL" | "FX" | "AM") || f[9] != "LIC" {
                return None;
            }
            Some(Broadcast {
                freq: f[2].split_whitespace().collect::<Vec<_>>().join(" "),
                call: f[1].into(),
                kind: f[3].into(),
                city: format!("{}, {}", f[10], f[11]),
                country: f[12].into(),
                owner: f[27].into(),
                power: num(f[14]),
                lat: dms(f[19], f[20], f[21], f[22]),
                lon: dms(f[23], f[24], f[25], f[26]),
            })
        })
        .collect()
}

/// Does `text` mention the station's frequency as a standalone number?
fn mentions_freq(freq: &str, text: &str) -> bool {
    let Some(n) = freq.split_whitespace().next() else { return false };
    text.match_indices(n).any(|(i, _)| {
        let before = text[..i].chars().next_back();
        let after = text[i + n.len()..].chars().next();
        !before.is_some_and(|c| c.is_ascii_digit() || c == '.') && !after.is_some_and(|c| c.is_ascii_digit())
    })
}

fn to_stream(s: &RbStation, via: &str, home: Option<(f64, f64)>) -> Option<Stream> {
    let text = |v: &Option<String>| v.as_deref().unwrap_or("").trim().to_string();
    let url = [&s.url_resolved, &s.url].into_iter().map(text).find(|u| !u.is_empty())?;
    let name = text(&s.name);
    Some(Stream {
        name: if name.is_empty() { url.clone() } else { name },
        url,
        codec: text(&s.codec).replace("UNKNOWN", ""),
        bitrate: s.bitrate.unwrap_or(0),
        tags: text(&s.tags).chars().take(120).collect(),
        homepage: text(&s.homepage),
        uuid: text(&s.stationuuid),
        votes: s.votes.unwrap_or(0),
        country: text(&s.countrycode),
        state: text(&s.state),
        via: via.into(),
        about: String::new(),
        miles: home.zip(s.geo_lat.zip(s.geo_long)).map(|(h, g)| round(miles_between(h.0, h.1, g.0, g.1), 1)),
        lat: s.geo_lat,
        lon: s.geo_long,
    })
}

fn place(rows: &[Broadcast], lat: f64, lon: f64, miles: f64) -> Vec<Placed> {
    let mut seen = HashSet::new();
    let mut out: Vec<Placed> = rows
        .iter()
        .filter_map(|s| {
            let d = miles_between(lat, lon, s.lat, s.lon);
            (d <= miles && seen.insert((&s.call, &s.freq))).then(|| Placed {
                miles: round(d, 1),
                dir: compass(lat, lon, s.lat, s.lon),
                signal: round(10.0 * s.power.max(0.001).log10() - 20.0 * d.max(1.0).log10(), 1),
                streams: vec![],
                brand: String::new(),
                relays: String::new(),
                station: s.clone(),
            })
        })
        .collect();
    out.sort_by(|a, b| a.miles.total_cmp(&b.miles));
    out
}

/// Pick the streams that belong to an area and link them to broadcast stations.
///
/// `via` is a call sign (name or tags mention it, confirmed by frequency, state or location),
/// "nearby" (geotagged inside the radius), or "city" (listed under a local city in this state).
fn match_streams(all: &[RbStation], lat: f64, lon: f64, miles: f64, fcc: &mut [Placed], state: &str) -> Vec<Stream> {
    static CALL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b[KW][A-Z]{2,3}\b").unwrap());
    let home = (lat, lon);
    let state = state.to_lowercase();
    let mut by_call: HashMap<String, Vec<usize>> = HashMap::new();
    let mut cities: HashMap<String, f64> = HashMap::new();
    for (i, s) in fcc.iter().enumerate() {
        by_call.entry(s.station.call.split('-').next().unwrap_or("").into()).or_default().push(i);
        let city = s.station.city.rsplit_once(',').map_or("", |c| c.0).to_lowercase();
        if !city.is_empty() {
            cities.entry(city).or_insert(s.miles);
        }
    }
    let mut hits: Vec<(Stream, Option<usize>)> = vec![];
    for s in all {
        let name = s.name.as_deref().unwrap_or("").to_uppercase();
        let text = format!("{name} {}", s.tags.as_deref().unwrap_or("").to_uppercase());
        let rb_state = s.state.as_deref().unwrap_or("").to_lowercase();
        let in_state = !state.is_empty() && rb_state.contains(&state);
        let geo = s.geo_lat.zip(s.geo_long).map(|g| miles_between(lat, lon, g.0, g.1));
        // Tags are full of words like "west" and "wave": trust them only alongside the frequency.
        let linked = CALL.find_iter(&text).find_map(|m| {
            let candidates = by_call.get(m.as_str())?;
            if let Some(&i) = candidates.iter().find(|&&i| mentions_freq(&fcc[i].station.freq, &text)) {
                return Some(i);
            }
            (m.end() <= name.len() && (in_state || geo.is_some_and(|g| g <= miles * 2.0))).then(|| candidates[0])
        });
        if let Some(i) = linked {
            if let Some(mut row) = to_stream(s, &fcc[i].station.call, Some(home)) {
                if row.lat.is_none() {
                    (row.lat, row.lon) = (Some(fcc[i].station.lat), Some(fcc[i].station.lon));
                }
                row.miles = Some(row.miles.map_or(fcc[i].miles, |m| m.min(fcc[i].miles)));
                hits.push((row, Some(i)));
            }
        } else if geo.is_some_and(|g| g <= miles) {
            hits.extend(to_stream(s, "nearby", Some(home)).map(|r| (r, None)));
        } else if in_state && geo.is_none() {
            let part = rb_state.replace(&state, "");
            let near = cities.iter().filter(|(c, _)| part.contains(c.as_str())).map(|(_, m)| *m).min_by(f64::total_cmp);
            if let (Some(m), Some(mut row)) = (near, to_stream(s, "city", Some(home))) {
                row.miles = Some(m);
                hits.push((row, None));
            }
        }
    }
    // The same station is often listed several times: keep the best-voted copy.
    hits.sort_by_key(|h| std::cmp::Reverse(h.0.votes));
    let (mut names, mut urls) = (HashSet::new(), HashSet::new());
    hits.retain(|(r, _)| {
        !urls.contains(&r.url) && names.insert((r.name.to_lowercase(), r.codec.clone(), r.bitrate)) && urls.insert(r.url.clone())
    });
    for (stream, station) in &hits {
        if let Some(b) = station {
            fcc[*b].streams.push(stream.clone());
        }
    }
    hits.into_iter().map(|h| h.0).collect()
}

fn probe_key(call: &str, band: &str) -> String {
    format!("{}|{band}", call.split('-').next().unwrap_or(call))
}

/// Add the streams that Radio Browser doesn't have. Side channels go in with the internet streams.
fn add_directory(fcc: &mut [Placed], streams: &mut Vec<Stream>, list: &[Listed], probes: &HashMap<String, Probe>) {
    let mut by_call: HashMap<&str, Vec<&Listed>> = HashMap::new();
    for l in list.iter().filter(|l| !l.call.is_empty()) {
        by_call.entry(&l.call).or_default().push(l);
    }
    let mut side: HashSet<String> = HashSet::new();
    for p in fcc.iter_mut() {
        let base = p.station.call.split('-').next().unwrap_or("").to_string();
        for l in by_call.get(base.as_str()).into_iter().flatten().filter(|l| l.is_for(&p.station)) {
            let mut s = l.stream(&p.station);
            s.miles = Some(p.miles);
            if !l.sub.is_empty() {
                if side.insert(s.url.clone()) {
                    streams.push(s);
                }
                continue;
            }
            if p.brand.is_empty() {
                p.brand = l.name.clone();
            }
            if p.streams.iter().all(|o| o.url != s.url) {
                p.streams.insert(0, s); // an exact match beats one found by name
            }
        }
        if let Some(s) = probes.get(&probe_key(&base, &p.station.kind)).and_then(|f| f.stream(&p.station.call)) {
            if p.streams.iter().all(|o| o.url != s.url) {
                p.streams.push(s);
            }
        }
    }
}

/// Give silent repeaters the stream of the station or network they carry.
fn add_relays(fcc: &mut [Placed], everything: &[RbStation]) {
    let mut parents: HashMap<String, Vec<(f64, f64, String, Vec<Stream>)>> = HashMap::new();
    for p in fcc.iter().filter(|p| !p.streams.is_empty() && directory::may_relay(&p.station)) {
        parents.entry(p.station.owner.clone()).or_default().push((p.station.lat, p.station.lon, p.station.call.clone(), p.streams.clone()));
    }
    let mut programs: HashMap<&str, Vec<Stream>> = HashMap::new();
    for p in fcc.iter_mut().filter(|p| p.streams.is_empty()) {
        if let Some((label, names)) = directory::network(&p.station.owner) {
            let found = programs.entry(label).or_insert_with(|| {
                names
                    .iter()
                    .filter_map(|n| {
                        let named = |s: &&RbStation| s.name.as_deref().is_some_and(|x| x.trim().to_lowercase() == *n);
                        everything.iter().filter(named).max_by_key(|s| s.votes).and_then(|s| to_stream(s, "network", None))
                    })
                    .collect()
            });
            if !found.is_empty() {
                (p.streams, p.relays) = (found.clone(), label.into());
            }
        } else if directory::may_relay(&p.station) {
            let near = parents.get(&p.station.owner).into_iter().flatten().map(|o| (miles_between(p.station.lat, p.station.lon, o.0, o.1), o));
            if let Some((_, o)) = near.filter(|n| n.0 < 200.0).min_by(|a, b| a.0.total_cmp(&b.0)) {
                (p.streams, p.relays) = (o.3.clone(), o.2.clone());
            }
        }
    }
}

impl Stations {
    pub fn new(dir: PathBuf) -> Self {
        let base = || reqwest::Client::builder().connect_timeout(Duration::from_secs(12)).gzip(true);
        Stations {
            http: base().user_agent("FLOSS-Radio/2.0").timeout(Duration::from_secs(90)).build().expect("http client"),
            // The FCC answers 403 to custom user agents, so this client sends none.
            fcc_http: base().timeout(Duration::from_secs(180)).build().expect("http client"),
            dir,
            fcc: Mutex::new(None),
            rb: Mutex::new(None),
            hosts: Mutex::new(vec![]),
            list: Mutex::new(None),
            probes: Mutex::new(None),
            themed: Mutex::default(),
            list_refresh: Mutex::new(0),
            located: Mutex::new(None),
            fcc_refresh: Mutex::new(0),
            rb_refresh: Mutex::new(0),
        }
    }

    fn read_cache<T: for<'a> Deserialize<'a>>(&self, name: &str) -> Option<Cached<T>> {
        let path = self.dir.join(name);
        let time = path.metadata().ok()?.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_secs();
        let rows: Vec<T> = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
        (!rows.is_empty()).then(|| Cached { rows: Arc::new(rows), time })
    }

    fn write_cache<T: Serialize>(&self, name: &str, rows: &[T]) {
        let tmp = self.dir.join(format!("{name}.{}.tmp", std::process::id()));
        if let Ok(bytes) = serde_json::to_vec(rows) {
            if std::fs::write(&tmp, bytes).is_ok() {
                let _ = std::fs::rename(&tmp, self.dir.join(name));
            }
        }
    }

    /// Licensed broadcast stations and when the list was downloaded. Never waits on the FCC.
    pub async fn broadcast(&self) -> Res<(Arc<Vec<Broadcast>>, u64)> {
        let mut slot = self.fcc.lock().await;
        if slot.is_none() {
            *slot = self.read_cache("us_broadcast.json");
        }
        if slot.is_none() {
            let mut json = vec![];
            flate2::read::GzDecoder::new(SNAPSHOT).read_to_end(&mut json).map_err(err)?;
            *slot = Some(Cached { rows: Arc::new(serde_json::from_slice(&json).map_err(err)?), time: SNAPSHOT_TIME });
        }
        let c = slot.as_ref().unwrap();
        Ok((c.rows.clone(), c.time))
    }

    pub async fn streams(&self) -> Res<Arc<Vec<RbStation>>> {
        {
            let mut slot = self.rb.lock().await;
            if slot.is_none() {
                *slot = self.read_cache("us_streams.json");
            }
            if let Some(c) = slot.as_ref() {
                return Ok(c.rows.clone());
            }
        }
        self.refresh_streams(true).await?;
        self.rb.lock().await.as_ref().map(|c| c.rows.clone()).ok_or("no stream list".into())
    }

    pub async fn refresh_broadcast(&self, force: bool) -> Res<usize> {
        let mut last_try = self.fcc_refresh.lock().await;
        let (rows, time) = self.broadcast().await?;
        if !force && (now().saturating_sub(time) < MAX_AGE || now().saturating_sub(*last_try) < 3600) {
            return Ok(rows.len()); // fresh, or a failed attempt less than an hour ago
        }
        let band = |b: &'static str| async move {
            let mut u = format!("https://transition.fcc.gov/fcc-bin/{b}q?list=4&size=9");
            if b == "fm" {
                u += "&freq=0.0&fre2=107.9";
            }
            let text = self.fcc_http.get(u).send().await.and_then(|r| r.error_for_status()).map_err(err)?.bytes().await.map_err(err)?;
            Ok::<_, String>(parse_fcc(&String::from_utf8_lossy(&text)))
        };
        let (mut fm, am) = {
            let got = tokio::try_join!(band("fm"), band("am"));
            *last_try = now(); // set afterwards, so an interrupted download doesn't count as a try
            got.map_err(|_| "the FCC station service isn't responding".to_string())?
        };
        fm.extend(am);
        let mut seen = HashSet::new(); // day, night and auxiliary records are listed separately
        fm.retain(|s| seen.insert((s.call.clone(), s.freq.clone())));
        if fm.len() < 1000 {
            return Err("the FCC station service returned an incomplete list".into());
        }
        self.write_cache("us_broadcast.json", &fm);
        let n = fm.len();
        *self.fcc.lock().await = Some(Cached { rows: Arc::new(fm), time: now() });
        Ok(n)
    }

    pub async fn refresh_streams(&self, force: bool) -> Res<usize> {
        let mut last_try = self.rb_refresh.lock().await;
        if !force {
            let mut slot = self.rb.lock().await;
            if slot.is_none() {
                *slot = self.read_cache("us_streams.json");
            }
            if let Some(c) = slot.as_ref() {
                if now().saturating_sub(c.time) < MAX_AGE || now().saturating_sub(*last_try) < 3600 {
                    return Ok(c.rows.len());
                }
            }
        }
        let got = self.rb_get("stations/search?countrycode=US&hidebroken=true&limit=100000").await;
        *last_try = now();
        let rows: Vec<RbStation> = got?;
        if rows.is_empty() {
            return Err("Radio Browser returned no stations".into());
        }
        self.write_cache("us_streams.json", &rows);
        let n = rows.len();
        *self.rb.lock().await = Some(Cached { rows: Arc::new(rows), time: now() });
        Ok(n)
    }

    /// The station directory; empty when it has never been downloaded and can't be now.
    async fn list(&self) -> Arc<Vec<Listed>> {
        {
            let mut slot = self.list.lock().await;
            if slot.is_none() {
                *slot = self.read_cache(LIST_CACHE);
            }
            if let Some(c) = slot.as_ref() {
                return c.rows.clone();
            }
        }
        let _ = self.refresh_list(false).await;
        self.list.lock().await.as_ref().map(|c| c.rows.clone()).unwrap_or_default()
    }

    pub async fn refresh_list(&self, force: bool) -> Res<usize> {
        let mut last_try = self.list_refresh.lock().await;
        if !force {
            let mut slot = self.list.lock().await;
            if slot.is_none() {
                *slot = self.read_cache(LIST_CACHE);
            }
            if slot.as_ref().is_some_and(|c| now().saturating_sub(c.time) < MAX_AGE) || now().saturating_sub(*last_try) < 3600 {
                return Ok(slot.as_ref().map_or(0, |c| c.rows.len()));
            }
        }
        let get = async { self.http.get(directory::LIST_URL).send().await?.error_for_status()?.json::<Value>().await };
        let got = get.await;
        *last_try = now();
        let rows = directory::parse_list(&got.map_err(|_| "the station directory isn't responding".to_string())?);
        if rows.len() < 1000 {
            return Err("the station directory returned an incomplete list".into());
        }
        self.write_cache(LIST_CACHE, &rows);
        let _ = std::fs::remove_file(self.dir.join("us_directory.json")); // the copy an older version kept
        let n = rows.len();
        *self.list.lock().await = Some(Cached { rows: Arc::new(rows), time: now() });
        Ok(n)
    }

    async fn known_probes(&self) -> HashMap<String, Probe> {
        let mut slot = self.probes.lock().await;
        slot.get_or_insert_with(|| {
            std::fs::read(self.dir.join("found_streams.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
        })
        .clone()
    }

    /// Ask the streaming networks about stations no list has. Answers are remembered for weeks.
    pub async fn discover(&self, wanted: Vec<(String, String, String)>) -> HashMap<String, Stream> {
        let known = self.known_probes().await;
        let ask: Vec<_> = wanted.iter().filter(|w| !known.get(&probe_key(&w.0, &w.1)).is_some_and(Probe::fresh)).cloned().collect();
        let new: Vec<(String, Probe)> = futures_util::stream::iter(ask)
            .map(|(call, band, owner)| async move { Some((probe_key(&call, &band), directory::probe(&self.http, &call, &band, &owner).await?)) })
            .buffer_unordered(6)
            .filter_map(|x| async { x })
            .collect()
            .await;
        let mut slot = self.probes.lock().await;
        let all = slot.get_or_insert_default();
        if !new.is_empty() {
            all.extend(new);
            if let Ok(bytes) = serde_json::to_vec(all) {
                let _ = std::fs::write(self.dir.join("found_streams.json"), bytes); // only a cache
            }
        }
        wanted.iter().filter_map(|(call, band, _)| Some((call.clone() + "|" + band, all.get(&probe_key(call, band))?.stream(call)?))).collect()
    }

    pub async fn rb_get<T: for<'a> Deserialize<'a>>(&self, path: &str) -> Res<T> {
        let mut hosts = self.hosts.lock().await.clone();
        if hosts.is_empty() {
            let listed = async {
                let r = self.http.get("https://all.api.radio-browser.info/json/servers").timeout(Duration::from_secs(8)).send().await.ok()?;
                r.json::<Vec<Value>>().await.ok()
            };
            for v in listed.await.unwrap_or_default() {
                if let Some(n) = v["name"].as_str().filter(|n| n.ends_with(".radio-browser.info")) {
                    if !hosts.iter().any(|h| h == n) {
                        hosts.push(n.into());
                    }
                }
            }
            use rand::seq::SliceRandom;
            hosts.shuffle(&mut rand::rng()); // spread load across mirrors, as the project asks
            for h in RB_FALLBACK {
                if !hosts.iter().any(|x| x == h) {
                    hosts.push(h.into());
                }
            }
            *self.hosts.lock().await = hosts.clone();
        }
        let mut last = String::new();
        for (i, h) in hosts.iter().enumerate() {
            let attempt = async {
                self.http.get(format!("https://{h}/json/{path}")).send().await?.error_for_status()?.json::<T>().await
            };
            match attempt.await {
                Ok(v) => {
                    if i > 0 {
                        self.hosts.lock().await.rotate_left(i); // start with the mirror that worked
                    }
                    return Ok(v);
                }
                Err(e) => last = err(e.without_url()),
            }
        }
        Err(format!("Radio Browser isn't responding ({last})"))
    }

    async fn locate(&self, q: &str) -> Res<(f64, f64, String, String)> {
        let mut last = self.located.lock().await;
        if let Some((_, hit)) = last.as_ref().filter(|l| l.0 == q) {
            return Ok(hit.clone());
        }
        let hit = self.look_up_place(q).await?;
        *last = Some((q.into(), hit.clone()));
        Ok(hit)
    }

    /// ZIP code or "City, ST" to (lat, lon, label, full state name).
    async fn look_up_place(&self, q: &str) -> Res<(f64, f64, String, String)> {
        let is_zip = q.len() == 5 && q.bytes().all(|b| b.is_ascii_digit());
        if is_zip {
            let zippo = async {
                let r = self.http.get(format!("https://api.zippopotam.us/us/{q}")).timeout(Duration::from_secs(10)).send().await.ok()?;
                let v: Value = r.error_for_status().ok()?.json().await.ok()?;
                let p = v["places"].get(0)?;
                Some((
                    p["latitude"].as_str()?.parse().ok()?,
                    p["longitude"].as_str()?.parse().ok()?,
                    format!("{}, {}", p["place name"].as_str()?, p["state abbreviation"].as_str()?),
                    p["state"].as_str()?.to_string(),
                ))
            };
            if let Some(hit) = zippo.await {
                return Ok(hit);
            }
        }
        let key = if is_zip { "postalcode" } else { "q" };
        let u = url::Url::parse_with_params(
            "https://nominatim.openstreetmap.org/search",
            [(key, q), ("countrycodes", "us"), ("format", "json"), ("addressdetails", "1"), ("limit", "1")],
        )
        .map_err(err)?;
        let v: Value = self.http.get(u).timeout(Duration::from_secs(15)).send().await.map_err(|_| "Couldn't reach the location service. Check your connection.")?.json().await.map_err(err)?;
        let hit = v.get(0).ok_or_else(|| format!("Couldn't find “{q}”. Try a five-digit ZIP or “City, ST”."))?;
        let a = &hit["address"];
        let state = a["state"].as_str().unwrap_or("").to_string();
        let city = ["city", "town", "village", "hamlet", "county"].iter().find_map(|k| a[*k].as_str()).unwrap_or(q);
        let coord = |k: &str| hit[k].as_str().and_then(|s| s.parse::<f64>().ok()).ok_or("bad coordinates".to_string());
        let abbr = a["ISO3166-2-lvl4"].as_str().and_then(|s| s.strip_prefix("US-")).unwrap_or(&state);
        Ok((coord("lat")?, coord("lon")?, format!("{city}, {abbr}"), state))
    }

    pub async fn search(&self, q: &str, miles: f64) -> Res<SearchResult> {
        let ((lat, lon, name, state), (fcc, updated), streams, list, probes) = tokio::try_join!(
            self.locate(q),
            self.broadcast(),
            async { Ok(self.streams().await) },
            async { Ok(self.list().await) },
            async { Ok(self.known_probes().await) },
        )?;
        let mut warnings = vec![];
        let all = streams.unwrap_or_else(|e| {
            warnings.push(e);
            Arc::default()
        });
        tokio::task::spawn_blocking(move || {
            let mut broadcast = place(&fcc, lat, lon, miles);
            let mut streams = match_streams(&all, lat, lon, miles, &mut broadcast, &state);
            add_directory(&mut broadcast, &mut streams, &list, &probes);
            add_relays(&mut broadcast, &all);
            SearchResult { place: name, lat, lon, miles, broadcast, streams, warnings, broadcast_updated: updated }
        })
        .await
        .map_err(err)
    }

    /// Everything we can find for one station right now.
    pub async fn lookup(&self, call: &str, band: &str, owner: &str) -> Res<Vec<Stream>> {
        let (found, named) = tokio::join!(self.discover(vec![(call.into(), band.into(), owner.into())]), self.lookup_name(call));
        let mut out: Vec<Stream> = found.into_values().collect();
        out.extend(named.unwrap_or_default());
        Ok(out)
    }

    /// Radio Browser streams whose name mentions a call sign, best-voted first.
    async fn lookup_name(&self, call: &str) -> Res<Vec<Stream>> {
        let base = call.split('-').next().unwrap_or(call).to_lowercase();
        if base.len() < 3 || !base.bytes().all(|b| b.is_ascii_alphanumeric()) {
            return Ok(vec![]);
        }
        let rows: Vec<RbStation> = self
            .rb_get(&format!("stations/search?name={base}&countrycode=US&hidebroken=true&order=votes&reverse=true&limit=20"))
            .await?;
        let word = Regex::new(&format!(r"(?i)\b{base}\b")).map_err(err)?;
        Ok(rows.iter().filter(|r| r.name.as_deref().is_some_and(|n| word.is_match(n))).filter_map(|r| to_stream(r, call, None)).collect())
    }

    pub async fn explore(&self, params: &[(String, String)]) -> Res<Vec<Stream>> {
        let query = {
            let by_name = params.iter().any(|(k, v)| k == "order" && v == "name");
            let mut q = url::form_urlencoded::Serializer::new(String::new());
            q.append_pair("hidebroken", "true");
            q.append_pair("reverse", if by_name { "false" } else { "true" });
            for (k, v) in params {
                if !v.is_empty() && matches!(k.as_str(), "name" | "tag" | "countrycode" | "order" | "offset" | "limit") {
                    q.append_pair(k, v);
                }
            }
            q.finish()
        };
        let rows: Vec<RbStation> = self.rb_get(&format!("stations/search?{query}")).await?;
        let mut urls = HashSet::new();
        Ok(rows.iter().filter_map(|r| to_stream(r, "", None)).filter(|s| urls.insert(s.url.clone())).collect())
    }

    /// Stations about a subject, such as Christmas: licensed ones placed where they broadcast from,
    /// online channels, and Radio Browser's by name and tag. The two sources alternate, most popular first.
    pub async fn themed(&self, words: &[String], tags: &[String]) -> Res<Vec<Stream>> {
        let world = async {
            let key = format!("{words:?}{tags:?}");
            if let Some((time, rows)) = self.themed.lock().await.get(&key) {
                if now().saturating_sub(*time) < 6 * 3600 {
                    return Ok(rows.clone());
                }
            }
            let query = |kind: &str, word: &String| [(kind, word.as_str()), ("order", "clickcount"), ("limit", "500")].map(|(k, v)| (k.to_string(), v.to_string()));
            let ask: Vec<[(String, String); 3]> = words.iter().map(|w| query("name", w)).chain(tags.iter().map(|t| query("tag", t))).collect();
            let found: Vec<Res<Vec<Stream>>> = futures_util::stream::iter(ask)
                .map(|q| async move { self.explore(&q).await })
                .buffered(4)
                .collect()
                .await;
            let complete = found.iter().all(|f| f.is_ok());
            if let (false, Some(Err(e))) = (found.iter().any(|f| f.is_ok()), found.first()) {
                return Err(e.clone());
            }
            let mut seen = HashSet::new();
            let rows: Arc<Vec<Stream>> = Arc::new(found.into_iter().flatten().flatten().filter(|s| seen.insert(s.url.clone())).collect());
            if complete {
                self.themed.lock().await.insert(key, (now(), rows.clone()));
            }
            Ok(rows)
        };
        let (world, list, fcc) = tokio::join!(world, self.list(), self.broadcast());
        let mut by_call: HashMap<&str, Vec<&Broadcast>> = HashMap::new();
        let fcc = fcc.map(|f| f.0).unwrap_or_default();
        for b in fcc.iter() {
            by_call.entry(b.call.split('-').next().unwrap_or("")).or_default().push(b);
        }
        let listed: Vec<Stream> = list
            .iter()
            .filter(|l| l.mentions(words) || l.mentions(tags))
            .map(|l| by_call.get(l.call.as_str()).and_then(|all| all.iter().find(|b| l.is_for(b))).map_or_else(|| l.online(), |b| l.stream(b)))
            .collect();
        let world = match world {
            Ok(w) => w,
            Err(e) if listed.is_empty() => return Err(e),
            Err(_) => Arc::default(),
        };
        let mut seen = HashSet::new();
        let most = listed.len().max(world.len());
        Ok((0..most).flat_map(|i| [listed.get(i), world.get(i)]).flatten().filter(|s| seen.insert(s.url.clone())).cloned().collect())
    }

    /// Up to `size` music stations for the radar: `mine` first, then popular ones from each source in turn.
    pub async fn popular(&self, mine: Vec<Stream>, size: usize) -> Vec<Stream> {
        static TALK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)\b(talk|news|sports?|podcasts?|comedy|spoken|scanner|audiobooks?|preaching|sermons?|bible|noticias|deportes)\b").unwrap());
        let order = [("order", "clickcount"), ("limit", "1500")].map(|(k, v)| (k.to_string(), v.to_string()));
        let (list, fcc, us, world) = tokio::join!(self.list(), self.broadcast(), self.streams(), self.explore(&order));
        let fcc = fcc.map(|f| f.0).unwrap_or_default();
        let mut by_call: HashMap<&str, Vec<&Broadcast>> = HashMap::new();
        for b in fcc.iter() {
            by_call.entry(b.call.split('-').next().unwrap_or("")).or_default().push(b);
        }
        let listed = list.iter().filter(|l| !TALK.is_match(&l.genre)).map(|l| {
            by_call.get(l.call.as_str()).and_then(|all| all.iter().find(|b| l.is_for(b))).map_or_else(|| l.online(), |b| l.stream(b))
        });
        let us = us.unwrap_or_default();
        let mut us: Vec<&RbStation> = us.iter().filter(|s| !TALK.is_match(s.tags.as_deref().unwrap_or(""))).collect();
        us.sort_by_key(|s| std::cmp::Reverse(s.votes));
        let world = world.unwrap_or_default().into_iter().filter(|s| !TALK.is_match(&s.tags));
        let mut sources: [Box<dyn Iterator<Item = Stream> + Send>; 3] = [Box::new(listed), Box::new(us.into_iter().filter_map(|s| to_stream(s, "", None))), Box::new(world)];
        let (mut urls, mut names) = (HashSet::new(), HashSet::new());
        let mut out: Vec<Stream> = mine.into_iter().filter(|s| urls.insert(s.url.clone())).collect();
        loop {
            let mut ended = 0;
            for source in &mut sources {
                // One program is often listed many times, such as a network under each of its transmitters.
                let next = source.find(|s| {
                    let name = s.name.to_lowercase();
                    let shared = s.via.is_empty() || s.url.contains("emfcdn");
                    !urls.contains(&s.url) && (!shared || names.insert(name)) && urls.insert(s.url.clone())
                });
                match next {
                    Some(s) if out.len() < size => out.push(s),
                    _ => ended += 1,
                }
            }
            if ended == 3 {
                return out;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn b(call: &str, freq: &str, city: &str, lat: f64, lon: f64) -> Broadcast {
        Broadcast { freq: freq.into(), call: call.into(), kind: "FM".into(), city: city.into(), country: "US".into(), owner: String::new(), power: 10.0, lat, lon }
    }
    fn s(name: &str, tags: &str, state: &str, votes: i64) -> RbStation {
        RbStation { name: Some(name.into()), tags: Some(tags.into()), state: Some(state.into()), votes: Some(votes), url: Some(format!("http://x/{name}{votes}")), ..Default::default() }
    }

    #[test]
    fn geometry() {
        assert!((miles_between(39.95, -75.16, 40.71, -74.0) - 80.6).abs() < 1.0);
        assert_eq!(compass(39.95, -75.16, 40.71, -74.0), "NE");
        assert_eq!(compass(40.0, -75.0, 41.0, -75.0), "N");
    }

    #[test]
    fn frequencies_must_stand_alone() {
        assert!(mentions_freq("88.5 MHz", "WXPN 88.5 FM"));
        assert!(!mentions_freq("88.5 MHz", "188.5"));
        assert!(!mentions_freq("570 kHz", "5700"));
        assert!(!mentions_freq("8.5 MHz", "88.5"));
    }

    #[test]
    fn links_streams_to_stations() {
        let rows = [b("WXPN", "88.5 MHz", "PHILADELPHIA, PA", 40.0, -75.2), b("WEST", "99.9 MHz", "EASTON, PA", 40.1, -75.2)];
        let mut fcc = place(&rows, 39.95, -75.16, 50.0);
        let all = [
            s("WXPN 88.5", "", "", 5),
            s("WXPN HD2", "", "Pennsylvania", 9),
            s("Some Rock", "west,wave", "Pennsylvania", 3), // tag words are not call signs
            s("Local", "", "Philadelphia, Pennsylvania", 1),
            s("Far away", "", "Texas", 99),
        ];
        let out = match_streams(&all, 39.95, -75.16, 50.0, &mut fcc, "Pennsylvania");
        let names: Vec<_> = out.iter().map(|r| r.name.as_str()).collect();
        assert_eq!(names, ["WXPN HD2", "WXPN 88.5", "Local"]);
        let linked: Vec<_> = fcc.iter().find(|p| p.station.call == "WXPN").unwrap().streams.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(linked, ["WXPN HD2", "WXPN 88.5"]);
        assert_eq!(out[2].via, "city");
    }

    #[test]
    fn repeaters_get_their_parents_stream() {
        let mut rows = [b("WRTI", "90.1 MHz", "PHILADELPHIA, PA", 40.0, -75.2), b("WRTQ", "91.3 MHz", "OCEAN CITY, NJ", 39.3, -74.6), b("WAAA", "101.3 MHz", "OCEAN CITY, NJ", 39.3, -74.6)];
        rows.iter_mut().for_each(|r| r.owner = "TEMPLE".into());
        let mut fcc = place(&rows, 39.95, -75.16, 100.0);
        let all = [s("WRTI 90.1", "", "", 5)];
        match_streams(&all, 39.95, -75.16, 100.0, &mut fcc, "Pennsylvania");
        add_relays(&mut fcc, &all);
        let get = |c: &str| fcc.iter().find(|p| p.station.call == c).unwrap();
        assert_eq!((get("WRTQ").relays.as_str(), get("WRTQ").streams.len()), ("WRTI", 1));
        assert!(get("WAAA").streams.is_empty()); // commercial stations of one owner differ
        assert!(get("WRTI").relays.is_empty());
    }

    #[test]
    fn snapshot_loads() {
        let mut json = vec![];
        flate2::read::GzDecoder::new(SNAPSHOT).read_to_end(&mut json).unwrap();
        assert!(serde_json::from_slice::<Vec<Broadcast>>(&json).unwrap().len() > 10_000);
    }
}
