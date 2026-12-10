#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""AZOBSS JUPEM Downloader

Gabungan:
- BM/SBM Downloader (carian database, download, rename, susun folder)
- PA Downloader (single via Edge + range direct HTTPS + skip/log + TIF to PDF)
- Lot Kadaster Berdigit Downloader (Edge + auto detect ZIP)

Direka untuk Windows 10/11 dan dibungkus dengan Python portable.
"""

from __future__ import annotations

import csv
import json
import os
import re
import shutil
import ssl
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from queue import Empty, Queue
from typing import Any

import tkinter as tk
from tkinter import filedialog, messagebox, ttk

try:
    import img2pdf
except Exception:
    img2pdf = None

APP_TITLE = "AZOBSS JUPEM Downloader - BM/SBM + PA/Lot Kadaster v3"
APP_DIR = Path(__file__).resolve().parent
DB_FILE = APP_DIR / "bm_sbm_database.json"
CA_FILE = APP_DIR / "cacert.pem"
DEFAULT_OUTPUT_ROOT = Path.home() / "Downloads" / "AZOBSS_JUPEM_Downloads"
DEFAULT_DOWNLOADS = Path.home() / "Downloads"
SETTINGS_DIR = Path(os.environ.get("APPDATA") or (Path.home() / ".azobss")) / "AZOBSS" / "JUPEM_Downloader"
SETTINGS_FILE = SETTINGS_DIR / "settings.json"
TABLE_DISPLAY_LIMIT = 3000
MAX_GUI_LOG_LINES = 2000
GUI_RANGE_UPDATE_INTERVAL = 100

NEGERI_LIST = [
    "SELANGOR", "PAHANG", "KELANTAN", "WILAYAH PERSEKUTUAN KUALA LUMPUR",
    "JOHOR", "KEDAH", "MELAKA", "NEGERI SEMBILAN", "PERAK", "PERLIS",
    "PULAU PINANG", "SABAH", "SARAWAK", "TERENGGANU", "LABUAN",
]

BG = "#0f172a"
PANEL = "#111827"
PANEL_2 = "#020617"
TEXT = "#e5e7eb"
MUTED = "#94a3b8"
GREEN = "#22c55e"
BLUE = "#38bdf8"
RED = "#ef4444"


def clean_filename(name: str) -> str:
    name = str(name or "").strip()
    name = re.sub(r'[\\/:*?"<>|]+', "-", name)
    name = re.sub(r"\s+", " ", name).strip()
    return name or "UNKNOWN"


def clean_folder(name: str) -> str:
    return clean_filename(str(name or "UNKNOWN").upper())


def load_settings() -> dict[str, Any]:
    try:
        if SETTINGS_FILE.exists():
            with SETTINGS_FILE.open("r", encoding="utf-8") as handle:
                data = json.load(handle)
            return data if isinstance(data, dict) else {}
    except Exception:
        pass
    return {}


def save_settings(data: dict[str, Any]) -> None:
    try:
        SETTINGS_DIR.mkdir(parents=True, exist_ok=True)
        temp_file = SETTINGS_FILE.with_suffix(".tmp")
        with temp_file.open("w", encoding="utf-8") as handle:
            json.dump(data, handle, ensure_ascii=False, indent=2)
        temp_file.replace(SETTINGS_FILE)
    except Exception:
        pass


def station_to_final_name(stesen: str, product_id: str = "") -> str:
    station = str(stesen or "").strip().upper()
    station = re.sub(r"\s+", " ", station) or "UNKNOWN"
    pid = re.sub(r"\D", "", str(product_id or "").strip())
    return clean_filename(f"{station} ID{pid}" if pid else station)


def jenis_to_folder(jenis: str) -> str:
    value = str(jenis or "").strip().upper()
    if value in {"2", "SBM", "S"}:
        return "SBM"
    if value in {"1", "BM", "B"}:
        return "BM"
    return clean_folder(value or "UNKNOWN_JENIS")


def unique_path(path: Path) -> Path:
    if not path.exists():
        return path
    index = 2
    while True:
        candidate = path.with_name(f"{path.stem} ({index}){path.suffix}")
        if not candidate.exists():
            return candidate
        index += 1


def get_ssl_context() -> ssl.SSLContext:
    if CA_FILE.exists():
        try:
            return ssl.create_default_context(cafile=str(CA_FILE))
        except Exception:
            pass
    return ssl.create_default_context()


SSL_CONTEXT = get_ssl_context()


def extension_from_headers(headers: Any, fallback: str = ".pdf") -> str:
    disposition = str(headers.get("Content-Disposition", ""))
    match = re.search(r"filename\*?=(?:UTF-8''|\")?([^\";]+)", disposition, re.I)
    if match:
        filename = urllib.parse.unquote(match.group(1).strip().strip('"'))
        ext = Path(filename).suffix
        if ext:
            return ext.lower()
    content_type = str(headers.get("Content-Type", "")).lower()
    if "pdf" in content_type:
        return ".pdf"
    if "zip" in content_type:
        return ".zip"
    if "tiff" in content_type or "tif" in content_type:
        return ".tif"
    return fallback


def find_edge() -> Path | None:
    candidates = [
        Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
    ]
    return next((p for p in candidates if p.exists()), None)


def extract_pa_number(value: str) -> str:
    value = urllib.parse.unquote(str(value or ""))
    match = re.search(r"(?:noPa=)?PA\s*([0-9]+)", value, re.I)
    if match:
        return match.group(1)
    return re.sub(r"\D", "", value)


def extract_lot_code(value: str) -> str:
    value = urllib.parse.unquote(str(value or "").strip())
    match = re.search(r"MuatTurunLotKadasterBerdigitCrop/([^?/#]+)", value, re.I)
    if match:
        return match.group(1).strip()
    return value.strip().strip("/ ")


def file_snapshot(folder: Path, suffix: str) -> dict[str, tuple[int, int]]:
    result: dict[str, tuple[int, int]] = {}
    try:
        for path in folder.iterdir():
            if path.is_file() and path.suffix.lower() == suffix.lower():
                stat = path.stat()
                result[str(path).lower()] = (stat.st_mtime_ns, stat.st_size)
    except Exception:
        pass
    return result


def wait_for_browser_download(
    folder: Path,
    suffix: str,
    before: dict[str, tuple[int, int]],
    started_at: float,
    preferred_prefix: str,
    stop_flag: threading.Event,
    status_callback,
    timeout: int = 150,
) -> Path | None:
    deadline = time.time() + timeout
    stable_path: Path | None = None
    stable_size = -1
    stable_since = 0.0

    while time.time() < deadline and not stop_flag.is_set():
        candidates: list[Path] = []
        try:
            for path in folder.iterdir():
                if not path.is_file() or path.suffix.lower() != suffix.lower():
                    continue
                try:
                    stat = path.stat()
                except OSError:
                    continue
                key = str(path).lower()
                previous = before.get(key)
                is_new = previous is None or stat.st_mtime_ns != previous[0] or stat.st_size != previous[1]
                if is_new and stat.st_mtime >= started_at - 3:
                    candidates.append(path)
        except Exception:
            pass

        preferred = [p for p in candidates if p.stem.upper().startswith(preferred_prefix.upper())]
        if preferred:
            candidates = preferred
        if candidates:
            chosen = max(candidates, key=lambda p: p.stat().st_mtime)
            try:
                size = chosen.stat().st_size
            except OSError:
                size = -1
            if chosen != stable_path or size != stable_size:
                stable_path = chosen
                stable_size = size
                stable_since = time.time()
                status_callback(f"Mengesan fail: {chosen.name} ({size:,} bytes)")
            elif size > 0 and time.time() - stable_since >= 1.5:
                return chosen
        else:
            elapsed = int(time.time() - started_at)
            status_callback(f"Menunggu Edge selesai download... {elapsed}s")
        time.sleep(0.35)
    return None


def convert_tif_to_pdf(tif_path: Path, pdf_folder: Path, tif_folder: Path) -> tuple[bool, str]:
    pdf_folder.mkdir(parents=True, exist_ok=True)
    tif_folder.mkdir(parents=True, exist_ok=True)
    conversion_error = ""
    pdf_path: Path | None = None

    if img2pdf is None:
        conversion_error = "Modul img2pdf tidak tersedia."
    else:
        try:
            pdf_path = unique_path(pdf_folder / f"{tif_path.stem}.pdf")
            with tif_path.open("rb") as source, pdf_path.open("wb") as output:
                output.write(img2pdf.convert(source))
        except Exception as exc:
            conversion_error = str(exc)
            if pdf_path is not None:
                pdf_path.unlink(missing_ok=True)
                pdf_path = None

    try:
        final_tif = unique_path(tif_folder / tif_path.name)
        shutil.move(str(tif_path), str(final_tif))
    except Exception as exc:
        move_error = f"Gagal menyusun TIF: {exc}"
        conversion_error = f"{conversion_error}; {move_error}" if conversion_error else move_error

    if conversion_error:
        return False, conversion_error
    return True, str(pdf_path)


class DownloaderApp(tk.Tk):
    def __init__(self) -> None:
        super().__init__()
        self.title(APP_TITLE)
        self.geometry("1180x840")
        self.minsize(980, 700)
        self.configure(bg=BG)

        self.data: list[dict[str, Any]] = []
        self.filtered: list[dict[str, Any]] = []
        self.worker_thread: threading.Thread | None = None
        self.stop_flag = threading.Event()
        self.queue: Queue[tuple[str, Any]] = Queue()
        self._log_line_counts = {"bm": 0, "pa": 0}
        self.settings = load_settings()
        saved_output = str(self.settings.get("output_root") or DEFAULT_OUTPUT_ROOT)

        self.search_var = tk.StringVar()
        self.state_var = tk.StringVar(value="ALL")
        self.mode_var = tk.StringVar(value="selected")
        self.output_dir_var = tk.StringVar(value=saved_output)
        self.status_var = tk.StringVar(value="Sedia")
        self.progress_var = tk.DoubleVar(value=0)

        self.jupem_state_var = tk.StringVar(value="JOHOR")
        self.pa_var = tk.StringVar()
        self.pa_from_var = tk.StringVar(value="1")
        self.pa_to_var = tk.StringVar()
        self.pa_delay_var = tk.StringVar(value="0.8")
        self.pa_progress_var = tk.DoubleVar(value=0)
        self.lot_var = tk.StringVar()
        self.pa_status_var = tk.StringVar(value="Sedia")

        self._configure_styles()
        self._build_ui()
        self.load_database()
        self.after(150, self.process_queue)
        self.protocol("WM_DELETE_WINDOW", self.on_close)

    def _configure_styles(self) -> None:
        style = ttk.Style(self)
        try:
            style.theme_use("clam")
        except Exception:
            pass
        style.configure("TFrame", background=BG)
        style.configure("Panel.TFrame", background=PANEL)
        style.configure("TLabel", background=BG, foreground=TEXT, font=("Segoe UI", 10))
        style.configure("Panel.TLabel", background=PANEL, foreground=TEXT, font=("Segoe UI", 10))
        style.configure("Muted.TLabel", background=BG, foreground=MUTED, font=("Segoe UI", 9))
        style.configure("Header.TLabel", background=BG, foreground=GREEN, font=("Segoe UI", 19, "bold"))
        style.configure("SubHeader.TLabel", background=BG, foreground=BLUE, font=("Segoe UI", 14, "bold"))
        style.configure("TButton", font=("Segoe UI", 9, "bold"), padding=7)
        style.configure("TRadiobutton", background=BG, foreground=TEXT, font=("Segoe UI", 9))
        style.map("TRadiobutton", background=[("active", BG)], foreground=[("active", TEXT)])
        style.configure("AZOBSS.TNotebook", background=BG, borderwidth=0, tabmargins=(0, 6, 0, 0))
        style.configure(
            "AZOBSS.TNotebook.Tab",
            background="#334155",
            foreground="#cbd5e1",
            borderwidth=1,
            relief="flat",
            font=("Segoe UI", 10, "bold"),
            padding=(18, 8),
        )
        style.map(
            "AZOBSS.TNotebook.Tab",
            background=[("selected", GREEN), ("active", "#475569")],
            foreground=[("selected", "#052e16"), ("active", "white")],
            padding=[("selected", (24, 12)), ("!selected", (18, 8))],
            font=[("selected", ("Segoe UI", 11, "bold")), ("!selected", ("Segoe UI", 10, "bold"))],
            relief=[("selected", "raised"), ("!selected", "flat")],
        )
        style.configure("Treeview", background=PANEL_2, fieldbackground=PANEL_2, foreground=TEXT, rowheight=27, font=("Segoe UI", 9))
        style.configure("Treeview.Heading", background=PANEL, foreground=TEXT, font=("Segoe UI", 9, "bold"))
        style.map("Treeview", background=[("selected", "#1d4ed8")], foreground=[("selected", "white")])

    def _build_ui(self) -> None:
        header = ttk.Label(self, text="AZOBSS JUPEM Downloader", style="Header.TLabel")
        header.pack(anchor="w", padx=18, pady=(14, 2))
        desc = ttk.Label(
            self,
            text="Gabungan BM/SBM Downloader + PA/Lot Kadaster Berdigit Downloader dalam satu software.",
            style="Muted.TLabel",
        )
        desc.pack(anchor="w", padx=18, pady=(0, 8))

        storage = tk.Frame(self, bg=PANEL, padx=12, pady=9)
        storage.pack(fill="x", padx=14, pady=(0, 8))
        ttk.Label(storage, text="Folder Simpan Utama:", style="Panel.TLabel").grid(row=0, column=0, sticky="w", padx=(0, 10))
        self.output_entry = ttk.Entry(storage, textvariable=self.output_dir_var)
        self.output_entry.grid(row=0, column=1, sticky="ew", padx=(0, 7))
        self.output_entry.bind("<FocusOut>", lambda _event: self.save_current_settings())
        self.output_entry.bind("<Return>", lambda _event: self.validate_output_root(show_message=True))
        ttk.Button(storage, text="Pilih Folder", command=self.browse_output).grid(row=0, column=2, padx=(0, 7))
        ttk.Button(storage, text="Buka Folder Utama", command=lambda: self.open_folder(self.get_output_root())).grid(row=0, column=3)
        ttk.Label(
            storage,
            text=r"Susunan automatik: BM\NEGERI, SBM\NEGERI, PA\NEGERI\PDF, PA\NEGERI\TIF dan LOT_KADASTER_BERDIGIT\NEGERI. Lokasi ini diingati apabila software dibuka semula.",
            style="Panel.TLabel",
            wraplength=1050,
            justify="left",
        ).grid(row=1, column=0, columnspan=4, sticky="w", pady=(6, 0))
        storage.grid_columnconfigure(1, weight=1)

        notebook = ttk.Notebook(self, style="AZOBSS.TNotebook")
        notebook.pack(fill="both", expand=True, padx=14, pady=(0, 14))

        bm_tab = ttk.Frame(notebook)
        pa_tab = ttk.Frame(notebook)
        notebook.add(bm_tab, text="BM / SBM Downloader")
        notebook.add(pa_tab, text="PA / Lot Kadaster")

        self._build_bm_tab(bm_tab)
        self._build_pa_tab(pa_tab)

    def _build_bm_tab(self, parent: ttk.Frame) -> None:
        controls = tk.Frame(parent, bg=BG)
        controls.pack(fill="x", padx=8, pady=(10, 6))

        ttk.Label(controls, text="Cari stesen / negeri / daerah:").grid(row=0, column=0, sticky="w")
        search = ttk.Entry(controls, textvariable=self.search_var, width=32)
        search.grid(row=1, column=0, sticky="ew", padx=(0, 10), pady=4)
        search.bind("<KeyRelease>", lambda _event: self.apply_filter())

        ttk.Label(controls, text="Negeri:").grid(row=0, column=1, sticky="w")
        self.state_combo = ttk.Combobox(controls, textvariable=self.state_var, width=24, state="readonly")
        self.state_combo.grid(row=1, column=1, sticky="ew", padx=(0, 10), pady=4)
        self.state_combo.bind("<<ComboboxSelected>>", lambda _event: self.apply_filter())

        ttk.Label(controls, text="Lokasi hasil:").grid(row=0, column=2, sticky="w")
        ttk.Button(
            controls,
            text="Buka Folder BM/SBM",
            command=lambda: self.open_folder(self.get_output_root()),
        ).grid(row=1, column=2, sticky="w", pady=4)
        controls.grid_columnconfigure(0, weight=1)

        table_frame = tk.Frame(parent, bg=BG)
        table_frame.pack(fill="both", expand=True, padx=8, pady=6)
        columns = ("no", "folder", "stesen", "final", "negeri", "daerah", "productId", "jenis")
        self.tree = ttk.Treeview(table_frame, columns=columns, show="headings", selectmode="extended")
        headings = [
            ("no", "No", 55), ("folder", "Folder", 70), ("stesen", "Stesen", 125),
            ("final", "Nama Fail Akhir", 210), ("negeri", "Negeri", 155),
            ("daerah", "Daerah", 165), ("productId", "Product ID", 90), ("jenis", "Jenis", 55),
        ]
        for col, title, width in headings:
            self.tree.heading(col, text=title)
            self.tree.column(col, width=width, anchor="w")
        yscroll = ttk.Scrollbar(table_frame, orient="vertical", command=self.tree.yview)
        xscroll = ttk.Scrollbar(table_frame, orient="horizontal", command=self.tree.xview)
        self.tree.configure(yscrollcommand=yscroll.set, xscrollcommand=xscroll.set)
        self.tree.grid(row=0, column=0, sticky="nsew")
        yscroll.grid(row=0, column=1, sticky="ns")
        xscroll.grid(row=1, column=0, sticky="ew")
        table_frame.grid_rowconfigure(0, weight=1)
        table_frame.grid_columnconfigure(0, weight=1)

        action = tk.Frame(parent, bg=BG)
        action.pack(fill="x", padx=8, pady=5)
        ttk.Radiobutton(action, text="Download yang dipilih", variable=self.mode_var, value="selected").pack(side="left", padx=(0, 12))
        ttk.Radiobutton(action, text="Download semua hasil carian", variable=self.mode_var, value="filtered").pack(side="left", padx=(0, 18))
        ttk.Button(action, text="Mula Download", command=self.start_bm_download).pack(side="left", padx=(0, 7))
        ttk.Button(action, text="Stop", command=self.stop_download).pack(side="left", padx=(0, 7))
        ttk.Button(action, text="Reload Database", command=self.load_database).pack(side="left", padx=(0, 7))
        ttk.Button(action, text="Pilih Semua Paparan", command=self.select_all_visible).pack(side="left")

        bottom = tk.Frame(parent, bg=BG)
        bottom.pack(fill="x", padx=8, pady=(4, 6))
        ttk.Progressbar(bottom, variable=self.progress_var, maximum=100).pack(fill="x", pady=(0, 5))
        ttk.Label(bottom, textvariable=self.status_var).pack(anchor="w")

        self.log_box = tk.Text(parent, height=6, bg=PANEL_2, fg=TEXT, insertbackground="white", wrap="word", relief="flat")
        self.log_box.pack(fill="x", padx=8, pady=(0, 8))

    def _build_pa_tab(self, parent: ttk.Frame) -> None:
        content = tk.Frame(parent, bg=BG)
        content.pack(fill="both", expand=True, padx=18, pady=10)

        ttk.Label(content, text="PA & Lot Kadaster Berdigit", style="SubHeader.TLabel").pack(anchor="w", pady=(0, 3))
        ttk.Label(
            content,
            text="PA tunggal dan LOT dibuka melalui Microsoft Edge. PA Julat diproses satu demi satu, melangkau fail sedia ada dan merekodkan keputusan dalam log.csv.",
            style="Muted.TLabel",
        ).pack(anchor="w", pady=(0, 8))

        state_panel = tk.Frame(content, bg=PANEL, padx=12, pady=8)
        state_panel.pack(fill="x", pady=(0, 8))
        ttk.Label(state_panel, text="Pilih Negeri:", style="Panel.TLabel").grid(row=0, column=0, sticky="w", padx=(0, 12))
        state_combo = ttk.Combobox(state_panel, textvariable=self.jupem_state_var, values=NEGERI_LIST, state="readonly", width=42)
        state_combo.grid(row=0, column=1, sticky="w")
        ttk.Label(
            state_panel,
            text="PA dan Lot akan disimpan dalam folder negeri yang dipilih.",
            style="Panel.TLabel",
        ).grid(row=0, column=2, sticky="w", padx=(14, 0))

        pa_panel = tk.Frame(content, bg=PANEL, padx=12, pady=10)
        pa_panel.pack(fill="x", pady=(0, 8))
        ttk.Label(pa_panel, text="PA Downloader", style="Panel.TLabel").grid(row=0, column=0, columnspan=6, sticky="w", pady=(0, 4))

        ttk.Label(pa_panel, text="PA tunggal / pautan:", style="Panel.TLabel").grid(row=1, column=0, sticky="w", padx=(0, 10))
        pa_entry = ttk.Entry(pa_panel, textvariable=self.pa_var, width=34)
        pa_entry.grid(row=1, column=1, columnspan=2, sticky="ew", padx=(0, 8))
        pa_entry.bind("<Return>", lambda _event: self.start_pa_download())
        ttk.Button(pa_panel, text="Download PA Tunggal", command=self.start_pa_download).grid(row=1, column=3, padx=(0, 7))
        ttk.Button(pa_panel, text="Buka Folder PA", command=lambda: self.open_folder(self.get_pa_state_root())).grid(row=1, column=4, padx=(0, 7))
        ttk.Button(pa_panel, text="Buka log.csv", command=self.open_pa_log).grid(row=1, column=5)

        ttk.Separator(pa_panel, orient="horizontal").grid(row=2, column=0, columnspan=6, sticky="ew", pady=7)
        ttk.Label(pa_panel, text="PA Julat / Berkelompok", style="Panel.TLabel").grid(row=3, column=0, columnspan=6, sticky="w", pady=(0, 4))
        ttk.Label(pa_panel, text="Dari PA:", style="Panel.TLabel").grid(row=4, column=0, sticky="w", padx=(0, 8))
        ttk.Entry(pa_panel, textvariable=self.pa_from_var, width=12).grid(row=4, column=1, sticky="w", padx=(0, 12))
        ttk.Label(pa_panel, text="Hingga PA:", style="Panel.TLabel").grid(row=4, column=2, sticky="e", padx=(0, 8))
        pa_to_entry = ttk.Entry(pa_panel, textvariable=self.pa_to_var, width=14)
        pa_to_entry.grid(row=4, column=3, sticky="w", padx=(0, 12))
        pa_to_entry.bind("<Return>", lambda _event: self.start_pa_range_download())
        ttk.Label(pa_panel, text="Jeda (saat):", style="Panel.TLabel").grid(row=4, column=4, sticky="e", padx=(0, 8))
        ttk.Spinbox(pa_panel, from_=0.5, to=30.0, increment=0.1, textvariable=self.pa_delay_var, width=7).grid(row=4, column=5, sticky="w")

        ttk.Button(pa_panel, text="Mula Download Julat PA", command=self.start_pa_range_download).grid(row=5, column=0, columnspan=2, sticky="w", pady=(6, 0))
        ttk.Label(
            pa_panel,
            text=r"Jika Dari PA dikosongkan, ia bermula dari PA1. Contoh Hingga PA = 999999 akan memproses PA1 hingga PA999999. Fail sedia ada dalam folder negeri semasa akan di-SKIP dan keputusan direkodkan dalam PA\NEGERI\log.csv.",
            style="Panel.TLabel",
            wraplength=900,
            justify="left",
        ).grid(row=5, column=2, columnspan=4, sticky="w", padx=(14, 0), pady=(6, 0))
        ttk.Progressbar(pa_panel, variable=self.pa_progress_var, maximum=100).grid(row=6, column=0, columnspan=6, sticky="ew", pady=(8, 0))
        pa_panel.grid_columnconfigure(1, weight=1)
        pa_panel.grid_columnconfigure(3, weight=1)

        lot_panel = tk.Frame(content, bg=PANEL, padx=12, pady=10)
        lot_panel.pack(fill="x", pady=(0, 8))
        ttk.Label(lot_panel, text="Lot Kadaster Berdigit Downloader", style="Panel.TLabel").grid(row=0, column=0, columnspan=4, sticky="w", pady=(0, 4))
        ttk.Label(lot_panel, text="Kod LOT atau pautan LOT:", style="Panel.TLabel").grid(row=1, column=0, sticky="w", padx=(0, 10))
        lot_entry = ttk.Entry(lot_panel, textvariable=self.lot_var, width=42)
        lot_entry.grid(row=1, column=1, sticky="ew", padx=(0, 8))
        lot_entry.bind("<Return>", lambda _event: self.start_lot_download())
        ttk.Button(lot_panel, text="Download LOT", command=self.start_lot_download).grid(row=1, column=2, padx=(0, 7))
        ttk.Button(lot_panel, text="Buka Folder LOT", command=lambda: self.open_folder(self.get_lot_state_root())).grid(row=1, column=3)
        ttk.Label(
            lot_panel,
            text=r"Boleh masukkan kod selepas MuatTurunLotKadasterBerdigitCrop/ atau tampal pautan penuh. Fail ZIP akan dipindahkan ke LOT_KADASTER_BERDIGIT\NEGERI.",
            style="Panel.TLabel",
        ).grid(row=2, column=0, columnspan=4, sticky="w", pady=(6, 0))
        lot_panel.grid_columnconfigure(1, weight=1)

        action = tk.Frame(content, bg=BG)
        action.pack(fill="x", pady=(0, 5))
        ttk.Button(action, text="Stop Proses", command=self.stop_download).pack(side="left", padx=(0, 8))
        ttk.Label(action, textvariable=self.pa_status_var).pack(side="left")

        self.pa_log_box = tk.Text(content, height=7, bg=PANEL_2, fg=TEXT, insertbackground="white", wrap="word", relief="flat")
        self.pa_log_box.pack(fill="both", expand=True)

    def log(self, msg: str, target: str = "bm") -> None:
        box = self.pa_log_box if target == "pa" else self.log_box
        box.insert("end", msg + "\n")
        self._log_line_counts[target] = self._log_line_counts.get(target, 0) + 1
        if self._log_line_counts[target] > MAX_GUI_LOG_LINES:
            box.delete("1.0", "501.0")
            self._log_line_counts[target] -= 500
        box.see("end")

    def set_busy(self, thread: threading.Thread) -> None:
        self.worker_thread = thread
        thread.start()

    def is_busy(self) -> bool:
        return bool(self.worker_thread and self.worker_thread.is_alive())

    def load_database(self) -> None:
        try:
            with DB_FILE.open("r", encoding="utf-8-sig") as handle:
                loaded = json.load(handle)
            if not isinstance(loaded, list):
                raise ValueError("Database JSON mesti berbentuk senarai.")
            self.data = loaded
        except Exception as exc:
            messagebox.showerror("Database Error", f"Gagal membaca {DB_FILE.name}:\n{exc}")
            self.data = []
        states = sorted({str(item.get("negeri", "")).upper() for item in self.data if item.get("negeri")})
        self.state_combo["values"] = ["ALL"] + states
        self.state_var.set("ALL")
        self.apply_filter()
        self.log(f"Database dimuatkan: {len(self.data)} rekod.")

    def apply_filter(self) -> None:
        query = self.search_var.get().strip().lower()
        state = self.state_var.get().strip().upper()
        filtered: list[dict[str, Any]] = []
        for item in self.data:
            item_state = str(item.get("negeri", "UNKNOWN")).upper()
            haystack = " ".join(str(item.get(key, "")) for key in ["stesen", "negeri", "daerah", "bandar", "huraian", "productId"]).lower()
            final_name = station_to_final_name(item.get("stesen", ""), item.get("productId", "")).lower()
            if state != "ALL" and item_state != state:
                continue
            if query and query not in haystack and query not in final_name:
                continue
            filtered.append(item)
        self.filtered = filtered
        self.refresh_table()
        shown = min(len(self.filtered), TABLE_DISPLAY_LIMIT)
        extra = " — guna carian/negeri untuk kecilkan senarai" if len(self.filtered) > TABLE_DISPLAY_LIMIT else ""
        self.status_var.set(f"Paparan {shown} daripada {len(self.filtered)} hasil / {len(self.data)} rekod{extra}")

    def refresh_table(self) -> None:
        self.tree.delete(*self.tree.get_children())
        for index, item in enumerate(self.filtered[:TABLE_DISPLAY_LIMIT]):
            stesen = item.get("stesen", "")
            final = station_to_final_name(stesen, item.get("productId", "")) + ".pdf"
            self.tree.insert(
                "", "end", iid=str(index), values=(
                    item.get("no", index + 1), jenis_to_folder(item.get("jenis", "")), stesen, final,
                    item.get("negeri", ""), item.get("daerah", ""), item.get("productId", ""), item.get("jenis", ""),
                ),
            )

    def select_all_visible(self) -> None:
        children = self.tree.get_children()
        if children:
            self.tree.selection_set(children)
            self.status_var.set(f"{len(children)} rekod dipilih.")

    def save_current_settings(self) -> None:
        raw = str(self.output_dir_var.get() or "").strip()
        if raw:
            self.settings["output_root"] = raw
            save_settings(self.settings)

    def validate_output_root(self, show_message: bool = False) -> Path | None:
        try:
            root = self.get_output_root()
            if show_message:
                messagebox.showinfo("Folder Simpan", f"Folder simpan utama telah ditetapkan:\n\n{root}")
            return root
        except Exception as exc:
            if show_message:
                messagebox.showerror("Folder Simpan Tidak Sah", str(exc))
            return None

    def get_output_root(self) -> Path:
        raw = str(self.output_dir_var.get() or "").strip()
        if not raw:
            raw = str(DEFAULT_OUTPUT_ROOT)
            self.output_dir_var.set(raw)
        expanded = os.path.expandvars(raw)
        root = Path(expanded).expanduser()
        root.mkdir(parents=True, exist_ok=True)
        self.settings["output_root"] = str(root)
        save_settings(self.settings)
        return root

    def get_pa_state_root(self, output_root: Path | None = None, state: str | None = None) -> Path:
        root = output_root or self.get_output_root()
        selected_state = clean_folder(state or self.jupem_state_var.get())
        return root / "PA" / selected_state

    def get_lot_state_root(self, output_root: Path | None = None, state: str | None = None) -> Path:
        root = output_root or self.get_output_root()
        selected_state = clean_folder(state or self.jupem_state_var.get())
        return root / "LOT_KADASTER_BERDIGIT" / selected_state

    def browse_output(self) -> None:
        initial = str(self.output_dir_var.get() or DEFAULT_OUTPUT_ROOT)
        folder = filedialog.askdirectory(initialdir=initial)
        if folder:
            self.output_dir_var.set(folder)
            self.save_current_settings()

    def open_folder(self, path: Path) -> None:
        try:
            path = Path(path).expanduser()
            path.mkdir(parents=True, exist_ok=True)
            os.startfile(str(path))
        except Exception as exc:
            messagebox.showerror("Buka Folder", str(exc))

    def get_bm_items(self) -> list[dict[str, Any]]:
        if self.mode_var.get() == "selected":
            result: list[dict[str, Any]] = []
            for iid in self.tree.selection():
                try:
                    result.append(self.filtered[int(iid)])
                except (ValueError, IndexError):
                    pass
            return result
        return list(self.filtered)

    def start_bm_download(self) -> None:
        if self.is_busy():
            messagebox.showwarning("Sedang Berjalan", "Satu proses download masih berjalan.")
            return
        items = self.get_bm_items()
        if not items:
            messagebox.showinfo("Tiada Rekod", "Pilih rekod atau pastikan hasil carian tidak kosong.")
            return
        try:
            output_root = self.get_output_root()
        except Exception as exc:
            messagebox.showerror("Folder Simpan", str(exc))
            return
        self.stop_flag.clear()
        self.progress_var.set(0)
        thread = threading.Thread(target=self.bm_download_worker, args=(items, output_root), daemon=True)
        self.set_busy(thread)

    def bm_download_worker(self, items: list[dict[str, Any]], output_root: Path) -> None:
        output_root.mkdir(parents=True, exist_ok=True)
        log_csv = output_root / "download_log.csv"
        total = len(items)
        success = 0
        failed = 0

        with log_csv.open("a", newline="", encoding="utf-8-sig") as csv_file:
            writer = csv.writer(csv_file)
            if log_csv.stat().st_size == 0:
                writer.writerow(["time", "status", "stesen", "final_file", "negeri", "productId", "url", "message"])

            for index, item in enumerate(items, start=1):
                if self.stop_flag.is_set():
                    self.queue.put(("bm_log", "Proses dihentikan oleh pengguna."))
                    break
                url = str(item.get("downloadUrl", "")).strip()
                negeri = clean_folder(item.get("negeri", "UNKNOWN"))
                jenis_folder = jenis_to_folder(item.get("jenis", ""))
                final_base = station_to_final_name(item.get("stesen", ""), item.get("productId", ""))
                state_folder = output_root / jenis_folder / negeri
                state_folder.mkdir(parents=True, exist_ok=True)
                self.queue.put(("bm_status", f"Download {index}/{total}: {final_base}"))

                try:
                    if not url.lower().startswith(("http://", "https://")):
                        raise ValueError("URL download tidak sah.")
                    existing = list(state_folder.glob(f"{final_base}.*"))
                    if existing:
                        msg = f"SKIP (sudah ada): {jenis_folder}/{negeri}/{existing[0].name}"
                        writer.writerow([time.strftime("%Y-%m-%d %H:%M:%S"), "SKIPPED", item.get("stesen", ""), existing[0].name, f"{jenis_folder}/{negeri}", item.get("productId", ""), url, "File already exists"])
                        self.queue.put(("bm_log", msg))
                        self.queue.put(("bm_progress", index / total * 100))
                        continue

                    response = None
                    last_error: Exception | None = None
                    for attempt in range(1, 4):
                        try:
                            request = urllib.request.Request(url, headers={"User-Agent": "AZOBSS-JUPEM-Downloader/1.0"})
                            response = urllib.request.urlopen(request, timeout=60, context=SSL_CONTEXT)
                            break
                        except Exception as exc:
                            last_error = exc
                            if attempt < 3:
                                time.sleep(2)
                    if response is None:
                        raise last_error or RuntimeError("Download gagal selepas 3 percubaan.")

                    with response:
                        ext = extension_from_headers(response.headers, ".pdf")
                        final_path = state_folder / f"{final_base}{ext}"
                        temp_path = final_path.with_suffix(final_path.suffix + ".part")
                        with temp_path.open("wb") as output:
                            while not self.stop_flag.is_set():
                                chunk = response.read(128 * 1024)
                                if not chunk:
                                    break
                                output.write(chunk)
                        if self.stop_flag.is_set():
                            temp_path.unlink(missing_ok=True)
                            break
                        temp_path.replace(final_path)

                    success += 1
                    msg = f"OK: {jenis_folder}/{negeri}/{final_path.name}"
                    writer.writerow([time.strftime("%Y-%m-%d %H:%M:%S"), "OK", item.get("stesen", ""), final_path.name, f"{jenis_folder}/{negeri}", item.get("productId", ""), url, ""])
                    self.queue.put(("bm_log", msg))
                except Exception as exc:
                    failed += 1
                    msg = f"GAGAL: {final_base} - {exc}"
                    writer.writerow([time.strftime("%Y-%m-%d %H:%M:%S"), "FAILED", item.get("stesen", ""), "", f"{jenis_folder}/{negeri}", item.get("productId", ""), url, str(exc)])
                    self.queue.put(("bm_log", msg))
                self.queue.put(("bm_progress", index / total * 100))

        self.queue.put(("bm_status", f"Selesai. Berjaya: {success}, Gagal: {failed}. Folder: {output_root}"))
        self.queue.put(("worker_done", None))

    def open_pa_log(self) -> None:
        try:
            pa_state_root = self.get_pa_state_root()
            log_path = pa_state_root / "log.csv"
            pa_state_root.mkdir(parents=True, exist_ok=True)
            if not log_path.exists():
                with log_path.open("w", newline="", encoding="utf-8-sig") as handle:
                    csv.writer(handle).writerow([
                        "timestamp", "negeri", "pa_number", "status", "url",
                        "pdf_file", "tif_file", "size_bytes", "elapsed_seconds", "message",
                    ])
            os.startfile(str(log_path))
        except Exception as exc:
            messagebox.showerror("Buka log.csv", str(exc))

    @staticmethod
    def _parse_positive_int(value: str, field_name: str, allow_blank: bool = False) -> int | None:
        raw = str(value or "").strip()
        if not raw and allow_blank:
            return None
        digits = re.sub(r"\D", "", raw)
        if not digits:
            raise ValueError(f"{field_name} mesti mengandungi nombor.")
        number = int(digits)
        if number < 1:
            raise ValueError(f"{field_name} mesti sekurang-kurangnya 1.")
        return number

    def start_pa_range_download(self) -> None:
        if self.is_busy():
            messagebox.showwarning("Sedang Berjalan", "Satu proses download masih berjalan.")
            return
        try:
            start = self._parse_positive_int(self.pa_from_var.get(), "Dari PA", allow_blank=True) or 1
            end = self._parse_positive_int(self.pa_to_var.get(), "Hingga PA")
            delay = float(str(self.pa_delay_var.get()).strip().replace(",", "."))
            if delay < 0.5:
                raise ValueError("Jeda minimum ialah 0.5 saat untuk mengelakkan permintaan terlalu pantas ke server JUPEM.")
            if start > end:
                raise ValueError("Nombor Dari PA tidak boleh lebih besar daripada Hingga PA.")
        except ValueError as exc:
            messagebox.showwarning("Julat PA Tidak Sah", str(exc))
            return

        total = end - start + 1
        if total >= 500:
            ok = messagebox.askyesno(
                "Sahkan Download Julat Besar",
                f"Software akan memproses {total:,} nombor PA, daripada PA{start} hingga PA{end}.\n\n"
                "Proses ini mungkin mengambil masa sangat lama dan berjalan satu demi satu. Fail yang sudah ada akan dilangkau.\n\nTeruskan?",
            )
            if not ok:
                return

        try:
            output_root = self.get_output_root()
        except Exception as exc:
            messagebox.showerror("Folder Simpan", str(exc))
            return
        self.stop_flag.clear()
        self.pa_progress_var.set(0)
        state = self.jupem_state_var.get().strip()
        thread = threading.Thread(
            target=self.pa_range_download_worker,
            args=(start, end, state, delay, output_root),
            daemon=True,
        )
        self.set_busy(thread)

    @staticmethod
    def _existing_pa_files(number: int, pa_state_root: Path) -> tuple[Path | None, Path | None]:
        base = f"PA{number}"
        pdf_folder = pa_state_root / "PDF"
        tif_folder = pa_state_root / "TIF"
        pdf_candidates = [
            pdf_folder / f"{base}.pdf", pdf_folder / f"{base}.PDF",
            pa_state_root / f"{base}.pdf", pa_state_root / f"{base}.PDF",
        ]
        tif_candidates = [
            tif_folder / f"{base}.TIF", tif_folder / f"{base}.tif",
            pa_state_root / f"{base}.TIF", pa_state_root / f"{base}.tif",
        ]
        pdf_path = next((path for path in pdf_candidates if path.exists()), None)
        tif_path = next((path for path in tif_candidates if path.exists()), None)
        return pdf_path, tif_path

    @staticmethod
    def _classify_pa_payload(first_chunk: bytes, content_type: str) -> str:
        head = first_chunk[:512].lstrip()
        lower_type = str(content_type or "").lower()
        if first_chunk.startswith((b"II*\x00", b"MM\x00*", b"II+\x00", b"MM\x00+")):
            return "tif"
        if head.startswith(b"%PDF-"):
            return "pdf"
        if "text/html" in lower_type or head.startswith((b"<!DOCTYPE", b"<html", b"<HTML", b"<?xml")):
            text = first_chunk[:16384].decode("utf-8", errors="ignore").lower()
            if any(token in text for token in ("login", "log masuk", "signin", "authentication", "session")):
                return "auth"
            return "not_found"
        if "tiff" in lower_type or "tif" in lower_type:
            return "tif"
        if "pdf" in lower_type:
            return "pdf"
        return "invalid"

    def pa_range_download_worker(self, start: int, end: int, state: str, delay: float, output_root: Path) -> None:
        try:
            self._pa_range_download_worker(start, end, state, delay, output_root)
        except Exception as exc:
            self.queue.put(("pa_log", f"RALAT JULAT PA: {exc}"))
            self.queue.put(("pa_status", "Proses julat PA gagal."))
            self.queue.put(("popup_error", ("Ralat Julat PA", str(exc))))
        finally:
            self.queue.put(("worker_done", None))

    def _pa_range_download_worker(self, start: int, end: int, state: str, delay: float, output_root: Path) -> None:
        pa_state_root = self.get_pa_state_root(output_root, state)
        pdf_folder = pa_state_root / "PDF"
        tif_folder = pa_state_root / "TIF"
        temp_folder = pa_state_root / ".temp"
        pdf_folder.mkdir(parents=True, exist_ok=True)
        tif_folder.mkdir(parents=True, exist_ok=True)
        temp_folder.mkdir(parents=True, exist_ok=True)
        log_path = pa_state_root / "log.csv"
        total = end - start + 1
        counts = {"downloaded": 0, "skipped": 0, "not_found": 0, "failed": 0}
        consecutive_auth = 0
        consecutive_network_failures = 0
        encoded_state = urllib.parse.quote(state, safe="")

        with log_path.open("a", newline="", encoding="utf-8-sig") as log_file:
            writer = csv.writer(log_file)
            if log_path.stat().st_size == 0:
                writer.writerow([
                    "timestamp", "negeri", "pa_number", "status", "url",
                    "pdf_file", "tif_file", "size_bytes", "elapsed_seconds", "message",
                ])
                log_file.flush()

            for index, number in enumerate(range(start, end + 1), start=1):
                if self.stop_flag.is_set():
                    writer.writerow([time.strftime("%Y-%m-%d %H:%M:%S"), state, number, "STOPPED", "", "", "", "", "", "Dihentikan oleh pengguna"])
                    log_file.flush()
                    self.queue.put(("pa_log", f"STOP: proses dihentikan pada PA{number}."))
                    break

                item_started = time.time()
                label = f"PA{number}"
                url = f"https://ebiz.jupem.gov.my/MuatTurunPembelian/MuatTurunPelanAkui?noPa={label}.TIF&negeri={encoded_state}"
                should_update_gui = (
                    total <= 1000 or index <= 20 or index == total or index % GUI_RANGE_UPDATE_INTERVAL == 0
                )
                if should_update_gui:
                    self.queue.put(("pa_status", f"{index:,}/{total:,} — Memproses {label} ({state})"))

                existing_pdf, existing_tif = self._existing_pa_files(number, pa_state_root)
                if existing_pdf or existing_tif:
                    counts["skipped"] += 1
                    message = "Fail sudah ada"
                    writer.writerow([
                        time.strftime("%Y-%m-%d %H:%M:%S"), state, number, "SKIPPED_EXISTS", url,
                        str(existing_pdf or ""), str(existing_tif or ""), "", f"{time.time()-item_started:.2f}", message,
                    ])
                    log_file.flush()
                    if should_update_gui:
                        self.queue.put(("pa_log", f"SKIP: {label} sudah ada."))
                        self.queue.put(("pa_progress", index / total * 100))
                    continue

                temp_tif = temp_folder / f"{label}.TIF.part"
                temp_pdf = temp_folder / f"{label}.PDF.part"
                final_root_tif = temp_folder / f"{label}.TIF"
                final_pdf = pdf_folder / f"{label}.pdf"
                status = "FAILED"
                message = ""
                size_bytes = 0
                written_path: Path | None = None

                try:
                    response = None
                    last_error: Exception | None = None
                    for attempt in range(1, 3):
                        try:
                            request = urllib.request.Request(
                                url,
                                headers={
                                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/142 Safari/537.36",
                                    "Accept": "image/tiff,image/*,application/pdf,application/octet-stream,*/*;q=0.8",
                                    "Referer": "https://ebiz.jupem.gov.my/",
                                    "Cache-Control": "no-cache",
                                },
                            )
                            response = urllib.request.urlopen(request, timeout=25, context=SSL_CONTEXT)
                            break
                        except urllib.error.HTTPError as exc:
                            if exc.code in (404, 410):
                                status = "NOT_FOUND"
                                message = f"HTTP {exc.code}"
                                response = None
                                last_error = None
                                break
                            if exc.code in (401, 403):
                                status = "AUTH_REQUIRED"
                                message = f"HTTP {exc.code}: login/sesi JUPEM diperlukan"
                                response = None
                                last_error = None
                                break
                            last_error = exc
                        except Exception as exc:
                            last_error = exc
                        if attempt < 2:
                            time.sleep(1.0)

                    if status in {"NOT_FOUND", "AUTH_REQUIRED"}:
                        pass
                    elif response is None:
                        raise last_error or RuntimeError("Tiada respons daripada server.")
                    else:
                        with response:
                            first_chunk = response.read(128 * 1024)
                            payload_kind = self._classify_pa_payload(first_chunk, response.headers.get("Content-Type", ""))
                            if payload_kind == "auth":
                                status = "AUTH_REQUIRED"
                                message = "Server memulangkan halaman login/sesi. Log masuk JUPEM mungkin diperlukan."
                            elif payload_kind in {"not_found", "invalid"}:
                                status = "NOT_FOUND"
                                message = f"Tiada fail TIF/PDF sah (Content-Type: {response.headers.get('Content-Type', '')})"
                            else:
                                target_part = temp_pdf if payload_kind == "pdf" else temp_tif
                                target_part.unlink(missing_ok=True)
                                with target_part.open("wb") as output:
                                    output.write(first_chunk)
                                    size_bytes += len(first_chunk)
                                    while not self.stop_flag.is_set():
                                        chunk = response.read(256 * 1024)
                                        if not chunk:
                                            break
                                        output.write(chunk)
                                        size_bytes += len(chunk)
                                if self.stop_flag.is_set():
                                    target_part.unlink(missing_ok=True)
                                    status = "STOPPED"
                                    message = "Dihentikan semasa download"
                                elif size_bytes <= 0:
                                    target_part.unlink(missing_ok=True)
                                    status = "NOT_FOUND"
                                    message = "Respons kosong"
                                elif payload_kind == "pdf":
                                    target_part.replace(final_pdf)
                                    written_path = final_pdf
                                    status = "DOWNLOADED_PDF"
                                    message = "Server memberi PDF terus"
                                else:
                                    target_part.replace(final_root_tif)
                                    written_path = final_root_tif
                                    ok, result = convert_tif_to_pdf(final_root_tif, pdf_folder, tif_folder)
                                    if ok:
                                        final_pdf = Path(result)
                                        written_path = final_pdf
                                        status = "DOWNLOADED"
                                        message = "TIF berjaya ditukar kepada PDF"
                                    else:
                                        status = "TIF_ONLY"
                                        message = f"TIF berjaya tetapi convert PDF gagal: {result}"

                    if status in {"DOWNLOADED", "DOWNLOADED_PDF", "TIF_ONLY"}:
                        counts["downloaded"] += 1
                        consecutive_auth = 0
                        consecutive_network_failures = 0
                        self.queue.put(("pa_log", f"OK: {label} — {status}."))
                    elif status == "NOT_FOUND":
                        counts["not_found"] += 1
                        consecutive_auth = 0
                        consecutive_network_failures = 0
                        self.queue.put(("pa_log", f"TIADA: {label}."))
                    elif status == "AUTH_REQUIRED":
                        counts["failed"] += 1
                        consecutive_auth += 1
                        consecutive_network_failures = 0
                        self.queue.put(("pa_log", f"SESI/LOGIN: {label} — {message}"))
                    elif status == "STOPPED":
                        self.queue.put(("pa_log", f"STOP: {label}."))
                    else:
                        counts["failed"] += 1
                        self.queue.put(("pa_log", f"GAGAL: {label} — {message or status}"))

                except Exception as exc:
                    counts["failed"] += 1
                    consecutive_auth = 0
                    consecutive_network_failures += 1
                    status = "FAILED"
                    message = str(exc)
                    temp_tif.unlink(missing_ok=True)
                    temp_pdf.unlink(missing_ok=True)
                    self.queue.put(("pa_log", f"GAGAL: {label} — {exc}"))

                current_pdf, current_tif = self._existing_pa_files(number, pa_state_root)
                writer.writerow([
                    time.strftime("%Y-%m-%d %H:%M:%S"), state, number, status, url,
                    str(current_pdf or (written_path if written_path and written_path.suffix.lower() == ".pdf" else "")),
                    str(current_tif or (written_path if written_path and written_path.suffix.lower() in {".tif", ".tiff"} else "")),
                    size_bytes, f"{time.time()-item_started:.2f}", message,
                ])
                log_file.flush()
                if should_update_gui:
                    self.queue.put(("pa_progress", index / total * 100))

                if status == "STOPPED" or self.stop_flag.is_set():
                    break
                if consecutive_auth >= 3:
                    self.queue.put(("popup_warning", (
                        "Sesi JUPEM Diperlukan",
                        "Tiga respons berturut-turut menunjukkan halaman login/sesi, bukan fail PA. Proses julat dihentikan untuk mengelakkan jutaan permintaan gagal. Log masuk JUPEM atau uji PA tunggal melalui Edge dahulu.",
                    )))
                    break
                if consecutive_network_failures >= 10:
                    self.queue.put(("popup_warning", (
                        "Server Tidak Dapat Dihubungi",
                        "Sepuluh kegagalan rangkaian berturut-turut dikesan. Proses julat dihentikan. Semak internet/server JUPEM dan sambung semula; fail sedia ada akan dilangkau.",
                    )))
                    break
                if delay:
                    time.sleep(delay)

        try:
            temp_folder.rmdir()
        except OSError:
            pass

        summary = (
            f"Julat selesai/dihentikan. Berjaya: {counts['downloaded']:,}, "
            f"Skip: {counts['skipped']:,}, Tiada: {counts['not_found']:,}, Gagal: {counts['failed']:,}. "
            f"Log: {log_path}"
        )
        self.queue.put(("pa_status", summary))
        self.queue.put(("pa_log", summary))

    def start_pa_download(self) -> None:
        number = extract_pa_number(self.pa_var.get())
        if not number:
            messagebox.showwarning("Nombor PA", "Masukkan nombor PA atau pautan PA.")
            return
        self.start_jupem_download("pa", number)

    def start_lot_download(self) -> None:
        code = extract_lot_code(self.lot_var.get())
        if not code:
            messagebox.showwarning("Kod LOT", "Masukkan kod atau pautan Lot Kadaster Berdigit.")
            return
        self.start_jupem_download("lot", code)

    def start_jupem_download(self, kind: str, value: str) -> None:
        if self.is_busy():
            messagebox.showwarning("Sedang Berjalan", "Satu proses download masih berjalan.")
            return
        edge = find_edge()
        if edge is None:
            messagebox.showerror("Microsoft Edge", "Microsoft Edge tidak ditemui pada komputer ini.")
            return
        try:
            output_root = self.get_output_root()
        except Exception as exc:
            messagebox.showerror("Folder Simpan", str(exc))
            return
        self.stop_flag.clear()
        state = self.jupem_state_var.get().strip()
        thread = threading.Thread(target=self.jupem_download_worker, args=(kind, value, state, edge, output_root), daemon=True)
        self.set_busy(thread)

    def jupem_download_worker(self, kind: str, value: str, state: str, edge: Path, output_root: Path) -> None:
        try:
            DEFAULT_DOWNLOADS.mkdir(parents=True, exist_ok=True)
            encoded_state = urllib.parse.quote(state, safe="")
            if kind == "pa":
                filename_prefix = f"PA{value}"
                url = f"https://ebiz.jupem.gov.my/MuatTurunPembelian/MuatTurunPelanAkui?noPa=PA{value}.TIF&negeri={encoded_state}"
                suffix = ".tif"
                target_folder = self.get_pa_state_root(output_root, state)
                label = f"PA{value}"
            else:
                safe_code = urllib.parse.quote(value, safe="-_.~")
                filename_prefix = value
                url = f"https://ebiz.jupem.gov.my/MuatTurunPembelian/MuatTurunLotKadasterBerdigitCrop/{safe_code}?negeri={encoded_state}"
                suffix = ".zip"
                target_folder = self.get_lot_state_root(output_root, state)
                label = value

            before = file_snapshot(DEFAULT_DOWNLOADS, suffix)
            started_at = time.time()
            self.queue.put(("pa_log", f"Membuka Edge: {url}"))
            self.queue.put(("pa_status", f"Membuka pautan {label}..."))
            subprocess.Popen([str(edge), url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

            def status_callback(text: str) -> None:
                self.queue.put(("pa_status", text))

            downloaded = wait_for_browser_download(
                DEFAULT_DOWNLOADS, suffix, before, started_at, filename_prefix,
                self.stop_flag, status_callback,
            )
            if self.stop_flag.is_set():
                self.queue.put(("pa_log", "Proses dihentikan oleh pengguna."))
                return
            if downloaded is None:
                self.queue.put(("pa_status", "Fail belum dapat dikesan."))
                self.queue.put(("popup_warning", (
                    "Download Belum Dikesan",
                    "Fail tidak ditemui dalam folder Downloads selepas tempoh menunggu.\n\nPastikan Edge tidak meminta login, pengesahan atau pilihan lokasi Save As. Selepas selesai secara manual, cuba semula.",
                )))
                return

            target_folder.mkdir(parents=True, exist_ok=True)
            normalized_name = f"PA{value}.TIF" if kind == "pa" else downloaded.name
            destination = unique_path(target_folder / normalized_name)
            shutil.move(str(downloaded), str(destination))
            self.queue.put(("pa_log", f"Fail dipindahkan: {destination}"))

            if kind == "pa":
                self.queue.put(("pa_status", "Menukar TIF kepada PDF..."))
                pdf_folder = target_folder / "PDF"
                tif_folder = target_folder / "TIF"
                ok, result = convert_tif_to_pdf(destination, pdf_folder, tif_folder)
                if ok:
                    self.queue.put(("pa_log", f"PDF berjaya: {result}"))
                    self.queue.put(("pa_status", f"Selesai: {Path(result).name}"))
                    self.queue.put(("popup_info", ("PA Selesai", f"PA{value} berjaya dimuat turun dan ditukar kepada PDF.\n\n{result}")))
                else:
                    self.queue.put(("pa_log", f"TIF berjaya, tetapi convert PDF gagal: {result}"))
                    self.queue.put(("pa_status", "TIF berjaya; convert PDF gagal."))
                    self.queue.put(("popup_warning", ("Convert PDF Gagal", f"Fail TIF telah disimpan, tetapi PDF gagal dihasilkan.\n\n{result}")))
            else:
                self.queue.put(("pa_status", f"Selesai: {destination.name}"))
                self.queue.put(("popup_info", ("LOT Selesai", f"Lot Kadaster berjaya dimuat turun.\n\n{destination}")))
        except Exception as exc:
            self.queue.put(("pa_log", f"GAGAL: {exc}"))
            self.queue.put(("pa_status", "Proses gagal."))
            self.queue.put(("popup_error", ("Ralat Download", str(exc))))
        finally:
            self.queue.put(("worker_done", None))

    def stop_download(self) -> None:
        self.stop_flag.set()
        self.status_var.set("Menghentikan proses...")
        self.pa_status_var.set("Menghentikan proses...")

    def process_queue(self) -> None:
        try:
            while True:
                msg_type, payload = self.queue.get_nowait()
                if msg_type == "bm_log":
                    self.log(str(payload), "bm")
                elif msg_type == "pa_log":
                    self.log(str(payload), "pa")
                elif msg_type == "bm_status":
                    self.status_var.set(str(payload))
                elif msg_type == "pa_status":
                    self.pa_status_var.set(str(payload))
                elif msg_type == "bm_progress":
                    self.progress_var.set(float(payload))
                elif msg_type == "pa_progress":
                    self.pa_progress_var.set(float(payload))
                elif msg_type == "popup_info":
                    messagebox.showinfo(payload[0], payload[1])
                elif msg_type == "popup_warning":
                    messagebox.showwarning(payload[0], payload[1])
                elif msg_type == "popup_error":
                    messagebox.showerror(payload[0], payload[1])
                elif msg_type == "worker_done":
                    self.worker_thread = None
        except Empty:
            pass
        self.after(150, self.process_queue)

    def on_close(self) -> None:
        self.stop_flag.set()
        self.save_current_settings()
        self.destroy()


if __name__ == "__main__":
    app = DownloaderApp()
    app.mainloop()
