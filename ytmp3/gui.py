"""PySide6 GUI: paste URLs, pick format, batch-download with per-item progress."""
import os
import sys
import threading
from pathlib import Path

from PySide6.QtCore import QObject, Qt, QThread, Signal
from PySide6.QtWidgets import (QApplication, QCheckBox, QComboBox, QFileDialog, QHBoxLayout, QHeaderView,
                               QLabel, QLineEdit, QMainWindow, QMessageBox, QPlainTextEdit, QProgressBar,
                               QPushButton, QTableWidget, QTableWidgetItem, QVBoxLayout, QWidget)

import core


class Worker(QThread):
    row = Signal(int, str, int)      # row, status text, percent (-1 = leave)
    title = Signal(int, str)
    done = Signal()

    def __init__(self, urls, opts):
        super().__init__()
        self.urls, self.opts = urls, opts
        self.cancel = threading.Event()

    def run(self):
        for i, u in enumerate(self.urls):
            if self.cancel.is_set():
                self.row.emit(i, "Cancelled", -1)
                continue
            self.row.emit(i, "Starting...", 0)
            try:
                if self.opts.playlist:
                    pass
                else:
                    t = core.info(u)
                    if t:
                        self.title.emit(i, t[0]["title"])
            except Exception:
                pass

            def prog(d, i=i):
                if d["status"] == "downloading":
                    tot = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
                    pct = int(d.get("downloaded_bytes", 0) * 100 / tot) if tot else 0
                    self.row.emit(i, f"Downloading {d.get('_speed_str', '').strip()}", pct)
                elif d["status"] == "finished":
                    self.row.emit(i, "Converting...", 100)

            res = core.download(u, self.opts, progress=prog, cancel=self.cancel)
            ok = [r for r in res if r.ok]
            if ok:
                self.title.emit(i, ok[0].title + (f"  (+{len(ok) - 1} more)" if len(ok) > 1 else ""))
                self.row.emit(i, "Done: " + ok[0].path, 100)
            else:
                self.row.emit(i, "Failed: " + (res[0].error if res else "unknown"), -1)
        self.done.emit()


class YtPanel(QWidget):
    downloaded = Signal()   # emitted when a batch finishes (library refresh hook)

    """YouTube -> audio panel; embeds as a tab in FLOSS Radio or runs standalone."""
    def __init__(self, parent=None):
        super().__init__(parent)
        self.worker = None
        v = QVBoxLayout(self)

        v.addWidget(QLabel("Paste YouTube URLs (video or playlist), one per line or any text containing links:"))
        self.paste = QPlainTextEdit()
        self.paste.setMaximumHeight(110)
        v.addWidget(self.paste)

        r = QHBoxLayout()
        self.fmt = QComboBox(); self.fmt.addItems(core.FORMATS)
        self.br = QComboBox(); self.br.addItems(core.BITRATES); self.br.setCurrentText("192")
        self.fmt.currentTextChanged.connect(lambda f: self.br.setEnabled(f in core.LOSSY))
        self.out = QLineEdit(str(core.DEFAULT_DIR))
        b = QPushButton("Browse..."); b.clicked.connect(self.browse)
        for w in (QLabel("Format"), self.fmt, QLabel("kbps"), self.br, QLabel("Save to"), self.out, b):
            r.addWidget(w)
        r.setStretch(5, 1)
        v.addLayout(r)

        r2 = QHBoxLayout()
        self.pl = QCheckBox("Whole playlist"); self.th = QCheckBox("Embed cover art"); self.th.setChecked(True)
        self.me = QCheckBox("Embed tags"); self.me.setChecked(True)
        self.ov = QCheckBox("Overwrite existing")
        self.start = QLineEdit(); self.start.setPlaceholderText("clip start"); self.start.setMaximumWidth(90)
        self.end = QLineEdit(); self.end.setPlaceholderText("clip end"); self.end.setMaximumWidth(90)
        for w in (self.pl, self.th, self.me, self.ov, self.start, self.end):
            r2.addWidget(w)
        r2.addStretch()
        v.addLayout(r2)

        r3 = QHBoxLayout()
        self.go = QPushButton("Download"); self.go.clicked.connect(self.start_dl)
        self.stop = QPushButton("Cancel"); self.stop.setEnabled(False); self.stop.clicked.connect(self.cancel)
        op = QPushButton("Open folder"); op.clicked.connect(lambda: os.startfile(self.out.text()) if Path(self.out.text()).exists() else None)
        up = QPushButton("Update yt-dlp"); up.clicked.connect(self.update)
        for w in (self.go, self.stop, op, up):
            r3.addWidget(w)
        r3.addStretch()
        v.addLayout(r3)

        self.tbl = QTableWidget(0, 3)
        self.tbl.setHorizontalHeaderLabels(["Title / URL", "Status", "Progress"])
        h = self.tbl.horizontalHeader()
        h.setSectionResizeMode(0, QHeaderView.Stretch)
        h.setSectionResizeMode(1, QHeaderView.Stretch)
        h.setSectionResizeMode(2, QHeaderView.Fixed); self.tbl.setColumnWidth(2, 140)
        self.tbl.setEditTriggers(QTableWidget.NoEditTriggers)
        v.addWidget(self.tbl, 1)

        self.status = QLabel("" if core.ffmpeg_ok() else "ffmpeg not found on PATH — conversion will fail")
        v.addWidget(self.status)

    def browse(self):
        d = QFileDialog.getExistingDirectory(self, "Save to", self.out.text())
        if d:
            self.out.setText(d)

    def start_dl(self):
        urls = core.extract_urls(self.paste.toPlainText())
        if not urls:
            QMessageBox.information(self, "No URLs", "Paste at least one http(s) link.")
            return
        o = core.Options(fmt=self.fmt.currentText(), bitrate=self.br.currentText(), out_dir=Path(self.out.text()),
                         playlist=self.pl.isChecked(), embed_thumb=self.th.isChecked(), embed_meta=self.me.isChecked(),
                         skip_existing=not self.ov.isChecked(), start=self.start.text().strip(), end=self.end.text().strip())
        self.tbl.setRowCount(len(urls))
        for i, u in enumerate(urls):
            self.tbl.setItem(i, 0, QTableWidgetItem(u))
            self.tbl.setItem(i, 1, QTableWidgetItem("Queued"))
            self.tbl.setCellWidget(i, 2, QProgressBar())
        self.go.setEnabled(False); self.stop.setEnabled(True)
        self.worker = Worker(urls, o)
        self.worker.row.connect(self.on_row)
        self.worker.title.connect(lambda i, t: self.tbl.item(i, 0).setText(t))
        self.worker.done.connect(lambda: (self.go.setEnabled(True), self.stop.setEnabled(False), self.downloaded.emit()))
        self.worker.start()

    def queue_search(self, query):
        """Download the top YouTube hit for a song (used by the radio song log)."""
        self.paste.setPlainText(f"ytsearch1:{query}")
        if not (self.worker and self.worker.isRunning()):
            self.start_dl()

    def on_row(self, i, text, pct):
        self.tbl.item(i, 1).setText(text)
        if pct >= 0:
            self.tbl.cellWidget(i, 2).setValue(pct)

    def cancel(self):
        if self.worker:
            self.worker.cancel.set()

    def update(self):
        self.status.setText("Updating yt-dlp...")
        QApplication.processEvents()
        core.update_ytdlp()
        self.status.setText("Updated. Restart the app to use the new version.")


if __name__ == "__main__":
    app = QApplication(sys.argv)
    w = QMainWindow(); w.setWindowTitle("YouTube → Audio"); w.resize(900, 620)
    w.setCentralWidget(YtPanel()); w.show()
    sys.exit(app.exec())
