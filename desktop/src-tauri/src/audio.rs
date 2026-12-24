//! The audio path. The player asks this proxy for a stream; the proxy removes the song titles
//! that stations interleave with the audio, publishes them, and copies the audio to disk while recording.
use crate::stations::err;
use axum::body::{Body, Bytes};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use futures_util::{Stream, StreamExt};
use serde::Serialize;
use std::fs::File;
use std::io::Write;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use url::Url;

/// Anything smaller is a connection that never delivered audio.
const MIN_RECORDING: u64 = 4 * 1024;

#[derive(Default)]
pub struct Live {
    pub sid: u64,
    pub title: String,
    pub codec: &'static str,
    recording: Option<Recording>,
    pub finished: Option<Finished>,
}

struct Recording {
    file: File,
    path: PathBuf,
    bytes: u64,
    started: Instant,
}

#[derive(Clone, Serialize)]
pub struct Finished {
    pub path: String,
    pub bytes: u64,
    pub ok: bool,
}

#[derive(Serialize)]
pub struct Status {
    sid: u64,
    title: String,
    recording: Option<(u64, u64)>, // seconds, bytes
    finished: Option<Finished>,
}

impl Live {
    pub fn status(&self) -> Status {
        Status {
            sid: self.sid,
            title: self.title.clone(),
            recording: self.recording.as_ref().map(|r| (r.started.elapsed().as_secs(), r.bytes)),
            finished: self.finished.clone(),
        }
    }

    pub fn start_recording(&mut self, path: PathBuf) -> Result<(), String> {
        self.stop_recording();
        if let Some(p) = path.parent() {
            std::fs::create_dir_all(p).map_err(err)?;
        }
        let file = File::create(&path).map_err(|e| format!("Couldn't create the recording: {e}"))?;
        self.finished = None;
        self.recording = Some(Recording { file, path, bytes: 0, started: Instant::now() });
        Ok(())
    }

    pub fn stop_recording(&mut self) {
        if let Some(r) = self.recording.take() {
            let (path, ok) = (r.path.clone(), r.bytes >= MIN_RECORDING);
            drop(r.file);
            if !ok {
                let _ = std::fs::remove_file(&path);
            }
            self.finished = Some(Finished { path: path.to_string_lossy().into(), bytes: r.bytes, ok });
        }
    }

    fn write(&mut self, audio: &[u8]) {
        if let Some(r) = &mut self.recording {
            if r.file.write_all(audio).is_ok() {
                r.bytes += audio.len() as u64;
            } else {
                self.stop_recording(); // disk full or drive removed: keep what we have
            }
        }
    }
}

/// Splits ICY metadata blocks out of a byte stream.
struct Icy {
    every: usize,
    audio_left: usize,
    meta_left: Option<usize>,
    meta: Vec<u8>,
}

impl Icy {
    fn new(every: usize) -> Self {
        Icy { every, audio_left: every, meta_left: None, meta: vec![] }
    }

    fn feed(&mut self, mut data: &[u8]) -> (Vec<u8>, Option<String>) {
        let (mut audio, mut title) = (Vec::with_capacity(data.len()), None);
        while !data.is_empty() {
            if self.audio_left > 0 {
                let n = self.audio_left.min(data.len());
                audio.extend_from_slice(&data[..n]);
                self.audio_left -= n;
                data = &data[n..];
                continue;
            }
            let need = match self.meta_left {
                None => {
                    self.meta_left = Some(data[0] as usize * 16);
                    self.meta.clear();
                    data = &data[1..];
                    self.meta_left.unwrap()
                }
                Some(n) => n,
            };
            let n = need.min(data.len());
            self.meta.extend_from_slice(&data[..n]);
            data = &data[n..];
            self.meta_left = Some(need - n);
            if need == n {
                title = parse_title(&self.meta).or(title);
                self.meta_left = None;
                self.audio_left = self.every;
            }
        }
        (audio, title)
    }
}

fn parse_title(meta: &[u8]) -> Option<String> {
    let text = match std::str::from_utf8(meta) {
        Ok(s) => s.to_string(),
        Err(_) => meta.iter().map(|&b| b as char).collect(), // Latin-1
    };
    let rest = text.split_once("StreamTitle='")?.1;
    let end = rest.find("';").or_else(|| rest.rfind('\''))?;
    Some(clean_title(&rest[..end]))
}

/// iHeart stations send `Artist - text="Title" song_spot="M" ...` or `title="Title",artist="Artist",url="song_spot=...`.
/// Anything marked as other than a song is an ad or a promo, and some ads are only an encoded address.
fn clean_title(raw: &str) -> String {
    let tidy = |s: &str| s.trim_matches([' ', '-', '\0', '~']).to_string();
    let field = |key: &str| raw.split_once(key).map(|(_, r)| r.split(['"']).next().unwrap_or("").trim());
    let spot = raw.contains("song_spot=\"") && !raw.contains("song_spot=\"M\"") && !raw.contains("song_spot=\"F\"");
    if spot || raw.split_whitespace().any(|w| w.len() > 60) && !raw.contains("=\"") {
        return String::new();
    }
    if raw.trim_start().starts_with("title=\"") {
        return tidy(&format!("{} - {}", field("artist=\"").unwrap_or(""), field("title=\"").unwrap_or("")));
    }
    let Some((artist, rest)) = raw.split_once("text=\"") else { return tidy(raw) };
    tidy(&format!("{} - {}", tidy(artist), rest.split("\" ").next().unwrap_or("").trim_end_matches('"')))
}

type Chunks = Pin<Box<dyn Stream<Item = Result<Bytes, String>> + Send>>;

struct Upstream {
    content_type: String,
    metaint: usize,
    url: Url,
    body: Chunks,
}

fn header_str(h: &HeaderMap, k: &str) -> String {
    h.get(k).and_then(|v| v.to_str().ok()).unwrap_or("").to_string()
}

async fn connect(http: &reqwest::Client, url: &Url) -> Result<Upstream, String> {
    match http.get(url.clone()).header("Icy-MetaData", "1").send().await {
        Ok(r) if r.status().is_success() => Ok(Upstream {
            content_type: header_str(r.headers(), "content-type").to_lowercase(),
            metaint: header_str(r.headers(), "icy-metaint").parse().unwrap_or(0),
            url: r.url().clone(),
            body: Box::pin(r.bytes_stream().map(|c| c.map_err(err))),
        }),
        Ok(r) => Err(format!("The station answered “{}”", r.status())),
        // Old SHOUTcast servers answer "ICY 200 OK", which isn't valid HTTP.
        Err(e) if url.scheme() == "http" && !e.is_connect() && !e.is_timeout() => connect_icy(url).await,
        Err(e) if e.is_timeout() => Err("The station didn't answer in time".into()),
        Err(_) => Err("Couldn't connect to the station".into()),
    }
}

async fn connect_icy(url: &Url) -> Result<Upstream, String> {
    let host = url.host_str().ok_or("bad address")?;
    let open = async {
        let mut tcp = tokio::net::TcpStream::connect((host, url.port_or_known_default().unwrap_or(80))).await?;
        let path = &url[url::Position::BeforePath..url::Position::AfterQuery];
        tcp.write_all(format!("GET {path} HTTP/1.0\r\nHost: {host}\r\nUser-Agent: FLOSS-Radio/2.0\r\nIcy-MetaData: 1\r\n\r\n").as_bytes()).await?;
        let (mut buf, mut chunk) = (Vec::new(), [0u8; 4096]);
        loop {
            let n = tcp.read(&mut chunk).await?;
            buf.extend_from_slice(&chunk[..n]);
            if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                let body = buf.split_off(i + 4);
                return Ok((tcp, buf, body));
            }
            if n == 0 || buf.len() > 32 * 1024 {
                return Err(std::io::Error::other("no response header"));
            }
        }
    };
    let (mut tcp, head, first) = tokio::time::timeout(Duration::from_secs(12), open)
        .await
        .map_err(|_| "The station didn't answer in time".to_string())?
        .map_err(|_: std::io::Error| "Couldn't connect to the station".to_string())?;
    let head = String::from_utf8_lossy(&head).to_lowercase();
    if head.lines().next().and_then(|l| l.split_whitespace().nth(1)) != Some("200") {
        return Err("The station refused the connection".into());
    }
    let find = |k: &str| head.lines().find_map(|l| l.strip_prefix(k)).unwrap_or("").trim().to_string();
    Ok(Upstream {
        content_type: find("content-type:"),
        metaint: find("icy-metaint:").parse().unwrap_or(0),
        url: url.clone(),
        body: Box::pin(async_stream::stream! {
            yield Ok(Bytes::from(first));
            let mut buf = vec![0u8; 16 * 1024];
            loop {
                match tokio::time::timeout(Duration::from_secs(30), tcp.read(&mut buf)).await {
                    Ok(Ok(n)) if n > 0 => yield Ok(Bytes::copy_from_slice(&buf[..n])),
                    _ => break,
                }
            }
        }),
    })
}

async fn read_text(mut body: Chunks) -> Result<String, String> {
    let mut buf = vec![];
    while let Some(c) = body.next().await {
        buf.extend_from_slice(&c?);
        if buf.len() > 4 * 1024 * 1024 {
            return Err("playlist too large".into());
        }
    }
    Ok(String::from_utf8_lossy(&buf).into())
}

fn is_playlist(ct: &str, url: &Url) -> bool {
    let p = url.path().to_lowercase();
    ct.contains("mpegurl") || ct.contains("scpls") || p.ends_with(".m3u") || p.ends_with(".m3u8") || p.ends_with(".pls")
}

/// First stream address in an M3U or PLS file.
fn first_entry(text: &str, base: &Url) -> Option<Url> {
    text.lines().map(str::trim).find_map(|l| {
        let l = match l.split_once('=') {
            Some((k, v)) if k.to_lowercase().starts_with("file") => v.trim(),
            _ if l.is_empty() || l.starts_with(['#', '[']) || !l.contains(['/', '.']) => return None,
            _ => l,
        };
        base.join(l).ok().filter(|u| matches!(u.scheme(), "http" | "https"))
    })
}

fn fail(msg: impl Into<String>) -> Response {
    (StatusCode::BAD_GATEWAY, msg.into()).into_response()
}

fn normal_type(ct: &str) -> (&str, &'static str) {
    match ct.split(';').next().unwrap_or("").trim() {
        "audio/aacp" | "audio/aac" | "audio/x-aac" => ("audio/aac", "aac"),
        "application/ogg" | "audio/ogg" => ("audio/ogg", "ogg"),
        "audio/flac" | "audio/x-flac" => ("audio/flac", "flac"),
        "" | "application/octet-stream" | "audio/mp3" | "audio/x-mpeg" | "audio/mpeg" => ("audio/mpeg", "mp3"),
        other => (other, "mp3"),
    }
}

/// Finishes the recording when the player hangs up or the station drops.
struct Hangup(Arc<Mutex<Live>>, u64);
impl Drop for Hangup {
    fn drop(&mut self) {
        let mut live = self.0.lock().unwrap();
        if live.sid == self.1 {
            live.stop_recording();
        }
    }
}

/// Follow playlists until there is audio. Fails with "hls" for streams only an HLS player can open.
async fn open_audio(http: &reqwest::Client, url: &str) -> Result<Upstream, String> {
    let mut url = Url::parse(url).map_err(|_| "That stream address isn't valid")?;
    for _ in 0..4 {
        if !matches!(url.scheme(), "http" | "https") {
            return Err("That stream type isn't supported".into());
        }
        let up = connect(http, &url).await?;
        if !is_playlist(&up.content_type, &up.url) {
            if up.content_type.starts_with("text/html") {
                return Err("The station's address leads to a web page, not audio".into());
            }
            return Ok(up);
        }
        let base = up.url.clone();
        let text = read_text(up.body).await?;
        if text.contains("#EXT-X-") {
            return Err("hls".into()); // the page switches to its HLS player
        }
        url = first_entry(&text, &base).ok_or("The station's playlist is empty")?;
    }
    Err("The station's playlist never leads to audio".into())
}

pub enum NoTitle {
    /// The stream has no titles, or carries them in a way this can't read.
    Never,
    Failed,
}

/// Listen just long enough to read the current title, then hang up. `None` when nothing was announced.
pub async fn title(http: &reqwest::Client, url: &str, bytes: &AtomicU64) -> Result<Option<String>, NoTitle> {
    let mut up = open_audio(http, url).await.map_err(|e| if e == "hls" { NoTitle::Never } else { NoTitle::Failed })?;
    if up.metaint == 0 {
        return Err(NoTitle::Never);
    }
    let mut icy = Icy::new(up.metaint);
    let mut read = 0;
    // A station that sends its title only when it changes leaves the other blocks empty.
    while read < up.metaint * 3 + 8192 && read < 200_000 {
        let Some(Ok(chunk)) = up.body.next().await else { return Err(NoTitle::Failed) };
        read += chunk.len();
        bytes.fetch_add(chunk.len() as u64, Ordering::Relaxed);
        if let (_, Some(title)) = icy.feed(&chunk) {
            return Ok(Some(title).filter(|t| !t.is_empty()));
        }
    }
    Ok(None)
}

pub async fn stream(http: &reqwest::Client, live: Arc<Mutex<Live>>, url: &str, sid: u64) -> Response {
    {
        let mut l = live.lock().unwrap();
        l.stop_recording();
        l.sid = sid;
        l.title.clear();
    }
    let up = match open_audio(http, url).await {
        Ok(up) => up,
        Err(e) => return fail(e),
    };
    let (ct, ext) = normal_type(&up.content_type);
    {
        let mut l = live.lock().unwrap();
        if l.sid == sid {
            l.codec = ext;
        }
    }
    let ct = ct.to_string();
    let mut icy = (up.metaint > 0).then(|| Icy::new(up.metaint));
    let mut body = up.body;
    let guard = Hangup(live.clone(), sid);
    let out = async_stream::stream! {
        let guard = guard;
        while let Some(chunk) = body.next().await {
            let chunk = match chunk { Ok(c) => c, Err(e) => { yield Err(std::io::Error::other(e)); break } };
            let (audio, title) = match &mut icy {
                Some(i) => { let (a, t) = i.feed(&chunk); (Bytes::from(a), t) }
                None => (chunk, None),
            };
            {
                let mut l = guard.0.lock().unwrap();
                if l.sid == sid {
                    if let Some(t) = title { l.title = t; }
                    l.write(&audio);
                }
            }
            if !audio.is_empty() { yield Ok(audio); }
        }
    };
    ([(header::CONTENT_TYPE, ct), (header::CACHE_CONTROL, "no-store".into())], Body::from_stream(out)).into_response()
}

/// Fetch one piece of an HLS stream; playlists are rewritten so everything they name comes back here.
pub async fn hls(http: &reqwest::Client, url: &str, range: Option<&header::HeaderValue>) -> Response {
    let Ok(url) = Url::parse(url) else { return fail("bad address") };
    let mut req = http.get(url);
    if let Some(r) = range {
        req = req.header(header::RANGE, r);
    }
    let r = match req.send().await {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => return fail(r.status().to_string()),
        Err(_) => return fail("Couldn't connect to the station"),
    };
    let ct = header_str(r.headers(), "content-type").to_lowercase();
    if is_playlist(&ct, r.url()) {
        let base = r.url().clone();
        return match r.text().await {
            Ok(t) => ([(header::CONTENT_TYPE, "application/vnd.apple.mpegurl")], rewrite_hls(&t, &base)).into_response(),
            Err(e) => fail(err(e)),
        };
    }
    let status = r.status();
    (status, [(header::CONTENT_TYPE, ct)], Body::from_stream(r.bytes_stream())).into_response()
}

fn rewrite_hls(text: &str, base: &Url) -> String {
    let proxied = |u: &str| match base.join(u) {
        Ok(full) if matches!(full.scheme(), "http" | "https") => {
            format!("hls?url={}", url::form_urlencoded::byte_serialize(full.as_str().as_bytes()).collect::<String>())
        }
        _ => u.to_string(),
    };
    text.lines()
        .map(|l| {
            let l = l.trim();
            if !l.starts_with('#') && !l.is_empty() {
                return proxied(l);
            }
            if let Some((a, rest)) = l.split_once("URI=\"") {
                if let Some((u, b)) = rest.split_once('"') {
                    return format!("{a}URI=\"{}\"{b}", proxied(u));
                }
            }
            l.to_string()
        })
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn icy_survives_any_chunking() {
        let mut wire = b"AAAA".to_vec();
        wire.push(2);
        let mut meta = b"StreamTitle='It's a song';".to_vec();
        meta.resize(32, 0);
        wire.extend(meta);
        wire.extend(b"BBBB\0CCCC");
        for size in 1..wire.len() {
            let mut icy = Icy::new(4);
            let (mut audio, mut title) = (vec![], None);
            for c in wire.chunks(size) {
                let (a, t) = icy.feed(c);
                audio.extend(a);
                title = t.or(title);
            }
            assert_eq!(audio, b"AAAABBBBCCCC", "chunk size {size}");
            assert_eq!(title.as_deref(), Some("It's a song"));
        }
    }

    #[test]
    fn titles_lose_ad_tracking() {
        assert_eq!(clean_title(r#"LUMIDEE - text="Never Leave You" song_spot="M" length="00:03:03""#), "LUMIDEE - Never Leave You");
        assert_eq!(clean_title(r#" - text="Spot Block End" song_spot="T" length="00:00:00""#), "");
        assert_eq!(clean_title(r#"title="All The Way Up",artist="FAT JOE / REMY MA",url="song_spot="F" MediaBaseId="0" length="00:03:11"""#), "FAT JOE / REMY MA - All The Way Up");
        assert_eq!(clean_title(r#"title="Buy now",artist="",url="song_spot="T" length="00:00:30"""#), "");
        assert_eq!(clean_title("adCon - aHR0cHM6Ly9uMjhhLWUyLnJldm1hLmlocmhscy5jb20vY2FjaGUvdmFzdC8yMDhmODM3NS1hMTJl"), "");
        assert_eq!(clean_title(" Artist - Song - "), "Artist - Song");
    }

    #[test]
    fn playlists() {
        let base = Url::parse("https://a.example/x/list.m3u").unwrap();
        assert_eq!(first_entry("#EXTM3U\n#EXTINF:-1,Hi\nlive.mp3\n", &base).unwrap().as_str(), "https://a.example/x/live.mp3");
        assert_eq!(first_entry("[playlist]\nNumberOfEntries=1\nFile1=http://b.example:8000/;\n", &base).unwrap().as_str(), "http://b.example:8000/;");
        let out = rewrite_hls("#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"k.bin\",IV=1\nseg1.ts", &base);
        assert!(out.contains("URI=\"hls?url=https%3A%2F%2Fa.example%2Fx%2Fk.bin\",IV=1"));
        assert!(out.ends_with("hls?url=https%3A%2F%2Fa.example%2Fx%2Fseg1.ts"));
    }
}
