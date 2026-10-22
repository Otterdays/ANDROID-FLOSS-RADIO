"""FLOSS Radio - find and play radio stations near a US zip code (or anywhere on Earth).

UI: PySide6 (Qt 6) with built-in stream playback. Backend: radio_core.py.
Run: python floss_radio.py   (pip install -r requirements.txt)
"""
import collections
import csv
import random
import re
import sys
import time
from pathlib import Path
import threading
import urllib.parse
import webbrowser

import numpy as np

from PySide6.QtCore import (Qt, QAbstractTableModel, QModelIndex, QObject, QPointF, QRectF, QSortFilterProxyModel,
                            QTime, QTimer, QUrl, Signal)
from PySide6.QtGui import (QColor, QFont, QIcon, QKeySequence, QLinearGradient, QPainter, QPen, QPixmap,
                           QPolygonF, QShortcut)
from PySide6.QtMultimedia import (QAudioBufferOutput, QAudioFormat, QAudioOutput, QMediaMetaData,
                                  QMediaPlayer)
from PySide6.QtWidgets import (QApplication, QCheckBox, QComboBox, QDialog, QDialogButtonBox, QFileDialog,
                               QFormLayout, QFrame, QHBoxLayout, QHeaderView, QLabel, QLineEdit, QListWidget,
                               QListWidgetItem, QMainWindow, QMenu, QMessageBox, QPushButton, QSlider,
                               QSystemTrayIcon, QTableView, QTableWidget, QTableWidgetItem, QTabWidget, QTimeEdit,
                               QToolTip, QVBoxLayout, QWidget, QAbstractItemView)

import radio_core as core

sys.path.insert(0, str(Path(__file__).resolve().parent / "ytmp3"))
from gui import YtPanel  # YouTube -> audio tab
from library import LibraryPanel

DEFAULT_ZIP = "08081"
DEFAULT_RADIUS = 100
NATION = core.NATIONWIDE
RADII = [10, 25, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 1500, 2500, NATION]
GENRES = ["jazz", "classical", "rock", "hip hop", "country", "news", "talk", "blues", "reggae", "electronic",
          "ambient", "lofi", "metal", "oldies", "80s", "latin", "soul", "christian", "college radio", "public radio"]
CHIPS = ["jazz", "classical", "lofi", "ambient", "hip hop", "metal", "80s", "reggae", "blues", "news", "electronic"]
COUNTRIES = [("Anywhere", ""), ("United States", "US"), ("Canada", "CA"), ("United Kingdom", "GB"),
             ("Ireland", "IE"), ("Mexico", "MX"), ("Brazil", "BR"), ("Argentina", "AR"), ("France", "FR"),
             ("Germany", "DE"), ("Netherlands", "NL"), ("Spain", "ES"), ("Italy", "IT"), ("Greece", "GR"),
             ("Japan", "JP"), ("South Korea", "KR"), ("India", "IN"), ("Australia", "AU"),
             ("New Zealand", "NZ"), ("Jamaica", "JM"), ("Nigeria", "NG"), ("South Africa", "ZA")]
ARROWS = {"N": "↑", "NE": "↗", "E": "→", "SE": "↘", "S": "↓", "SW": "↙", "W": "←", "NW": "↖"}
LAYER_COLORS = {"FM": "#8b6dff", "AM": "#f59e0b", "FL": "#22d3ee", "FX": "#5b6478", "stream": "#4ade80"}
SLEEP_MINUTES = [15, 30, 45, 60, 90, 120]
HISTORY_MAX = 400


def size_text(n):
    return f"{n / 1e6:.1f} MB" if n >= 1e6 else f"{n // 1024} KB"


def radius_text(m):
    return "Nationwide" if m >= NATION else f"{m:,} mi"


ACCENT = "#7c5cff"
QSS = f"""
* {{ font-family: "Segoe UI Variable Text", "Segoe UI", sans-serif; font-size: 10pt; color: #e6e6ef; }}
QMainWindow, QWidget#root {{ background: #121218; }}
QFrame#header {{ background: #181822; border-bottom: 1px solid #262636; }}
QLabel#brand {{ font-size: 17pt; font-weight: 700; color: #ffffff; }}
QLabel#brandSub {{ color: #8a8aa3; font-size: 9pt; }}
QLabel#muted {{ color: #8a8aa3; }}
QLineEdit, QComboBox, QTimeEdit {{
    background: #1f1f2c; border: 1px solid #2c2c40; border-radius: 8px; padding: 7px 10px;
    selection-background-color: {ACCENT};
}}
QLineEdit:focus, QComboBox:focus, QTimeEdit:focus {{ border: 1px solid {ACCENT}; }}
QComboBox::drop-down {{ border: none; width: 22px; }}
QComboBox QAbstractItemView {{ background: #1f1f2c; border: 1px solid #2c2c40; selection-background-color: {ACCENT}; }}
QPushButton {{
    background: #24243a; border: 1px solid #30304a; border-radius: 8px; padding: 7px 14px;
}}
QPushButton:hover {{ background: #2d2d48; }}
QPushButton:disabled {{ color: #5c5c75; }}
QPushButton#primary {{ background: {ACCENT}; border: none; font-weight: 600; color: white; }}
QPushButton#primary:hover {{ background: #8f74ff; }}
QPushButton#primary:disabled {{ background: #3d3566; }}
QPushButton#round {{
    background: {ACCENT}; border: none; border-radius: 22px; min-width: 44px; max-width: 44px;
    min-height: 44px; max-height: 44px; font-size: 15pt; color: white;
}}
QPushButton#round:hover {{ background: #8f74ff; }}
QPushButton#ghost {{ background: transparent; border: none; color: #b8b8d0; padding: 6px 10px; }}
QPushButton#ghost:hover {{ color: white; background: #22222f; }}
QPushButton#ghost:checked {{ color: {ACCENT}; }}
QPushButton#rec {{ background: transparent; border: none; color: #b8b8d0; padding: 6px 10px; }}
QPushButton#rec:hover {{ color: white; background: #22222f; }}
QPushButton#rec:checked {{ color: #ff5d6c; font-weight: 600; }}
QPushButton#chip {{ background: #1b1b27; border: 1px solid #2c2c40; border-radius: 13px; padding: 4px 12px;
    color: #b8b8d0; }}
QPushButton#chip:hover {{ border: 1px solid {ACCENT}; color: white; }}
QPushButton#layer {{ background: transparent; border: 1px solid #2c2c40; border-radius: 13px; padding: 4px 12px;
    color: #6a6a85; }}
QPushButton#layer:checked {{ background: #1f1f2c; color: white; }}
QCheckBox {{ spacing: 8px; }}
QTabWidget::pane {{ border: none; }}
QTabBar::tab {{
    background: transparent; color: #8a8aa3; padding: 9px 16px; margin-right: 4px;
    border-bottom: 2px solid transparent; font-weight: 600;
}}
QTabBar::tab:selected {{ color: white; border-bottom: 2px solid {ACCENT}; }}
QTabBar::tab:hover {{ color: #d0d0e6; }}
QTableView {{
    background: #16161f; alternate-background-color: #1a1a25; border: 1px solid #23233a;
    border-radius: 10px; gridline-color: transparent; selection-background-color: #3a2f80;
    selection-color: white;
}}
QTableView::item {{ padding: 4px 8px; border: none; }}
QHeaderView::section {{
    background: #16161f; color: #8a8aa3; border: none; border-bottom: 1px solid #262636;
    padding: 8px; font-weight: 600; text-transform: uppercase;
}}
QScrollBar:vertical {{ background: transparent; width: 10px; margin: 2px; }}
QScrollBar::handle:vertical {{ background: #33334a; border-radius: 4px; min-height: 30px; }}
QScrollBar::handle:vertical:hover {{ background: #45456a; }}
QScrollBar::add-line, QScrollBar::sub-line {{ height: 0; }}
QScrollBar:horizontal {{ height: 0; }}
QFrame#player {{ background: #181822; border-top: 1px solid #262636; }}
QLabel#nowTitle {{ font-size: 12pt; font-weight: 600; color: white; }}
QLabel#nowSub {{ color: #8a8aa3; }}
QSlider::groove:horizontal {{ height: 4px; background: #2c2c40; border-radius: 2px; }}
QSlider::sub-page:horizontal {{ background: {ACCENT}; border-radius: 2px; }}
QSlider::handle:horizontal {{ background: white; width: 14px; height: 14px; margin: -5px 0; border-radius: 7px; }}
QStatusBar {{ background: #121218; color: #8a8aa3; }}
QMenu {{ background: #1f1f2c; border: 1px solid #2c2c40; padding: 4px; }}
QMenu::item {{ padding: 6px 18px; border-radius: 4px; }}
QMenu::item:selected {{ background: {ACCENT}; }}
QMenu::item:checked {{ color: {ACCENT}; }}
QListWidget {{ background: #16161f; border: 1px solid #23233a; border-radius: 8px; }}
QListWidget::item {{ padding: 8px; }}
QListWidget::item:selected {{ background: #3a2f80; }}
QDialog {{ background: #121218; }}
QToolTip {{ background: #1f1f2c; color: #e6e6ef; border: 1px solid #3a3a55; padding: 6px; }}
QPushButton#nav {{ background: transparent; border: none; border-bottom: 2px solid transparent; border-radius: 0;
    color: #8a8aa3; font-weight: 600; padding: 8px 14px; }}
QPushButton#nav:hover {{ color: #d0d0e6; background: transparent; }}
QPushButton#nav:checked {{ color: white; border-bottom: 2px solid {ACCENT}; }}
QPushButton#transport {{ background: transparent; border: none; font-size: 14pt; padding: 4px 8px; color: #b8b8d0; }}
QPushButton#transport:hover {{ color: white; }}
QPushButton#transport:checked {{ color: {ACCENT}; }}
QLabel#section {{ font-size: 13pt; font-weight: 700; color: white; padding-top: 6px; }}
QLabel#bigTitle {{ font-size: 20pt; font-weight: 700; color: white; }}
QListWidget#cards {{ background: transparent; border: none; }}
QListWidget#cards::item {{ padding: 6px; border-radius: 10px; color: #e6e6ef; }}
QListWidget#cards::item:hover {{ background: #1f1f2c; }}
QListWidget#cards::item:selected {{ background: #2a2250; }}
QSlider#seek::groove:horizontal {{ height: 3px; background: #2c2c40; border-radius: 0; }}
QSlider#seek::sub-page:horizontal {{ background: {ACCENT}; border-radius: 0; }}
QSlider#seek::handle:horizontal {{ width: 0; margin: 0; }}
QSlider#seek:hover::groove:horizontal {{ height: 6px; }}
QSlider#seek:hover::handle:horizontal {{ width: 12px; margin: -4px 0; background: white; border-radius: 6px; }}
"""


def app_icon():
    pm = QPixmap(64, 64)
    pm.fill(Qt.transparent)
    p = QPainter(pm)
    p.setRenderHint(QPainter.Antialiasing)
    p.setBrush(QColor(ACCENT))
    p.setPen(Qt.NoPen)
    p.drawRoundedRect(4, 4, 56, 56, 14, 14)
    p.setPen(QColor("white"))
    p.setFont(QFont("Segoe UI", 26, QFont.Bold))
    p.drawText(pm.rect(), Qt.AlignCenter, "FM")
    p.end()
    return QIcon(pm)


def fav_key(r):
    """Streams are keyed by URL, broadcast stations by call sign."""
    return r.get("url") or f"fcc:{r.get('call')}"


def broadcast_fav(r):
    return {"kind": "broadcast", "name": f"{r['call']}  {r['freq']}", "call": r["call"], "freq": r["freq"],
            "type": r["type"], "city": r["city"], "miles": r["miles"], "owner": r["owner"],
            "via": "Broadcast", "codec": "", "bitrate": 0, "tags": str(r["city"]).title(),
            **{k: r[k] for k in ("lat", "lon", "deg", "dir", "power") if k in r}}


def slim_stream(r):
    return {k: r.get(k) for k in ("name", "url", "codec", "bitrate", "via", "homepage", "uuid", "tags") if r.get(k)}


class Visualizer(QWidget):
    """Low-key spectrum bars fed from the player's decoded audio."""
    BARS = 28

    def __init__(self):
        super().__init__()
        self.setMinimumSize(140, 36)
        self.setMaximumHeight(44)
        self.level = np.zeros(self.BARS)
        self.target = np.zeros(self.BARS)
        self.peak = 1e-3
        self.active = False
        t = QTimer(self, interval=33, timeout=self.tick)
        t.start()

    def feed(self, buf):
        fmt = buf.format()
        dtype = {QAudioFormat.Int16: np.int16, QAudioFormat.Int32: np.int32,
                 QAudioFormat.Float: np.float32, QAudioFormat.UInt8: np.uint8}.get(fmt.sampleFormat())
        if dtype is None or buf.byteCount() == 0:
            return
        x = np.frombuffer(bytes(buf.constData()), dtype=dtype).astype(np.float32)
        ch = max(fmt.channelCount(), 1)
        x = x[: len(x) // ch * ch].reshape(-1, ch).mean(axis=1)
        if len(x) < 256:
            return
        x = x[-2048:] * np.hanning(min(len(x), 2048))
        mag = np.abs(np.fft.rfft(x))[1:]
        # log-spaced bands, roughly 40 Hz .. 12 kHz
        rate = fmt.sampleRate() or 44100
        freqs = np.fft.rfftfreq(len(x), 1 / rate)[1:]
        edges = np.geomspace(40, min(12000, rate / 2), self.BARS + 1)
        bands = np.array([mag[(freqs >= a) & (freqs < b)].mean() if np.any((freqs >= a) & (freqs < b)) else 0
                          for a, b in zip(edges[:-1], edges[1:])])
        bands = np.log1p(bands)
        self.peak = max(self.peak * 0.995, bands.max(), 1e-3)  # slow auto-gain
        self.target = bands / self.peak
        self.active = True

    def stop(self):
        self.active = False
        self.target[:] = 0

    def tick(self):
        rise = self.target > self.level
        self.level = np.where(rise, self.level + (self.target - self.level) * 0.5, self.level * 0.88)
        if self.level.max() > 0.002 or self.active:
            self.update()

    def paintEvent(self, _):
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        w, h = self.width(), self.height()
        gap = 3
        bw = (w - gap * (self.BARS - 1)) / self.BARS
        grad = QLinearGradient(0, h, 0, 0)
        grad.setColorAt(0, QColor(124, 92, 255, 150))
        grad.setColorAt(1, QColor(190, 170, 255, 70))
        p.setPen(Qt.NoPen)
        for i, v in enumerate(self.level):
            bh = max(2.0, min(v, 1.0) * (h - 2))
            p.setBrush(grad if v > 0.01 else QColor(60, 60, 85))
            p.drawRoundedRect(QRectF(i * (bw + gap), h - bh, bw, bh), 1.5, 1.5)
        p.end()


# ---------- radar map ----------
class RadarMap(QWidget):
    """Every station plotted by true distance + bearing from you (azimuthal equidistant).

    Wheel zooms around the cursor, drag pans, hover shows the station, double-click plays.
    """
    activated = Signal(str, object)  # layer, row

    def __init__(self, fav_keys):
        super().__init__()
        self.setMouseTracking(True)
        self.setMinimumHeight(280)
        self.fav_keys = fav_keys
        self.layers = {k: k != "FX" for k in LAYER_COLORS}
        self.items, self.radius, self.place = [], 100, ""
        self.zoom, self.pan = 1.0, QPointF()
        self.hover, self.now_url, self._drag, self._moved, self._cache = None, None, None, False, None
        self.xy, self.deg, self.mi, self.kind = np.zeros((0, 2)), np.zeros(0), np.zeros(0), np.array([], str)

    def set_data(self, fcc, streams, radius, place="", reset=True):
        self.items = ([(r["type"], r) for r in fcc if "deg" in r]
                      + [("stream", r) for r in streams if "deg" in r])
        self.deg = np.radians([r["deg"] for _, r in self.items]) if self.items else np.zeros(0)
        self.mi = np.array([r["miles"] for _, r in self.items], dtype=float)
        self.kind = np.array([k for k, _ in self.items])
        if radius >= NATION:  # frame the bulk of the country, not Guam
            radius = float(np.percentile(self.mi, 97)) if len(self.mi) else 1000
        self.radius, self.place = max(radius, 5), place or self.place
        if reset:
            self.zoom, self.pan = 1.0, QPointF()
        self.hover, self._cache = None, None
        self.update()

    def set_layer(self, key, on):
        self.layers[key] = on
        self._cache, self.hover = None, None
        self.update()

    def counts(self):
        return collections.Counter(self.kind.tolist()) if len(self.items) else collections.Counter()

    # geometry
    def center(self):
        return QPointF(self.width() / 2, self.height() / 2) + self.pan

    def scale(self):
        return (min(self.width(), self.height()) / 2 - 28) / self.radius * self.zoom

    def project(self):
        key = (self.width(), self.height(), self.zoom, self.pan.x(), self.pan.y(), tuple(self.layers.values()))
        if self._cache and self._cache[0] == key:
            return self._cache[1]
        c, s = self.center(), self.scale()
        self.xy = np.column_stack((c.x() + np.sin(self.deg) * self.mi * s, c.y() - np.cos(self.deg) * self.mi * s)) \
            if len(self.items) else np.zeros((0, 2))
        vis = np.array([self.layers[k] for k in self.kind], dtype=bool) if len(self.items) else np.zeros(0, bool)
        inview = vis & (self.xy[:, 0] > -10) & (self.xy[:, 0] < self.width() + 10) \
            & (self.xy[:, 1] > -10) & (self.xy[:, 1] < self.height() + 10) if len(self.items) else vis
        groups = {k: QPolygonF([QPointF(*self.xy[i]) for i in np.nonzero(inview & (self.kind == k))[0]])
                  for k in LAYER_COLORS if self.layers[k]}
        self._cache = (key, (groups, inview))
        return self._cache[1]

    @staticmethod
    def nice_step(span):
        for s in (1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500):
            if span / s <= 6:
                return s
        return 5000

    def paintEvent(self, _):
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        w, h = self.width(), self.height()
        p.fillRect(self.rect(), QColor("#13131b"))
        c, s = self.center(), self.scale()
        # range rings
        view_miles = (max(w, h) / 2 + abs(self.pan.x()) + abs(self.pan.y())) / s
        step = self.nice_step(view_miles)
        p.setFont(QFont("Segoe UI", 8))
        for i in range(1, int(view_miles / step) + 2):
            r = i * step * s
            p.setPen(QPen(QColor("#22223a"), 1))
            p.setBrush(Qt.NoBrush)
            p.drawEllipse(c, r, r)
            p.setPen(QColor("#4a4a66"))
            p.drawText(QPointF(c.x() + r * 0.707 + 4, c.y() - r * 0.707 - 4), f"{i * step:,} mi")
        p.setPen(QPen(QColor("#1c1c2e"), 1))
        p.drawLine(QPointF(c.x(), 0), QPointF(c.x(), h))
        p.drawLine(QPointF(0, c.y()), QPointF(w, c.y()))
        # search radius
        pen = QPen(QColor(ACCENT), 1.2, Qt.DashLine)
        p.setPen(pen)
        p.drawEllipse(c, self.radius * s, self.radius * s)
        # stations
        groups, inview = self.project()
        dot = 3.2 if inview.sum() > 4000 else 5 if inview.sum() > 600 else 7
        for k in ("FX", "FL", "AM", "FM", "stream"):
            if k in groups:
                col = QColor(LAYER_COLORS[k])
                col.setAlpha(200)
                pen = QPen(col, dot)
                pen.setCapStyle(Qt.RoundCap)
                p.setPen(pen)
                p.drawPoints(groups[k])
        favs = self.fav_keys()
        idx_vis = np.nonzero(inview)[0]
        label_all = len(idx_vis) <= 140
        p.setFont(QFont("Segoe UI", 8))
        for i in idx_vis:
            kind, r = self.items[i]
            x, y = self.xy[i]
            is_fav = fav_key(r) in favs or (kind != "stream" and f"fcc:{r.get('call')}" in favs)
            if is_fav:
                p.setPen(QPen(QColor("#f5c542"), 1.6))
                p.setBrush(Qt.NoBrush)
                p.drawEllipse(QPointF(x, y), dot + 2, dot + 2)
            if self.now_url and r.get("url") == self.now_url:
                p.setPen(QPen(QColor("white"), 2))
                p.drawEllipse(QPointF(x, y), dot + 6, dot + 6)
            if label_all or is_fav:
                p.setPen(QColor("#9a9ab5"))
                p.drawText(QPointF(x + dot + 3, y + 4), self.label(kind, r, short=True))
        # you
        p.setPen(Qt.NoPen)
        p.setBrush(QColor(255, 255, 255, 40))
        p.drawEllipse(c, 12, 12)
        p.setBrush(QColor("white"))
        p.drawEllipse(c, 4.5, 4.5)
        p.setPen(QColor("white"))
        p.setFont(QFont("Segoe UI", 9, QFont.DemiBold))
        p.drawText(QPointF(c.x() + 10, c.y() + 18), self.place or "You")
        # compass
        p.setPen(QColor("#6a6a85"))
        for txt, x, y in (("N", w / 2 - 4, 16), ("S", w / 2 - 4, h - 8), ("W", 8, h / 2 + 4), ("E", w - 16, h / 2 + 4)):
            p.drawText(QPointF(x, y), txt)
        # hover
        if self.hover is not None and self.hover < len(self.items):
            x, y = self.xy[self.hover]
            p.setPen(QPen(QColor("white"), 2))
            p.setBrush(QColor(LAYER_COLORS[self.items[self.hover][0]]))
            p.drawEllipse(QPointF(x, y), dot + 3, dot + 3)
        p.end()

    @staticmethod
    def label(kind, r, short=False):
        if kind == "stream":
            n = r["name"]
            return n[:28] + "…" if short and len(n) > 29 else n
        return f"{r['call']} {r['freq'].split()[0]}" if short else f"{r['call']}  {r['freq']}"

    def tooltip(self, i):
        kind, r = self.items[i]
        if kind == "stream":
            bits = " · ".join(x for x in (r.get("codec"), f"{r['bitrate']} kbps" if r.get("bitrate") else "",
                                          r.get("tags", "")[:40]) if x)
            return f"<b>{r['name']}</b><br>{r['miles']:.0f} mi {r.get('dir', '')} · stream<br>{bits}"
        band = {"FM": "FM", "AM": "AM", "FL": "Low-power FM", "FX": "Translator"}.get(kind, kind)
        city = str(r["city"]).title()
        pw = f" · {r['power']:g} kW" if r.get("power") else ""
        live = "<br><span style='color:#4ade80'>● streamable</span>" if r.get("online") else ""
        return (f"<b>{r['call']}  {r['freq']}</b><br>{band}{pw} · {city}<br>"
                f"{r['miles']:.0f} mi {r.get('dir', '')} · {str(r['owner']).title()}{live}")

    # interaction
    def nearest(self, pos):
        _, inview = self.project()
        if not inview.any():
            return None
        d = np.hypot(self.xy[:, 0] - pos.x(), self.xy[:, 1] - pos.y())
        d[~inview] = np.inf
        i = int(np.argmin(d))
        return i if d[i] < 10 else None

    def wheelEvent(self, e):
        f = 1.25 if e.angleDelta().y() > 0 else 0.8
        nz = min(max(self.zoom * f, 0.2), 400)
        f = nz / self.zoom
        p = e.position() - QPointF(self.width() / 2, self.height() / 2)
        self.pan = p - (p - self.pan) * f
        self.zoom = nz
        self._cache = None
        self.update()

    def mousePressEvent(self, e):
        if e.button() == Qt.LeftButton:
            self._drag, self._moved = e.position(), False

    def mouseMoveEvent(self, e):
        if self._drag is not None:
            d = e.position() - self._drag
            if self._moved or abs(d.x()) + abs(d.y()) > 3:
                self._moved = True
                self.pan += d
                self._drag = e.position()
                self._cache = None
                self.update()
            return
        i = self.nearest(e.position())
        if i != self.hover:
            self.hover = i
            self.setCursor(Qt.PointingHandCursor if i is not None else Qt.ArrowCursor)
            self.update()
            if i is None:
                QToolTip.hideText()
        if i is not None:
            QToolTip.showText(e.globalPosition().toPoint(), self.tooltip(i), self)

    def mouseReleaseEvent(self, e):
        self._drag = None

    def mouseDoubleClickEvent(self, e):
        i = self.nearest(e.position())
        if i is not None:
            self.activated.emit(*self.items[i])
        else:  # double-click empty space: recenter
            self.zoom, self.pan, self._cache = 1.0, QPointF(), None
            self.update()

    def resizeEvent(self, e):
        self._cache = None
        super().resizeEvent(e)


# ---------- models ----------
class RowModel(QAbstractTableModel):
    def __init__(self, cols, fav_urls=lambda: set()):
        super().__init__()
        self.cols, self.rows, self.fav_urls = cols, [], fav_urls

    def set_rows(self, rows):
        self.beginResetModel()
        self.rows = list(rows)
        self.endResetModel()

    def rowCount(self, parent=QModelIndex()):
        return 0 if parent.isValid() else len(self.rows)

    def columnCount(self, parent=QModelIndex()):
        return len(self.cols)

    def headerData(self, section, orient, role=Qt.DisplayRole):
        if orient == Qt.Horizontal and role == Qt.DisplayRole:
            return self.cols[section][1]
        return None

    def data(self, idx, role=Qt.DisplayRole):
        r, key = self.rows[idx.row()], self.cols[idx.column()][0]
        v = r.get(key, "")
        if role == Qt.DisplayRole:
            if key == "fav":
                return "★" if fav_key(r) in self.fav_urls() else "☆"
            if key == "miles":
                return f"{v or 0:,.1f} mi"
            if key == "bitrate":
                return f"{v} kbps" if v else ""
            if key == "type":
                return {"FM": "FM", "AM": "AM", "FL": "LPFM", "FX": "Translator"}.get(v, v)
            if key == "city":
                city, _, st = str(v).rpartition(", ")
                return f"{city.title()}, {st}"
            if key == "owner":
                return str(v).title()
            if key == "dir":
                return f"{ARROWS.get(v, '')} {v}" if v else ""
            if key == "power":
                return f"{v:g} kW" if v else ""
            if key == "votes":
                return f"{v:,}" if v else ""
            return v
        if role == Qt.UserRole:  # sort key
            if key == "freq":
                n = float(str(v).split()[0] or 0)
                return n * (1000 if "MHz" in str(v) else 1)  # AM kHz before FM
            if key == "online":
                return len(str(v))
            if key == "dir":
                return r.get("deg", 999)
            if key in ("power", "votes", "bitrate", "miles"):
                return v or 0
            return v if isinstance(v, (int, float)) else str(v).lower()
        if role == Qt.ForegroundRole:
            if key == "fav":
                return QColor("#f5c542" if fav_key(r) in self.fav_urls() else "#4a4a63")
            if key == "online" and v:
                return QColor("#4ade80")
            if key == "type":
                return QColor(LAYER_COLORS.get(v, "#9a9ab5")).lighter(115)
            if key in ("miles", "codec", "bitrate", "via", "owner", "tags", "dir", "power", "votes"):
                return QColor("#9a9ab5")
        if role == Qt.FontRole and key in ("call", "name", "freq"):
            f = QFont()
            f.setWeight(QFont.DemiBold)
            return f
        if role == Qt.ToolTipRole:
            if key == "fav":
                return "Click to favorite / unfavorite"
            if key in ("name", "tags", "owner"):
                return str(v) or None
        if role == Qt.TextAlignmentRole and key in ("miles", "bitrate", "fav", "online", "power", "votes"):
            return int(Qt.AlignVCenter | (Qt.AlignHCenter if key in ("fav", "online") else Qt.AlignRight))
        return None


class FilterProxy(QSortFilterProxyModel):
    def __init__(self):
        super().__init__()
        self.words, self.types, self.tag = [], None, ""
        self.setSortRole(Qt.UserRole)

    def set_filter(self, text, types=None, tag=""):
        if hasattr(self, "beginFilterChange"):  # Qt 6.10+; invalidateFilter() is deprecated there
            self.beginFilterChange()
            self.words, self.types, self.tag = text.lower().split(), types, tag.lower()
            self.endFilterChange()
        else:
            self.words, self.types, self.tag = text.lower().split(), types, tag.lower()
            self.invalidateFilter()

    def filterAcceptsRow(self, src_row, parent):
        r = self.sourceModel().rows[src_row]
        if self.types is not None and "type" in r and r["type"] not in self.types:
            return False
        if self.tag and self.tag not in str(r.get("tags", "")).lower():
            return False
        hay = " ".join(str(v) for v in r.values()).lower()
        return all(w in hay for w in self.words)


class Table(QTableView):
    def __init__(self, cols, fav_urls, stretch, sort_key="miles"):
        super().__init__()
        self.model_ = RowModel(cols, fav_urls)
        self.proxy = FilterProxy()
        self.proxy.setSourceModel(self.model_)
        self.setModel(self.proxy)
        self.setSortingEnabled(True)
        self.setAlternatingRowColors(True)
        self.setShowGrid(False)
        self.setSelectionBehavior(QAbstractItemView.SelectRows)
        self.setSelectionMode(QAbstractItemView.SingleSelection)
        self.setEditTriggers(QAbstractItemView.NoEditTriggers)
        self.setContextMenuPolicy(Qt.CustomContextMenu)
        self.setWordWrap(False)
        self.verticalHeader().hide()
        self.verticalHeader().setDefaultSectionSize(36)
        h = self.horizontalHeader()
        h.setHighlightSections(False)
        h.setDefaultAlignment(Qt.AlignLeft | Qt.AlignVCenter)
        for i, (key, _, w) in enumerate(cols):
            self.setColumnWidth(i, w)
        h.setSectionResizeMode(stretch, QHeaderView.Stretch)
        keys = [c[0] for c in cols]
        if sort_key in keys:
            self.sortByColumn(keys.index(sort_key), Qt.AscendingOrder)
        else:  # keep the server's order (e.g. most voted first)
            h.setSortIndicator(-1, Qt.AscendingOrder)

    def row_at(self, idx):
        return self.model_.rows[self.proxy.mapToSource(idx).row()] if idx.isValid() else None

    def current(self):
        return self.row_at(self.currentIndex())

    def visible_rows(self):
        return [self.row_at(self.proxy.index(i, 0)) for i in range(self.proxy.rowCount())]


FCC_COLS = [("fav", "", 34), ("freq", "Freq", 95), ("call", "Call", 95), ("type", "Band", 85),
            ("online", "Stream", 65), ("city", "City", 180), ("miles", "Dist", 85), ("dir", "Dir", 60),
            ("power", "Power", 85), ("owner", "Owner", 260)]
RB_COLS = [("fav", "", 34), ("name", "Station", 330), ("miles", "Dist", 85), ("dir", "Dir", 60),
           ("via", "Match", 90), ("codec", "Codec", 70), ("bitrate", "Bitrate", 85), ("tags", "Tags", 240)]
EX_COLS = [("fav", "", 34), ("name", "Station", 340), ("via", "Country", 95), ("codec", "Codec", 70),
           ("bitrate", "Bitrate", 85), ("votes", "Votes", 80), ("tags", "Tags", 260)]


class Bus(QObject):
    """Thread -> UI signals."""
    searched = Signal(object)
    explored = Signal(object)
    status = Signal(str)
    db_done = Signal(str)


# ---------- main window ----------
class Main(QMainWindow):
    def __init__(self):
        super().__init__()
        self.cfg = core.load_config()
        self.place, self.call_streams, self.now = "", {}, None
        self.last_song, self.rec, self.sleep_at, self.fade, self.alarm_fired = "", None, None, None, ""
        self.searched_radius, self.map_dirty, self.quitting = DEFAULT_RADIUS, False, False
        self.bus = Bus()
        self.bus.searched.connect(self.on_searched)
        self.bus.explored.connect(self.on_explored)
        self.bus.status.connect(self.statusBar().showMessage)
        self.bus.db_done.connect(self.on_db_done)

        self.setWindowTitle("FLOSS Radio")
        self.setWindowIcon(app_icon())
        self.resize(1280, 800)
        root = QWidget(objectName="root")
        self.setCentralWidget(root)
        lay = QVBoxLayout(root)
        lay.setContentsMargins(0, 0, 0, 0)
        lay.setSpacing(0)
        lay.addWidget(self.build_header())

        body = QVBoxLayout()
        body.setContentsMargins(20, 14, 20, 10)
        body.setSpacing(10)
        bar = QHBoxLayout()
        self.filter = QLineEdit(placeholderText="🔍  Search stations, cities, owners, genres…")
        self.filter.setClearButtonEnabled(True)
        self.filter.textChanged.connect(self.apply_filter)
        self.band = QComboBox()
        self.band.addItems(list(core.BANDS))
        self.band.currentIndexChanged.connect(self.apply_filter)
        self.genre = QComboBox(toolTip="Filter streams by genre tag")
        self.genre.addItem("All genres")
        self.genre.currentIndexChanged.connect(self.apply_filter)
        bar.addWidget(self.filter, 1)
        bar.addWidget(self.band)
        bar.addWidget(self.genre)
        dice = QPushButton("🎲  Surprise me", objectName="ghost", clicked=self.surprise,
                           toolTip="Play a random station from this list (Ctrl+G)")
        self.db_btn = QPushButton("⟳  Update data", objectName="ghost", clicked=lambda: self.warm_cache(True),
                                  toolTip="Re-download the FCC station list and the US stream list")
        export = QPushButton("⇩  Export CSV", objectName="ghost", clicked=self.export)
        for b in (dice, self.db_btn, export):
            bar.addWidget(b)
        body.addLayout(bar)

        self.tabs = QTabWidget()
        favs = lambda: {fav_key(f) for f in self.cfg.get("favorites", [])}
        self.fcc = Table(FCC_COLS, favs, 9)
        self.rb = Table(RB_COLS, favs, 7)
        self.fav = Table(RB_COLS, favs, 7)
        self.ex = Table(EX_COLS, favs, 6, sort_key=None)
        self.fav.model_.set_rows(self.cfg.get("favorites", []))
        self.tables = (self.fcc, self.rb, self.ex, self.fav)
        self.map = RadarMap(favs)
        self.map.activated.connect(lambda k, r: self.play(r) if k == "stream" else self.listen_broadcast(r))
        self.tab_of = {self.fcc: self.fcc, self.rb: self.rb, self.ex: self.build_explore(), self.fav: self.fav}
        self.tab_names = {self.fcc: "Broadcast", self.rb: "Streams", self.ex: "Explore", self.fav: "Favorites"}
        self.tabs.addTab(self.fcc, "Broadcast")
        self.tabs.addTab(self.rb, "Streams")
        self.map_tab = self.build_map_tab()
        self.tabs.addTab(self.map_tab, "Map")
        self.tabs.addTab(self.tab_of[self.ex], "Explore")
        self.tabs.addTab(self.fav, "Favorites")
        self.hist = self.build_history()
        self.tabs.addTab(self.hist, "Recent")
        for t in self.tables:
            t.customContextMenuRequested.connect(lambda pos, t=t: self.menu(t, pos))
            t.clicked.connect(lambda i, t=t: t.model_.cols[i.column()][0] == "fav" and self.toggle_fav(t.row_at(i)))
            QShortcut(QKeySequence("Delete"), t, lambda t=t: t is self.fav and self.toggle_fav(t.current()))
            QShortcut(QKeySequence("Return"), t, lambda t=t: self.activate(t, t.current()))
            t.doubleClicked.connect(lambda i, t=t: self.activate(t, t.row_at(i)))
        self.yt = YtPanel()
        self.lib = LibraryPanel(lambda: self.yt.out.text())
        self.lib.play_requested.connect(self.play_local)
        self.lib.mode_changed.connect(self.on_mode)
        self.yt.downloaded.connect(self.lib.refresh)
        self.tabs.addTab(self.lib, "Library")
        self.tabs.addTab(self.yt, "YouTube → MP3")
        self.tabs.currentChanged.connect(self.on_tab)
        body.addWidget(self.tabs, 1)
        lay.addLayout(body, 1)
        lay.addWidget(self.build_player())
        self.build_tray()

        for keys, fn in (
                ("Ctrl+F", lambda: (self.filter.setFocus(), self.filter.selectAll())),
                ("Ctrl+P", self.toggle_play), ("Ctrl+D", lambda: self.toggle_fav(self.active().current())),
                ("Ctrl+G", self.surprise), ("Ctrl+R", self.toggle_record), ("Ctrl+M", self.toggle_mute),
                ("Ctrl+Up", lambda: self.vol.setValue(self.vol.value() + 5)),
                ("Ctrl+Down", lambda: self.vol.setValue(self.vol.value() - 5)),
                ("F5", self.search), ("Ctrl+E", lambda: self.tabs.setCurrentWidget(self.tab_of[self.ex])),
                (QKeySequence(Qt.Key_MediaTogglePlayPause), self.toggle_play),
                (QKeySequence(Qt.Key_MediaPlay), self.toggle_play),
                (QKeySequence(Qt.Key_MediaStop), lambda: self.player.stop()),
                (QKeySequence(Qt.Key_MediaNext), self.media_next),
                (QKeySequence(Qt.Key_MediaPrevious), self.local_prev)):
            QShortcut(QKeySequence(keys) if isinstance(keys, str) else keys, self, fn)

        self.clock = QTimer(self, interval=1000, timeout=self.tick)
        self.clock.start()
        self.update_tab_titles()
        self.tabs.setCurrentIndex(min(self.cfg.get("tab", 0), 1))
        self.statusBar().showMessage("Enter a zip code and press Search.")
        self.warm_cache()
        QTimer.singleShot(150, self.search)  # auto-search the saved/default zip

    def build_header(self):
        h = QFrame(objectName="header")
        lay = QHBoxLayout(h)
        lay.setContentsMargins(20, 14, 20, 14)
        brand = QVBoxLayout()
        brand.setSpacing(0)
        brand.addWidget(QLabel("FLOSS Radio", objectName="brand"))
        self.subtitle = QLabel("Local broadcast & open internet radio", objectName="brandSub")
        brand.addWidget(self.subtitle)
        lay.addLayout(brand)
        lay.addStretch(1)
        lay.addWidget(QLabel("Zip", objectName="muted"))
        self.zip = QLineEdit(self.cfg.get("zip", DEFAULT_ZIP))
        self.zip.setMaxLength(5)
        self.zip.setFixedWidth(90)
        self.zip.returnPressed.connect(self.search)
        lay.addWidget(self.zip)
        lay.addSpacing(8)
        lay.addWidget(QLabel("Radius", objectName="muted"))
        self.radius = QComboBox(editable=True, toolTip="Pick a range or type any number of miles")
        self.radius.setInsertPolicy(QComboBox.NoInsert)
        self.radius.setFixedWidth(130)
        for r in RADII:
            self.radius.addItem(radius_text(r), r)
        saved = self.cfg.get("radius", DEFAULT_RADIUS)
        if saved in RADII:
            self.radius.setCurrentIndex(RADII.index(saved))
        else:
            self.radius.setEditText(radius_text(saved))
        self.radius.lineEdit().returnPressed.connect(self.search)
        self.radius.activated.connect(lambda _: self.search())
        lay.addWidget(self.radius)
        lay.addSpacing(8)
        self.go = QPushButton("Search", objectName="primary", clicked=self.search)
        self.go.setFixedWidth(110)
        lay.addWidget(self.go)
        return h

    def build_map_tab(self):
        w = QWidget()
        v = QVBoxLayout(w)
        v.setContentsMargins(0, 8, 0, 0)
        r = QHBoxLayout()
        self.layer_btns = {}
        for k, name in (("FM", "FM"), ("AM", "AM"), ("FL", "Low-power FM"), ("FX", "Translators"),
                        ("stream", "Streams")):
            b = QPushButton(objectName="layer", checkable=True)
            b.setChecked(self.map.layers[k])
            b.setStyleSheet(f"QPushButton:checked {{ border: 1px solid {LAYER_COLORS[k]}; }}")
            b.toggled.connect(lambda on, k=k: self.map.set_layer(k, on))
            self.layer_btns[k] = (b, name)
            r.addWidget(b)
        r.addStretch(1)
        r.addWidget(QLabel("Scroll to zoom · drag to pan · double-click a dot to play, empty space to recenter",
                           objectName="muted"))
        v.addLayout(r)
        v.addWidget(self.map, 1)
        return w

    def build_explore(self):
        w = QWidget()
        v = QVBoxLayout(w)
        v.setContentsMargins(0, 8, 0, 0)
        v.setSpacing(8)
        r = QHBoxLayout()
        self.ex_text = QLineEdit(placeholderText="Station name (blank = anything)…")
        self.ex_text.returnPressed.connect(lambda: self.explore())
        self.ex_tag = QComboBox(editable=True, toolTip="Genre tag - pick one or type your own")
        self.ex_tag.addItems(["Any genre"] + GENRES)
        self.ex_tag.lineEdit().returnPressed.connect(lambda: self.explore())
        self.ex_country = QComboBox()
        for name, code in COUNTRIES:
            self.ex_country.addItem(name, code)
        self.ex_order = QComboBox()
        self.ex_order.addItems(list(core.EXPLORE_ORDER))
        self.ex_go = QPushButton("Explore", objectName="primary", clicked=lambda: self.explore())
        self.ex_go.setFixedWidth(110)
        r.addWidget(self.ex_text, 1)
        for x in (self.ex_tag, self.ex_country, self.ex_order, self.ex_go):
            r.addWidget(x)
        v.addLayout(r)
        chips = QHBoxLayout()
        chips.setSpacing(6)
        chips.addWidget(QLabel("Quick picks:", objectName="muted"))
        for g in CHIPS:
            chips.addWidget(QPushButton(g, objectName="chip", clicked=lambda _=False, g=g: self.explore(tag=g)))
        chips.addWidget(QPushButton("🔥 trending", objectName="chip",
                                    clicked=lambda: self.explore(tag="", order="Trending")))
        chips.addStretch(1)
        v.addLayout(chips)
        v.addWidget(self.ex, 1)
        return w

    def build_history(self):
        t = QTableWidget(0, 3)
        t.setHorizontalHeaderLabels(["When", "Station", "Song / event"])
        t.verticalHeader().hide()
        t.verticalHeader().setDefaultSectionSize(34)
        t.setShowGrid(False)
        t.setAlternatingRowColors(True)
        t.setEditTriggers(QAbstractItemView.NoEditTriggers)
        t.setSelectionBehavior(QAbstractItemView.SelectRows)
        t.setSelectionMode(QAbstractItemView.SingleSelection)
        t.setContextMenuPolicy(Qt.CustomContextMenu)
        t.setWordWrap(False)
        h = t.horizontalHeader()
        h.setDefaultAlignment(Qt.AlignLeft | Qt.AlignVCenter)
        h.setHighlightSections(False)
        t.setColumnWidth(0, 175)
        t.setColumnWidth(1, 330)
        h.setSectionResizeMode(2, QHeaderView.Stretch)
        t.customContextMenuRequested.connect(self.history_menu)
        t.cellDoubleClicked.connect(lambda r, _: self.replay_history(r))
        self.hist = t  # _history_row writes into self.hist
        for e in reversed(self.cfg.get("history", [])[-HISTORY_MAX:]):
            self._history_row(e, append=True)
        return t

    def build_player(self):
        f = QFrame(objectName="player")
        outer = QVBoxLayout(f)
        outer.setContentsMargins(0, 0, 0, 0)
        outer.setSpacing(0)
        self.seek = QSlider(Qt.Horizontal, objectName="seek")
        self.seek.setFixedHeight(14)
        self.seek.sliderMoved.connect(self.player_seek)
        self.seek.sliderReleased.connect(lambda: self.player.setPosition(self.seek.value()))
        outer.addWidget(self.seek)
        row = QWidget()
        outer.addWidget(row)
        lay = QHBoxLayout(row)
        lay.setContentsMargins(20, 8, 20, 12)
        lay.setSpacing(10)
        self.art = QLabel()
        self.art.setFixedSize(56, 56)
        lay.addWidget(self.art)
        self.prev_btn = QPushButton("⏮", objectName="transport", clicked=self.local_prev)
        self.next_btn = QPushButton("⏭", objectName="transport", clicked=lambda: self.lib.next())
        self.play_btn = QPushButton("▶", objectName="round", clicked=self.toggle_play)
        self.play_btn.setEnabled(False)
        lay.addWidget(self.prev_btn)
        lay.addWidget(self.play_btn)
        lay.addWidget(self.next_btn)
        info = QVBoxLayout()
        info.setSpacing(2)
        self.now_title = QLabel("Nothing playing", objectName="nowTitle")
        self.now_sub = QLabel("Double-click a station to listen", objectName="nowSub")
        self.now_sub.setTextInteractionFlags(Qt.TextSelectableByMouse)
        info.addWidget(self.now_title)
        info.addWidget(self.now_sub)
        lay.addLayout(info, 1)
        self.time_lbl = QLabel("", objectName="muted")
        lay.addWidget(self.time_lbl)
        self.viz = Visualizer()
        lay.addWidget(self.viz, 1)
        self.fav_btn = QPushButton("☆", objectName="ghost", clicked=lambda: self.toggle_fav(self.now),
                                   toolTip="Favorite (Ctrl+D)")
        self.rec_btn = QPushButton("⏺ Rec", objectName="rec", checkable=True, clicked=self.toggle_record,
                                   toolTip="Record this stream to your Library (Ctrl+R)")
        self.song_btn = QPushButton("⇩ Song", objectName="ghost", clicked=self.grab_song,
                                    toolTip="Download the song that's playing (via YouTube → MP3)")
        self.ext_btn = QPushButton("↗", objectName="ghost", toolTip="Open in your default player",
                                   clicked=lambda: self.now and core.open_url(self.now["url"]))
        for b in (self.fav_btn, self.rec_btn, self.song_btn, self.ext_btn):
            b.setEnabled(False)
            lay.addWidget(b)
        self.sleep_btn = QPushButton("⏾", objectName="ghost", toolTip="Sleep timer & wake-up alarm")
        self.sleep_btn.clicked.connect(self.sleep_menu)
        lay.addWidget(self.sleep_btn)
        self.shuf_btn = QPushButton("⤮", objectName="transport", checkable=True, toolTip="Shuffle",
                                    clicked=lambda: self.lib.toggle_shuffle())
        self.rep_btn = QPushButton("⟲", objectName="transport", checkable=True, toolTip="Repeat",
                                   clicked=lambda: self.lib.cycle_repeat())
        lay.addWidget(self.shuf_btn)
        lay.addWidget(self.rep_btn)
        self.mute_btn = QPushButton("🔊", objectName="ghost", clicked=self.toggle_mute, toolTip="Mute (Ctrl+M)")
        lay.addWidget(self.mute_btn)
        self.vol = QSlider(Qt.Horizontal, toolTip="Volume (Ctrl+Up / Ctrl+Down)")
        self.vol.setRange(0, 100)
        self.vol.setValue(self.cfg.get("volume", 70))
        self.vol.setFixedWidth(120)
        lay.addWidget(self.vol)

        self.audio = QAudioOutput()
        self.audio.setVolume(self.vol.value() / 100)
        self.vol.valueChanged.connect(self.on_volume)
        self.player = QMediaPlayer()
        self.player.setAudioOutput(self.audio)
        self.tap = QAudioBufferOutput(self)
        self.tap.audioBufferReceived.connect(self.viz.feed)
        self.player.setAudioBufferOutput(self.tap)
        self.player.playbackStateChanged.connect(self.on_state)
        self.player.mediaStatusChanged.connect(self.on_media_status)
        self.player.errorOccurred.connect(self.on_error)
        self.player.metaDataChanged.connect(self.on_meta)
        self.player.positionChanged.connect(self.on_position)
        self.player.durationChanged.connect(lambda d: self.seek.setRange(0, d))
        self.set_local_ui(False)
        return f

    def build_tray(self):
        self.tray = QSystemTrayIcon(app_icon(), self)
        m = QMenu(self)
        self.tray_now = m.addAction("Nothing playing")
        self.tray_now.setEnabled(False)
        m.addSeparator()
        m.addAction("▶ / ■  Play / stop", self.toggle_play)
        m.addAction("🎲  Surprise me", self.surprise)
        favm = m.addMenu("★  Favorites")
        favm.aboutToShow.connect(lambda: self.fill_fav_menu(favm))
        m.addSeparator()
        m.addAction("Show FLOSS Radio", self.show_window)
        a = m.addAction("Close to tray")
        a.setCheckable(True)
        a.setChecked(self.cfg.get("close_to_tray", False))
        a.toggled.connect(lambda on: (self.cfg.update(close_to_tray=on), core.save_config(self.cfg)))
        m.addAction("Quit", self.quit_app)
        self.tray.setContextMenu(m)
        self.tray.setToolTip("FLOSS Radio")
        self.tray.activated.connect(lambda why: why == QSystemTrayIcon.Trigger and (
            self.hide() if self.isVisible() and not self.isMinimized() else self.show_window()))
        self.tray.show()

    def fill_fav_menu(self, m):
        m.clear()
        for f in self.cfg.get("favorites", [])[:40]:
            m.addAction(f["name"], lambda f=f: self.open_fav(f))
        if m.isEmpty():
            m.addAction("No favorites yet").setEnabled(False)

    def show_window(self):
        self.showNormal()
        self.raise_()
        self.activateWindow()

    # ---------- search ----------
    def active(self):
        w = self.tabs.currentWidget()
        if w is self.tab_of[self.ex]:
            return self.ex
        return w if isinstance(w, Table) else self.rb

    def apply_filter(self):
        types = core.BANDS[self.band.currentText()]
        tag = "" if self.genre.currentIndex() <= 0 else self.genre.currentText().rsplit("  (", 1)[0]
        for t in self.tables:
            t.proxy.set_filter(self.filter.text(), types if t is self.fcc else None, "" if t is self.fcc else tag)
        self.update_tab_titles()
        self.map_dirty = True
        if self.tabs.currentWidget() is self.map_tab:
            self.refresh_map(reset=False)

    def refresh_map(self, reset=True):
        self.map_dirty = False
        self.map.now_url = self.now and self.now.get("url")
        self.map.set_data(self.fcc.visible_rows(), self.rb.visible_rows(), self.searched_radius,
                          self.place.split(",")[0], reset)
        n = self.map.counts()
        for k, (b, name) in self.layer_btns.items():
            b.setText(f"●  {name}  {n.get(k, 0):,}")

    def on_tab(self, i):
        if self.tabs.widget(i) is self.map_tab and self.map_dirty:
            self.refresh_map(reset=False)
        self.cfg["tab"] = i

    def update_tab_titles(self):
        for t in self.tables:
            self.tabs.setTabText(self.tabs.indexOf(self.tab_of[t]), f"{self.tab_names[t]}  {t.proxy.rowCount():,}")
        self.tabs.setTabText(self.tabs.indexOf(self.hist), f"Recent  {self.hist.rowCount()}")

    def radius_miles(self):
        t = self.radius.currentText().strip().lower().replace(",", "")
        if t.startswith("nation") or t in ("all", "us", "usa", "*"):
            return NATION
        m = re.search(r"\d+", t)
        return max(1, min(int(m.group()), NATION)) if m else DEFAULT_RADIUS

    def search(self):
        z = self.zip.text().strip()
        if not (z.isdigit() and len(z) == 5):
            QMessageBox.warning(self, "FLOSS Radio", "Enter a 5-digit US zip code.")
            return
        miles = self.radius_miles()
        self.radius.setEditText(radius_text(miles))
        self.cfg.update(zip=z, radius=miles)
        core.save_config(self.cfg)
        self.go.setEnabled(False)
        self.go.setText("Searching…")
        first = core.fcc_cache_age() is None
        self.statusBar().showMessage(f"Searching {radius_text(miles).lower()} around {z}…"
                                     + ("  (first run: downloading the FCC station list)" if first else ""))
        threading.Thread(target=self._search_worker, args=(z, float(miles)), daemon=True).start()

    def _search_worker(self, z, miles):
        res = {"fcc": [], "rb": [], "per_call": {}, "errs": [], "place": z, "miles": miles}
        try:
            lat, lon, place, state = core.zip_to_latlon(z)
            res["place"] = place
        except Exception as ex:
            res["errs"].append(f"Zip lookup failed: {ex}")
            self.bus.searched.emit(res)
            return
        with core.ThreadPoolExecutor(2) as ex:
            f_fcc, f_all = ex.submit(core.fcc_stations, lat, lon, miles), ex.submit(core.us_streams)
            try:
                res["fcc"] = f_fcc.result()
            except Exception as e:
                res["errs"].append(f"FCC: {e}")
            try:
                res["rb"], res["per_call"] = core.match_streams(f_all.result(), lat, lon, miles, res["fcc"], state)
            except Exception:
                try:
                    res["rb"] = core.stream_stations(lat, lon, miles)
                except Exception as e:
                    res["errs"].append(f"Streams: {e}")
        self.bus.searched.emit(res)

    def on_searched(self, res):
        self.go.setEnabled(True)
        self.go.setText("Search")
        self.place, self.call_streams = res["place"], res["per_call"]
        self.searched_radius = int(res["miles"])
        for s in res["fcc"]:
            n = len(self.call_streams.get(s["call"], []))
            s["online"] = "●" * min(n, 3) if n else ""
        self.fcc.model_.set_rows(res["fcc"])
        self.rb.model_.set_rows(res["rb"])
        self.fill_genres(res["rb"])
        self.apply_filter()
        self.refresh_map()
        linked = sum(1 for s in res["fcc"] if s.get("online"))
        self.subtitle.setText(f"{self.place} · {radius_text(self.searched_radius)}"
                              + ("" if self.searched_radius >= NATION else " radius"))
        far = max((s["miles"] for s in res["fcc"]), default=0)
        msg = (f"{len(res['fcc']):,} broadcast stations ({linked:,} streamable, farthest {far:,.0f} mi) · "
               f"{len(res['rb']):,} internet streams")
        if res["errs"]:
            msg += "   ⚠ " + "; ".join(res["errs"])
        self.statusBar().showMessage(msg)

    def fill_genres(self, rows):
        cur = self.genre.currentText().rsplit("  (", 1)[0]
        n = collections.Counter(t.strip().lower() for r in rows for t in str(r.get("tags", "")).split(",")
                                if len(t.strip()) > 1)
        self.genre.blockSignals(True)
        self.genre.clear()
        self.genre.addItem("All genres")
        for tag, c in n.most_common(30):
            self.genre.addItem(f"{tag}  ({c})")
        i = next((i for i in range(1, self.genre.count()) if self.genre.itemText(i).startswith(cur + "  (")), 0)
        self.genre.setCurrentIndex(i)
        self.genre.blockSignals(False)

    def explore(self, tag=None, order=None):
        if tag is not None:
            self.ex_tag.setCurrentText(tag or "Any genre")
        if order:
            self.ex_order.setCurrentText(order)
        self.tabs.setCurrentWidget(self.tab_of[self.ex])
        t = self.ex_tag.currentText().strip()
        args = (self.ex_text.text().strip(), "" if t.lower() in ("", "any genre") else t,
                self.ex_country.currentData(), core.EXPLORE_ORDER[self.ex_order.currentText()])
        self.ex_go.setEnabled(False)
        self.ex_go.setText("Searching…")

        def work():
            try:
                self.bus.explored.emit(core.explore(*args))
            except Exception as e:
                self.bus.explored.emit(e)
        threading.Thread(target=work, daemon=True).start()

    def on_explored(self, rows):
        self.ex_go.setEnabled(True)
        self.ex_go.setText("Explore")
        if isinstance(rows, Exception):
            return self.statusBar().showMessage(f"Explore failed: {rows}")
        self.ex.horizontalHeader().setSortIndicator(-1, Qt.AscendingOrder)
        self.ex.model_.set_rows(rows)
        self.update_tab_titles()
        self.statusBar().showMessage(f"{len(rows)} stations worldwide · double-click to play")

    def warm_cache(self, force=False):
        stale = [n for n, age in (("fcc", core.fcc_cache_age()), ("streams", core.cache_age()))
                 if force or age is None or age >= core.CACHE_MAX_AGE]
        if not stale:
            return
        self.db_btn.setEnabled(False)
        self.statusBar().showMessage("Downloading station data…")

        def work():
            msg = []
            for n in stale:
                try:
                    if n == "fcc":
                        msg.append(f"{len(core.us_broadcast(refresh=force)):,} broadcast stations")
                    else:
                        msg.append(f"{len(core.us_streams(refresh=force)):,} US streams")
                except Exception as ex:
                    msg.append(f"{n} update failed: {ex}")
            self.bus.db_done.emit("Station data updated: " + " · ".join(msg))
        threading.Thread(target=work, daemon=True).start()

    def on_db_done(self, msg):
        self.db_btn.setEnabled(True)
        self.statusBar().showMessage(msg)

    # ---------- playback ----------
    def activate(self, table, row):
        if not row:
            return
        if table is self.fcc:
            self.listen_broadcast(row)
        elif table is self.fav:
            self.open_fav(row)
        else:
            self.play(row)

    def play(self, row, label=None):
        if not row:
            return
        if self.rec and self.rec.running and row.get("url") != self.now.get("url"):
            self.toggle_record()
        self.now = dict(row, label=label or row["name"])
        self.last_song = ""
        self.set_local_ui(bool(row.get("local")))
        self.player.stop()
        self.player.setSource(QUrl(row["url"]))
        self.player.play()
        self.now_title.setText(self.now["label"])
        self.now_sub.setText("Connecting…")
        for b in (self.play_btn, self.fav_btn, self.ext_btn, self.rec_btn):
            b.setEnabled(True)
        self.song_btn.setEnabled(False)
        self.update_fav_btn()
        self.update_tray()
        if not row.get("local"):
            core.click(row.get("uuid"))
            self.log_history("▶ Tuned in")
            if self.map.isVisible():
                self.map.now_url = row["url"]
                self.map.update()

    def set_local_ui(self, local):
        """Library playback shows art/scrubber/transport; live radio shows fav, record, song grab."""
        for w in (self.art, self.prev_btn, self.next_btn, self.time_lbl, self.shuf_btn, self.rep_btn, self.seek):
            w.setVisible(local)
        for w in (self.fav_btn, self.ext_btn, self.rec_btn, self.song_btn):
            w.setVisible(not local)

    def play_local(self, t):
        label = t["title"]
        self.play({"name": label, "url": QUrl.fromLocalFile(t["path"]).toString(), "local": True}, label)
        self.now_sub.setText(" · ".join(x for x in (t["artist"], "" if t["single"] else t["album"]) if x))
        self.art.setPixmap(QPixmap.fromImage(t["img"]).scaled(56, 56, Qt.KeepAspectRatio, Qt.SmoothTransformation))
        self.update_tray()

    def on_mode(self, shuffle, repeat):
        self.shuf_btn.setChecked(shuffle)
        self.rep_btn.setChecked(repeat != "off")
        self.rep_btn.setText("⟳1" if repeat == "one" else "⟲")
        self.rep_btn.setToolTip(f"Repeat: {repeat}")

    def local_prev(self):
        if not (self.now and self.now.get("local")):
            return
        if self.player.position() > 3000:
            self.player.setPosition(0)
        else:
            self.lib.prev()

    def media_next(self):
        if self.now and self.now.get("local"):
            self.lib.next()
        else:
            self.surprise()

    def player_seek(self, ms):
        self.time_lbl.setText(self.fmt_ms(ms) + " / " + self.fmt_ms(self.player.duration()))

    def on_position(self, ms):
        if self.now and self.now.get("local"):
            if not self.seek.isSliderDown():
                self.seek.setValue(ms)
            self.time_lbl.setText(self.fmt_ms(ms) + " / " + self.fmt_ms(self.player.duration()))

    @staticmethod
    def fmt_ms(ms):
        s = max(0, int(ms // 1000))
        return f"{s // 60}:{s % 60:02d}"

    def toggle_play(self):
        if not self.now:
            return
        if self.now.get("local"):
            if self.player.playbackState() == QMediaPlayer.PlayingState:
                self.player.pause()
            else:
                self.player.play()
            return
        if self.player.playbackState() == QMediaPlayer.PlayingState:
            self.player.stop()  # live radio: stop rather than pause so resume is live
        else:
            self.player.setSource(QUrl(self.now["url"]))
            self.player.play()

    def on_state(self, st):
        local = bool(self.now and self.now.get("local"))
        self.play_btn.setText(("❚❚" if local else "■") if st == QMediaPlayer.PlayingState else "▶")
        if st != QMediaPlayer.PlayingState:
            self.viz.stop()
        if st == QMediaPlayer.StoppedState and self.now and not self.now.get("local"):
            self.now_sub.setText("Stopped")
        self.update_tray()

    def on_media_status(self, st):
        if not self.now:
            return
        if self.now.get("local"):
            if st == QMediaPlayer.EndOfMedia:
                self.lib.next(auto=True)
            return
        if st in (QMediaPlayer.LoadingMedia, QMediaPlayer.StalledMedia):
            self.now_sub.setText("Buffering…")
        elif st in (QMediaPlayer.BufferedMedia, QMediaPlayer.BufferingMedia, QMediaPlayer.LoadedMedia):
            if self.last_song:
                return self.now_sub.setText(f"♪ {self.last_song}")
            bits = [x for x in (self.now.get("codec"), f"{self.now['bitrate']} kbps" if self.now.get("bitrate") else "",
                                self.now.get("via") if self.now.get("via") not in ("nearby", "city", "") else "") if x]
            self.now_sub.setText("Live  ·  " + "  ·  ".join(bits) if bits else "Live")

    def on_meta(self):
        title = (self.player.metaData().stringValue(QMediaMetaData.Title) or "").strip(" -")
        if not title or not self.now or self.now.get("local") or title == self.last_song:
            return
        self.last_song = title
        self.now_sub.setText(f"♪ {title}")
        self.song_btn.setEnabled(True)
        self.log_history(title)
        self.update_tray()
        if self.isHidden() or self.isMinimized():
            self.tray.showMessage(self.now["label"], f"♪ {title}", app_icon(), 4000)

    def on_error(self, err, msg):
        if not self.now:
            return
        self.now_sub.setText(f"Can't play here ({msg or err.name}) — try ↗ to open externally")
        self.statusBar().showMessage(f"Playback error: {msg}")

    def on_volume(self, v):
        self.fade = None  # a manual change wins over any fade in progress
        self.audio.setVolume(v / 100)

    def toggle_mute(self):
        self.audio.setMuted(not self.audio.isMuted())
        self.mute_btn.setText("🔇" if self.audio.isMuted() else "🔊")

    def update_tray(self):
        if not hasattr(self, "tray"):
            return
        if not self.now:
            return
        playing = self.player.playbackState() == QMediaPlayer.PlayingState
        song = f"\n♪ {self.last_song}" if self.last_song else ""
        self.tray.setToolTip(f"FLOSS Radio — {'▶' if playing else '■'} {self.now['label']}{song}"[:127])
        self.tray_now.setText(f"{'▶' if playing else '■'}  {self.now['label'][:50]}")

    def surprise(self):
        t = self.active()
        rows = t.visible_rows() or self.rb.visible_rows()
        if t is self.fcc:
            rows = [r for r in rows if r.get("online")]
        else:
            rows = [r for r in rows if r.get("url") or r.get("kind") == "broadcast"]
        if not rows:
            return self.statusBar().showMessage("Nothing to pick from — search first.")
        pick = random.choice(rows)
        self.statusBar().showMessage(f"🎲 {pick.get('name') or pick.get('call')}")
        self.activate(self.fav if pick.get("kind") == "broadcast" else t if t is self.fcc else self.rb, pick)

    # ---------- recording, song grab ----------
    def toggle_record(self):
        if self.rec and self.rec.running:
            self.rec.stop()
            self.rec_btn.setChecked(False)
            return
        if not self.now or self.now.get("local"):
            self.rec_btn.setChecked(False)
            return
        folder = Path(self.yt.out.text()) / "Radio Recordings"
        self.rec = core.Recorder(self.now["url"], str(folder), self.now["label"], self.now.get("codec"))
        self.rec_btn.setChecked(True)
        self.statusBar().showMessage(f"⏺ Recording to {self.rec.path}")

    def rec_tick(self):
        r = self.rec
        if not r:
            return
        if r.running:
            s = int(time.time() - r.started)
            self.rec_btn.setText(f"⏹ {s // 60}:{s % 60:02d} · {size_text(r.bytes)}")
            return
        self.rec, done = None, r
        self.rec_btn.setChecked(False)
        self.rec_btn.setText("⏺ Rec")
        p = Path(done.path)
        if done.bytes < 32768:
            p.unlink(missing_ok=True)
            self.statusBar().showMessage(f"Recording failed: {done.error or 'no audio received'}")
        else:
            self.statusBar().showMessage(f"Saved {size_text(done.bytes)} recording → {p}  (it's in your Library)")
            self.lib.refresh()

    def grab_song(self, song=None):
        song = song or self.last_song
        if not song:
            return
        self.yt.queue_search(song)
        self.statusBar().showMessage(f"⇩ Grabbing “{song}” from YouTube — see the YouTube → MP3 tab")

    # ---------- sleep timer & alarm ----------
    def sleep_menu(self):
        m = QMenu(self)
        if self.sleep_at:
            m.addAction(f"Cancel sleep timer ({self.fmt_ms((self.sleep_at - time.time()) * 1000)} left)",
                        self.cancel_sleep)
            m.addSeparator()
        for mins in SLEEP_MINUTES:
            m.addAction(f"Sleep in {mins} min", lambda mins=mins: self.set_sleep(mins))
        m.addSeparator()
        al = self.cfg.get("alarm") or {}
        m.addAction(f"⏰  Wake-up alarm…" + (f"  (on, {al['time']})" if al.get("on") else ""), self.alarm_dialog)
        m.exec(self.sleep_btn.mapToGlobal(self.sleep_btn.rect().topLeft()) - QPointF(0, m.sizeHint().height()).toPoint())

    def set_sleep(self, mins):
        self.sleep_at = time.time() + mins * 60
        self.statusBar().showMessage(f"⏾ Sleeping in {mins} minutes (fades out over the last 30 s)")
        self.sleep_tick()

    def cancel_sleep(self):
        self.sleep_at = None
        self.sleep_btn.setText("⏾")
        self.audio.setVolume(self.vol.value() / 100)

    def sleep_tick(self):
        if not self.sleep_at:
            return
        left = self.sleep_at - time.time()
        if left <= 0:
            self.player.stop()
            self.cancel_sleep()
            self.statusBar().showMessage("⏾ Sleep timer: stopped playback. Good night.")
            return
        self.sleep_btn.setText(f"⏾ {self.fmt_ms(left * 1000)}")
        if left < 30:
            self.audio.setVolume(self.vol.value() / 100 * left / 30)

    def alarm_dialog(self):
        al = self.cfg.get("alarm") or {}
        dlg = QDialog(self)
        dlg.setWindowTitle("Wake-up alarm")
        form = QFormLayout(dlg)
        on = QCheckBox("Alarm on", checked=al.get("on", False))
        tm = QTimeEdit(QTime.fromString(al.get("time", "07:00"), "HH:mm"))
        tm.setDisplayFormat("h:mm AP")
        st = QComboBox()
        choices = [f for f in self.cfg.get("favorites", []) if f.get("url")]
        if self.now and not self.now.get("local") and all(f["url"] != self.now["url"] for f in choices):
            choices.insert(0, slim_stream(self.now))
        for f in choices:
            st.addItem(f["name"], f)
        if not choices:
            st.addItem("(favorite a stream first)")
        i = next((i for i, f in enumerate(choices) if f["url"] == (al.get("station") or {}).get("url")), 0)
        st.setCurrentIndex(i)
        form.addRow(on)
        form.addRow("Time", tm)
        form.addRow("Station", st)
        form.addRow(QLabel("Fades in over a minute. FLOSS Radio has to be running (it can sit in the tray).",
                           objectName="muted", wordWrap=True))
        bb = QDialogButtonBox(QDialogButtonBox.Save | QDialogButtonBox.Cancel)
        bb.accepted.connect(dlg.accept)
        bb.rejected.connect(dlg.reject)
        form.addRow(bb)
        if dlg.exec():
            self.cfg["alarm"] = {"on": on.isChecked() and bool(choices), "time": tm.time().toString("HH:mm"),
                                 "station": st.currentData()}
            core.save_config(self.cfg)
            self.statusBar().showMessage(f"⏰ Alarm set for {tm.time().toString('h:mm AP')}"
                                         if self.cfg["alarm"]["on"] else "Alarm off")

    def alarm_tick(self):
        al = self.cfg.get("alarm") or {}
        stamp = time.strftime("%Y-%m-%d ") + al.get("time", "")
        if not al.get("on") or not al.get("station") or time.strftime("%H:%M") != al.get("time") \
                or self.alarm_fired == stamp:
            return
        self.alarm_fired = stamp
        self.play(al["station"])
        self.fade = (time.time(), 60.0)
        self.audio.setVolume(0)
        self.tray.showMessage("⏰ Good morning", al["station"]["name"], app_icon(), 8000)

    def fade_tick(self):
        if not self.fade:
            return
        t0, dur = self.fade
        k = min((time.time() - t0) / dur, 1.0)
        self.audio.setVolume(self.vol.value() / 100 * k)
        if k >= 1:
            self.fade = None

    def tick(self):
        self.rec_tick()
        self.sleep_tick()
        self.alarm_tick()
        self.fade_tick()

    # ---------- broadcast → stream ----------
    def listen_broadcast(self, row):
        if not row:
            return
        hits = self.call_streams.get(row["call"])
        if hits:
            return self.choose_stream(row, hits)
        self.statusBar().showMessage(f"Looking up an online stream for {row['call']}…")

        def work():
            try:
                found = core.stream_for_call(row["call"])
            except Exception:
                found = []
            QTimer.singleShot(0, self, lambda: self.choose_stream(row, found))
        threading.Thread(target=work, daemon=True).start()

    def choose_stream(self, row, hits):
        label = f"{row['call']}  {row['freq']}"
        if not hits:
            if QMessageBox.question(self, "FLOSS Radio", f"No online stream listed for {label}.\n\n"
                                    "Search the web for one?") == QMessageBox.Yes:
                self.web_search(row)
            return
        if len(hits) == 1:
            return self.play(hits[0], f"{label} — {hits[0]['name']}")
        dlg = QDialog(self)
        dlg.setWindowTitle(f"Streams for {label}")
        dlg.resize(560, 360)
        v = QVBoxLayout(dlg)
        v.addWidget(QLabel(f"{len(hits)} streams found for {label}", objectName="nowTitle"))
        lst = QListWidget()
        for h in hits:
            it = QListWidgetItem(f"{h['name']}\n{h['codec'] or '?'} · {h['bitrate'] or '?'} kbps")
            lst.addItem(it)
        lst.setCurrentRow(0)
        v.addWidget(lst, 1)
        bb = QDialogButtonBox(QDialogButtonBox.Ok | QDialogButtonBox.Cancel)
        bb.button(QDialogButtonBox.Ok).setText("Play")
        bb.button(QDialogButtonBox.Ok).setObjectName("primary")
        bb.accepted.connect(dlg.accept)
        bb.rejected.connect(dlg.reject)
        lst.itemDoubleClicked.connect(dlg.accept)
        v.addWidget(bb)
        if dlg.exec() and lst.currentRow() >= 0:
            h = hits[lst.currentRow()]
            self.play(h, f"{label} — {h['name']}")

    def web_search(self, row):
        q = f"{row['call']} {row['freq']} {row['city']} listen live"
        webbrowser.open("https://duckduckgo.com/?q=" + urllib.parse.quote(q))

    # ---------- history ----------
    def log_history(self, song):
        if not self.now or self.now.get("local"):
            return
        e = {"t": time.strftime("%a %b %d  %I:%M %p"), "station": self.now["label"], "song": song,
             "row": slim_stream(self.now)}
        hist = self.cfg.setdefault("history", [])
        hist.append(e)
        del hist[:-HISTORY_MAX]
        core.save_config(self.cfg)
        self._history_row(e)
        if self.hist.rowCount() > HISTORY_MAX:
            self.hist.removeRow(self.hist.rowCount() - 1)
        self.update_tab_titles()

    def _history_row(self, e, append=False):
        t = self.hist
        i = t.rowCount() if append else 0
        t.insertRow(i)
        tuned = e["song"].startswith("▶")
        for c, text in enumerate((e["t"], e["station"], e["song"] if tuned else f"♪ {e['song']}")):
            it = QTableWidgetItem(text)
            it.setData(Qt.UserRole, e)
            it.setToolTip(text)
            it.setForeground(QColor("#8a8aa3" if c == 0 or tuned else "#e6e6ef"))
            t.setItem(i, c, it)

    def history_entry(self, r):
        it = self.hist.item(r, 0)
        return it.data(Qt.UserRole) if it else None

    def replay_history(self, r):
        e = self.history_entry(r)
        if e and e.get("row", {}).get("url"):
            self.play(e["row"], e["station"])

    def history_menu(self, pos):
        r = self.hist.rowAt(pos.y())
        e = self.history_entry(r) if r >= 0 else None
        m = QMenu(self)
        if e:
            m.addAction("▶  Play station", lambda: self.replay_history(r))
            if not e["song"].startswith("▶"):
                song = e["song"]
                m.addAction("⇩  Download song (YouTube → MP3)", lambda: self.grab_song(song))
                m.addAction("🔍  Find on YouTube", lambda: webbrowser.open(
                    "https://www.youtube.com/results?search_query=" + urllib.parse.quote(song)))
                m.addAction("Copy song title", lambda: self.copy(song))
            m.addSeparator()
        m.addAction("Export history…", self.export_history)
        m.addAction("Clear history", self.clear_history)
        m.exec(self.hist.viewport().mapToGlobal(pos))

    def clear_history(self):
        if QMessageBox.question(self, "FLOSS Radio", "Clear the listening history?") == QMessageBox.Yes:
            self.cfg["history"] = []
            core.save_config(self.cfg)
            self.hist.setRowCount(0)
            self.update_tab_titles()

    def export_history(self):
        path, _ = QFileDialog.getSaveFileName(self, "Export history", "FLOSS Radio history.csv", "CSV (*.csv)")
        if path:
            with open(path, "w", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                w.writerow(["when", "station", "song", "stream"])
                for e in self.cfg.get("history", []):
                    w.writerow([e["t"], e["station"], e["song"], e.get("row", {}).get("url", "")])
            self.statusBar().showMessage(f"Exported history to {path}")

    # ---------- favorites / menus / export ----------
    def open_fav(self, row):
        if row and row.get("kind") == "broadcast":
            self.listen_broadcast(row)
        else:
            self.play(row)

    def toggle_fav(self, row):
        if not row:
            return
        key = fav_key(row)
        favs = self.cfg.setdefault("favorites", [])
        label = row.get("name") or row.get("call")
        if any(fav_key(f) == key for f in favs):
            self.cfg["favorites"] = [f for f in favs if fav_key(f) != key]
            self.statusBar().showMessage(f"Removed from favorites: {label}")
        else:
            entry = broadcast_fav(row) if "url" not in row else {k: v for k, v in row.items() if k != "label"}
            favs.append(entry)
            self.statusBar().showMessage(f"★ Added to favorites: {label}")
        core.save_config(self.cfg)
        self.fav.model_.set_rows(self.cfg["favorites"])
        for t in self.tables:
            t.viewport().update()
        self.map.update()
        self.apply_filter()
        self.update_fav_btn()

    def update_fav_btn(self):
        on = self.now and any(fav_key(f) == self.now["url"] for f in self.cfg.get("favorites", []))
        self.fav_btn.setText("★" if on else "☆")
        self.fav_btn.setStyleSheet("color: #f5c542;" if on else "")

    def menu(self, table, pos):
        row = table.row_at(table.indexAt(pos))
        if not row:
            return
        m = QMenu(self)
        if table is self.fcc:
            m.addAction("▶  Listen online", lambda: self.listen_broadcast(row))
            m.addAction("🔍  Search the web", lambda: self.web_search(row))
            m.addAction("Copy call sign", lambda: self.copy(row["call"]))
        if table is self.fcc or row.get("kind") == "broadcast":
            fav = any(fav_key(f) == fav_key(row) for f in self.cfg.get("favorites", []))
            m.addAction("Remove from favorites" if fav else "★  Add to favorites", lambda: self.toggle_fav(row))
            if table is self.fav:
                m.addAction("▶  Listen online", lambda: self.listen_broadcast(row))
        else:
            fav = any(fav_key(f) == row["url"] for f in self.cfg.get("favorites", []))
            m.addAction("▶  Play", lambda: self.play(row))
            m.addAction("Remove from favorites" if fav else "★  Add to favorites", lambda: self.toggle_fav(row))
            m.addAction("↗  Play in external player", lambda: core.open_url(row["url"]))
            if row.get("homepage"):
                m.addAction("🌐  Open homepage", lambda: webbrowser.open(row["homepage"]))
            m.addAction("Copy stream URL", lambda: self.copy(row["url"]))
            tags = [t.strip() for t in str(row.get("tags", "")).split(",") if t.strip()][:5]
            if tags:
                sub = m.addMenu("More like this")
                for tg in tags:
                    sub.addAction(tg, lambda tg=tg: self.explore(tag=tg))
        if "deg" in row:
            m.addAction("◎  Show on map", lambda: self.show_on_map(row))
        m.exec(table.viewport().mapToGlobal(pos))

    def show_on_map(self, row):
        self.tabs.setCurrentWidget(self.map_tab)
        if self.map_dirty or not self.map.items:
            self.refresh_map()
        s = self.map.scale() / self.map.zoom
        zoom = max(self.map.zoom, min(self.map.radius / max(row["miles"], 1) * 0.3, 40), 2)
        x, y = np.sin(np.radians(row["deg"])) * row["miles"], -np.cos(np.radians(row["deg"])) * row["miles"]
        self.map.zoom = zoom
        self.map.pan = QPointF(-x * s * zoom, -y * s * zoom)
        self.map._cache = None
        self.map.hover = next((i for i, (_, r) in enumerate(self.map.items) if r is row), None)
        self.map.update()

    def copy(self, text):
        QApplication.clipboard().setText(text)
        self.statusBar().showMessage("Copied to clipboard", 3000)

    def export(self):
        t = self.active()
        rows = t.visible_rows()
        if not rows:
            return QMessageBox.information(self, "FLOSS Radio", "Nothing to export.")
        name = f"{self.tabs.tabText(self.tabs.currentIndex()).split()[0]} {self.place}".replace(",", "")
        path, _ = QFileDialog.getSaveFileName(self, "Export CSV", f"{name}.csv", "CSV (*.csv)")
        if not path:
            return
        keys = list(dict.fromkeys(k for r in rows for k in r))
        with open(path, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=keys, extrasaction="ignore")
            w.writeheader()
            w.writerows(rows)
        self.statusBar().showMessage(f"Exported {len(rows)} rows to {path}")

    def quit_app(self):
        self.quitting = True
        self.close()

    def closeEvent(self, e):
        if self.cfg.get("close_to_tray") and not self.quitting:
            e.ignore()
            self.hide()
            self.tray.showMessage("FLOSS Radio", "Still playing in the tray. Right-click the icon to quit.",
                                  app_icon(), 3000)
            return
        if self.rec and self.rec.running:
            self.rec.stop()
        self.cfg["volume"] = self.vol.value()
        core.save_config(self.cfg)
        self.player.stop()
        self.tray.hide()
        super().closeEvent(e)
        QApplication.quit()


def main():
    app = QApplication(sys.argv)
    app.setApplicationName("FLOSS Radio")
    app.setQuitOnLastWindowClosed(False)  # close-to-tray; closeEvent quits explicitly
    app.setStyle("Fusion")
    app.setStyleSheet(QSS)
    w = Main()
    w.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
