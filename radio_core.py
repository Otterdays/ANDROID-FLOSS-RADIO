"""FLOSS Radio backend - station lookup, stream matching, cache, config.

Broadcast AM/FM: FCC public query (transition.fcc.gov). The whole licensed list (~20k) is
  cached locally for a day and distances are computed here, so any radius works - the FCC
  query itself refuses anything past 475 km.
Internet streams: Radio Browser (radio-browser.info, open source / open data).
  The full US list is cached locally for a day and matched to the area by
  coordinates, broadcast call sign, and city.
Zip lookup: zippopotam.us, falling back to OpenStreetMap Nominatim.
Stdlib only; UI lives in floss_radio.py.
"""
import json
import math
import os
import random
import re
import socket
import threading
import time
import urllib.parse
import urllib.request
import webbrowser
from concurrent.futures import ThreadPoolExecutor

UA = {"User-Agent": "FLOSS-Radio/1.0"}
RB_FALLBACK = ["de1.api.radio-browser.info", "de2.api.radio-browser.info", "fi1.api.radio-browser.info"]
FCC_API = "https://transition.fcc.gov/fcc-bin/{band}q"
KEEP_SERVICES = {"FM", "FL", "FX", "AM"}  # full FM, low-power FM, translators, AM
BANDS = {"All bands": None, "FM": {"FM"}, "AM": {"AM"}, "Low-power FM": {"FL"},
         "Translators": {"FX"}}
DATA_DIR = os.path.join(os.environ.get("APPDATA", os.path.expanduser("~")), "FLOSS Radio")
CONFIG = os.path.join(DATA_DIR, "config.json")
STREAM_CACHE = os.path.join(DATA_DIR, "us_streams.json")
FCC_CACHE = os.path.join(DATA_DIR, "us_broadcast.json")
FCC_MAX_MILES = 295  # FCC query limit (475 km)
NATIONWIDE = 99999
CACHE_MAX_AGE = 24 * 3600
RB_KEYS = ("stationuuid", "name", "url", "url_resolved", "homepage", "tags", "codec", "bitrate",
           "state", "geo_lat", "geo_long", "votes")
CALL_RE = re.compile(r"\b[KW][A-Z]{2,3}\b")


def get(url, timeout=30, headers=UA):
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def miles_between(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 3958.8 * 2 * math.asin(math.sqrt(a))


def bearing(lat1, lon1, lat2, lon2):
    p1, p2, dl = math.radians(lat1), math.radians(lat2), math.radians(lon2 - lon1)
    y = math.sin(dl) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(y, x)) + 360) % 360


def compass(deg):
    return ("N", "NE", "E", "SE", "S", "SW", "W", "NW")[int((deg + 22.5) // 45) % 8]


def zip_to_latlon(zipcode):
    """-> (lat, lon, "City, ST", state full name)"""
    try:
        p = json.loads(get(f"https://api.zippopotam.us/us/{zipcode}", timeout=15))["places"][0]
        return (float(p["latitude"]), float(p["longitude"]),
                f"{p['place name']}, {p['state abbreviation']}", p["state"])
    except Exception:
        q = urllib.parse.urlencode({"postalcode": zipcode, "country": "us", "format": "json",
                                    "addressdetails": 1, "limit": 1})
        hits = json.loads(get(f"https://nominatim.openstreetmap.org/search?{q}", timeout=15))
        if not hits:
            raise ValueError(f"unknown zip {zipcode}")
        a = hits[0].get("address", {})
        city = a.get("city") or a.get("town") or a.get("village") or a.get("county") or zipcode
        return float(hits[0]["lat"]), float(hits[0]["lon"]), f"{city}, {a.get('state', '')}", a.get("state", "")


def to_dms(deg):
    deg = abs(deg)
    d = int(deg)
    m = int((deg - d) * 60)
    s = round(((deg - d) * 60 - m) * 60, 1)
    return d, m, s


def _num(x):
    try:
        return float(x.split()[0])
    except (ValueError, IndexError):
        return 0.0


def _dms(sign, d, m, sec):
    v = _num(d) + _num(m) / 60 + _num(sec) / 3600
    return -v if sign in ("S", "W") else v


def _fcc_band(band, params):
    q = dict(params, **({"freq": "0.0", "fre2": "107.9"} if band == "fm" else {}))
    text = get(FCC_API.format(band=band) + "?" + urllib.parse.urlencode(q), headers={},  # FCC 403s custom UAs
               timeout=180)
    for line in text.splitlines():
        f = [x.strip() for x in line.split("|")]
        if len(f) >= 28 and f[3] in KEEP_SERVICES and f[9] == "LIC":
            yield {
                "freq": " ".join(f[2].split()), "call": f[1], "type": f[3],
                "city": f"{f[10]}, {f[11]}", "country": f[12], "owner": f[27], "power": _num(f[14]),
                "lat": round(_dms(f[19], *f[20:23]), 5), "lon": round(_dms(f[23], *f[24:27]), 5),
            }


def _dedupe(rows):
    out, seen = [], set()
    for s in rows:
        if (s["call"], s["freq"]) not in seen:  # FCC lists day/night/aux records separately
            seen.add((s["call"], s["freq"]))
            out.append(s)
    return out


def fcc_cache_age():
    try:
        return time.time() - os.path.getmtime(FCC_CACHE)
    except OSError:
        return None


_fcc_lock, _streams_lock = threading.Lock(), threading.Lock()


def us_broadcast(refresh=False):
    """Every licensed AM/FM/LPFM/translator record the FCC lists (incl. border CA/MX), cached a day."""
    with _fcc_lock:  # startup warm-up and a search shouldn't both download it
        return _us_broadcast(refresh)


def _us_broadcast(refresh):
    age = fcc_cache_age()
    if age is not None and age < CACHE_MAX_AGE and not refresh:
        try:
            with open(FCC_CACHE, encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            pass
    try:
        with ThreadPoolExecutor(2) as ex:
            bands = list(ex.map(lambda b: list(_fcc_band(b, {"list": 4, "size": 9})), ("fm", "am")))
        rows = _dedupe(bands[0] + bands[1])
        if len(rows) < 1000:
            raise ValueError("FCC returned an incomplete list")
        os.makedirs(DATA_DIR, exist_ok=True)
        tmp = FCC_CACHE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(rows, f)
        os.replace(tmp, FCC_CACHE)
        return rows
    except Exception:
        with open(FCC_CACHE, encoding="utf-8") as f:  # stale cache beats nothing
            return json.load(f)


def _place(rows, lat, lon, miles):
    out = []
    for s in rows:
        d = miles_between(lat, lon, s["lat"], s["lon"])
        if d <= miles:
            b = bearing(lat, lon, s["lat"], s["lon"])
            out.append(dict(s, miles=round(d, 1), deg=b, dir=compass(b)))
    return sorted(out, key=lambda s: s["miles"])


def fcc_stations(lat, lon, miles):
    """AM + FM licensed broadcast stations within radius - nationwide cache, live query fallback."""
    try:
        return _place(us_broadcast(), lat, lon, miles)
    except Exception:
        pass
    la, lo = to_dms(lat), to_dms(lon)
    params = {
        "list": 4, "size": 9, "dist": round(min(miles, FCC_MAX_MILES) * 1.609),
        "dlat2": la[0], "mlat2": la[1], "slat2": la[2], "NS": "N" if lat >= 0 else "S",
        "dlon2": lo[0], "mlon2": lo[1], "slon2": lo[2], "EW": "W" if lon < 0 else "E",
    }
    with ThreadPoolExecutor(2) as ex:
        bands = list(ex.map(lambda b: list(_fcc_band(b, params)), ("fm", "am")))
    return _place(_dedupe(bands[0] + bands[1]), lat, lon, miles)


# ---------- Radio Browser ----------
_rb_hosts = None
_rb_lock = threading.Lock()


def rb_hosts():
    """Mirror list via DNS, as Radio Browser recommends; shuffled to spread load."""
    global _rb_hosts
    with _rb_lock:
        if _rb_hosts is None:
            try:
                ips = {a[4][0] for a in socket.getaddrinfo("all.api.radio-browser.info", 443,
                                                           proto=socket.IPPROTO_TCP)}
                hosts = sorted({socket.gethostbyaddr(ip)[0] for ip in ips})
            except OSError:
                hosts = []
            random.shuffle(hosts)
            _rb_hosts = hosts + [h for h in RB_FALLBACK if h not in hosts]
        return list(_rb_hosts)


def rb_get(path, timeout=30):
    err = None
    for host in rb_hosts():
        try:
            return json.loads(get(f"https://{host}/json/{path}", timeout=timeout))
        except Exception as ex:  # try next mirror
            err = ex
    raise err


def _rb_row(s, miles=0.0, via="", home=None):
    lat, lon = s.get("geo_lat"), s.get("geo_long")
    geo = {}
    if lat is not None and lon is not None:
        geo = {"lat": lat, "lon": lon}
        if home:
            b = bearing(home[0], home[1], lat, lon)
            geo.update(deg=b, dir=compass(b))
    return {
        **geo,
        "name": (s.get("name") or "").strip(), "miles": miles, "via": via,
        "codec": s.get("codec") or "", "bitrate": s.get("bitrate") or 0,
        "tags": (s.get("tags") or "")[:80], "url": s.get("url_resolved") or s.get("url"),
        "homepage": s.get("homepage") or "", "uuid": s.get("stationuuid") or "",
        "votes": s.get("votes") or 0, "country": s.get("countrycode") or "", "state": s.get("state") or "",
    }


def cache_age():
    try:
        return time.time() - os.path.getmtime(STREAM_CACHE)
    except OSError:
        return None


def us_streams(refresh=False):
    """Every working US stream on Radio Browser (~7k), cached on disk for a day."""
    with _streams_lock:
        return _us_streams(refresh)


def _us_streams(refresh):
    age = cache_age()
    if age is not None and age < CACHE_MAX_AGE and not refresh:
        try:
            with open(STREAM_CACHE, encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            pass
    try:
        data = rb_get("stations/search?countrycode=US&hidebroken=true&limit=100000", timeout=120)
        slim = [{k: s.get(k) for k in RB_KEYS} for s in data]
        os.makedirs(DATA_DIR, exist_ok=True)
        tmp = STREAM_CACHE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(slim, f)
        os.replace(tmp, STREAM_CACHE)
        return slim
    except Exception:
        with open(STREAM_CACHE, encoding="utf-8") as f:  # stale cache beats nothing
            return json.load(f)


def _freq_in(freq, text):
    num = freq.split()[0]  # "89.9 MHz" -> "89.9", "570 kHz" -> "570"
    return re.search(rf"(?<![\d.]){re.escape(num)}(?![\d])", text) is not None


def match_streams(streams, lat, lon, miles, fcc, state):
    """Pick streams for the area. Returns (rows, {call: [rows]}).

    via = "nearby"  geotagged within radius
          <CALL>    name/tags mention a local FCC call sign (confirmed by freq, state or location)
          "city"    Radio Browser location names a local city in the same state
    """
    home = (lat, lon)
    by_call = {}
    for s in fcc:  # fcc is nearest-first, so keep the closest record per call
        by_call.setdefault(s["call"].split("-")[0], s)
    city_miles = {}
    for s in fcc:
        city_miles.setdefault(s["city"].rsplit(",", 1)[0].lower(), s["miles"])
    state = state.lower()
    rows, per_call = [], {}
    for s in streams:
        geo = None
        if s.get("geo_lat") is not None and s.get("geo_long") is not None:
            geo = miles_between(lat, lon, s["geo_lat"], s["geo_long"])
        name = (s.get("name") or "").upper()
        text = f"{name} {s.get('tags') or ''}".upper()
        rb_state = (s.get("state") or "").lower()
        in_state = bool(state) and state in rb_state
        row = None
        for call in CALL_RE.findall(text):
            st = by_call.get(call)
            if not st:
                continue
            freq_ok = _freq_in(st["freq"], text)
            # tags are full of words like "west"/"wave"; only trust them with a frequency match
            if freq_ok or (call in CALL_RE.findall(name) and (in_state or (geo is not None and geo <= miles * 2))):
                row = _rb_row(s, st["miles"] if geo is None else min(geo, st["miles"]), st["call"], home)
                if "dir" not in row and "dir" in st:  # place the stream at its transmitter
                    row.update(lat=st["lat"], lon=st["lon"], deg=st["deg"], dir=st["dir"])
                per_call.setdefault(st["call"], []).append(row)
                break
        if row is None and geo is not None and geo <= miles:
            row = _rb_row(s, geo, "nearby", home)
        if row is None and in_state:
            place = rb_state.replace(state, "")  # "New York, New York" -> city part only
            hit = [m for c, m in city_miles.items() if c in place]
            if hit:
                row = _rb_row(s, min(hit), "city", home)
        if row:
            rows.append(row)
    seen, uniq = set(), []
    for r in sorted(rows, key=lambda r: -r["votes"]):  # same station listed many times
        key = (r["name"].lower(), r["codec"], r["bitrate"])
        if key not in seen and r["url"] not in seen:
            seen.update((key, r["url"]))
            uniq.append(r)
    rows = uniq
    keep = {id(r) for r in rows}
    per_call = {k: [r for r in v if id(r) in keep] for k, v in per_call.items()}
    per_call = {k: v for k, v in per_call.items() if v}
    for hits in per_call.values():
        hits.sort(key=lambda r: -r["votes"])
    return sorted(rows, key=lambda r: r["miles"]), per_call


def stream_stations(lat, lon, miles):
    """Fallback when the bulk list is unavailable: Radio Browser geo search."""
    q = urllib.parse.urlencode({
        "geo_lat": lat, "geo_long": lon, "geo_distance": int(miles * 1609),
        "hidebroken": "true", "limit": 500,
    })
    return sorted((_rb_row(s, (s.get("geo_distance") or 0) / 1609, "nearby", (lat, lon))
                   for s in rb_get(f"stations/search?{q}")), key=lambda r: r["miles"])


def stream_for_call(call):
    """Best-voted online stream whose name mentions a broadcast call sign."""
    base = call.split("-")[0]
    q = urllib.parse.urlencode({"name": base, "countrycode": "US", "hidebroken": "true",
                                "order": "votes", "reverse": "true", "limit": 20})
    rows = [_rb_row(s, via=call) for s in rb_get(f"stations/search?{q}")]
    return [r for r in rows if base.lower() in r["name"].lower().replace("-", "")] or rows


EXPLORE_ORDER = {"Most voted": "votes", "Most played": "clickcount", "Trending": "clicktrend",
                 "Highest bitrate": "bitrate", "Recently updated": "lastchangetime", "Name": "name"}


def explore(text="", tag="", country="", order="votes", limit=400):
    """Worldwide Radio Browser search: free text matches names, tag matches genres."""
    q = {"hidebroken": "true", "order": order, "reverse": "false" if order == "name" else "true", "limit": limit}
    for k, v in (("name", text), ("tag", tag), ("countrycode", country)):
        if v:
            q[k] = v
    return [_rb_row(s, via=s.get("countrycode") or "") for s in rb_get("stations/search?" + urllib.parse.urlencode(q))]


def click(uuid):
    """Tell Radio Browser a station was played (their popularity counter); best effort."""
    def go():
        try:
            rb_get(f"url/{uuid}", timeout=10)
        except Exception:
            pass
    if uuid:
        threading.Thread(target=go, daemon=True).start()


class Recorder:
    """Dump a live stream's bytes to disk on a background thread."""
    EXT = {"MP3": ".mp3", "AAC": ".aac", "AAC+": ".aac", "OGG": ".ogg", "OPUS": ".opus", "FLAC": ".flac"}

    def __init__(self, url, folder, name, codec=""):
        safe = re.sub(r'[<>:"/\\|?*]+', " ", name).strip()[:80] or "stream"
        os.makedirs(folder, exist_ok=True)
        self.path = os.path.join(folder, f"{safe} {time.strftime('%Y-%m-%d %H%M%S')}"
                                 + self.EXT.get((codec or "").upper(), ".mp3"))
        self.url, self.bytes, self.error, self.started = url, 0, None, time.time()
        self.stop_evt = threading.Event()
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        try:
            with urllib.request.urlopen(urllib.request.Request(self.url, headers=UA), timeout=20) as r:
                ctype = r.headers.get("Content-Type", "").lower()
                if "mpegurl" in ctype or "scpls" in ctype or "x-mpegurl" in ctype:
                    raise ValueError("this is a playlist/HLS stream; it can't be recorded raw")
                with open(self.path, "wb") as f:
                    while not self.stop_evt.is_set():
                        chunk = r.read(16384)
                        if not chunk:
                            break
                        f.write(chunk)
                        self.bytes += len(chunk)
        except Exception as ex:
            self.error = str(ex)
        finally:
            self.stop_evt.set()

    @property
    def running(self):
        return not self.stop_evt.is_set()

    def stop(self):
        self.stop_evt.set()


CONFIG_BAK = CONFIG + ".bak"


def load_config():
    """Config, or its last good backup if the main file is missing/unreadable (never silently {})."""
    for path in (CONFIG, CONFIG_BAK):
        try:
            with open(path, encoding="utf-8") as f:
                cfg = json.load(f)
            if isinstance(cfg, dict):
                return cfg
        except (OSError, ValueError):
            pass
    return {}


def save_config(cfg):
    """Atomic write (tmp + replace) so a reader never sees a half-written file; the previous
    version is kept as config.json.bak."""
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        tmp = f"{CONFIG}.{os.getpid()}.tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(cfg, f, indent=2)
        try:
            with open(CONFIG, encoding="utf-8") as f:
                good = isinstance(json.load(f), dict)
            if good:  # only back up a good file (and only once it's closed - Windows can't rename open files)
                os.replace(CONFIG, CONFIG_BAK)
        except (OSError, ValueError):
            pass
        os.replace(tmp, CONFIG)
    except OSError:
        pass


def open_url(url):
    try:
        os.startfile(url)  # Windows: default media handler
    except (AttributeError, OSError):
        webbrowser.open(url)
