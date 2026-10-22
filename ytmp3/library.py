"""Library tab, in the spirit of Google Play Music: Listen Now, Albums, Artists, Songs, Queue.

Cards with cover art, Instant Mix (shuffle all), likes, play counts, a play queue with
shuffle/repeat, and album/artist detail pages.
"""
import base64
import hashlib
import json
import os
import random
import subprocess
from pathlib import Path

from PySide6.QtCore import QRect, QSize, Qt, QThread, Signal
from PySide6.QtGui import QColor, QFont, QImage, QLinearGradient, QPainter, QPixmap
from PySide6.QtWidgets import (QAbstractItemView, QButtonGroup, QHBoxLayout, QHeaderView, QLabel, QLineEdit, QListView,
                               QListWidget, QListWidgetItem, QMenu, QPushButton, QStackedWidget, QTableWidget,
                               QTableWidgetItem, QVBoxLayout, QWidget)

try:
    import mutagen
except ImportError:  # tags/art are optional; fall back to filenames + generated art
    mutagen = None

EXTS = {".mp3", ".m4a", ".opus", ".flac", ".wav", ".ogg", ".aac"}
STATE = Path.home() / ".floss_radio_library.json"
ART = 300


# ---------- reading files ----------
def _art_bytes(p):
    try:
        m = mutagen.File(p)
        if m is None:
            return None
        if getattr(m, "pictures", None):
            return m.pictures[0].data
        t = getattr(m, "tags", None)
        if t is not None:
            if hasattr(t, "getall"):
                a = t.getall("APIC")
                if a:
                    return a[0].data
            if "covr" in t and t["covr"]:
                return bytes(t["covr"][0])
            v = t.get("metadata_block_picture") if hasattr(t, "get") else None
            if v:
                from mutagen.flac import Picture
                return Picture(base64.b64decode(v[0])).data
    except Exception:
        pass
    return None


def _square(img):
    img = img.scaled(ART, ART, Qt.KeepAspectRatioByExpanding, Qt.SmoothTransformation)
    return img.copy((img.width() - ART) // 2, (img.height() - ART) // 2, ART, ART)


def placeholder(key, size=ART):
    """Generated cover for tracks with no embedded art: gradient + initial."""
    h = int(hashlib.md5(key.encode()).hexdigest()[:6], 16) % 360
    img = QImage(size, size, QImage.Format_RGB32)
    p = QPainter(img)
    g = QLinearGradient(0, 0, size, size)
    g.setColorAt(0, QColor.fromHsv(h, 160, 190))
    g.setColorAt(1, QColor.fromHsv((h + 40) % 360, 200, 90))
    p.fillRect(img.rect(), g)
    p.setPen(QColor(255, 255, 255, 200))
    p.setFont(QFont("Segoe UI", size // 3, QFont.Bold))
    p.drawText(img.rect(), Qt.AlignCenter, (key.strip()[:1] or "♪").upper())
    p.end()
    return img


def read_track(p):
    title, artist, album, dur, num = p.stem, "", "", 0.0, 0
    img = None
    if mutagen:
        try:
            m = mutagen.File(p, easy=True)
            if m is not None:
                g = lambda k: (m.get(k) or [""])[0]
                title, artist, album = g("title") or title, g("artist"), g("album")
                dur = m.info.length
                num = int(g("tracknumber").split("/")[0] or 0)
        except Exception:
            pass
        b = _art_bytes(p)
        if b:
            im = QImage.fromData(b)
            if not im.isNull():
                img = _square(im)
    st = p.stat()
    artist = artist or "Unknown Artist"
    return {"path": str(p), "title": title, "artist": artist, "album": album or title,
            "single": not album, "dur": dur, "num": num, "fmt": p.suffix[1:].upper(),
            "mtime": st.st_mtime, "img": img or placeholder(album or title)}


class Scanner(QThread):
    done = Signal(list)

    def __init__(self, folder):
        super().__init__()
        self.folder = folder

    def run(self):
        out = []
        if self.folder.exists():
            for p in sorted(self.folder.rglob("*")):
                if p.suffix.lower() in EXTS and p.is_file():
                    try:
                        out.append(read_track(p))
                    except Exception:
                        pass
        self.done.emit(out)


# ---------- helpers ----------
def fmt_time(s):
    s = int(s or 0)
    return f"{s // 60}:{s % 60:02d}" if s else ""


def pix(img, size):
    return QPixmap.fromImage(img).scaled(size, size, Qt.KeepAspectRatio, Qt.SmoothTransformation)


CARD = 190


def card_icon(img, title, sub):
    """Cover art with the title/artist superimposed over a bottom fade, so the whole image stays visible."""
    pm = pix(img, CARD)
    pm = pm.scaled(CARD, CARD, Qt.KeepAspectRatioByExpanding, Qt.SmoothTransformation).copy(0, 0, CARD, CARD)
    p = QPainter(pm)
    p.setRenderHint(QPainter.Antialiasing)
    p.setRenderHint(QPainter.TextAntialiasing)
    fade = QLinearGradient(0, CARD * 0.45, 0, CARD)
    fade.setColorAt(0, QColor(0, 0, 0, 0))
    fade.setColorAt(0.55, QColor(0, 0, 0, 170))
    fade.setColorAt(1, QColor(0, 0, 0, 235))
    p.fillRect(0, int(CARD * 0.45), CARD, CARD - int(CARD * 0.45), fade)
    pad = 9
    f = QFont("Segoe UI", 10, QFont.Bold)
    p.setFont(f)
    p.setPen(QColor("white"))
    title_rect = QRect(pad, CARD - 58, CARD - 2 * pad, 38)
    p.drawText(title_rect, Qt.AlignBottom | Qt.TextWordWrap, title)
    if sub:
        p.setFont(QFont("Segoe UI", 8))
        p.setPen(QColor(255, 255, 255, 205))
        el = p.fontMetrics().elidedText(sub, Qt.ElideRight, CARD - 2 * pad)
        p.drawText(QRect(pad, CARD - 20, CARD - 2 * pad, 16), Qt.AlignLeft | Qt.AlignVCenter, el)
    p.end()
    return pm


def card_item(img, title, sub, payload):
    it = QListWidgetItem(card_icon(img, title, sub), "")
    it.setToolTip(f"{title} — {sub}" if sub else title)
    it.setData(Qt.UserRole, payload)
    it.setData(Qt.UserRole + 1, f"{title} {sub}".lower())   # search text
    return it


def make_cards(max_h=None):
    lw = QListWidget(objectName="cards")
    lw.setViewMode(QListView.IconMode)
    lw.setIconSize(QSize(CARD, CARD))
    lw.setGridSize(QSize(CARD + 16, CARD + 16))
    lw.setResizeMode(QListView.Adjust)
    lw.setMovement(QListView.Static)
    lw.setUniformItemSizes(True)
    lw.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
    if max_h:
        lw.setMaximumHeight(max_h)
        lw.setVerticalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
    return lw


def make_table(cols, sortable=False):
    t = QTableWidget(0, len(cols))
    t.setHorizontalHeaderLabels(cols)
    t.setEditTriggers(QAbstractItemView.NoEditTriggers)
    t.setSelectionBehavior(QAbstractItemView.SelectRows)
    t.setSelectionMode(QAbstractItemView.SingleSelection)
    t.verticalHeader().hide()
    t.setShowGrid(False)
    t.setSortingEnabled(sortable)
    t.setContextMenuPolicy(Qt.CustomContextMenu)
    return t


class NumItem(QTableWidgetItem):
    def __init__(self, text, key):
        super().__init__(text)
        self.key = key

    def __lt__(self, o):
        return self.key < getattr(o, "key", 0)


class LibraryPanel(QWidget):
    play_requested = Signal(dict)            # track dict (path, title, artist, album, img)
    mode_changed = Signal(bool, str)         # shuffle, repeat ("off" | "all" | "one")

    def __init__(self, folder_fn, parent=None):
        super().__init__(parent)
        self.folder_fn = folder_fn
        self.tracks, self.by_path = [], {}
        self.queue, self.idx = [], -1
        self.shuffle, self.repeat = False, "off"
        self.prev_page = 0
        try:
            self.state = json.loads(STATE.read_text("utf-8"))
        except Exception:
            self.state = {}
        self.state.setdefault("likes", [])
        self.state.setdefault("plays", {})
        self.scanner = None

        v = QVBoxLayout(self)
        top = QHBoxLayout()
        self.nav = QButtonGroup(self)
        self.nav.setExclusive(True)
        for i, name in enumerate(("Listen Now", "Albums", "Artists", "Songs", "Queue")):
            b = QPushButton(name, objectName="nav", checkable=True)
            self.nav.addButton(b, i)
            top.addWidget(b)
        self.nav.button(0).setChecked(True)
        self.nav.idClicked.connect(self.go)
        top.addStretch()
        self.filter = QLineEdit(placeholderText="Search your library…")
        self.filter.setMaximumWidth(260)
        self.filter.textChanged.connect(self.apply_filter)
        top.addWidget(self.filter)
        for text, fn in (("⟳", self.refresh), ("Open folder", self.open_folder)):
            b = QPushButton(text, objectName="ghost", clicked=fn)
            top.addWidget(b)
        v.addLayout(top)
        self.summary = QLabel(objectName="muted")
        v.addWidget(self.summary)

        self.stack = QStackedWidget()
        v.addWidget(self.stack, 1)
        self.stack.addWidget(self._build_listen())      # 0
        self.albums = make_cards(); self.stack.addWidget(self.albums)   # 1
        self.artists = make_cards(); self.stack.addWidget(self.artists)  # 2
        self.songs = make_table(["♥", "Title", "Artist", "Album", "Time", "Plays"], sortable=True)  # 3
        self._table_setup(self.songs)
        self.stack.addWidget(self.songs)
        self.qtbl = make_table(["", "Title", "Artist", "Time"])          # 4
        self.qtbl.horizontalHeader().setSectionResizeMode(1, QHeaderView.Stretch)
        self.qtbl.horizontalHeader().setSectionResizeMode(2, QHeaderView.Stretch)
        self.qtbl.cellDoubleClicked.connect(lambda r, c: self._jump(r))
        self.stack.addWidget(self.qtbl)
        self.stack.addWidget(self._build_detail())      # 5

        for lw in (self.albums, self.artists):
            lw.itemClicked.connect(self.open_group)
        self.refresh()

    # ----- pages -----
    def _build_listen(self):
        w = QWidget()
        v = QVBoxLayout(w)
        row = QHBoxLayout()
        row.addWidget(QPushButton("▶  Instant mix", objectName="primary", clicked=self.instant_mix))
        row.addWidget(QPushButton("♥  Play liked", clicked=self.play_liked))
        row.addStretch()
        v.addLayout(row)
        self.empty = QLabel("Your library is empty.\nDownload music in the “YouTube → MP3” tab and it shows up here.",
                            objectName="muted", alignment=Qt.AlignCenter)
        v.addWidget(self.empty)
        self.recent_lbl = QLabel("Recently added", objectName="section")
        self.recent = make_cards(CARD + 24)
        self.top_lbl = QLabel("Most played", objectName="section")
        self.top = make_cards(CARD + 24)
        for lbl, lw in ((self.recent_lbl, self.recent), (self.top_lbl, self.top)):
            v.addWidget(lbl); v.addWidget(lw)
            lw.itemClicked.connect(self._card_track)
        v.addStretch()
        return w

    def _build_detail(self):
        w = QWidget()
        v = QVBoxLayout(w)
        head = QHBoxLayout()
        self.d_art = QLabel(); self.d_art.setFixedSize(170, 170)
        head.addWidget(self.d_art)
        col = QVBoxLayout()
        self.d_title = QLabel(objectName="bigTitle")
        self.d_sub = QLabel(objectName="muted")
        btns = QHBoxLayout()
        btns.addWidget(QPushButton("▶  Play", objectName="primary", clicked=lambda: self.play_table(self.detail, 0, False)))
        btns.addWidget(QPushButton("⤮  Shuffle", clicked=lambda: self.play_table(self.detail, None, True)))
        btns.addWidget(QPushButton("← Back", objectName="ghost", clicked=lambda: self.go(self.prev_page)))
        btns.addStretch()
        col.addStretch(); col.addWidget(self.d_title); col.addWidget(self.d_sub); col.addLayout(btns); col.addStretch()
        head.addLayout(col, 1)
        v.addLayout(head)
        self.detail = make_table(["♥", "#", "Title", "Artist", "Time"])
        self.detail.horizontalHeader().setSectionResizeMode(2, QHeaderView.Stretch)
        self.detail.horizontalHeader().setSectionResizeMode(3, QHeaderView.Stretch)
        self._table_setup(self.detail)
        v.addWidget(self.detail, 1)
        return w

    def _table_setup(self, t):
        t.setColumnWidth(0, 36)
        h = t.horizontalHeader()
        h.setSectionResizeMode(1, QHeaderView.Stretch if t is self.songs else QHeaderView.ResizeToContents)
        if t is self.songs:
            h.setSectionResizeMode(2, QHeaderView.Stretch)
            h.setSectionResizeMode(3, QHeaderView.Stretch)
        t.cellClicked.connect(lambda r, c, t=t: c == 0 and self.toggle_like(self._path(t, r)))
        t.cellDoubleClicked.connect(lambda r, c, t=t: self.play_table(t, r, None))
        t.customContextMenuRequested.connect(lambda pos, t=t: self.menu(t, pos))

    def go(self, i):
        if self.stack.currentIndex() != 5:
            self.prev_page = self.stack.currentIndex()
        self.stack.setCurrentIndex(i)
        b = self.nav.button(i)
        if b:
            b.setChecked(True)
        if i == 4:
            self.refresh_queue()
        self.apply_filter()

    # ----- data -----
    def folder(self):
        return Path(self.folder_fn())

    def refresh(self):
        if self.scanner and self.scanner.isRunning():
            return
        self.summary.setText("Scanning…")
        self.scanner = Scanner(self.folder())
        self.scanner.done.connect(self.on_scanned)
        self.scanner.start()

    def on_scanned(self, tracks):
        self.tracks = tracks
        self.by_path = {t["path"]: t for t in tracks}
        self.fill_all()

    def save_state(self):
        try:
            STATE.write_text(json.dumps(self.state), "utf-8")
        except Exception:
            pass

    def fill_all(self):
        ts = self.tracks
        albums = {}
        for t in ts:
            albums.setdefault((t["album"], t["artist"]), []).append(t)
        artists = {}
        for t in ts:
            artists.setdefault(t["artist"], []).append(t)
        self.summary.setText(f"{len(ts)} songs · {len(albums)} albums · {len(artists)} artists")
        self.empty.setVisible(not ts)
        for w in (self.recent_lbl, self.recent, self.top_lbl, self.top):
            w.setVisible(bool(ts))

        self.albums.clear()
        for (al, ar), g in sorted(albums.items(), key=lambda kv: kv[0][0].lower()):
            self.albums.addItem(card_item(g[0]["img"], al, ar, ("album", (al, ar))))
        self.artists.clear()
        for ar, g in sorted(artists.items(), key=lambda kv: kv[0].lower()):
            n = len(g)
            self.artists.addItem(card_item(g[0]["img"], ar, f"{n} song{'s' * (n != 1)}", ("artist", ar)))

        self.recent.clear()
        for t in sorted(ts, key=lambda t: -t["mtime"])[:12]:
            self._track_card(self.recent, t)
        self.top.clear()
        plays = self.state["plays"]
        most = [t for t in sorted(ts, key=lambda t: -plays.get(t["path"], 0)) if plays.get(t["path"], 0) > 0][:12]
        for t in most:
            self._track_card(self.top, t)
        self.top_lbl.setVisible(bool(most))
        self.top.setVisible(bool(most))

        self.songs.setSortingEnabled(False)
        self.songs.setRowCount(len(ts))
        for i, t in enumerate(ts):
            self.songs.setItem(i, 0, self._heart(t["path"]))
            it = QTableWidgetItem(t["title"]); it.setData(Qt.UserRole, t["path"])
            self.songs.setItem(i, 1, it)
            self.songs.setItem(i, 2, QTableWidgetItem(t["artist"]))
            self.songs.setItem(i, 3, QTableWidgetItem("" if t["single"] else t["album"]))
            self.songs.setItem(i, 4, NumItem(fmt_time(t["dur"]), t["dur"]))
            self.songs.setItem(i, 5, NumItem(str(plays.get(t["path"], 0) or ""), plays.get(t["path"], 0)))
        self.songs.setSortingEnabled(True)
        self.songs.sortItems(1, Qt.AscendingOrder)
        self.apply_filter()

    def _track_card(self, lw, t):
        lw.addItem(card_item(t["img"], t["title"], t["artist"], ("track", t["path"])))

    def _heart(self, path):
        liked = path in self.state["likes"]
        it = QTableWidgetItem("♥" if liked else "♡")
        it.setTextAlignment(Qt.AlignCenter)
        if liked:
            it.setForeground(QColor("#ff6b8b"))
        return it

    def toggle_like(self, path):
        if not path:
            return
        L = self.state["likes"]
        L.remove(path) if path in L else L.append(path)
        self.save_state()
        for t in (self.songs, self.detail):
            for r in range(t.rowCount()):
                if self._path(t, r) == path:
                    t.setItem(r, 0, self._heart(path))

    def _path(self, t, r):
        it = t.item(r, 1 if t is self.songs else 2)
        return it.data(Qt.UserRole) if it else None

    def apply_filter(self):
        q = self.filter.text().lower().split()
        for lw in (self.albums, self.artists):
            for i in range(lw.count()):
                lw.setRowHidden(i, not all(w in lw.item(i).data(Qt.UserRole + 1) for w in q))
        for r in range(self.songs.rowCount()):
            hay = " ".join(self.songs.item(r, c).text().lower() for c in (1, 2, 3))
            self.songs.setRowHidden(r, not all(w in hay for w in q))
        if q and self.stack.currentIndex() == 0:
            self.go(3)   # searching from Listen Now jumps to Songs

    # ----- detail pages -----
    def open_group(self, item):
        kind, key = item.data(Qt.UserRole)
        if kind == "album":
            g = [t for t in self.tracks if (t["album"], t["artist"]) == key]
            g.sort(key=lambda t: (t["num"] or 999, t["title"].lower()))
            title, sub = key[0], key[1]
        else:
            g = sorted((t for t in self.tracks if t["artist"] == key), key=lambda t: (t["album"].lower(), t["num"]))
            title, sub = key, ""
        if not g:
            return
        self.d_art.setPixmap(pix(g[0]["img"], 170))
        self.d_title.setText(title)
        total = sum(t["dur"] for t in g)
        self.d_sub.setText(" · ".join(x for x in (sub, f"{len(g)} songs", fmt_time(total)) if x))
        d = self.detail
        d.setRowCount(len(g))
        for i, t in enumerate(g):
            d.setItem(i, 0, self._heart(t["path"]))
            d.setItem(i, 1, QTableWidgetItem(str(i + 1)))
            it = QTableWidgetItem(t["title"]); it.setData(Qt.UserRole, t["path"])
            d.setItem(i, 2, it)
            d.setItem(i, 3, QTableWidgetItem(t["artist"]))
            d.setItem(i, 4, QTableWidgetItem(fmt_time(t["dur"])))
        self.go(5)

    def _card_track(self, item):
        kind, path = item.data(Qt.UserRole)
        lw = item.listWidget()
        paths = [lw.item(i).data(Qt.UserRole)[1] for i in range(lw.count())]
        ts = [self.by_path[p] for p in paths if p in self.by_path]
        self.play_tracks(ts, paths.index(path), False)

    # ----- playback / queue -----
    def table_tracks(self, t):
        out = []
        for r in range(t.rowCount()):
            if not t.isRowHidden(r):
                tr = self.by_path.get(self._path(t, r))
                if tr:
                    out.append(tr)
        return out

    def play_table(self, t, row, shuffle):
        ts = self.table_tracks(t)
        if not ts:
            return
        if row is None:
            row = random.randrange(len(ts))
        else:
            p = self._path(t, row)
            row = next((i for i, x in enumerate(ts) if x["path"] == p), 0)
        self.play_tracks(ts, row, shuffle)

    def play_tracks(self, tracks, start=0, shuffle=None):
        if not tracks:
            return
        if shuffle is not None and shuffle != self.shuffle:
            self.shuffle = shuffle
            self.mode_changed.emit(self.shuffle, self.repeat)
        q = list(tracks)
        if self.shuffle:
            first = q.pop(start)
            random.shuffle(q)
            q.insert(0, first)
            start = 0
        self.queue, self.idx = q, start
        self._start()

    def _start(self):
        t = self.queue[self.idx]
        self.state["plays"][t["path"]] = self.state["plays"].get(t["path"], 0) + 1
        self.save_state()
        self.play_requested.emit(t)
        self.refresh_queue()

    def instant_mix(self):
        self.play_tracks(self.tracks[:], random.randrange(len(self.tracks)) if self.tracks else 0, True)

    def play_liked(self):
        ts = [self.by_path[p] for p in self.state["likes"] if p in self.by_path]
        self.play_tracks(ts, 0, None)

    def next(self, auto=False):
        if not self.queue:
            return
        if auto and self.repeat == "one":
            pass
        elif self.idx + 1 < len(self.queue):
            self.idx += 1
        elif self.repeat == "all" or not auto:
            self.idx = 0
        else:
            return
        self._start()

    def prev(self):
        if self.queue:
            self.idx = max(0, self.idx - 1)
            self._start()

    def toggle_shuffle(self):
        self.shuffle = not self.shuffle
        if self.shuffle and self.queue:
            rest = self.queue[self.idx + 1:]
            random.shuffle(rest)
            self.queue[self.idx + 1:] = rest
            self.refresh_queue()
        self.mode_changed.emit(self.shuffle, self.repeat)

    def cycle_repeat(self):
        self.repeat = {"off": "all", "all": "one", "one": "off"}[self.repeat]
        self.mode_changed.emit(self.shuffle, self.repeat)

    def enqueue(self, tracks, play_next=False):
        if not self.queue:
            self.play_tracks(tracks, 0, None)
            return
        at = self.idx + 1 if play_next else len(self.queue)
        self.queue[at:at] = tracks
        self.refresh_queue()

    def _jump(self, r):
        if 0 <= r < len(self.queue):
            self.idx = r
            self._start()

    def refresh_queue(self):
        t = self.qtbl
        t.setRowCount(len(self.queue))
        for i, tr in enumerate(self.queue):
            cur = QTableWidgetItem("▶" if i == self.idx else "")
            cur.setTextAlignment(Qt.AlignCenter)
            t.setItem(i, 0, cur)
            t.setItem(i, 1, QTableWidgetItem(tr["title"]))
            t.setItem(i, 2, QTableWidgetItem(tr["artist"]))
            t.setItem(i, 3, QTableWidgetItem(fmt_time(tr["dur"])))
        t.setColumnWidth(0, 36)
        if 0 <= self.idx < len(self.queue):
            t.selectRow(self.idx)

    # ----- misc -----
    def menu(self, t, pos):
        r = t.rowAt(pos.y())
        p = self._path(t, r) if r >= 0 else None
        tr = self.by_path.get(p)
        if not tr:
            return
        m = QMenu(self)
        a_play = m.addAction("Play")
        a_next = m.addAction("Play next")
        a_q = m.addAction("Add to queue")
        m.addSeparator()
        a_like = m.addAction("Unlike" if p in self.state["likes"] else "Like")
        a_show = m.addAction("Show in folder")
        act = m.exec(t.viewport().mapToGlobal(pos))
        if act == a_play:
            self.play_table(t, r, None)
        elif act == a_next:
            self.enqueue([tr], True)
        elif act == a_q:
            self.enqueue([tr])
        elif act == a_like:
            self.toggle_like(p)
        elif act == a_show and os.name == "nt":
            subprocess.Popen(["explorer", "/select,", os.path.normpath(p)])

    def open_folder(self):
        if self.folder().exists():
            os.startfile(self.folder())
