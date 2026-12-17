from __future__ import annotations

import threading
from pathlib import Path
from typing import Any, Dict, List

import pytest

from app import database, pipeline
from app.models_schema import CullingSettings


def _setup_album(tmp_path: Path, monkeypatch, photo_count: int = 2) -> tuple[int, List[Dict[str, Any]]]:
    data_dir = tmp_path / "data"
    monkeypatch.setattr("app.config.DATA_DIR", data_dir)
    monkeypatch.setattr("app.config.CACHE_DIR", data_dir / "cache")
    monkeypatch.setattr("app.config.DB_PATH", data_dir / "test.db")
    data_dir.mkdir()
    database.init_db()
    album_id = database.create_album("Test", str(tmp_path), CullingSettings())
    items = [
        {
            "file_path": str(tmp_path / f"photo-{index}.jpg"),
            "file_name": f"photo-{index}.jpg",
            "extension": ".jpg",
            "is_raw": False,
            "captured_ts": float(index),
        }
        for index in range(photo_count)
    ]
    monkeypatch.setattr(pipeline, "scan_folder", lambda *args, **kwargs: items)
    return album_id, items


def _save_analysis(photo: Dict[str, Any]) -> None:
    database.save_photo_analysis(
        photo_id=int(photo["id"]),
        metrics={
            "detected_category": "landscape",
            "detected_category_confidence": 0.73,
            "global_sharpness": 80.0,
            "subject_sharpness": 80.0,
            "exposure_score": 80.0,
            "composition_score": 80.0,
        },
        faces=[],
        embedding=None,
    )


def test_pipeline_reports_photo_failures_and_only_culls_successful_photos(
    tmp_path: Path, monkeypatch
):
    album_id, items = _setup_album(tmp_path, monkeypatch)

    def analyze(_album_id: int, photo: Dict[str, Any]) -> None:
        if photo["file_name"] == "photo-1.jpg":
            raise OSError("damaged image")
        _save_analysis(photo)

    monkeypatch.setattr(pipeline, "_analyze_single_photo", analyze)
    pipeline.run_album_pipeline_sync(
        album_id,
        str(tmp_path),
        False,
        CullingSettings(),
        threading.Event(),
    )

    album = database.get_album(album_id)
    photos = database.get_album_photos(album_id)
    assert album is not None
    assert album.status == "ready"
    assert album.analyzed_photos == 1
    assert "1 de 2" in (album.error_message or "")
    by_name = {photo.file_name: photo for photo in photos}
    assert by_name["photo-0.jpg"].analyzed
    assert by_name["photo-0.jpg"].detected_category_confidence == 0.73
    assert not by_name["photo-1.jpg"].analyzed
    assert by_name["photo-1.jpg"].ai_status == "pending"

    pipeline.recompute_album_cull(album_id, CullingSettings())
    photos_after_recull = database.get_album_photos(album_id)
    failed_photo = next(photo for photo in photos_after_recull if photo.file_name == "photo-1.jpg")
    assert failed_photo.ai_status == "pending"


def test_cancel_before_scan_marks_album_cancelled_without_inserting_photos(
    tmp_path: Path, monkeypatch
):
    album_id, _items = _setup_album(tmp_path, monkeypatch)
    cancel_event = threading.Event()
    cancel_event.set()

    pipeline.run_album_pipeline_sync(
        album_id,
        str(tmp_path),
        False,
        CullingSettings(),
        cancel_event,
    )

    album = database.get_album(album_id)
    assert album is not None
    assert album.status == "cancelled"
    assert database.get_album_photos(album_id) == []


def test_reanalysis_marks_album_active_before_starting_worker(tmp_path: Path, monkeypatch):
    album_id, _items = _setup_album(tmp_path, monkeypatch)

    class DeferredThread:
        def __init__(self, *_args, **_kwargs):
            self.started = False

        def start(self) -> None:
            self.started = True

        def is_alive(self) -> bool:
            return self.started

    monkeypatch.setattr(pipeline.threading, "Thread", DeferredThread)
    try:
        pipeline.start_album_reanalysis_background(album_id, CullingSettings())

        album = database.get_album(album_id)
        assert album is not None
        assert album.status == "analyzing"
        assert pipeline.is_album_pipeline_active(album_id)
        with pytest.raises(RuntimeError, match="análise em curso"):
            pipeline.start_album_reanalysis_background(album_id, CullingSettings())
    finally:
        pipeline._active_jobs.pop(album_id, None)


def test_cancel_waits_for_active_workers_and_skips_queued_photos(tmp_path: Path, monkeypatch):
    album_id, items = _setup_album(tmp_path, monkeypatch, photo_count=3)
    monkeypatch.setattr(pipeline.os, "cpu_count", lambda: 2)
    both_workers_started = threading.Event()
    release_workers = threading.Event()
    started_lock = threading.Lock()
    started_count = 0

    def blocking_analyze(_album_id: int, photo: Dict[str, Any]) -> None:
        nonlocal started_count
        with started_lock:
            started_count += 1
            if started_count == 2:
                both_workers_started.set()
        release_workers.wait(timeout=30)
        _save_analysis(photo)

    monkeypatch.setattr(pipeline, "_analyze_single_photo", blocking_analyze)
    pipeline.start_album_pipeline_background(
        album_id,
        str(tmp_path),
        False,
        CullingSettings(),
    )
    assert both_workers_started.wait(timeout=5)
    assert not pipeline.cancel_album_pipeline(album_id, wait=False)
    release_workers.set()
    assert pipeline.cancel_album_pipeline(album_id, wait=True, timeout=5)

    album = database.get_album(album_id)
    photos = database.get_album_photos(album_id)
    assert album is not None
    assert album.status == "cancelled"
    assert album.total_photos == 3
    assert album.analyzed_photos == 2
    assert sum(photo.analyzed for photo in photos) == 2


def test_reanalysis_refreshes_metrics_without_overwriting_user_choices(
    tmp_path: Path, monkeypatch
):
    album_id, items = _setup_album(tmp_path, monkeypatch)
    photo_ids = database.insert_photos_bulk(album_id, items)
    for photo_id in photo_ids:
        database.save_photo_analysis(
            photo_id,
            {
                "detected_category": "landscape",
                "detected_category_confidence": 0.62,
                "global_sharpness": 65.0,
                "subject_sharpness": 65.0,
                "exposure_score": 70.0,
                "composition_score": 70.0,
            },
            faces=[],
            embedding=None,
        )
    database.batch_update_photos(
        album_id,
        [photo_ids[0]],
        rating=5,
        color_label="green",
        user_flag="pick",
    )
    database.update_album_status(album_id, "ready", total_photos=2, analyzed_photos=2)

    def refresh_analysis(_album_id: int, photo: Dict[str, Any]) -> None:
        database.save_photo_analysis(
            int(photo["id"]),
            {
                "detected_category": "wedding_event",
                "detected_category_confidence": 0.91,
                "global_sharpness": 88.0,
                "subject_sharpness": 86.0,
                "exposure_score": 90.0,
                "composition_score": 84.0,
            },
            faces=[],
            embedding=None,
        )

    monkeypatch.setattr(pipeline, "_analyze_single_photo", refresh_analysis)
    pipeline.run_album_reanalysis_sync(
        album_id,
        CullingSettings(culling_mode="ai_assisted"),
        threading.Event(),
    )

    album = database.get_album(album_id)
    photos = database.get_album_photos(album_id)
    assert album is not None
    assert album.status == "ready"
    assert album.analyzed_photos == 2
    refreshed = next(photo for photo in photos if photo.id == photo_ids[0])
    assert refreshed.detected_category == "wedding_event"
    assert refreshed.detected_category_confidence == 0.91
    assert refreshed.rating == 5
    assert refreshed.color_label == "green"
    assert refreshed.user_flag == "pick"
    assert refreshed.ai_status == "pending"
