//! The local server behind the window: the interface, a small JSON API and the audio proxy.
//! It listens on 127.0.0.1 only, and every path starts with a random token.
use crate::audio::{self, Live};
use crate::library;
use crate::radar::Radar;
use crate::stations::{err, Res, Stations, Stream};
use axum::extract::{Query, Request, State};
use axum::http::{header, HeaderMap, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tower::ServiceExt;

#[derive(rust_embed::RustEmbed)]
#[folder = "../dist"]
struct Assets;

pub struct App {
    pub dir: PathBuf,
    pub stations: Stations,
    pub live: Arc<Mutex<Live>>,
    radar: Arc<Radar>,
    audio_http: reqwest::Client,
    state: Mutex<Value>,
    pub window: OnceLock<tauri::AppHandle>,
}

type S = State<Arc<App>>;
type Q = Query<HashMap<String, String>>;

struct Fail(String);
impl IntoResponse for Fail {
    fn into_response(self) -> Response {
        (StatusCode::BAD_REQUEST, self.0).into_response()
    }
}
impl From<String> for Fail {
    fn from(s: String) -> Self {
        Fail(s)
    }
}

impl App {
    pub fn new() -> Arc<Self> {
        let dir = std::env::var_os("FLOSS_RADIO_DATA").map(PathBuf::from).unwrap_or_else(|| {
            dirs::config_dir().unwrap_or_else(|| ".".into()).join("FLOSS Radio")
        });
        let _ = std::fs::create_dir_all(&dir);
        let state = load_state(&dir);
        Arc::new(App {
            stations: Stations::new(dir.clone()),
            dir,
            live: Default::default(),
            radar: Radar::new(),
            audio_http: reqwest::Client::builder()
                .user_agent("FLOSS-Radio/2.0")
                .connect_timeout(Duration::from_secs(12))
                .read_timeout(Duration::from_secs(30))
                .build()
                .expect("http client"),
            state: Mutex::new(state),
            window: OnceLock::new(),
        })
    }

    fn library(&self) -> PathBuf {
        let set = self.state.lock().unwrap()["settings"]["library"].as_str().filter(|s| !s.is_empty()).map(PathBuf::from);
        set.or_else(dirs::audio_dir).unwrap_or_else(|| self.dir.join("Music"))
    }

    fn recordings(&self) -> PathBuf {
        self.library().join("Radio Recordings")
    }

    pub fn close_to_tray(&self) -> bool {
        self.state.lock().unwrap()["settings"]["closeToTray"].as_bool().unwrap_or(false)
    }

    /// The chosen display size in percent; none means automatic.
    pub fn size(&self) -> Option<f64> {
        self.state.lock().unwrap()["settings"]["size"].as_f64().filter(|p| *p > 0.0)
    }

    /// Only audio files inside the library may be served or revealed.
    fn library_file(&self, p: &str) -> Res<PathBuf> {
        let full = Path::new(p).canonicalize().map_err(|_| "That file is no longer there")?;
        let root = self.library().canonicalize().map_err(err)?;
        (full.starts_with(root) && library::is_audio(&full)).then_some(full).ok_or("That file isn't in your library".into())
    }
}

fn load_state(dir: &Path) -> Value {
    for name in ["state.json", "state.json.bak"] {
        if let Some(v) = std::fs::read(dir.join(name)).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) {
            if v.is_object() {
                return v;
            }
        }
    }
    // First run: hand over the classic app's settings, which stay as they are.
    let classic = std::fs::read(dir.join("config.json")).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok());
    json!({ "classic": classic })
}

fn save_state(dir: &Path, v: &Value) -> Res<()> {
    let (path, tmp) = (dir.join("state.json"), dir.join("state.json.tmp"));
    std::fs::write(&tmp, serde_json::to_vec_pretty(v).map_err(err)?).map_err(err)?;
    if path.exists() {
        std::fs::copy(&path, dir.join("state.json.bak")).map_err(err)?;
    }
    std::fs::rename(&tmp, &path).map_err(err)
}

fn file_name(name: &str) -> String {
    let clean: String = name.chars().map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { ' ' } else { c }).collect();
    let short: String = clean.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect();
    let short = short.trim_end_matches(['.', ' ']);
    if short.is_empty() { "Recording".into() } else { short.into() }
}

fn arg<'a>(q: &'a HashMap<String, String>, k: &str) -> &'a str {
    q.get(k).map_or("", |s| s.trim())
}

async fn search(State(app): S, Query(q): Q) -> Result<Response, Fail> {
    let miles = arg(&q, "miles").parse::<f64>().ok().filter(|m| m.is_finite()).unwrap_or(50.0);
    let out = app.stations.search(arg(&q, "q"), miles).await?;
    Ok(Json(out).into_response())
}

async fn lookup(State(app): S, Query(q): Q) -> Result<Response, Fail> {
    Ok(Json(app.stations.lookup(arg(&q, "call"), arg(&q, "band"), arg(&q, "owner")).await?).into_response())
}

async fn discover(State(app): S, Json(mut wanted): Json<Vec<(String, String, String)>>) -> Response {
    wanted.truncate(40);
    Json(app.stations.discover(wanted).await).into_response()
}

async fn explore(State(app): S, Query(q): Q) -> Result<Response, Fail> {
    let params: Vec<_> = q.into_iter().collect();
    Ok(Json(app.stations.explore(&params).await?).into_response())
}

/// Stations about a subject: `words` to find in names, `tags` to find in genres, comma separated.
async fn themed(State(app): S, Query(q): Q) -> Result<Response, Fail> {
    let split = |text: &str| text.to_lowercase().split(',').map(|w| w.trim().to_string()).filter(|w| w.len() > 2).take(24).collect::<Vec<String>>();
    let (words, tags) = (split(arg(&q, "words")), split(arg(&q, "tags")));
    Ok(Json(app.stations.themed(&words, &tags).await?).into_response())
}

#[derive(Deserialize)]
struct Aim {
    /// Presets and local stations, which come first.
    mine: Vec<Stream>,
    size: usize,
}

async fn radar_aim(State(app): S, Json(mut a): Json<Aim>) -> Json<usize> {
    a.mine.truncate(500);
    let stations = app.stations.popular(a.mine, a.size.min(6000)).await;
    Json(app.radar.aim(stations))
}

#[derive(Deserialize)]
struct Ask {
    since: u64,
    hot: Vec<String>,
    background: bool,
}

async fn radar_read(State(app): S, Json(a): Json<Ask>) -> Response {
    Json(app.radar.read(a.since, a.hot, a.background)).into_response()
}

async fn radar_confirm(State(app): S, Json(urls): Json<Vec<String>>) -> Response {
    Json(app.radar.confirm(urls).await).into_response()
}

/// Flash the taskbar button, if the window isn't in front.
async fn attention(State(app): S) {
    if let Some(w) = app.window.get().and_then(|h| tauri::Manager::get_webview_window(h, "main")) {
        let _ = w.request_user_attention(Some(tauri::UserAttentionType::Informational));
    }
}

async fn countries(State(app): S) -> Result<Response, Fail> {
    Ok(Json(app.stations.rb_get::<Value>("countries?hidebroken=true&order=stationcount&reverse=true").await?).into_response())
}

/// Refresh stale station lists; `force` refreshes them regardless.
async fn refresh(State(app): S, Query(q): Q) -> Response {
    let force = q.contains_key("force");
    let (b, s, d) = tokio::join!(app.stations.refresh_broadcast(force), app.stations.refresh_streams(force), app.stations.refresh_list(force));
    let time = app.stations.broadcast().await.map_or(0, |b| b.1);
    let errors: Vec<_> = [b.as_ref().err(), s.as_ref().err(), d.as_ref().err()].into_iter().flatten().collect();
    Json(json!({ "broadcast": b.as_ref().ok(), "streams": s.as_ref().ok(), "errors": errors, "broadcastUpdated": time })).into_response()
}

async fn played(State(app): S, Query(q): Q) {
    let id = arg(&q, "uuid").to_string();
    if id.len() == 36 && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') {
        // Radio Browser ranks stations by plays; this is how it counts them.
        tokio::spawn(async move { app.stations.rb_get::<Value>(&format!("url/{id}")).await });
    }
}

async fn put_state(State(app): S, Json(v): Json<Value>) -> Result<(), Fail> {
    let before = app.size();
    {
        let mut slot = app.state.lock().unwrap();
        save_state(&app.dir, &v)?;
        *slot = v;
    }
    let size = app.size();
    if let Some(h) = app.window.get().filter(|_| size != before) {
        crate::set_size(h, size);
    }
    Ok(())
}

async fn stream(State(app): S, Query(q): Q) -> Response {
    audio::stream(&app.audio_http, app.live.clone(), arg(&q, "url"), arg(&q, "sid").parse().unwrap_or(0)).await
}

async fn hls(State(app): S, Query(q): Q, h: HeaderMap) -> Response {
    audio::hls(&app.audio_http, arg(&q, "url"), h.get(header::RANGE)).await
}

#[derive(Deserialize)]
struct Record {
    name: String,
    stamp: String,
}

async fn record(State(app): S, Json(r): Json<Record>) -> Result<(), Fail> {
    let mut live = app.live.lock().unwrap();
    let ext = if live.codec.is_empty() { "mp3" } else { live.codec };
    let path = app.recordings().join(format!("{} {}.{ext}", file_name(&r.name), file_name(&r.stamp)));
    Ok(live.start_recording(path)?)
}

async fn library_list(State(app): S) -> Response {
    let root = app.library();
    let (r, rec) = (root.clone(), app.recordings());
    let tracks = tokio::task::spawn_blocking(move || library::scan(&[&r])).await.unwrap_or_default();
    Json(json!({ "folder": root, "recordings": rec, "tracks": tracks })).into_response()
}

async fn file(State(app): S, Query(q): Q, req: Request) -> Result<Response, Fail> {
    let p = app.library_file(arg(&q, "path"))?;
    let r = tower_http::services::ServeFile::new(p).oneshot(req).await.map_err(err)?;
    Ok(r.into_response())
}

async fn art(State(app): S, Query(q): Q) -> Response {
    let found = app.library_file(arg(&q, "path")).ok();
    match tokio::task::spawn_blocking(move || found.and_then(|p| library::art(&p))).await {
        Ok(Some((mime, data))) => ([(header::CONTENT_TYPE, mime), (header::CACHE_CONTROL, "max-age=3600".into())], data).into_response(),
        _ => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn reveal(State(app): S, Query(q): Q) -> Result<(), Fail> {
    let p = app.library_file(arg(&q, "path"))?;
    let shown = p.to_string_lossy().trim_start_matches(r"\\?\").to_string();
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer").raw_arg(format!("/select,\"{shown}\"")).spawn().map_err(err)?;
    }
    #[cfg(not(windows))]
    open::that(Path::new(&shown).parent().unwrap_or(Path::new("/"))).map_err(err)?;
    Ok(())
}

async fn open_url(Query(q): Q) -> Result<(), Fail> {
    let u = url::Url::parse(arg(&q, "url")).map_err(err)?;
    if !matches!(u.scheme(), "http" | "https") {
        return Err(Fail("Only web addresses can be opened".into()));
    }
    open::that_detached(u.as_str()).map_err(err)?;
    Ok(())
}

async fn pick_folder() -> Json<Option<PathBuf>> {
    Json(rfd::AsyncFileDialog::new().pick_folder().await.map(|f| f.path().to_path_buf()))
}

#[derive(Deserialize)]
struct SaveAs {
    name: String,
    content: String,
}

async fn save_as(Json(f): Json<SaveAs>) -> Result<Json<Option<PathBuf>>, Fail> {
    let pick = rfd::AsyncFileDialog::new().set_file_name(format!("{}.csv", file_name(&f.name))).add_filter("CSV", &["csv"]).save_file().await;
    let Some(h) = pick else { return Ok(Json(None)) };
    std::fs::write(h.path(), f.content).map_err(err)?;
    Ok(Json(Some(h.path().to_path_buf())))
}

/// The page reports what's playing, for the window title and the tray.
async fn now_playing(State(app): S, Json(v): Json<Value>) {
    if let Some(h) = app.window.get() {
        crate::show_now_playing(h, v["title"].as_str().unwrap_or(""), v["playing"].as_bool().unwrap_or(false));
    }
}

async fn asset(uri: Uri) -> Response {
    let path = match uri.path().trim_start_matches('/') {
        "" => "index.html",
        p => p,
    };
    match Assets::get(path) {
        Some(f) => (
            [
                (header::CONTENT_TYPE, mime_guess::from_path(path).first_or_octet_stream().to_string()),
                (header::CACHE_CONTROL, "no-cache".into()),
                (
                    header::CONTENT_SECURITY_POLICY,
                    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'".into(),
                ),
            ],
            f.data.into_owned(),
        )
            .into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

pub fn router(app: Arc<App>, token: &str) -> Router {
    let inner = Router::new()
        .route("/api/state", get(|State(a): S| async move { Json(a.state.lock().unwrap().clone()) }).put(put_state))
        .route("/api/search", get(search))
        .route("/api/lookup", get(lookup))
        .route("/api/discover", post(discover))
        .route("/api/explore", get(explore))
        .route("/api/themed", get(themed))
        .route("/api/countries", get(countries))
        .route("/api/radar/aim", post(radar_aim))
        .route("/api/radar", post(radar_read))
        .route("/api/radar/confirm", post(radar_confirm))
        .route("/api/attention", post(attention))
        .route("/api/refresh", post(refresh))
        .route("/api/played", post(played))
        .route("/api/live", get(|State(a): S| async move { Json(a.live.lock().unwrap().status()) }))
        .route("/api/record", post(record))
        .route("/api/record/stop", post(|State(a): S| async move { a.live.lock().unwrap().stop_recording() }))
        .route("/api/library", get(library_list))
        .route("/api/reveal", post(reveal))
        .route("/api/open", post(open_url))
        .route("/api/pick-folder", post(pick_folder))
        .route("/api/save-as", post(save_as))
        .route("/api/now", post(now_playing))
        .route("/stream", get(stream))
        .route("/hls", get(hls))
        .route("/file", get(file))
        .route("/art", get(art))
        .fallback(asset)
        .layer(axum::extract::DefaultBodyLimit::max(64 * 1024 * 1024))
        .with_state(app);
    // nest_service so "/{token}/" itself reaches the interface
    Router::new().nest_service(&format!("/{token}"), inner)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_safe() {
        assert_eq!(file_name("WXPN 88.5 / \"Live\": now?."), "WXPN 88.5 Live now");
        assert_eq!(file_name("..\\..\\x"), ".. .. x");
        assert_eq!(file_name("???"), "Recording");
    }

    #[test]
    fn state_round_trip_keeps_backup() {
        let dir = std::env::temp_dir().join(format!("floss-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("config.json"), r#"{"zip":"19104"}"#).unwrap();
        assert_eq!(load_state(&dir)["classic"]["zip"], "19104");
        save_state(&dir, &json!({"a": 1})).unwrap();
        save_state(&dir, &json!({"a": 2})).unwrap();
        assert_eq!(load_state(&dir)["a"], 2);
        std::fs::write(dir.join("state.json"), "{broken").unwrap();
        assert_eq!(load_state(&dir)["a"], 1);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
