from __future__ import annotations

import sqlite3
import sys
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from PIL import Image

# Heavy AI deps are not needed for these tests; stub before app imports.
for _name in ("cv2", "torch", "rawpy", "mediapipe"):
    sys.modules.setdefault(_name, MagicMock())

from app import config, database  # noqa: E402
from app.models_schema import CullingSettings, ExportRequest  # noqa: E402
from app.raw_loader import _build_scanned_items  # noqa: E402
from app.xmp_exporter import write_xmp_sidecar  # noqa: E402


def _setup(tmp_path: Path, monkeypatch) -> Path:
    data_dir = tmp_path / "data"
    monkeypatch.setattr(config, "DATA_DIR", data_dir)
    monkeypatch.setattr(config, "CACHE_DIR", data_dir / "cache")
    monkeypatch.setattr(config, "DB_PATH", data_dir / "test.db")
    (data_dir / "cache").mkdir(parents=True, exist_ok=True)
    database.init_db()
    return data_dir


def _photo_item(path: Path) -> dict:
    return {
        "file_path": str(path),
        "file_name": path.name,
        "extension": path.suffix.lower(),
        "is_raw": False,
        "width": 100,
        "height": 80,
    }


def test_stuck_albums_reconciled_on_init(tmp_path, monkeypatch):
    _setup(tmp_path, monkeypatch)
    partial = database.create_album("Partial", str(tmp_path), CullingSettings())
    ids = database.insert_photos_bulk(
        partial, [_photo_item(tmp_path / "a.jpg"), _photo_item(tmp_path / "b.jpg")]
    )
    with database.get_conn() as conn:
        conn.execute("UPDATE photos SET analyzed = 1 WHERE id = ?", (ids[0],))
        conn.execute("UPDATE albums SET status = 'analyzing' WHERE id = ?", (partial,))
    empty = database.create_album("Empty", str(tmp_path), CullingSettings())
    with database.get_conn() as conn:
        conn.execute("UPDATE albums SET status = 'scanning' WHERE id = ?", (empty,))

    database.init_db()

    partial_album = database.get_album(partial)
    assert partial_album.status == "ready"
    assert partial_album.analyzed_photos == 1
    assert partial_album.total_photos == 2
    assert "interrompida" in (partial_album.error_message or "")
    empty_album = database.get_album(empty)
    assert empty_album.status == "cancelled"


def test_migration_backup_user_version_and_dedupe(tmp_path, monkeypatch):
    data_dir = tmp_path / "data"
    data_dir.mkdir(parents=True)
    db_path = data_dir / "legacy.db"
    # Legacy DB: no user_version, duplicate photos, one analyzed+corrected.
    conn = sqlite3.connect(str(db_path))
    conn.executescript(
        """
        CREATE TABLE albums (id INTEGER PRIMARY KEY, name TEXT, folder_path TEXT,
            created_at TEXT, status TEXT, total_photos INTEGER DEFAULT 0,
            analyzed_photos INTEGER DEFAULT 0, settings_json TEXT, error_message TEXT);
        CREATE TABLE photos (id INTEGER PRIMARY KEY, album_id INTEGER, file_path TEXT,
            paired_raw_path TEXT, file_name TEXT, extension TEXT, is_raw INTEGER DEFAULT 0,
            width INTEGER DEFAULT 0, height INTEGER DEFAULT 0, thumb_path TEXT,
            preview_path TEXT, captured_at TEXT, captured_ts REAL DEFAULT 0,
            camera_model TEXT DEFAULT '', lens_model TEXT DEFAULT '', iso INTEGER,
            aperture REAL, shutter_speed TEXT DEFAULT '', focal_length REAL,
            analyzed INTEGER DEFAULT 0, detected_category TEXT DEFAULT 'portrait',
            detected_category_confidence REAL DEFAULT 0, category_correction TEXT,
            person_correction INTEGER, overall_score REAL DEFAULT 0,
            global_sharpness REAL DEFAULT 0, subject_sharpness REAL DEFAULT 0,
            eye_sharpness REAL DEFAULT 0, eyes_open_score REAL DEFAULT 100,
            expression_score REAL DEFAULT 50, exposure_score REAL DEFAULT 50,
            composition_score REAL DEFAULT 50, motion_blur_ratio REAL DEFAULT 0,
            clipped_highlights_pct REAL DEFAULT 0, crushed_shadows_pct REAL DEFAULT 0,
            has_closed_eyes INTEGER DEFAULT 0, face_count INTEGER DEFAULT 0,
            is_accidental INTEGER DEFAULT 0, embedding_blob BLOB, dhash_int TEXT DEFAULT '',
            stack_id INTEGER, stack_size INTEGER DEFAULT 1, is_stack_key INTEGER DEFAULT 0,
            ai_status TEXT DEFAULT 'pending', decision_reason TEXT DEFAULT '',
            decision_details_json TEXT DEFAULT '{}', user_flag TEXT DEFAULT 'none',
            rating INTEGER DEFAULT 0, color_label TEXT DEFAULT 'none');
        """
    )
    settings = CullingSettings().model_dump_json()
    conn.execute(
        "INSERT INTO albums VALUES (1, 'Legacy', ?, '2026-01-01', 'ready', 2, 1, ?, NULL)",
        (str(tmp_path), settings),
    )
    conn.execute(
        "INSERT INTO photos (id, album_id, file_path, file_name, extension, analyzed) "
        "VALUES (1, 1, '/x/a.jpg', 'a.jpg', '.jpg', 0)"
    )
    conn.execute(
        "INSERT INTO photos (id, album_id, file_path, file_name, extension, analyzed, "
        "category_correction) VALUES (2, 1, '/x/a.jpg', 'a.jpg', '.jpg', 1, 'landscape')"
    )
    conn.commit()
    conn.close()

    monkeypatch.setattr(config, "DATA_DIR", data_dir)
    monkeypatch.setattr(config, "CACHE_DIR", data_dir / "cache")
    monkeypatch.setattr(config, "DB_PATH", db_path)
    (data_dir / "cache").mkdir(exist_ok=True)
    database.init_db()

    backups = list(data_dir.glob("legacy.backup-*.db"))
    assert len(backups) == 1
    with database.get_conn() as conn:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == database.SCHEMA_VERSION
        rows = conn.execute("SELECT id, category_correction FROM photos").fetchall()
    assert [(r["id"], r["category_correction"]) for r in rows] == [(2, "landscape")]
    # Re-importing the same file does not duplicate and returns existing id.
    ids = database.insert_photos_bulk(1, [_photo_item(Path("/x/a.jpg"))])
    assert ids == [2]
    with database.get_conn() as conn:
        assert conn.execute("SELECT COUNT(*) FROM photos").fetchone()[0] == 1


def test_export_guard_409_while_pipeline_active(tmp_path, monkeypatch):
    _setup(tmp_path, monkeypatch)
    album_id = database.create_album("Busy", str(tmp_path), CullingSettings())
    from app import main, pipeline

    monkeypatch.setattr(pipeline, "is_album_pipeline_active", lambda _id: True)
    with pytest.raises(main.HTTPException) as excinfo:
        main.export_album(album_id, ExportRequest())
    assert excinfo.value.status_code == 409


def test_xmp_label_cleared(tmp_path):
    media = tmp_path / "photo.jpg"
    Image.new("RGB", (10, 10)).save(media)
    write_xmp_sidecar(media, rating=5, label="Green")
    assert 'Label="Green"' in media.with_suffix(".xmp").read_text()
    write_xmp_sidecar(media, rating=0, label="")
    content = media.with_suffix(".xmp").read_text()
    assert "Green" not in content
    assert "Label" not in content


def test_pairing_extras_kept(tmp_path):
    for name in ("IMG_1.jpg", "IMG_1.png", "IMG_1.cr2", "IMG_1.nef"):
        path = tmp_path / name
        if path.suffix in (".jpg", ".png"):
            Image.new("RGB", (10, 10)).save(path)
        else:
            path.write_bytes(b"raw")
    items = _build_scanned_items(sorted(tmp_path.iterdir()))
    paths = {Path(i["file_path"]).name for i in items}
    paired = {Path(i["paired_raw_path"]).name for i in items if i["paired_raw_path"]}
    assert paths | paired == {"IMG_1.jpg", "IMG_1.png", "IMG_1.cr2", "IMG_1.nef"}
    assert len(items) == 3  # one pair + two extras


def test_list_albums_counts(tmp_path, monkeypatch):
    _setup(tmp_path, monkeypatch)
    album_id = database.create_album("Counts", str(tmp_path), CullingSettings())
    ids = database.insert_photos_bulk(
        album_id,
        [_photo_item(tmp_path / f"{n}.jpg") for n in ("a", "b", "c")],
    )
    with database.get_conn() as conn:
        conn.execute("UPDATE albums SET status = 'ready' WHERE id = ?", (album_id,))
        conn.execute(
            "UPDATE photos SET ai_status = 'selected', stack_id = 7, stack_size = 2 WHERE id = ?",
            (ids[0],),
        )
        conn.execute(
            "UPDATE photos SET ai_status = 'blurry', stack_id = 7, stack_size = 2 WHERE id = ?",
            (ids[1],),
        )
        conn.execute(
            "UPDATE photos SET ai_status = 'duplicate' WHERE id = ?", (ids[2],)
        )
    albums = database.list_albums()
    assert len(albums) == 1
    assert albums[0].selected_count == 1
    assert albums[0].rejected_count == 1
    assert albums[0].duplicate_count == 1
    assert albums[0].stack_count == 1
