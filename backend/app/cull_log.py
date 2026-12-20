"""Per-cull run logs: what AI ran, with counts, and every decision.

One JSON file per cull run under DATA_DIR/cull_logs/. The UI lists runs,
shows an analysis summary, and exports txt/json/csv. Local only, like
everything else in CullStudio.
"""
from __future__ import annotations

import csv
import io
import json
import platform
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from . import config

LOG_DIR = config.DATA_DIR / "cull_logs"


def _safe_id(value: str) -> str:
    return "".join(c for c in value if c.isalnum() or c in "-_")[:80]


def record_cull_run(
    *,
    album_id: int,
    album_name: str,
    kind: str,
    settings: Dict[str, Any],
    ai_runtime: Dict[str, Any],
    features: List[Dict[str, Any]],
    decisions: List[Dict[str, Any]],
    duration_sec: Optional[float] = None,
) -> Optional[Path]:
    try:
        LOG_DIR.mkdir(parents=True, exist_ok=True)
        now = datetime.now(timezone.utc)
        run_id = f"{now.strftime('%Y%m%dT%H%M%S')}-album{album_id}-{int(time.time() * 1000) % 100000:05d}"
        by_id = {int(f["id"]): f for f in features if f.get("id") is not None}
        photos = []
        for d in decisions:
            f = by_id.get(int(d.get("photo_id", -1)), {})
            photos.append({
                "photo_id": d.get("photo_id"),
                "file_name": f.get("file_name"),
                "category": d.get("category") or f.get("detected_category"),
                "category_confidence": f.get("detected_category_confidence"),
                "face_count": f.get("face_count"),
                "has_person": f.get("has_person"),
                "score": d.get("score"),
                "decision": d.get("ai_status"),
                "reason": d.get("decision_reason"),
                "stack_id": d.get("stack_id"),
                "is_stack_key": d.get("is_stack_key"),
            })
        clip_loaded = bool(ai_runtime.get("clip_loaded"))
        record = {
            "run_id": run_id,
            "kind": kind,
            "album_id": album_id,
            "album_name": album_name,
            "started_at": now.isoformat(),
            "duration_sec": duration_sec,
            "platform": platform.platform(),
            "settings": settings,
            "ai_runtime": ai_runtime,
            "ai_usage": {
                "clip_scene_model": {
                    "model": ai_runtime.get("clip_model"),
                    "loaded": clip_loaded,
                    "error": ai_runtime.get("clip_error"),
                    "photos_classified": len(photos) if clip_loaded else 0,
                    "photos_fallback": 0 if clip_loaded else len(photos),
                },
                "face_landmarker": {
                    "cached": ai_runtime.get("face_landmarker_cached"),
                    "photos_with_faces": sum(1 for p in photos if (p["face_count"] or 0) > 0),
                    "faces_detected": sum(int(p["face_count"] or 0) for p in photos),
                },
                "photos_analyzed": len(photos),
            },
            "summary": {
                "total": len(photos),
                "decisions": dict(Counter(str(p["decision"]) for p in photos)),
                "categories": dict(Counter(str(p["category"]) for p in photos)),
                "stacks": len({p["stack_id"] for p in photos if p["stack_id"] is not None}),
            },
            "photos": photos,
        }
        path = LOG_DIR / f"{run_id}.json"
        path.write_text(json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8")
        return path
    except Exception:
        return None  # logging must never break a cull


def list_cull_runs() -> List[Dict[str, Any]]:
    if not LOG_DIR.is_dir():
        return []
    runs = []
    for path in sorted(LOG_DIR.glob("*.json"), reverse=True):
        try:
            r = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            continue
        runs.append({k: r.get(k) for k in ("run_id", "kind", "album_id", "album_name", "started_at", "duration_sec", "summary", "ai_usage")})
    return runs


def get_cull_run(run_id: str) -> Optional[Dict[str, Any]]:
    path = LOG_DIR / f"{_safe_id(run_id)}.json"
    if not path.is_file():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def render_txt(r: Dict[str, Any]) -> str:
    lines = [
        f"CullStudio cull log — {r.get('album_name')} (album {r.get('album_id')})",
        f"Run: {r.get('run_id')}  Kind: {r.get('kind')}  At: {r.get('started_at')}",
        f"Platform: {r.get('platform')}  Duration: {r.get('duration_sec')}",
        f"Settings: {json.dumps(r.get('settings'), ensure_ascii=False)}",
        f"AI runtime: {json.dumps(r.get('ai_runtime'), ensure_ascii=False)}",
        f"AI usage: {json.dumps(r.get('ai_usage'), ensure_ascii=False)}",
        f"Summary: {json.dumps(r.get('summary'), ensure_ascii=False)}",
        "",
        "Per-photo decisions:",
    ]
    for p in r.get("photos", []):
        lines.append(f"{p.get('file_name')} | {p.get('category')} | faces={p.get('face_count')} | score={p.get('score')} | {p.get('decision')} | {p.get('reason')}")
    return "\n".join(lines) + "\n"


def render_csv(r: Dict[str, Any]) -> str:
    buf = io.StringIO()
    fields = ["photo_id", "file_name", "category", "category_confidence", "face_count", "has_person", "score", "decision", "reason", "stack_id", "is_stack_key"]
    writer = csv.DictWriter(buf, fieldnames=fields)
    writer.writeheader()
    for p in r.get("photos", []):
        row = {}
        for k in fields:
            value = p.get(k)
            # Spreadsheet formula injection: a file named "=cmd|..."
            # must stay text when the CSV is opened in Excel/Sheets.
            if isinstance(value, str) and value[:1] in ("=", "+", "-", "@", "\t", "\r"):
                value = "'" + value
            row[k] = value
        writer.writerow(row)
    return buf.getvalue()


# --- Easy-to-read report -------------------------------------------------
# Plain-language version of the same run, for humans. The technical
# TXT/JSON/CSV exports above are unchanged and remain available.

_DECISION_LABELS = {
    "selected": "Keepers",
    "duplicate": "Duplicates",
    "blurry": "Blurry / out of focus",
    "closed_eyes": "Closed eyes",
    "bad_exposure": "Bad exposure",
    "accidental": "Accidental shots",
    "pending": "Not decided",
}

_CATEGORY_LABELS = {
    "portrait": "Portrait",
    "wedding_event": "Wedding",
    "landscape": "Landscape",
    "sports_action": "Sports / action",
    "product": "Product",
    "accidental": "Accidental",
}


def _plain_date(value: Any) -> str:
    try:
        return datetime.fromisoformat(str(value)).strftime("%d %b %Y, %H:%M UTC")
    except Exception:
        return str(value or "unknown date")


def _plain_duration(value: Any) -> str:
    try:
        seconds = float(value)
    except (TypeError, ValueError):
        return "unknown"
    if seconds < 60:
        return f"{seconds:.0f} seconds"
    return f"{int(seconds // 60)} min {int(seconds % 60)} sec"


def _photo_line(p: Dict[str, Any]) -> str:
    parts = [_CATEGORY_LABELS.get(str(p.get("category")), str(p.get("category") or "Unknown scene"))]
    if p.get("score") is not None:
        parts.append(f"score {float(p['score']):.0f}/100")
    faces = int(p.get("face_count") or 0)
    parts.append("1 face" if faces == 1 else f"{faces} faces")
    line = f"  {p.get('file_name')} — {', '.join(parts)}"
    if p.get("reason"):
        line += f"\n      {p['reason']}"
    return line


def render_report(r: Dict[str, Any]) -> str:
    """Human-readable report of one cull run (same data as the raw log)."""
    photos = r.get("photos", [])
    summary = r.get("summary", {}) or {}
    decisions = summary.get("decisions", {}) or {}
    categories = summary.get("categories", {}) or {}
    total = int(summary.get("total") or len(photos))
    keepers = int(decisions.get("selected") or 0)
    rejected = total - keepers
    clip = (r.get("ai_usage", {}) or {}).get("clip_scene_model", {}) or {}
    face_info = (r.get("ai_usage", {}) or {}).get("face_landmarker", {}) or {}

    def pct(n: int) -> str:
        return f"{(100.0 * n / total):.0f}%" if total else "0%"

    lines = [
        "CullStudio — Easy report",
        "=" * 40,
        f"Album : {r.get('album_name')}",
        f"Date  : {_plain_date(r.get('started_at'))}",
        f"Took  : {_plain_duration(r.get('duration_sec'))}",
        "",
        "RESULT",
        "-" * 40,
        f"Photos checked : {total}",
        f"Keepers        : {keepers} ({pct(keepers)})",
        f"Rejected       : {rejected} ({pct(rejected)})",
        f"Duplicate stacks: {summary.get('stacks', 0)}",
        "",
        "WHY PHOTOS WERE REJECTED",
        "-" * 40,
    ]
    rejected_reasons = [(k, v) for k, v in decisions.items() if k != "selected"]
    if rejected_reasons:
        for key, count in sorted(rejected_reasons, key=lambda kv: -int(kv[1])):
            lines.append(f"  {_DECISION_LABELS.get(str(key), str(key))}: {count}")
    else:
        lines.append("  Nothing was rejected.")
    lines += ["", "SCENES FOUND", "-" * 40]
    for key, count in sorted(categories.items(), key=lambda kv: -int(kv[1])):
        lines.append(f"  {_CATEGORY_LABELS.get(str(key), str(key))}: {count}")
    lines += ["", "AI USED", "-" * 40]
    if clip.get("loaded"):
        lines.append(f"  Scene AI: worked — classified {clip.get('photos_classified', 0)} photos")
    else:
        lines.append("  Scene AI: unavailable — basic mode was used")
        if clip.get("error"):
            lines.append(f"    Reason: {clip['error']}")
        lines.append(f"    Photos using basic mode: {clip.get('photos_fallback', 0)}")
    lines.append(
        f"  Faces: {face_info.get('faces_detected', 0)} face(s) in "
        f"{face_info.get('photos_with_faces', 0)} photo(s)"
    )

    keeper_photos = [p for p in photos if p.get("decision") == "selected"]
    rejected_photos = [p for p in photos if p.get("decision") != "selected"]
    lines += ["", f"KEEPERS ({len(keeper_photos)})", "-" * 40]
    lines += [_photo_line(p) for p in keeper_photos] or ["  None."]
    lines += ["", f"REJECTED ({len(rejected_photos)})", "-" * 40]
    for key, _count in sorted(rejected_reasons, key=lambda kv: -int(kv[1])):
        group = [p for p in rejected_photos if p.get("decision") == key]
        if not group:
            continue
        lines.append(f"  {_DECISION_LABELS.get(str(key), str(key))} ({len(group)}):")
        lines += [_photo_line(p) for p in group]

    settings = r.get("settings", {}) or {}
    if settings:
        lines += ["", "SETTINGS USED", "-" * 40]
        for key in sorted(settings):
            lines.append(f"  {str(key).replace('_', ' ')}: {settings[key]}")
    lines += [
        "",
        "This is the easy-to-read report. The full technical log is",
        "still available as TXT, JSON and CSV export.",
        "",
    ]
    return "\n".join(lines)
