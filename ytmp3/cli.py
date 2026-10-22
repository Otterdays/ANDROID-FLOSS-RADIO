"""CLI:  python cli.py URL [URL...] [-f mp3] [-b 320] [-o DIR] [--playlist] [--list FILE]"""
import argparse
import sys
from pathlib import Path

import core


def main(argv=None):
    p = argparse.ArgumentParser(description="YouTube -> audio")
    p.add_argument("urls", nargs="*", help="video/playlist URLs (or pasted text containing URLs)")
    p.add_argument("-f", "--format", choices=core.FORMATS, default="mp3")
    p.add_argument("-b", "--bitrate", choices=core.BITRATES, default="192")
    p.add_argument("-o", "--out", default=str(core.DEFAULT_DIR))
    p.add_argument("-p", "--playlist", action="store_true", help="download whole playlist")
    p.add_argument("-l", "--list", help="text file with one URL per line")
    p.add_argument("--no-thumb", action="store_true")
    p.add_argument("--no-meta", action="store_true")
    p.add_argument("--overwrite", action="store_true")
    p.add_argument("--start", default="", help="clip start (secs or HH:MM:SS)")
    p.add_argument("--end", default="", help="clip end")
    p.add_argument("--cookies-from", default="", metavar="BROWSER", help="e.g. chrome, firefox, edge")
    p.add_argument("--history", action="store_true", help="show download history and exit")
    p.add_argument("--update", action="store_true", help="upgrade yt-dlp and exit")
    a = p.parse_args(argv)

    if a.update:
        print(core.update_ytdlp())
        return 0
    if a.history:
        for h in core.history():
            print(f"{h['time']}  {h['title']}  ->  {h['path']}")
        return 0

    text = " ".join(a.urls)
    if a.list:
        text += " " + Path(a.list).read_text("utf-8")
    urls = core.extract_urls(text)
    if not urls:
        p.error("no URLs given")

    o = core.Options(fmt=a.format, bitrate=a.bitrate, out_dir=Path(a.out), playlist=a.playlist,
                     embed_thumb=not a.no_thumb, embed_meta=not a.no_meta,
                     skip_existing=not a.overwrite, cookies_from_browser=a.cookies_from,
                     start=a.start, end=a.end)

    def prog(d):
        if d["status"] == "downloading":
            print(f"\r  {d.get('_percent_str', '').strip():>7}  {d.get('_speed_str', '').strip():>12}", end="", flush=True)
        elif d["status"] == "finished":
            print("\r  downloaded, converting...        ")

    bad = 0
    for i, u in enumerate(urls, 1):
        print(f"[{i}/{len(urls)}] {u}")
        for r in core.download(u, o, progress=prog):
            if r.ok:
                print(f"  OK  {r.title}\n      {r.path}")
            else:
                bad += 1
                print(f"  FAIL  {r.error}", file=sys.stderr)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
