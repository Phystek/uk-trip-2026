#!/usr/bin/env python3
"""Fetch the trip spreadsheet and build the static site.

  python scripts/build.py fetch [--from-dir DIR]   # Google Sheet -> data/trip.json
  python scripts/build.py render                   # data/trip.json + site/ -> _site/

`fetch` only rewrites data/trip.json when the sheet's content actually changed,
so `git diff --quiet data/` tells the workflow whether a rebuild is needed.
Only the Python standard library is used.
"""
import csv
import hashlib
import io
import json
import re
import shutil
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
DATA_FILE = ROOT / "data" / "trip.json"
SITE_SRC = ROOT / "site"
SITE_OUT = ROOT / "_site"

MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}


def fetch_csv(gid):
    pub = CONFIG.get("publishedId", "").strip()
    if pub:
        # "File > Share > Publish to web" link: the sheet itself can stay private.
        url = (f"https://docs.google.com/spreadsheets/d/e/{pub}"
               f"/pub?gid={gid}&single=true&output=csv")
    else:
        url = (f"https://docs.google.com/spreadsheets/d/{CONFIG['spreadsheetId']}"
               f"/export?format=csv&gid={gid}")
    req = urllib.request.Request(url, headers={"User-Agent": "trip-itinerary-builder"})
    try:
        resp = urllib.request.urlopen(req, timeout=60)
    except urllib.error.HTTPError as e:
        raise SystemExit(
            f"Google returned HTTP {e.code} for tab gid={gid}. The sheet is not readable without "
            "signing in: publish the tabs (File > Share > Publish to web) and put the ID from the "
            "published link into config.json as publishedId.")
    with resp:
        body = resp.read().decode("utf-8")
        ctype = resp.headers.get("Content-Type", "")
    if "text/csv" not in ctype:
        # A sign-in page comes back as HTML when the sheet isn't shared by link.
        raise SystemExit(f"Sheet tab gid={gid} did not return CSV (got {ctype!r}). "
                         "Is the sheet shared as 'Anyone with the link can view'?")
    return body


def parse_date(text):
    """'9 Dec 2026' / '09/12/2026' / '2026-12-09' -> '2026-12-09' (or None)."""
    t = (text or "").strip()
    m = re.match(r"^(\d{1,2})[\s-]+([A-Za-z]{3,})[\s-]+(\d{4})$", t)
    if m and m.group(2)[:3].lower() in MONTHS:
        return f"{int(m.group(3)):04d}-{MONTHS[m.group(2)[:3].lower()]:02d}-{int(m.group(1)):02d}"
    m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})$", t)  # UK/AU style d/m/y
    if m:
        return f"{int(m.group(3)):04d}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})$", t)
    if m:
        return t
    return None


def table(text):
    """CSV text -> {columns, rows}; drops blank rows, blank columns and hidden columns."""
    rows = list(csv.reader(io.StringIO(text)))
    if not rows:
        return {"columns": [], "rows": []}
    header = [h.strip() for h in rows[0]]
    hidden = {h.lower() for h in CONFIG.get("hiddenColumns", [])}
    keep = [i for i, h in enumerate(header) if h and h.lower() not in hidden]
    out = []
    for n, r in enumerate(rows[1:], start=2):
        r = r + [""] * (len(header) - len(r))
        rec = {header[i]: r[i].strip() for i in keep}
        if any(v for v in rec.values()):
            rec["_row"] = n  # sheet row number, for "Edit in sheet" links
            out.append(rec)
    return {"columns": [header[i] for i in keep], "rows": out}


def first_key(columns, *patterns):
    for p in patterns:
        for c in columns:
            if re.search(p, c, re.I):
                return c
    return None


def build_daily(t):
    cols = t["columns"]
    date_col = first_key(cols, r"^date$", r"date")
    days = []
    for rec in t["rows"]:
        row = rec.pop("_row", None)
        iso = parse_date(rec.get(date_col, "")) if date_col else None
        if not iso:
            continue  # skips the colour "Key:" row and any notes below the table
        days.append({"date": iso, "row": row, "fields": rec})
    days.sort(key=lambda d: d["date"])
    return {"columns": cols, "dateColumn": date_col, "days": days}


def build_rows_with_dates(t):
    """Transport / accommodation / activities: keep rows that look like real entries."""
    cols = t["columns"]
    date_col = first_key(cols, r"^date$", r"check-?in", r"date")
    rows = []
    for rec in t["rows"]:
        rec.pop("_row", None)
        # Ignore summary rows like ',Total nights,0' that have no date.
        if date_col and not parse_date(rec.get(date_col, "")):
            continue
        rec = dict(rec)
        if date_col:
            rec["_date"] = parse_date(rec[date_col])
        rows.append(rec)
    rows.sort(key=lambda r: r.get("_date") or "")
    return {"columns": cols, "dateColumn": date_col, "rows": rows}


def build_todo(t):
    cols = t["columns"]
    done_col = first_key(cols, r"done")
    task_col = first_key(cols, r"task")
    items = []
    for rec in t["rows"]:
        rec.pop("_row", None)
        if task_col and not rec.get(task_col):
            continue  # unticked empty checkbox rows
        items.append(rec)
    return {"columns": cols, "doneColumn": done_col, "taskColumn": task_col, "rows": items}


BUILDERS = {
    "daily": build_daily,
    "transport": build_rows_with_dates,
    "accommodation": build_rows_with_dates,
    "activities": build_rows_with_dates,
    "todo": build_todo,
}


def cmd_fetch(from_dir=None):
    sections = {}
    for key, tab in CONFIG["tabs"].items():
        if from_dir:
            text = (Path(from_dir) / f"{key}.csv").read_text(encoding="utf-8")
        else:
            text = fetch_csv(tab["gid"])
        sections[key] = {"name": tab["name"], **BUILDERS[key](table(text))}

    if not sections["daily"]["days"]:
        raise SystemExit("No dated rows found in the daily itinerary; refusing to publish an empty page.")

    content_hash = hashlib.sha256(
        json.dumps(sections, sort_keys=True, ensure_ascii=False).encode()).hexdigest()

    old = json.loads(DATA_FILE.read_text(encoding="utf-8")) if DATA_FILE.exists() else {}
    if old.get("contentHash") == content_hash:
        print("No changes in the spreadsheet.")
        return

    data = {
        "title": CONFIG.get("title", "Trip itinerary"),
        "homeTimeZone": CONFIG.get("homeTimeZone", "Europe/London"),
        "lastChanged": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "contentHash": content_hash,
        "sections": sections,
    }
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    DATA_FILE.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Spreadsheet changed; wrote {DATA_FILE.relative_to(ROOT)}")


def cmd_render():
    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    # Page settings from config.json, added at render time so they never count as a sheet change.
    data["settings"] = {
        "sheetUrl": f"https://docs.google.com/spreadsheets/d/{CONFIG['spreadsheetId']}/edit",
        "tabGids": {k: v["gid"] for k, v in CONFIG["tabs"].items()},
        "weather": CONFIG.get("weather"),
        "airportHoursBefore": CONFIG.get("airportHoursBefore", 3),
    }
    if SITE_OUT.exists():
        shutil.rmtree(SITE_OUT)
    shutil.copytree(SITE_SRC, SITE_OUT)
    page = (SITE_OUT / "index.html").read_text(encoding="utf-8")
    # Inline the data so the page is a single self-contained file (works offline once loaded).
    blob = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    page = page.replace("{{TITLE}}", data["title"].replace("&", "&amp;").replace("<", "&lt;"))
    page = page.replace("{{TRIP_DATA}}", blob)
    (SITE_OUT / "index.html").write_text(page, encoding="utf-8")
    shutil.copy(DATA_FILE, SITE_OUT / "trip.json")
    print(f"Rendered {SITE_OUT.relative_to(ROOT)}/index.html")


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["fetch"]:
        cmd_fetch(args[2] if args[1:2] == ["--from-dir"] else None)
    elif args[:1] == ["render"]:
        cmd_render()
    else:
        raise SystemExit(__doc__)
