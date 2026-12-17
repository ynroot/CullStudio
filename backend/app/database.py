from __future__ import annotations

import hashlib
import json
import logging
import shutil
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

import numpy as np
from send2trash import send2trash

from . import config
from .ai.learning import (
    PreparedExamples,
    prepare_learning_examples,
    suggest_corrections_batch,
)
from .models_schema import AlbumSummary, CullingSettings, FaceOut, PhotoOut

logger = logging.getLogger(__name__)

# v1: ad-hoc photos columns (has_person, corrections, ...)
# v2: dedupe photos + UNIQUE(album_id, file_path)
SCHEMA_VERSION = 2


class SharedPhotoFileError(ValueError):
    pass


def get_db_path() -> Path:
    return config.DB_PATH


@contextmanager
def get_conn(db_path: Optional[Path] = None):
    path = db_path or get_db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def _album_cache_dir(album_id: int) -> Path:
    return config.CACHE_DIR / f"album_{int(album_id)}"


def _is_safe_album_cache_dir(path: Path) -> bool:
    """True only for a real ``album_<id>`` directory directly in the cache.

    Guards every recursive delete below: symlinks and anything that
    resolves outside the cache root are never followed or removed.
    """
    try:
        if path.is_symlink() or not path.is_dir():
            return False
        cache_root = config.CACHE_DIR.resolve()
        resolved = path.resolve()
        return (
            resolved.parent == cache_root
            and resolved.name.startswith("album_")
            and resolved.name[len("album_"):].isdigit()
        )
    except OSError:
        return False


def _remove_album_cache(album_id: int) -> None:
    cache_dir = _album_cache_dir(album_id)
    if _is_safe_album_cache_dir(cache_dir):
        shutil.rmtree(cache_dir, ignore_errors=True)


def _remove_derivative_files(paths: Iterable[Optional[str]]) -> None:
    """Delete derivative files (thumbs/previews/face crops) in the cache.

    Only regular files resolving inside the cache root are removed;
    originals and anything outside the cache are never touched.
    """
    try:
        cache_root = config.CACHE_DIR.resolve()
    except OSError:
        return
    for raw in paths:
        if not raw:
            continue
        try:
            candidate = Path(raw)
            if candidate.is_symlink() or not candidate.is_file():
                continue
            if cache_root not in candidate.resolve().parents:
                continue
            candidate.unlink(missing_ok=True)
        except OSError:
            continue


def cleanup_orphan_album_caches(db_path: Optional[Path] = None) -> int:
    """Remove cache directories whose album no longer exists.

    Runs at startup; returns how many directories were removed. Only
    ``album_<id>`` directories directly under the cache root qualify.
    """
    removed = 0
    try:
        if not config.CACHE_DIR.is_dir():
            return 0
        with get_conn(db_path) as conn:
            known_ids = {
                int(row["id"]) for row in conn.execute("SELECT id FROM albums").fetchall()
            }
        for entry in config.CACHE_DIR.iterdir():
            if not entry.name.startswith("album_"):
                continue
            suffix = entry.name[len("album_"):]
            if not suffix.isdigit() or int(suffix) in known_ids:
                continue
            if _is_safe_album_cache_dir(entry):
                shutil.rmtree(entry, ignore_errors=True)
                removed += 1
    except Exception:
        # Cache cleanup must never block startup.
        return removed
    return removed


def _backup_db_before_migration(path: Path) -> None:
    """Timestamped copy of an existing DB before migrating it.

    Keeps the last 3 backups; a backup failure is logged and never
    blocks startup.
    """
    try:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        dest = path.with_name(f"{path.stem}.backup-{stamp}{path.suffix}")
        source = sqlite3.connect(str(path))
        try:
            target = sqlite3.connect(str(dest))
            try:
                source.backup(target)
            finally:
                target.close()
        finally:
            source.close()
        backups = sorted(path.parent.glob(f"{path.stem}.backup-*{path.suffix}"))
        for old in backups[:-3]:
            old.unlink(missing_ok=True)
        logger.info("Database backup before migration: %s", dest)
    except Exception:
        logger.exception("Could not back up database %s before migration", path)


def reconcile_interrupted_albums(db_path: Optional[Path] = None) -> int:
    """Albums left scanning/analyzing by a previous process are terminal.

    Called from init_db at startup, before any pipeline job exists, so a
    scanning/analyzing status can only mean the app closed mid-analysis.
    Partial results are kept: some analyzed photos -> ready with a
    warning in error_message (a status the UI already renders); none ->
    cancelled. Returns how many albums were reconciled.
    """
    reconciled = 0
    with get_conn(db_path) as conn:
        rows = conn.execute(
            """
            SELECT a.id,
                   COUNT(p.id) AS total,
                   COALESCE(SUM(p.analyzed), 0) AS analyzed
            FROM albums a LEFT JOIN photos p ON p.album_id = a.id
            WHERE a.status IN ('scanning', 'analyzing')
            GROUP BY a.id
            """
        ).fetchall()
        for row in rows:
            total = int(row["total"] or 0)
            analyzed = int(row["analyzed"] or 0)
            if analyzed > 0:
                status = "ready"
                message = (
                    "Análise interrompida (a app foi fechada). "
                    f"{analyzed} de {total} fotografias analisadas foram mantidas; "
                    "reanalisa o álbum para completar."
                )
            else:
                status = "cancelled"
                message = "Análise interrompida (a app foi fechada) antes de analisar fotografias."
            conn.execute(
                "UPDATE albums SET status = ?, total_photos = ?, "
                "analyzed_photos = ?, error_message = ? WHERE id = ?",
                (status, total, analyzed, message, row["id"]),
            )
            reconciled += 1
    if reconciled:
        logger.warning("Reconciled %d interrupted album(s) at startup", reconciled)
    return reconciled


def init_db(db_path: Optional[Path] = None) -> None:
    path = db_path or get_db_path()
    existed = path.is_file() and path.stat().st_size > 0
    current_version = 0
    if existed:
        try:
            probe = sqlite3.connect(str(path))
            try:
                current_version = int(probe.execute("PRAGMA user_version").fetchone()[0])
                integrity = probe.execute("PRAGMA integrity_check").fetchone()[0]
                if integrity != "ok":
                    logger.error("Database integrity_check failed: %s", integrity)
            finally:
                probe.close()
        except Exception:
            logger.exception("Could not inspect existing database %s", path)
        if current_version < SCHEMA_VERSION:
            _backup_db_before_migration(path)
    with get_conn(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS albums (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                folder_path TEXT NOT NULL,
                created_at TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'scanning',
                total_photos INTEGER NOT NULL DEFAULT 0,
                analyzed_photos INTEGER NOT NULL DEFAULT 0,
                settings_json TEXT NOT NULL,
                error_message TEXT
            );

            CREATE TABLE IF NOT EXISTS photos (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
                file_path TEXT NOT NULL,
                paired_raw_path TEXT,
                file_name TEXT NOT NULL,
                extension TEXT NOT NULL,
                is_raw INTEGER NOT NULL DEFAULT 0,
                width INTEGER NOT NULL DEFAULT 0,
                height INTEGER NOT NULL DEFAULT 0,
                thumb_path TEXT,
                preview_path TEXT,
                captured_at TEXT,
                captured_ts REAL NOT NULL DEFAULT 0.0,
                camera_model TEXT NOT NULL DEFAULT '',
                lens_model TEXT NOT NULL DEFAULT '',
                iso INTEGER,
                aperture REAL,
                shutter_speed TEXT NOT NULL DEFAULT '',
                focal_length REAL,

                analyzed INTEGER NOT NULL DEFAULT 0,
                detected_category TEXT NOT NULL DEFAULT 'portrait',
                detected_category_confidence REAL NOT NULL DEFAULT 0.0,
                category_correction TEXT,
                person_correction INTEGER,
                overall_score REAL NOT NULL DEFAULT 0.0,
                global_sharpness REAL NOT NULL DEFAULT 0.0,
                subject_sharpness REAL NOT NULL DEFAULT 0.0,
                eye_sharpness REAL NOT NULL DEFAULT 0.0,
                eyes_open_score REAL NOT NULL DEFAULT 100.0,
                expression_score REAL NOT NULL DEFAULT 50.0,
                exposure_score REAL NOT NULL DEFAULT 50.0,
                composition_score REAL NOT NULL DEFAULT 50.0,
                motion_blur_ratio REAL NOT NULL DEFAULT 0.0,
                clipped_highlights_pct REAL NOT NULL DEFAULT 0.0,
                crushed_shadows_pct REAL NOT NULL DEFAULT 0.0,
                has_closed_eyes INTEGER NOT NULL DEFAULT 0,
                has_person INTEGER NOT NULL DEFAULT 0,
                person_sharpness REAL,
                face_count INTEGER NOT NULL DEFAULT 0,
                is_accidental INTEGER NOT NULL DEFAULT 0,

                embedding_blob BLOB,
                dhash_int TEXT NOT NULL DEFAULT '',

                stack_id INTEGER,
                stack_size INTEGER NOT NULL DEFAULT 1,
                is_stack_key INTEGER NOT NULL DEFAULT 0,
                ai_status TEXT NOT NULL DEFAULT 'pending',
                decision_reason TEXT NOT NULL DEFAULT '',
                decision_details_json TEXT NOT NULL DEFAULT '{}',

                user_flag TEXT NOT NULL DEFAULT 'none',
                rating INTEGER NOT NULL DEFAULT 0,
                color_label TEXT NOT NULL DEFAULT 'none'
            );

            CREATE INDEX IF NOT EXISTS idx_photos_album ON photos(album_id);
            CREATE INDEX IF NOT EXISTS idx_photos_album_status ON photos(album_id, ai_status);
            CREATE INDEX IF NOT EXISTS idx_photos_album_stack ON photos(album_id, stack_id);

            CREATE TABLE IF NOT EXISTS faces (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
                face_index INTEGER NOT NULL,
                bbox_norm_json TEXT NOT NULL,
                crop_path TEXT,
                left_eye_crop_path TEXT,
                right_eye_crop_path TEXT,
                blink_left REAL NOT NULL DEFAULT 0.0,
                blink_right REAL NOT NULL DEFAULT 0.0,
                eyes_closed INTEGER NOT NULL DEFAULT 0,
                smile_score REAL NOT NULL DEFAULT 0.0,
                jaw_open REAL NOT NULL DEFAULT 0.0,
                eye_sharpness REAL NOT NULL DEFAULT 0.0,
                face_sharpness REAL NOT NULL DEFAULT 0.0,
                face_exposure REAL NOT NULL DEFAULT 50.0
            );

            CREATE INDEX IF NOT EXISTS idx_faces_photo ON faces(photo_id);
            """
        )
        if current_version < 1:
            existing_cols = {
                row["name"] for row in conn.execute("PRAGMA table_info(photos)").fetchall()
            }
            if "has_person" not in existing_cols:
                conn.execute("ALTER TABLE photos ADD COLUMN has_person INTEGER NOT NULL DEFAULT 0")
            if "person_sharpness" not in existing_cols:
                conn.execute("ALTER TABLE photos ADD COLUMN person_sharpness REAL")
            if "detected_category_confidence" not in existing_cols:
                conn.execute(
                    "ALTER TABLE photos ADD COLUMN detected_category_confidence REAL NOT NULL DEFAULT 0.0"
                )
            if "category_correction" not in existing_cols:
                conn.execute("ALTER TABLE photos ADD COLUMN category_correction TEXT")
            if "person_correction" not in existing_cols:
                conn.execute("ALTER TABLE photos ADD COLUMN person_correction INTEGER")
        if current_version < 2:
            # Dedupe before the unique index so legacy DBs never fail
            # startup: keep the analyzed/corrected row, else lowest id.
            conn.execute(
                """
                DELETE FROM photos WHERE id IN (
                    SELECT p.id FROM photos p
                    JOIN photos q
                      ON q.album_id = p.album_id
                     AND q.file_path = p.file_path
                     AND q.id <> p.id
                    WHERE q.analyzed > p.analyzed
                       OR (q.analyzed = p.analyzed AND
                           ((q.category_correction IS NOT NULL) +
                            (q.person_correction IS NOT NULL)) >
                           ((p.category_correction IS NOT NULL) +
                            (p.person_correction IS NOT NULL)))
                       OR (q.analyzed = p.analyzed AND
                           ((q.category_correction IS NOT NULL) +
                            (q.person_correction IS NOT NULL)) =
                           ((p.category_correction IS NOT NULL) +
                            (p.person_correction IS NOT NULL)) AND
                           q.id < p.id)
                )
                """
            )
            conn.execute(
                "CREATE UNIQUE INDEX IF NOT EXISTS idx_photos_album_file_path "
                "ON photos(album_id, file_path)"
            )
        if current_version < SCHEMA_VERSION:
            conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
    reconcile_interrupted_albums(db_path)
    cleanup_orphan_album_caches(db_path)


def _media_url(path_str: Optional[str]) -> Optional[str]:
    if not path_str:
        return None
    try:
        rel = Path(path_str).relative_to(config.CACHE_DIR)
        return f"/api/cache/{rel.as_posix()}"
    except Exception:
        return None


def create_album(
    name: str,
    folder_path: str,
    settings: CullingSettings,
    db_path: Optional[Path] = None,
) -> int:
    now = datetime.now(timezone.utc).isoformat()
    with get_conn(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO albums (name, folder_path, created_at, status, settings_json)
            VALUES (?, ?, ?, 'scanning', ?)
            """,
            (name, folder_path, now, settings.model_dump_json()),
        )
        return int(cur.lastrowid)


def update_album_status(
    album_id: int,
    status: str,
    total_photos: Optional[int] = None,
    analyzed_photos: Optional[int] = None,
    error_message: Optional[str] = None,
    db_path: Optional[Path] = None,
) -> None:
    fields = ["status = ?"]
    params: List[Any] = [status]
    if total_photos is not None:
        fields.append("total_photos = ?")
        params.append(total_photos)
    if analyzed_photos is not None:
        fields.append("analyzed_photos = ?")
        params.append(analyzed_photos)
    if error_message is not None:
        fields.append("error_message = ?")
        params.append(error_message)
    params.append(album_id)
    with get_conn(db_path) as conn:
        conn.execute(f"UPDATE albums SET {', '.join(fields)} WHERE id = ?", params)


def update_album_settings(
    album_id: int,
    settings: CullingSettings,
    db_path: Optional[Path] = None,
) -> None:
    with get_conn(db_path) as conn:
        conn.execute(
            "UPDATE albums SET settings_json = ? WHERE id = ?",
            (settings.model_dump_json(), album_id),
        )


def delete_album(album_id: int, db_path: Optional[Path] = None) -> None:
    with get_conn(db_path) as conn:
        conn.execute("DELETE FROM albums WHERE id = ?", (album_id,))
    # After the DB commit: derivatives (thumbs, previews, face crops)
    # belong to the album and must not outlive it on disk.
    _remove_album_cache(album_id)


def _row_to_album_summary(conn: sqlite3.Connection, row: sqlite3.Row) -> AlbumSummary:
    aid = row["id"]
    if "selected_count" in row.keys():
        counts = row
    else:
        counts = conn.execute(
            """
            SELECT
                SUM(CASE WHEN ai_status = 'selected' THEN 1 ELSE 0 END) AS selected_count,
                SUM(CASE WHEN ai_status = 'duplicate' THEN 1 ELSE 0 END) AS duplicate_count,
                SUM(CASE WHEN ai_status IN ('blurry', 'closed_eyes', 'bad_exposure', 'accidental') THEN 1 ELSE 0 END) AS rejected_count,
                COUNT(DISTINCT CASE WHEN stack_size > 1 THEN stack_id END) AS stack_count
            FROM photos WHERE album_id = ?
            """,
            (aid,),
        ).fetchone()
    return AlbumSummary(
        id=aid,
        name=row["name"],
        folder_path=row["folder_path"],
        created_at=row["created_at"],
        status=row["status"],
        total_photos=row["total_photos"],
        analyzed_photos=row["analyzed_photos"],
        selected_count=int(counts["selected_count"] or 0),
        duplicate_count=int(counts["duplicate_count"] or 0),
        rejected_count=int(counts["rejected_count"] or 0),
        stack_count=int(counts["stack_count"] or 0),
        settings=CullingSettings.model_validate_json(row["settings_json"]),
        error_message=row["error_message"],
    )


def list_albums(db_path: Optional[Path] = None) -> List[AlbumSummary]:
    with get_conn(db_path) as conn:
        rows = conn.execute(
            """
            SELECT a.*,
                COALESCE(SUM(CASE WHEN p.ai_status = 'selected' THEN 1 ELSE 0 END), 0) AS selected_count,
                COALESCE(SUM(CASE WHEN p.ai_status = 'duplicate' THEN 1 ELSE 0 END), 0) AS duplicate_count,
                COALESCE(SUM(CASE WHEN p.ai_status IN ('blurry', 'closed_eyes', 'bad_exposure', 'accidental') THEN 1 ELSE 0 END), 0) AS rejected_count,
                COUNT(DISTINCT CASE WHEN p.stack_size > 1 THEN p.stack_id END) AS stack_count
            FROM albums a LEFT JOIN photos p ON p.album_id = a.id
            GROUP BY a.id
            ORDER BY a.id DESC
            """
        ).fetchall()
        return [_row_to_album_summary(conn, r) for r in rows]


def get_album(album_id: int, db_path: Optional[Path] = None) -> Optional[AlbumSummary]:
    with get_conn(db_path) as conn:
        row = conn.execute("SELECT * FROM albums WHERE id = ?", (album_id,)).fetchone()
        if not row:
            return None
        return _row_to_album_summary(conn, row)


def insert_photos_bulk(
    album_id: int,
    items: List[Dict[str, Any]],
    db_path: Optional[Path] = None,
) -> List[int]:
    ids: List[int] = []
    with get_conn(db_path) as conn:
        for item in items:
            cur = conn.execute(
                """
                INSERT OR IGNORE INTO photos (
                    album_id, file_path, paired_raw_path, file_name, extension, is_raw,
                    width, height, thumb_path, preview_path, captured_at, captured_ts,
                    camera_model, lens_model, iso, aperture, shutter_speed, focal_length
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    album_id,
                    item["file_path"],
                    item.get("paired_raw_path"),
                    item["file_name"],
                    item["extension"],
                    int(bool(item.get("is_raw", False))),
                    int(item.get("width", 0)),
                    int(item.get("height", 0)),
                    item.get("thumb_path"),
                    item.get("preview_path"),
                    item.get("captured_at"),
                    float(item.get("captured_ts", 0.0)),
                    item.get("camera_model", ""),
                    item.get("lens_model", ""),
                    item.get("iso"),
                    item.get("aperture"),
                    item.get("shutter_speed", ""),
                    item.get("focal_length"),
                ),
            )
            if cur.rowcount == 1:
                ids.append(int(cur.lastrowid))
            else:
                existing = conn.execute(
                    "SELECT id FROM photos WHERE album_id = ? AND file_path = ?",
                    (album_id, item["file_path"]),
                ).fetchone()
                ids.append(int(existing["id"]))
    return ids


def save_photo_analysis(
    photo_id: int,
    metrics: Dict[str, Any],
    faces: List[Dict[str, Any]],
    embedding: Optional[np.ndarray],
    db_path: Optional[Path] = None,
) -> None:
    emb_blob = (
        embedding.astype(np.float32).tobytes()
        if embedding is not None
        else None
    )
    with get_conn(db_path) as conn:
        conn.execute(
            """
            UPDATE photos SET
                analyzed = 1,
                width = COALESCE(NULLIF(?, 0), width),
                height = COALESCE(NULLIF(?, 0), height),
                thumb_path = COALESCE(?, thumb_path),
                preview_path = COALESCE(?, preview_path),
                detected_category = ?,
                detected_category_confidence = ?,
                overall_score = ?,
                global_sharpness = ?,
                subject_sharpness = ?,
                eye_sharpness = ?,
                eyes_open_score = ?,
                expression_score = ?,
                exposure_score = ?,
                composition_score = ?,
                motion_blur_ratio = ?,
                clipped_highlights_pct = ?,
                crushed_shadows_pct = ?,
                has_closed_eyes = ?,
                has_person = ?,
                person_sharpness = ?,
                face_count = ?,
                is_accidental = ?,
                embedding_blob = ?,
                dhash_int = ?
            WHERE id = ?
            """,
            (
                int(metrics.get("width", 0)),
                int(metrics.get("height", 0)),
                metrics.get("thumb_path"),
                metrics.get("preview_path"),
                metrics.get("detected_category", "portrait"),
                float(metrics.get("detected_category_confidence", 0.0)),
                float(metrics.get("overall_score", 0.0)),
                float(metrics.get("global_sharpness", 0.0)),
                float(metrics.get("subject_sharpness", 0.0)),
                float(metrics.get("eye_sharpness", 0.0)),
                float(metrics.get("eyes_open_score", 100.0)),
                float(metrics.get("expression_score", 50.0)),
                float(metrics.get("exposure_score", 50.0)),
                float(metrics.get("composition_score", 50.0)),
                float(metrics.get("motion_blur_ratio", 0.0)),
                float(metrics.get("clipped_highlights_pct", 0.0)),
                float(metrics.get("crushed_shadows_pct", 0.0)),
                int(bool(metrics.get("has_closed_eyes", False))),
                int(bool(metrics.get("has_person", len(faces) > 0))),
                float(metrics["person_sharpness"]) if metrics.get("person_sharpness") is not None else None,
                len(faces),
                int(bool(metrics.get("is_accidental", False))),
                emb_blob,
                str(metrics.get("dhash_int", "")),
                photo_id,
            ),
        )
        conn.execute("DELETE FROM faces WHERE photo_id = ?", (photo_id,))
        for idx, face in enumerate(faces):
            conn.execute(
                """
                INSERT INTO faces (
                    photo_id, face_index, bbox_norm_json, crop_path,
                    left_eye_crop_path, right_eye_crop_path,
                    blink_left, blink_right, eyes_closed, smile_score, jaw_open,
                    eye_sharpness, face_sharpness, face_exposure
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    photo_id,
                    idx,
                    json.dumps(face.get("bbox_norm", [0, 0, 0, 0])),
                    face.get("crop_path"),
                    face.get("left_eye_crop_path"),
                    face.get("right_eye_crop_path"),
                    float(face.get("blink_left", 0.0)),
                    float(face.get("blink_right", 0.0)),
                    int(bool(face.get("eyes_closed", False))),
                    float(face.get("smile_score", 0.0)),
                    float(face.get("jaw_open", 0.0)),
                    float(face.get("eye_sharpness", 0.0)),
                    float(face.get("face_sharpness", 0.0)),
                    float(face.get("face_exposure", 50.0)),
                ),
            )


def get_album_features_for_culling(
    album_id: int,
    db_path: Optional[Path] = None,
    analyzed_only: bool = True,
) -> List[Dict[str, Any]]:
    analyzed_clause = " AND analyzed = 1" if analyzed_only else ""
    with get_conn(db_path) as conn:
        rows = conn.execute(
            f"SELECT * FROM photos WHERE album_id = ?{analyzed_clause} "
            "ORDER BY captured_ts ASC, file_name ASC, id ASC",
            (album_id,),
        ).fetchall()
        face_rows = conn.execute(
            """
            SELECT f.* FROM faces f
            JOIN photos p ON p.id = f.photo_id
            WHERE p.album_id = ?
            ORDER BY f.photo_id, f.face_index
            """,
            (album_id,),
        ).fetchall()

    faces_by_photo: Dict[int, List[Dict[str, Any]]] = {}
    for fr in face_rows:
        faces_by_photo.setdefault(fr["photo_id"], []).append(dict(fr))

    result: List[Dict[str, Any]] = []
    for r in rows:
        d = dict(r)
        blob = d.pop("embedding_blob", None)
        d["embedding"] = (
            np.frombuffer(blob, dtype=np.float32).copy()
            if blob is not None and len(blob) > 0
            else None
        )
        d["faces"] = faces_by_photo.get(d["id"], [])
        if d["person_correction"] is not None:
            d["has_person"] = bool(d["person_correction"])
            if not d["has_person"]:
                d["face_count"] = 0
                d["faces"] = []
        result.append(d)
    return result


def save_culling_decisions(
    decisions: List[Dict[str, Any]],
    db_path: Optional[Path] = None,
) -> None:
    with get_conn(db_path) as conn:
        conn.executemany(
            """
            UPDATE photos SET
                overall_score = :overall_score,
                stack_id = :stack_id,
                stack_size = :stack_size,
                is_stack_key = :is_stack_key,
                ai_status = :ai_status,
                decision_reason = :decision_reason,
                decision_details_json = :decision_details_json
            WHERE id = :photo_id
            """,
            decisions,
        )


_prepared_examples_cache: Dict[str, PreparedExamples] = {}


def _prepared_learning_examples(learning_rows: List[sqlite3.Row]) -> PreparedExamples:
    """Prepared (normalized) correction examples, cached by fingerprint.

    The fingerprint covers ids, correction values and embedding bytes,
    so any correction or re-analysis invalidates the cache; unchanged
    listings reuse the normalized matrices instead of recomputing
    norms for up to 300 examples on every request.
    """
    if not learning_rows:
        return PreparedExamples()
    digest = hashlib.sha256()
    for row in learning_rows:
        digest.update(str(row["id"]).encode())
        digest.update(repr(row["category_correction"]).encode())
        digest.update(repr(row["person_correction"]).encode())
        digest.update(row["embedding_blob"] or b"")
    key = digest.hexdigest()
    cached = _prepared_examples_cache.get(key)
    if cached is not None:
        return cached
    examples = [
        {
            "id": row["id"],
            "embedding": np.frombuffer(row["embedding_blob"], dtype=np.float32).copy(),
            "category_correction": row["category_correction"],
            "person_correction": (
                bool(row["person_correction"])
                if row["person_correction"] is not None
                else None
            ),
        }
        for row in learning_rows
    ]
    prepared = prepare_learning_examples(examples)
    _prepared_examples_cache.clear()
    _prepared_examples_cache[key] = prepared
    return prepared


def get_album_photos(
    album_id: int,
    db_path: Optional[Path] = None,
    photo_id: Optional[int] = None,
) -> List[PhotoOut]:
    photo_filter = " AND id = ?" if photo_id is not None else ""
    photo_params: List[Any] = [album_id]
    if photo_id is not None:
        photo_params.append(photo_id)
    with get_conn(db_path) as conn:
        # Explicit columns: embedding_blob is heavy and never part of
        # the response; it is fetched separately below only when
        # correction examples exist to learn from.
        rows = conn.execute(
            """
            SELECT id, album_id, file_path, paired_raw_path, file_name, extension, is_raw,
                width, height, thumb_path, preview_path, captured_at, captured_ts,
                camera_model, lens_model, iso, aperture, shutter_speed, focal_length,
                analyzed, detected_category, detected_category_confidence,
                category_correction, person_correction, overall_score,
                global_sharpness, subject_sharpness, eye_sharpness, eyes_open_score,
                expression_score, exposure_score, composition_score, motion_blur_ratio,
                clipped_highlights_pct, crushed_shadows_pct, has_closed_eyes,
                has_person, person_sharpness, face_count, is_accidental, dhash_int,
                stack_id, stack_size, is_stack_key, ai_status, decision_reason,
                decision_details_json, user_flag, rating, color_label
            FROM photos WHERE album_id = ?
            """ + photo_filter
            + " ORDER BY captured_ts ASC, file_name ASC, id ASC",
            photo_params,
        ).fetchall()
        face_filter = " AND p.id = ?" if photo_id is not None else ""
        face_params: List[Any] = [album_id]
        if photo_id is not None:
            face_params.append(photo_id)
        face_rows = conn.execute(
            """
            SELECT f.* FROM faces f
            JOIN photos p ON p.id = f.photo_id
            WHERE p.album_id = ?
            """ + face_filter + " ORDER BY f.photo_id, f.face_index",
            face_params,
        ).fetchall()
        learning_rows = conn.execute(
            """
            SELECT id, embedding_blob, category_correction, person_correction
            FROM photos
            WHERE embedding_blob IS NOT NULL
              AND (category_correction IS NOT NULL OR person_correction IS NOT NULL)
            ORDER BY id DESC
            LIMIT 300
            """
        ).fetchall()

    faces_by_photo: Dict[int, List[FaceOut]] = {}
    for fr in face_rows:
        faces_by_photo.setdefault(fr["photo_id"], []).append(
            FaceOut(
                id=fr["id"],
                face_index=fr["face_index"],
                bbox_norm=json.loads(fr["bbox_norm_json"]),
                crop_url=_media_url(fr["crop_path"]),
                left_eye_crop_url=_media_url(fr["left_eye_crop_path"]),
                right_eye_crop_url=_media_url(fr["right_eye_crop_path"]),
                blink_left=fr["blink_left"],
                blink_right=fr["blink_right"],
                eyes_closed=bool(fr["eyes_closed"]),
                smile_score=fr["smile_score"],
                jaw_open=fr["jaw_open"],
                eye_sharpness=fr["eye_sharpness"],
                face_sharpness=fr["face_sharpness"],
                face_exposure=fr["face_exposure"],
            )
        )

    prepared_examples = _prepared_learning_examples(learning_rows)
    embeddings_by_id: Dict[int, Optional[np.ndarray]] = {}
    if prepared_examples:
        # Embeddings are only needed to compute suggestions; skip the
        # blobs entirely when nobody has corrected anything yet.
        with get_conn(db_path) as conn:
            embedding_rows = conn.execute(
                "SELECT id, embedding_blob FROM photos WHERE album_id = ?"
                + photo_filter
                + " AND embedding_blob IS NOT NULL",
                photo_params,
            ).fetchall()
        for row in embedding_rows:
            blob = row["embedding_blob"]
            embeddings_by_id[int(row["id"])] = (
                np.frombuffer(blob, dtype=np.float32).copy()
                if blob is not None and len(blob) > 0
                else None
            )
    corrections_by_id = dict(
        zip(
            (int(r["id"]) for r in rows),
            suggest_corrections_batch(
                [embeddings_by_id.get(int(r["id"])) for r in rows],
                [int(r["id"]) for r in rows],
                prepared_examples,
            ),
        )
    )

    out: List[PhotoOut] = []
    for r in rows:
        try:
            details = json.loads(r["decision_details_json"] or "{}")
        except Exception:
            details = {}
        corrections = corrections_by_id.get(int(r["id"]), {})
        person_correction = (
            bool(r["person_correction"])
            if r["person_correction"] is not None
            else None
        )
        has_person = (
            person_correction
            if person_correction is not None
            else (
                bool(r["has_person"])
                if "has_person" in r.keys()
                else bool(r["face_count"])
            )
        )
        face_count = (
            0
            if person_correction is False
            else r["face_count"]
        )
        out.append(
            PhotoOut(
                id=r["id"],
                album_id=r["album_id"],
                file_path=r["file_path"],
                paired_raw_path=r["paired_raw_path"],
                file_name=r["file_name"],
                extension=r["extension"],
                is_raw=bool(r["is_raw"]),
                width=r["width"],
                height=r["height"],
                thumb_url=_media_url(r["thumb_path"]),
                preview_url=_media_url(r["preview_path"]),
                captured_at=r["captured_at"],
                captured_ts=r["captured_ts"],
                camera_model=r["camera_model"],
                lens_model=r["lens_model"],
                iso=r["iso"],
                aperture=r["aperture"],
                shutter_speed=r["shutter_speed"],
                focal_length=r["focal_length"],
                analyzed=bool(r["analyzed"]),
                detected_category=r["detected_category"],
                detected_category_confidence=r["detected_category_confidence"],
                category_correction=r["category_correction"],
                person_correction=person_correction,
                **corrections,
                overall_score=r["overall_score"],
                global_sharpness=r["global_sharpness"],
                subject_sharpness=r["subject_sharpness"],
                eye_sharpness=r["eye_sharpness"],
                eyes_open_score=r["eyes_open_score"],
                expression_score=r["expression_score"],
                exposure_score=r["exposure_score"],
                composition_score=r["composition_score"],
                motion_blur_ratio=r["motion_blur_ratio"],
                clipped_highlights_pct=r["clipped_highlights_pct"],
                crushed_shadows_pct=r["crushed_shadows_pct"],
                has_closed_eyes=bool(r["has_closed_eyes"]),
                has_person=has_person,
                person_sharpness=r["person_sharpness"] if "person_sharpness" in r.keys() else None,
                face_count=face_count,
                faces=faces_by_photo.get(r["id"], []),
                stack_id=r["stack_id"],
                stack_size=r["stack_size"],
                is_stack_key=bool(r["is_stack_key"]),
                ai_status=r["ai_status"],
                decision_reason=r["decision_reason"],
                decision_details=details,
                user_flag=r["user_flag"],
                rating=r["rating"],
                color_label=r["color_label"],
            )
        )
    return out


def update_photo_corrections(
    album_id: int,
    photo_id: int,
    *,
    category_correction: Optional[str] = None,
    update_category: bool = False,
    person_correction: Optional[bool] = None,
    update_person: bool = False,
    db_path: Optional[Path] = None,
) -> bool:
    if not update_category and not update_person:
        raise ValueError("At least one correction must be supplied.")
    updates: List[str] = []
    params: List[Any] = []
    if update_category:
        updates.append("category_correction = ?")
        params.append(category_correction)
    if update_person:
        updates.append("person_correction = ?")
        params.append(int(person_correction) if person_correction is not None else None)
    with get_conn(db_path) as conn:
        cur = conn.execute(
            f"UPDATE photos SET {', '.join(updates)} WHERE album_id = ? AND id = ?",
            [*params, album_id, photo_id],
        )
        return cur.rowcount > 0


def _chunks(values: List[int], size: int = 900) -> Iterable[List[int]]:
    for offset in range(0, len(values), size):
        yield values[offset : offset + size]


def batch_update_photos(
    album_id: int,
    photo_ids: Iterable[int],
    rating: Optional[int] = None,
    color_label: Optional[str] = None,
    user_flag: Optional[str] = None,
    ai_status: Optional[str] = None,
    db_path: Optional[Path] = None,
) -> int:
    ids = list(dict.fromkeys(photo_ids))
    if not ids:
        return 0
    updates: List[str] = []
    params: List[Any] = []
    if rating is not None:
        updates.append("rating = ?")
        params.append(rating)
    if color_label is not None:
        updates.append("color_label = ?")
        params.append(color_label)
    if user_flag is not None:
        updates.append("user_flag = ?")
        params.append(user_flag)
    if ai_status is not None:
        updates.append("ai_status = ?")
        params.append(ai_status)
    with get_conn(db_path) as conn:
        found = 0
        for batch in _chunks(ids):
            placeholders = ",".join("?" for _ in batch)
            found += len(
                conn.execute(
                    f"SELECT id FROM photos WHERE album_id = ? AND id IN ({placeholders})",
                    [album_id, *batch],
                ).fetchall()
            )
        if found != len(ids):
            raise ValueError("Uma ou mais fotografias não pertencem a este álbum.")
        if not updates:
            return 0
        updated = 0
        for batch in _chunks(ids):
            placeholders = ",".join("?" for _ in batch)
            cur = conn.execute(
                f"UPDATE photos SET {', '.join(updates)} "
                f"WHERE album_id = ? AND id IN ({placeholders})",
                [*params, album_id, *batch],
            )
            updated += cur.rowcount
        return updated


def remove_album_photos(
    album_id: int,
    photo_ids: Iterable[int],
    send_to_trash: bool = False,
    db_path: Optional[Path] = None,
) -> Tuple[int, int, List[str]]:
    ids = list(dict.fromkeys(photo_ids))
    if not ids:
        raise ValueError("Seleciona pelo menos uma fotografia para remover.")

    trash_paths: List[Path] = []
    with get_conn(db_path) as conn:
        photo_rows = []
        existing_ids: set[int] = set()
        for offset in range(0, len(ids), 900):
            batch = ids[offset : offset + 900]
            placeholders = ",".join("?" for _ in batch)
            rows = conn.execute(
                f"""
                SELECT id, file_path, paired_raw_path, thumb_path, preview_path
                FROM photos
                WHERE album_id = ? AND id IN ({placeholders})
                """,
                [album_id, *batch],
            ).fetchall()
            photo_rows.extend(rows)
            existing_ids.update(int(row["id"]) for row in rows)

        if existing_ids != set(ids):
            raise ValueError("Uma ou mais fotografias não pertencem a este álbum.")

        if send_to_trash:
            source_paths = {
                path
                for row in photo_rows
                for path in (row["file_path"], row["paired_raw_path"])
                if path
            }
            source_path_list = sorted(source_paths)
            for offset in range(0, len(source_path_list), 400):
                batch = source_path_list[offset : offset + 400]
                placeholders = ",".join("?" for _ in batch)
                references = conn.execute(
                    f"""
                    SELECT id FROM photos
                    WHERE file_path IN ({placeholders})
                       OR paired_raw_path IN ({placeholders})
                    """,
                    [*batch, *batch],
                ).fetchall()
                if any(int(row["id"]) not in existing_ids for row in references):
                    raise SharedPhotoFileError(
                        "Alguns ficheiros também são usados por outras fotografias do catálogo."
                    )

            for source in source_path_list:
                path = Path(source).expanduser()
                if not path.exists() and not path.is_symlink():
                    continue
                if path.exists() and not path.is_file():
                    raise ValueError(f"O caminho de origem não é um ficheiro: {path}")
                trash_paths.append(path)

        # Derivative files belonging to the removed photos (face crops
        # included); deleted from disk after the DB commit below.
        derivative_paths: List[Optional[str]] = []
        for row in photo_rows:
            derivative_paths.extend([row["thumb_path"], row["preview_path"]])
            derivative_paths.append(
                str(_album_cache_dir(album_id) / f"{int(row['id'])}_derivatives.json")
            )
        for offset in range(0, len(ids), 900):
            batch = ids[offset : offset + 900]
            placeholders = ",".join("?" for _ in batch)
            crop_rows = conn.execute(
                f"""
                SELECT crop_path, left_eye_crop_path, right_eye_crop_path
                FROM faces WHERE photo_id IN ({placeholders})
                """,
                batch,
            ).fetchall()
            for crop_row in crop_rows:
                derivative_paths.extend(
                    [
                        crop_row["crop_path"],
                        crop_row["left_eye_crop_path"],
                        crop_row["right_eye_crop_path"],
                    ]
                )

        conn.executemany(
            "DELETE FROM photos WHERE album_id = ? AND id = ?",
            ((album_id, photo_id) for photo_id in ids),
        )
        counts = conn.execute(
            """
            SELECT COUNT(*) AS total_photos,
                   COALESCE(SUM(analyzed), 0) AS analyzed_photos
            FROM photos
            WHERE album_id = ?
            """,
            (album_id,),
        ).fetchone()
        conn.execute(
            "UPDATE albums SET total_photos = ?, analyzed_photos = ? WHERE id = ?",
            (counts["total_photos"], counts["analyzed_photos"], album_id),
        )

    _remove_derivative_files(derivative_paths)

    warnings: List[str] = []
    trashed_files = 0
    for path in trash_paths:
        try:
            send2trash(str(path))
            trashed_files += 1
        except FileNotFoundError:
            continue
        except OSError as exc:
            warnings.append(f"{path}: {exc}")

    return len(ids), trashed_files, warnings


def update_photo_file_paths(
    album_id: int,
    path_updates: Dict[int, Tuple[str, Optional[str]]],
    db_path: Optional[Path] = None,
) -> int:
    if not path_updates:
        return 0
    with get_conn(db_path) as conn:
        ids = list(path_updates)
        rows = []
        for batch in _chunks(ids):
            placeholders = ",".join("?" for _ in batch)
            rows.extend(
                conn.execute(
                    f"SELECT id, file_path, paired_raw_path FROM photos "
                    f"WHERE album_id = ? AND id IN ({placeholders})",
                    [album_id, *batch],
                ).fetchall()
            )
        if len(rows) != len(path_updates):
            raise ValueError("Não foi possível atualizar todos os caminhos das fotografias.")

        moved_paths: Dict[str, str] = {}
        for row in rows:
            new_file_path, new_paired_path = path_updates[row["id"]]
            moved_paths[row["file_path"]] = new_file_path
            old_paired_path = row["paired_raw_path"]
            if old_paired_path and new_paired_path and old_paired_path != new_paired_path:
                moved_paths[old_paired_path] = new_paired_path

        for old_path, new_path in moved_paths.items():
            conn.execute("UPDATE photos SET file_path = ? WHERE file_path = ?", (new_path, old_path))
            conn.execute(
                "UPDATE photos SET paired_raw_path = ? WHERE paired_raw_path = ?",
                (new_path, old_path),
            )

        return len(path_updates)
