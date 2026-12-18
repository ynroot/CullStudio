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
        writer.writerow({k: p.get(k) for k in fields})
    return buf.getvalue()
