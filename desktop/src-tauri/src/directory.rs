//! Finding online streams for licensed stations beyond Radio Browser.
//!
//! 1. iHeart's public station list, which also covers stations iHeart doesn't own. It carries the
//!    call sign and frequency, so matching is exact.
//! 2. The networks that carry most US commercial radio, whose addresses are built from call signs:
//!    Triton Digital (help.tritondigital.com/docs/livestream-redirect) and AmperWave.
//! 3. Repeaters: noncommercial stations that relay another station of the same owner.
use crate::stations::{now, Broadcast, Stream};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

pub const LIST_URL: &str = "https://api.iheart.com/api/v2/content/liveStations?countryCode=US&limit=20000&offset=0";
const DAY: u64 = 24 * 3600;

#[derive(Clone, Serialize, Deserialize)]
pub struct Listed {
    /// Empty for channels that are only online.
    pub call: String,
    /// "HD2" and so on for digital side channels, otherwise empty.
    pub sub: String,
    pub band: String,
    pub freq: f64,
    pub name: String,
    pub url: String,
    pub genre: String,
    pub site: String,
    /// The station's own one-line description.
    pub about: String,
}

/// "WMMR-FM", "WMMRFM" and "WMMR" are the same station. Returns the letters and any HD channel.
pub fn split_call(raw: &str) -> Option<(String, String)> {
    let raw = raw.trim().to_uppercase();
    let (base, suffix) = raw.split_once('-').unwrap_or((&raw, ""));
    let base = match base.len() {
        5.. => base.strip_suffix("FM").or_else(|| base.strip_suffix("AM")).unwrap_or(base),
        _ => base,
    };
    let valid = (3..=4).contains(&base.len()) && base.starts_with(['K', 'W']) && base.bytes().all(|b| b.is_ascii_uppercase());
    valid.then(|| (base.to_string(), if suffix.starts_with("HD") { suffix.into() } else { String::new() }))
}

pub fn parse_list(v: &Value) -> Vec<Listed> {
    let text = |v: &Value| v.as_str().unwrap_or("").trim().to_string();
    v["hits"].as_array().into_iter().flatten().filter_map(|h| {
        let (call, sub) = split_call(h["callLetters"].as_str()?).unwrap_or_default();
        let s = &h["streams"];
        let url = ["secure_shoutcast_stream", "shoutcast_stream", "secure_pls_stream", "pls_stream", "secure_hls_stream", "hls_stream"]
            .iter()
            .find_map(|k| s[*k].as_str().filter(|u| u.starts_with("http")))?;
        Some(Listed {
            call,
            sub,
            band: text(&h["band"]),
            freq: text(&h["freq"]).parse().unwrap_or(0.0),
            name: text(&h["name"]),
            url: url.into(),
            genre: h["genres"].as_array().into_iter().flatten().filter_map(|g| g["name"].as_str()).collect::<Vec<_>>().join(","),
            site: text(&h["website"]),
            about: text(&h["description"]),
        })
    }).collect()
}

impl Listed {
    /// Whether the station describes itself with one of these lower-case words.
    pub fn mentions(&self, words: &[String]) -> bool {
        let text = format!("{} {} {}", self.name, self.about, self.genre).to_lowercase();
        words.iter().any(|w| text.contains(w.as_str()))
    }

    pub fn online(&self) -> Stream {
        Stream {
            name: self.name.clone(),
            url: self.url.clone(),
            tags: self.genre.to_lowercase(),
            homepage: if self.site.is_empty() || self.site.starts_with("http") { self.site.clone() } else { format!("https://{}", self.site) },
            country: "US".into(),
            about: self.about.clone(),
            ..Default::default()
        }
    }

    pub fn stream(&self, b: &Broadcast) -> Stream {
        Stream {
            via: if self.sub.is_empty() { b.call.clone() } else { self.sub.clone() },
            lat: Some(b.lat),
            lon: Some(b.lon),
            ..self.online()
        }
    }

    pub fn is_for(&self, b: &Broadcast) -> bool {
        let f: f64 = b.freq.split_whitespace().next().and_then(|f| f.parse().ok()).unwrap_or(0.0);
        // Side channels are listed under the main frequency.
        (self.freq - f).abs() < 0.05 || (self.freq == 0.0 && self.sub.is_empty() && self.band == b.kind)
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Probe {
    time: u64,
    /// Empty when the station isn't on any network we know.
    pub url: String,
    pub codec: String,
}

impl Probe {
    pub fn fresh(&self) -> bool {
        now().saturating_sub(self.time) < if self.url.is_empty() { 14 * DAY } else { 30 * DAY }
    }

    pub fn stream(&self, call: &str) -> Option<Stream> {
        (!self.url.is_empty()).then(|| Stream {
            name: call.into(),
            url: self.url.clone(),
            codec: self.codec.clone(),
            country: "US".into(),
            via: call.into(),
            ..Default::default()
        })
    }
}

/// AmperWave addresses start with the owner's name.
fn amperwave(owner: &str, call: &str, band: &str) -> Vec<String> {
    let c = call.to_lowercase();
    let b = band.to_lowercase();
    let owner = owner.to_uppercase();
    let forms: &[(&str, &str)] = if owner.contains("TOWNSQUARE") {
        &[("townsquare", "ibc3")]
    } else if owner.contains("AUDACY") || owner.contains("ENTERCOM") {
        &[("audacy", "imc")]
    } else if owner.contains("ALPHA MEDIA") {
        &[("alphacorporate", "ibc4"), ("alphamidwest", "ibc2")]
    } else if owner.contains("SAGA ") {
        &[("saga", "ibc2"), ("saga", "ibc1")]
    } else {
        &[]
    };
    forms.iter().map(|(who, tail)| format!("https://live.amperwave.net/direct/{who}-{c}{b}aac-{tail}")).collect()
}

/// Ask the networks whether they carry a station. `None` means they couldn't be reached.
pub async fn probe(http: &reqwest::Client, call: &str, band: &str, owner: &str) -> Option<Probe> {
    let (base, _) = split_call(call)?;
    let found = |url: String, codec: &str| Some(Probe { time: now(), url, codec: codec.into() });
    let wait = Duration::from_secs(8);
    for url in amperwave(owner, &base, band) {
        let r = http.get(&url).timeout(wait).send().await.ok()?;
        let ct = r.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("");
        if r.status().is_success() && ct.starts_with("audio/") {
            return found(url, "AAC"); // dropping the response hangs up
        }
    }
    for (mount, ext, codec) in [(format!("{base}{band}AAC"), "aac", "AAC"), (format!("{base}{band}"), "mp3", "MP3")] {
        let ask = format!("https://playerservices.streamtheworld.com/api/livestream?version=1.9&mount={mount}");
        let text = http.get(ask).timeout(wait).send().await.ok()?.text().await.ok()?;
        if text.contains("<status-code>200</status-code>") {
            return found(format!("https://playerservices.streamtheworld.com/api/livestream-redirect/{mount}.{ext}"), codec);
        }
    }
    found(String::new(), "")
}

/// Owners whose stations nearly all carry one national program, and that program's Radio Browser name.
const NETWORKS: [(&str, &str, &[&str]); 4] = [
    ("K-LOVE, INC", "K-LOVE or Air1", &["klove", "air1"]),
    ("AMERICAN FAMILY ASSOCIATION", "American Family Radio", &["american family radio: music"]),
    ("CSN INTERNATIONAL", "CSN International", &["csn international"]),
    ("FAMILY STATIONS", "Family Radio", &["family radio (east)", "family radio"]),
];

pub fn network(owner: &str) -> Option<(&'static str, &'static [&'static str])> {
    let owner = owner.to_uppercase();
    NETWORKS.iter().find(|n| owner.starts_with(n.0)).map(|n| (n.1, n.2))
}

/// 88 to 92 MHz is reserved for noncommercial stations, where one owner usually means one program.
pub fn may_relay(b: &Broadcast) -> bool {
    b.kind == "FM" && b.freq.split_whitespace().next().and_then(|f| f.parse::<f64>().ok()).is_some_and(|f| f < 92.0) && b.owner.len() > 3
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn call_signs() {
        let s = |c: &str| split_call(c).map(|(a, b)| format!("{a}/{b}"));
        assert_eq!(s("WMMR-FM").as_deref(), Some("WMMR/"));
        assert_eq!(s("wmmrfm").as_deref(), Some("WMMR/"));
        assert_eq!(s("WUMR-HD2").as_deref(), Some("WUMR/HD2"));
        assert_eq!(s("WIP-FM").as_deref(), Some("WIP/"));
        assert_eq!(s("WGFM").as_deref(), Some("WGFM/")); // four letters that end in FM
        assert_eq!(s("BREEZE-FL"), None);
        assert_eq!(s("W241AB"), None);
    }

    #[test]
    fn list_matches_by_call_and_frequency() {
        let v = serde_json::json!({"hits":[
            {"callLetters":"WUSL-FM","band":"FM","freq":"98.9","name":"Power 99","streams":{"hls_stream":"http://a/h","secure_shoutcast_stream":"https://a/s"}},
            {"callLetters":"WUSL-FM","band":"FM","freq":"98.9","name":"No stream","streams":{}}]});
        let l = parse_list(&v);
        assert_eq!((l.len(), l[0].url.as_str()), (1, "https://a/s"));
        let mut b = Broadcast { freq: "98.9 MHz".into(), call: "WUSL".into(), kind: "FM".into(), city: String::new(), country: String::new(), owner: String::new(), power: 1.0, lat: 0.0, lon: 0.0 };
        assert!(l[0].is_for(&b));
        b.freq = "99.5 MHz".into();
        assert!(!l[0].is_for(&b));
    }

    #[test]
    fn online_channels_are_kept_and_searchable() {
        let v = serde_json::json!({"hits":[
            {"callLetters":"IHCK-FL","name":"Christmas Kids","description":"Holiday Hits for Kids","genres":[{"name":"Holiday"}],"streams":{"shoutcast_stream":"http://a/k"}},
            {"callLetters":"WXYZ-FM","band":"FM","freq":"98.9","name":"Mix 98.9","description":"News and hits","streams":{"shoutcast_stream":"http://a/m"}}]});
        let l = parse_list(&v);
        assert_eq!((l.len(), l[0].call.as_str(), l[1].call.as_str()), (2, "", "WXYZ"));
        let words = ["christmas".to_string()];
        assert!(l[0].mentions(&words) && !l[1].mentions(&words));
        assert_eq!(l[0].online().about, "Holiday Hits for Kids");
    }
}
