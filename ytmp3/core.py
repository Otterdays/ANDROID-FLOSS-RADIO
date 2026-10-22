"""YouTube -> audio engine: a thin wrapper over yt-dlp + ffmpeg.

Use only for content you have the right to download (your own uploads,
Creative Commons / public-domain material, or where the law permits personal copies).
"""
import json
import os
import re
import shutil
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path

import yt_dlp

FORMATS = ("mp3", "m4a", "opus", "flac", "wav")
LOSSY = ("mp3", "m4a", "opus")
BITRATES = ("128", "192", "256", "320")
DEFAULT_DIR = Path.home() / "Music" / "YT-MP3"
HISTORY = Path.home() / ".floss_radio_ytmp3_history.json"
URL_RE = re.compile(r"https?://[^\s<>\"']+")
SEARCH_RE = re.compile(r"^ytsearch\d*:.+$", re.M)  # "ytsearch1:artist - title" = first YouTube hit


class Cancelled(Exception):
    pass


@dataclass
class Options:
    fmt: str = "mp3"
    bitrate: str = "192"
    out_dir: Path = DEFAULT_DIR
    playlist: bool = False          # download whole playlist when URL has one
    embed_thumb: bool = True
    embed_meta: bool = True
    skip_existing: bool = True
    template: str = "%(title)s.%(ext)s"
    cookies_from_browser: str = ""  # e.g. "chrome"; helps age-gated/members videos you can access
    start: str = ""                 # optional clip "HH:MM:SS" / seconds
    end: str = ""


@dataclass
class Result:
    url: str
    ok: bool
    title: str = ""
    path: str = ""
    error: str = ""


def ffmpeg_ok():
    return shutil.which("ffmpeg") is not None


def extract_urls(text):
    """Pull every URL out of arbitrary pasted text, de-duplicated, order kept."""
    seen, out = set(), []
    for u in URL_RE.findall(text) + SEARCH_RE.findall(text):
        u = u.strip().rstrip(").,;")
        if u not in seen:
            seen.add(u)
            out.append(u)
    return out


def _secs(s):
    if not s:
        return None
    parts = [float(p) for p in s.split(":")]
    t = 0.0
    for p in parts:
        t = t * 60 + p
    return t


def info(url, playlist=False):
    """Fast metadata lookup (no download). Returns list of dicts: title, url, duration, uploader."""
    opts = {"quiet": True, "no_warnings": True, "extract_flat": "in_playlist",
            "noplaylist": not playlist, "skip_download": True}
    with yt_dlp.YoutubeDL(opts) as y:
        d = y.extract_info(url, download=False)
    entries = d.get("entries") if d and d.get("_type") == "playlist" else [d]
    out = []
    for e in entries or []:
        if not e:
            continue
        out.append({"title": e.get("title") or e.get("id"),
                    "url": e.get("webpage_url") or e.get("url") or url,
                    "duration": e.get("duration"), "uploader": e.get("uploader") or e.get("channel")})
    return out


def _ydl_opts(o, progress, cancel):
    out_dir = Path(o.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    def hook(d):
        if cancel and cancel.is_set():
            raise Cancelled()
        if progress:
            progress(d)

    pp = [{"key": "FFmpegExtractAudio", "preferredcodec": o.fmt,
           "preferredquality": o.bitrate if o.fmt in LOSSY else None}]
    if o.embed_meta:
        pp.append({"key": "FFmpegMetadata", "add_metadata": True})
    # thumbnails can't be embedded in wav
    if o.embed_thumb and o.fmt != "wav":
        pp.append({"key": "EmbedThumbnail"})
    opts = {
        "format": "bestaudio/best",
        "outtmpl": str(out_dir / o.template),
        "noplaylist": not o.playlist,
        "postprocessors": pp,
        "writethumbnail": o.embed_thumb and o.fmt != "wav",
        "progress_hooks": [hook],
        "quiet": True, "no_warnings": True, "restrictfilenames": False, "windowsfilenames": True,
        "overwrites": not o.skip_existing, "ignoreerrors": False, "retries": 5,
    }
    if o.cookies_from_browser:
        opts["cookiesfrombrowser"] = (o.cookies_from_browser,)
    s, e = _secs(o.start), _secs(o.end)
    if s is not None or e is not None:
        from yt_dlp.utils import download_range_func
        opts["download_ranges"] = download_range_func(None, [(s or 0, e or float("inf"))])
        opts["force_keyframes_at_cuts"] = True
    return opts


def download(url, o=None, progress=None, cancel=None, on_item=None):
    """Download one URL (a video, or playlist if o.playlist). Returns list[Result].

    progress(d): yt-dlp progress dict. on_item(Result): called after each finished item.
    cancel: threading.Event; set it to abort.
    """
    o = o or Options()
    if not ffmpeg_ok():
        r = Result(url, False, error="ffmpeg not found on PATH (needed for audio conversion)")
        return [r]
    results = []
    opts = _ydl_opts(o, progress, cancel)

    def pp_hook(d):  # capture final path after conversion
        if d["status"] == "finished" and d["postprocessor"] == "MoveFiles":
            pass

    try:
        with yt_dlp.YoutubeDL(opts) as y:
            d = y.extract_info(url, download=True)
            entries = d.get("entries") if d and d.get("_type") == "playlist" else [d]
            for e in entries or []:
                if not e:
                    continue
                fp = ""
                rd = e.get("requested_downloads") or []
                if rd:
                    fp = rd[0].get("filepath") or ""
                r = Result(e.get("webpage_url") or url, True, e.get("title", ""), fp)
                results.append(r)
                if on_item:
                    on_item(r)
    except Cancelled:
        results.append(Result(url, False, error="cancelled"))
    except Exception as ex:  # yt_dlp.DownloadError etc.
        msg = re.sub(r"\x1b\[[0-9;]*m", "", str(ex)).replace("ERROR: ", "")
        r = Result(url, False, error=msg)
        results.append(r)
        if on_item:
            on_item(r)
    _log(results)
    return results


def _log(results):
    try:
        hist = json.loads(HISTORY.read_text("utf-8")) if HISTORY.exists() else []
    except Exception:
        hist = []
    now = time.strftime("%Y-%m-%d %H:%M:%S")
    for r in results:
        if r.ok:
            hist.append({"time": now, "title": r.title, "url": r.url, "path": r.path})
    HISTORY.write_text(json.dumps(hist[-1000:], indent=1), "utf-8")


def history():
    try:
        return json.loads(HISTORY.read_text("utf-8"))
    except Exception:
        return []


def update_ytdlp():
    """Upgrade yt-dlp via pip (YouTube changes often; stale versions break)."""
    import subprocess, sys
    return subprocess.run([sys.executable, "-m", "pip", "install", "-U", "yt-dlp"],
                          capture_output=True, text=True).stdout[-300:]
