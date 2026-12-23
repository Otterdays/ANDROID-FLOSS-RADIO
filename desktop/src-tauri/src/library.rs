//! Local music and recordings: scan a folder, read tags and cover art.
use lofty::prelude::*;
use serde::Serialize;
use std::path::Path;

#[derive(Serialize)]
pub struct Track {
    path: String,
    title: String,
    artist: String,
    album: String,
    seconds: u64,
    size: u64,
    modified: u64,
}

const TYPES: [&str; 9] = ["mp3", "m4a", "aac", "ogg", "opus", "flac", "wav", "webm", "mp4"];

pub fn is_audio(p: &Path) -> bool {
    p.extension().and_then(|e| e.to_str()).is_some_and(|e| TYPES.contains(&e.to_lowercase().as_str()))
}

pub fn scan(folders: &[&Path]) -> Vec<Track> {
    let mut seen = std::collections::HashSet::new();
    let mut out: Vec<Track> = folders
        .iter()
        .flat_map(|f| walkdir::WalkDir::new(f).max_depth(8).into_iter().flatten())
        .filter(|e| e.file_type().is_file() && is_audio(e.path()) && seen.insert(e.path().to_path_buf()))
        .take(20_000)
        .filter_map(|e| read(e.path()))
        .collect();
    out.sort_by_key(|t| std::cmp::Reverse(t.modified));
    out
}

fn read(p: &Path) -> Option<Track> {
    let meta = p.metadata().ok()?;
    let mut t = Track {
        path: p.to_string_lossy().into(),
        title: p.file_stem()?.to_string_lossy().into(),
        artist: String::new(),
        album: String::new(),
        seconds: 0,
        size: meta.len(),
        modified: meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_secs(),
    };
    if let Ok(f) = lofty::read_from_path(p) {
        t.seconds = f.properties().duration().as_secs();
        if let Some(tag) = f.primary_tag().or_else(|| f.first_tag()) {
            if let Some(v) = tag.title().filter(|v| !v.trim().is_empty()) {
                t.title = v.into();
            }
            t.artist = tag.artist().unwrap_or_default().into();
            t.album = tag.album().unwrap_or_default().into();
        }
    }
    Some(t)
}

pub fn art(p: &Path) -> Option<(String, Vec<u8>)> {
    let f = lofty::read_from_path(p).ok()?;
    let pic = f.primary_tag().or_else(|| f.first_tag())?.pictures().first()?.clone();
    let mime = pic.mime_type().map_or("image/jpeg".into(), |m| m.to_string());
    mime.starts_with("image/").then(|| (mime, pic.into_data()))
}
