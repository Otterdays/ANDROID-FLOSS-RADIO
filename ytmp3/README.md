# YouTube → Audio suite

Setup: `pip install -r requirements.txt` (ffmpeg must be on PATH).

- GUI: `python gui.py` (or `ytmp3-gui.bat`)
- CLI: `python cli.py URL [URL...] -f mp3 -b 320 -o DIR [--playlist] [-l urls.txt] [--start 30 --end 1:45]`
- History: `python cli.py --history`; upgrade yt-dlp when YouTube breaks things: `python cli.py --update`

Formats: mp3, m4a, opus, flac, wav. Cover art + tags embedded by default. Default output: `~/Music/YT-MP3`.

Only download content you have the right to (your own uploads, CC/public domain, or where the law allows).
