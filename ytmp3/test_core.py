import os
import tempfile
from pathlib import Path

import pytest

import cli
import core

URL = "https://www.youtube.com/watch?v=aqz-KE-bpKQ"  # Blender CC short film


def test_extract_urls_dedupes_and_strips():
    t = "see (https://youtu.be/abc), and https://youtu.be/abc; also https://youtube.com/watch?v=x"
    assert core.extract_urls(t) == ["https://youtu.be/abc", "https://youtube.com/watch?v=x"]


def test_extract_urls_none():
    assert core.extract_urls("no links here") == []


def test_secs():
    assert core._secs("1:30") == 90 and core._secs("20") == 20 and core._secs("") is None


def test_ffmpeg_present():
    assert core.ffmpeg_ok()


def test_cli_requires_urls():
    with pytest.raises(SystemExit):
        cli.main([])


@pytest.mark.skipif(os.environ.get("OFFLINE"), reason="network")
def test_info_and_download_clip():
    assert core.info(URL)[0]["title"]
    with tempfile.TemporaryDirectory() as d:
        o = core.Options(out_dir=Path(d), end="10", embed_thumb=False)
        r = core.download(URL, o)
        assert r[0].ok, r[0].error
        assert Path(r[0].path).suffix == ".mp3" and Path(r[0].path).stat().st_size > 10_000


def test_download_cancel():
    import threading
    ev = threading.Event(); ev.set()
    with tempfile.TemporaryDirectory() as d:
        r = core.download(URL, core.Options(out_dir=Path(d)), cancel=ev)
        assert not r[0].ok
