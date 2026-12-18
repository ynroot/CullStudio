from __future__ import annotations

import asyncio
import concurrent.futures
import logging
import os
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

import cv2
import numpy as np

from . import cull_log, database
from .ai.model_manager import get_ai_runtime_status
from .ai.decision_engine import run_culling_decisions
from .ai.face_analyzer import analyze_faces, analyze_person_focus
from .ai.scene_analyzer import analyze_scene_and_embedding
from .ai.technical_analyzer import analyze_technical_metrics
from .models_schema import CullingSettings
from .raw_loader import load_image_and_cache_derivatives, scan_folder, scan_selected_files

logger = logging.getLogger(__name__)

_ws_broadcast_fn: Optional[Callable[[int, Dict[str, Any]], None]] = None


@dataclass
class ActiveAlbumJob:
    cancel_event: threading.Event
    thread: threading.Thread


_active_jobs: Dict[int, ActiveAlbumJob] = {}
_jobs_lock = threading.Lock()


def set_ws_broadcaster(fn: Callable[[int, Dict[str, Any]], None]) -> None:
    global _ws_broadcast_fn
    _ws_broadcast_fn = fn


def _emit(album_id: int, payload: Dict[str, Any]) -> None:
    if _ws_broadcast_fn is not None:
        try:
            _ws_broadcast_fn(album_id, payload)
        except Exception:
            pass


class _ProgressReporter:
    """Throttles progress DB writes + WebSocket emits during analysis.

    Workers finish photos far faster than the UI can usefully refresh;
    writing a status commit and broadcasting per photo turns a
    5,000-photo album into ~5,000 commits and socket events. At most
    one report per ``min_interval`` seconds goes out, plus a forced
    report for the final photo so the end state is never stale.
    """

    def __init__(self, album_id: int, total: int, min_interval: float = 0.25) -> None:
        self._album_id = album_id
        self._total = total
        self._min_interval = min_interval
        self._lock = threading.Lock()
        self._last_report = 0.0

    def report(self, analyzed: int, processed: int, failed: int) -> None:
        now = time.monotonic()
        with self._lock:
            if (
                processed < self._total
                and now - self._last_report < self._min_interval
            ):
                return
            self._last_report = now
        database.update_album_status(
            self._album_id,
            "analyzing",
            analyzed_photos=analyzed,
        )
        _emit(
            self._album_id,
            {
                "type": "progress",
                "status": "analyzing",
                "analyzed": analyzed,
                "processed": processed,
                "failed": failed,
                "total": self._total,
                "album_id": self._album_id,
            },
        )


def _analyze_single_photo(album_id: int, photo: Dict[str, Any]) -> None:
    photo_id = int(photo["id"])
    pil_img, thumb_path, preview_path, orig_w, orig_h = load_image_and_cache_derivatives(
        album_id=album_id,
        photo_id=photo_id,
        file_path=photo["file_path"],
        is_raw=bool(photo["is_raw"]),
    )
    rgb_np = np.array(pil_img)
    bgr_np = cv2.cvtColor(rgb_np, cv2.COLOR_RGB2BGR)

    tech = analyze_technical_metrics(bgr_np)
    faces = analyze_faces(bgr_np, album_id=album_id, photo_id=photo_id)

    has_person = len(faces) > 0
    person_sharpness: Optional[float] = None
    if faces:
        weighted_sum = 0.0
        weight_total = 0.0
        for f in faces:
            bbox = f.get("bbox_norm") or [0.0, 0.0, 0.5, 0.5]
            area = max(1e-4, (float(bbox[2]) - float(bbox[0])) * (float(bbox[3]) - float(bbox[1])))
            wt = area ** 0.75
            face_focus = 0.65 * float(f["eye_sharpness"]) + 0.35 * float(f["face_sharpness"])
            weighted_sum += wt * face_focus
            weight_total += wt
        person_sharpness = round(weighted_sum / max(weight_total, 1e-6), 2)
    else:
        has_person, person_sharpness = analyze_person_focus(bgr_np)

    category, category_confidence, embedding, dhash_hex, clip_accidental = analyze_scene_and_embedding(
        pil_img=pil_img,
        bgr_img=bgr_np,
        face_count=len(faces),
        has_person=has_person,
    )

    any_closed = any(bool(f["eyes_closed"]) for f in faces)
    eye_sharp = (
        max(float(f["eye_sharpness"]) for f in faces)
        if faces
        else (person_sharpness if person_sharpness is not None else tech["subject_sharpness"])
    )
    eyes_open_score = (
        sum(max(0.0, (1.0 - max(f["blink_left"], f["blink_right"])) * 100.0) for f in faces) / len(faces)
        if faces
        else 100.0
    )
    expr_score = (
        sum(58.0 + f["smile_score"] * 42.0 for f in faces) / len(faces)
        if faces
        else 60.0
    )

    metrics = {
        "width": orig_w,
        "height": orig_h,
        "thumb_path": thumb_path,
        "preview_path": preview_path,
        "detected_category": category,
        "detected_category_confidence": category_confidence,
        "overall_score": person_sharpness if person_sharpness is not None else tech["subject_sharpness"],
        "global_sharpness": tech["global_sharpness"],
        "subject_sharpness": tech["subject_sharpness"],
        "eye_sharpness": round(eye_sharp, 2),
        "eyes_open_score": round(eyes_open_score, 2),
        "expression_score": round(min(100.0, expr_score), 2),
        "exposure_score": tech["exposure_score"],
        "composition_score": tech["composition_score"],
        "motion_blur_ratio": tech["motion_blur_ratio"],
        "clipped_highlights_pct": tech["clipped_highlights_pct"],
        "crushed_shadows_pct": tech["crushed_shadows_pct"],
        "has_closed_eyes": any_closed,
        "has_person": has_person,
        "person_sharpness": person_sharpness,
        "is_accidental": bool(tech["is_accidental"] or clip_accidental),
        "dhash_int": dhash_hex,
    }
    database.save_photo_analysis(
        photo_id=photo_id,
        metrics=metrics,
        faces=faces,
        embedding=embedding,
    )


def recompute_album_cull(
    album_id: int,
    settings: CullingSettings,
    db_path: Optional[Path] = None,
    analyzed_only: bool = True,
) -> int:
    database.update_album_settings(album_id, settings, db_path=db_path)
    features = database.get_album_features_for_culling(
        album_id,
        db_path=db_path,
        analyzed_only=analyzed_only,
    )
    started = time.monotonic()
    decisions = run_culling_decisions(features, settings)
    database.save_culling_decisions(decisions, db_path=db_path)
    album = database.get_album(album_id, db_path=db_path)
    cull_log.record_cull_run(
        album_id=album_id,
        album_name=getattr(album, "name", "") or "",
        kind="cull",
        settings=settings.model_dump() if hasattr(settings, "model_dump") else dict(settings),
        ai_runtime=get_ai_runtime_status(),
        features=features,
        decisions=decisions,
        duration_sec=round(time.monotonic() - started, 3),
    )
    _emit(album_id, {"type": "cull_updated", "album_id": album_id})
    return len(decisions)


def run_album_pipeline_sync(
    album_id: int,
    folder_path: str,
    include_subfolders: bool,
    settings: CullingSettings,
    cancel_event: Optional[threading.Event] = None,
    selected_files: Optional[List[str]] = None,
    scanned_items: Optional[List[Dict[str, Any]]] = None,
) -> None:
    try:
        if cancel_event and cancel_event.is_set():
            database.update_album_status(
                album_id,
                "cancelled",
                error_message="Análise cancelada pelo utilizador.",
            )
            _emit(album_id, {"type": "complete", "status": "cancelled", "album_id": album_id})
            return

        database.update_album_status(album_id, "scanning")
        _emit(album_id, {"type": "status", "status": "scanning", "album_id": album_id})

        if scanned_items is not None:
            # Album creation already scanned (and validated) these
            # exact items; scanning again would repeat the full EXIF
            # pass over the folder for no new information.
            scanned = scanned_items
        elif selected_files:
            scanned = scan_selected_files(
                selected_files,
                group_raw_jpeg_pairs=settings.group_raw_jpeg_pairs,
                cancel_event=cancel_event,
            )
        else:
            scanned = scan_folder(
                Path(folder_path),
                include_subfolders=include_subfolders,
                group_raw_jpeg_pairs=settings.group_raw_jpeg_pairs,
                cancel_event=cancel_event,
            )
        total = len(scanned)
        if cancel_event and cancel_event.is_set():
            database.update_album_status(
                album_id,
                "cancelled",
                total_photos=0,
                analyzed_photos=0,
                error_message="Análise cancelada pelo utilizador.",
            )
            _emit(
                album_id,
                {"type": "complete", "status": "cancelled", "album_id": album_id, "total": total},
            )
            return
        if total == 0:
            database.update_album_status(album_id, "ready", total_photos=0, analyzed_photos=0)
            _emit(album_id, {"type": "complete", "album_id": album_id, "total": 0})
            return

        inserted_ids = database.insert_photos_bulk(album_id, scanned)
        for item, pid in zip(scanned, inserted_ids):
            item["id"] = pid

        if cancel_event and cancel_event.is_set():
            database.update_album_status(
                album_id,
                "cancelled",
                total_photos=total,
                analyzed_photos=0,
                error_message="Análise cancelada pelo utilizador.",
            )
            _emit(
                album_id,
                {"type": "complete", "status": "cancelled", "album_id": album_id, "total": total},
            )
            return

        database.update_album_status(
            album_id, "analyzing", total_photos=total, analyzed_photos=0
        )
        _emit(
            album_id,
            {"type": "progress", "status": "analyzing", "analyzed": 0, "total": total, "album_id": album_id},
        )

        workers = min(4, max(2, (os.cpu_count() or 4) // 2))
        processed = 0
        analyzed = 0
        failed = 0
        lock = threading.Lock()
        progress = _ProgressReporter(album_id, total)

        def _worker(photo_item: Dict[str, Any]) -> None:
            nonlocal processed, analyzed, failed
            if cancel_event and cancel_event.is_set():
                return
            try:
                _analyze_single_photo(album_id, photo_item)
            except Exception as exc:
                logger.exception("Failed analyzing photo %s: %s", photo_item.get("file_path"), exc)
                succeeded = False
            else:
                succeeded = True
            finally:
                with lock:
                    processed += 1
                    if succeeded:
                        analyzed += 1
                    else:
                        failed += 1
                    processed_count = processed
                    analyzed_count = analyzed
                    failed_count = failed
                progress.report(analyzed_count, processed_count, failed_count)

        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            futures = [pool.submit(_worker, item) for item in scanned]
            for fut in concurrent.futures.as_completed(futures):
                fut.result()

        if cancel_event and cancel_event.is_set():
            database.update_album_status(
                album_id,
                "cancelled",
                analyzed_photos=analyzed,
                error_message="Análise cancelada pelo utilizador.",
            )
            _emit(
                album_id,
                {
                    "type": "complete",
                    "status": "cancelled",
                    "analyzed": analyzed,
                    "processed": processed,
                    "total": total,
                    "album_id": album_id,
                },
            )
            return

        if failed:
            recompute_album_cull(album_id, settings, analyzed_only=True)
            if cancel_event and cancel_event.is_set():
                database.update_album_status(
                    album_id,
                    "cancelled",
                    analyzed_photos=analyzed,
                    error_message="Análise cancelada pelo utilizador.",
                )
                _emit(
                    album_id,
                    {
                        "type": "complete",
                        "status": "cancelled",
                        "analyzed": analyzed,
                        "processed": processed,
                        "total": total,
                        "album_id": album_id,
                    },
                )
                return
            error_message = f"Falha na análise de {failed} de {total} fotografias."
            if analyzed > 0:
                # Partial success is usable: ready with a warning, not error.
                database.update_album_status(
                    album_id,
                    "ready",
                    analyzed_photos=analyzed,
                    error_message=error_message,
                )
                _emit(
                    album_id,
                    {
                        "type": "complete",
                        "status": "ready",
                        "warning": error_message,
                        "analyzed": analyzed,
                        "failed": failed,
                        "total": total,
                        "album_id": album_id,
                    },
                )
                return
            database.update_album_status(
                album_id,
                "error",
                analyzed_photos=analyzed,
                error_message=error_message,
            )
            _emit(
                album_id,
                {
                    "type": "error",
                    "status": "error",
                    "error": error_message,
                    "analyzed": analyzed,
                    "failed": failed,
                    "total": total,
                    "album_id": album_id,
                },
            )
            return

        if cancel_event and cancel_event.is_set():
            database.update_album_status(
                album_id,
                "cancelled",
                analyzed_photos=analyzed,
                error_message="Análise cancelada pelo utilizador.",
            )
            _emit(
                album_id,
                {
                    "type": "complete",
                    "status": "cancelled",
                    "analyzed": analyzed,
                    "processed": processed,
                    "total": total,
                    "album_id": album_id,
                },
            )
            return

        recompute_album_cull(album_id, settings)
        if cancel_event and cancel_event.is_set():
            database.update_album_status(
                album_id,
                "cancelled",
                analyzed_photos=analyzed,
                error_message="Análise cancelada pelo utilizador.",
            )
            _emit(
                album_id,
                {
                    "type": "complete",
                    "status": "cancelled",
                    "analyzed": analyzed,
                    "processed": processed,
                    "total": total,
                    "album_id": album_id,
                },
            )
            return
        database.update_album_status(album_id, "ready", analyzed_photos=analyzed)
        _emit(
            album_id,
            {"type": "complete", "status": "ready", "analyzed": analyzed, "total": total, "album_id": album_id},
        )
    except Exception as exc:
        logger.exception("Album pipeline error for album %s: %s", album_id, exc)
        database.update_album_status(album_id, "error", error_message=str(exc))
        _emit(album_id, {"type": "error", "error": str(exc), "album_id": album_id})
    finally:
        with _jobs_lock:
            job = _active_jobs.get(album_id)
            if job and job.cancel_event is cancel_event:
                _active_jobs.pop(album_id, None)


def start_album_pipeline_background(
    album_id: int,
    folder_path: str,
    include_subfolders: bool,
    settings: CullingSettings,
    selected_files: Optional[List[str]] = None,
    scanned_items: Optional[List[Dict[str, Any]]] = None,
) -> None:
    cancel_event = threading.Event()
    t = threading.Thread(
        target=run_album_pipeline_sync,
        args=(
            album_id,
            folder_path,
            include_subfolders,
            settings,
            cancel_event,
            selected_files,
            scanned_items,
        ),
        daemon=True,
    )
    with _jobs_lock:
        existing = _active_jobs.get(album_id)
        if existing and existing.thread.is_alive():
            raise RuntimeError(f"Album {album_id} já tem uma análise em curso.")
        _active_jobs.pop(album_id, None)
        _active_jobs[album_id] = ActiveAlbumJob(cancel_event, t)
        t.start()


def run_album_reanalysis_sync(
    album_id: int,
    settings: CullingSettings,
    cancel_event: Optional[threading.Event] = None,
) -> None:
    try:
        photos = database.get_album_photos(album_id)
        photo_items = [
            {"id": photo.id, "file_path": photo.file_path, "is_raw": photo.is_raw}
            for photo in photos
        ]
        total = len(photo_items)
        if total == 0:
            database.update_album_status(
                album_id, "ready", total_photos=0, analyzed_photos=0, error_message=""
            )
            _emit(album_id, {"type": "complete", "status": "ready", "total": 0, "album_id": album_id})
            return

        database.update_album_status(
            album_id,
            "analyzing",
            total_photos=total,
            analyzed_photos=0,
            error_message="",
        )
        _emit(
            album_id,
            {
                "type": "progress",
                "status": "analyzing",
                "analyzed": 0,
                "processed": 0,
                "failed": 0,
                "total": total,
                "album_id": album_id,
            },
        )

        workers = min(4, max(2, (os.cpu_count() or 4) // 2))
        processed = 0
        analyzed = 0
        failed = 0
        lock = threading.Lock()
        progress = _ProgressReporter(album_id, total)

        def _worker(photo_item: Dict[str, Any]) -> None:
            nonlocal processed, analyzed, failed
            if cancel_event and cancel_event.is_set():
                return
            try:
                _analyze_single_photo(album_id, photo_item)
            except Exception as exc:
                logger.exception("Failed reanalyzing photo %s: %s", photo_item.get("file_path"), exc)
                succeeded = False
            else:
                succeeded = True
            finally:
                with lock:
                    processed += 1
                    if succeeded:
                        analyzed += 1
                    else:
                        failed += 1
                    processed_count = processed
                    analyzed_count = analyzed
                    failed_count = failed
                progress.report(analyzed_count, processed_count, failed_count)

        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            futures = [pool.submit(_worker, item) for item in photo_items]
            for future in concurrent.futures.as_completed(futures):
                future.result()

        if cancel_event and cancel_event.is_set():
            database.update_album_status(
                album_id,
                "cancelled",
                analyzed_photos=analyzed,
                error_message="Reanálise cancelada pelo utilizador.",
            )
            _emit(
                album_id,
                {
                    "type": "complete",
                    "status": "cancelled",
                    "analyzed": analyzed,
                    "processed": processed,
                    "total": total,
                    "album_id": album_id,
                },
            )
            return

        recompute_album_cull(album_id, settings, analyzed_only=True)
        if failed:
            error_message = f"Falha na reanálise de {failed} de {total} fotografias."
            if analyzed > 0:
                database.update_album_status(
                    album_id,
                    "ready",
                    analyzed_photos=analyzed,
                    error_message=error_message,
                )
                _emit(
                    album_id,
                    {
                        "type": "complete",
                        "status": "ready",
                        "warning": error_message,
                        "analyzed": analyzed,
                        "failed": failed,
                        "total": total,
                        "album_id": album_id,
                    },
                )
                return
            database.update_album_status(
                album_id,
                "error",
                analyzed_photos=analyzed,
                error_message=error_message,
            )
            _emit(
                album_id,
                {
                    "type": "error",
                    "status": "error",
                    "error": error_message,
                    "analyzed": analyzed,
                    "failed": failed,
                    "total": total,
                    "album_id": album_id,
                },
            )
            return

        database.update_album_status(
            album_id,
            "ready",
            analyzed_photos=analyzed,
            error_message="",
        )
        _emit(
            album_id,
            {
                "type": "complete",
                "status": "ready",
                "analyzed": analyzed,
                "total": total,
                "album_id": album_id,
            },
        )
    except Exception as exc:
        logger.exception("Album reanalysis error for album %s: %s", album_id, exc)
        database.update_album_status(album_id, "error", error_message=str(exc))
        _emit(album_id, {"type": "error", "status": "error", "error": str(exc), "album_id": album_id})
    finally:
        with _jobs_lock:
            job = _active_jobs.get(album_id)
            if job and job.cancel_event is cancel_event:
                _active_jobs.pop(album_id, None)


def start_album_reanalysis_background(album_id: int, settings: CullingSettings) -> None:
    cancel_event = threading.Event()
    thread = threading.Thread(
        target=run_album_reanalysis_sync,
        args=(album_id, settings, cancel_event),
        daemon=True,
    )
    with _jobs_lock:
        existing = _active_jobs.get(album_id)
        if existing and existing.thread.is_alive():
            raise RuntimeError(f"Album {album_id} já tem uma análise em curso.")
        database.update_album_status(
            album_id,
            "analyzing",
            analyzed_photos=0,
            error_message="",
        )
        _active_jobs.pop(album_id, None)
        _active_jobs[album_id] = ActiveAlbumJob(cancel_event, thread)
        thread.start()


def is_album_pipeline_active(album_id: int) -> bool:
    with _jobs_lock:
        job = _active_jobs.get(album_id)
        return bool(job and job.thread.is_alive())


def cancel_album_pipeline(
    album_id: int,
    wait: bool = False,
    timeout: Optional[float] = None,
) -> bool:
    with _jobs_lock:
        job = _active_jobs.get(album_id)
        if job is None:
            return True
        job.cancel_event.set()

    if wait:
        job.thread.join(timeout=timeout)
    return not job.thread.is_alive()
