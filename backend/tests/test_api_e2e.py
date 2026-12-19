from __future__ import annotations

import os
import shutil
import time
from pathlib import Path

import cv2
import numpy as np
from fastapi.testclient import TestClient


def _create_synthetic_shoot(shoot_dir: Path) -> None:
    shoot_dir.mkdir(parents=True, exist_ok=True)

    # 1. Crisp landscape scene (mountains + high-frequency texture)
    land1 = np.zeros((600, 800, 3), dtype=np.uint8)
    land1[:300, :] = (210, 160, 90)  # sky
    land1[300:, :] = (50, 110, 45)   # ground
    for x in range(20, 780, 24):
        cv2.line(land1, (x, 220), (x + 12, 480), (20, 40, 20), 2)
        cv2.circle(land1, (x, 360), 6, (230, 230, 220), -1)
    cv2.imwrite(str(shoot_dir / "01_landscape_sharp.jpg"), land1, [cv2.IMWRITE_JPEG_QUALITY, 95])

    # 2. Blurry duplicate of the same landscape
    land_blur = cv2.GaussianBlur(land1, (35, 35), 11.0)
    cv2.imwrite(str(shoot_dir / "02_landscape_blur.jpg"), land_blur, [cv2.IMWRITE_JPEG_QUALITY, 90])

    # 3. Accidental lens-cap black image
    black = np.zeros((600, 800, 3), dtype=np.uint8)
    cv2.imwrite(str(shoot_dir / "03_accidental_black.jpg"), black)


def test_full_pipeline_api_e2e(tmp_path: Path, monkeypatch):
    data_dir = tmp_path / "data"
    monkeypatch.setenv("CULLSTUDIO_OFFLINE", "1")
    monkeypatch.setenv("CULLSTUDIO_DEV_NO_AUTH", "1")

    from app import config, database, pipeline

    monkeypatch.setattr(config, "DATA_DIR", data_dir)
    monkeypatch.setattr(config, "CACHE_DIR", data_dir / "cache")
    monkeypatch.setattr(config, "DB_PATH", data_dir / "test.db")
    (data_dir / "cache").mkdir(parents=True, exist_ok=True)
    trash_dir = tmp_path / "system-trash"

    def fake_send2trash(path: str) -> None:
        trash_dir.mkdir(exist_ok=True)
        shutil.move(path, trash_dir / Path(path).name)

    monkeypatch.setattr(database, "send2trash", fake_send2trash)

    shoot_dir = tmp_path / "shoot"
    _create_synthetic_shoot(shoot_dir)

    from app.main import app

    with TestClient(app) as client:
        h = client.get("/api/health")
        assert h.status_code == 200
        assert h.json()["ok"] is True

        inspect_res = client.post(
            "/api/folders/inspect",
            json={"folder_path": str(shoot_dir), "include_subfolders": False},
        )
        assert inspect_res.status_code == 200
        assert inspect_res.json()["total_photos"] == 3

        selected_inspect_res = client.post(
            "/api/folders/inspect",
            json={
                "folder_path": str(shoot_dir),
                "include_subfolders": True,
                "selected_files": [str(shoot_dir / "01_landscape_sharp.jpg")],
            },
        )
        assert selected_inspect_res.status_code == 200
        assert selected_inspect_res.json()["selected_count"] == 1

        browse_res = client.get("/api/folders/browse", params={"path": str(shoot_dir)})
        assert browse_res.status_code == 200
        assert browse_res.json()["current_path"] == str(shoot_dir)

        create_res = client.post(
            "/api/albums",
            json={
                "name": "Sessao Teste",
                "folder_path": str(shoot_dir),
                "include_subfolders": False,
                "settings": {
                    "culling_mode": "automated",
                    "session_profile": "landscape",
                    "aggressiveness": "balanced",
                },
            },
        )
        assert create_res.status_code == 200
        album_id = create_res.json()["id"]

        # Wait up to 15s for background pipeline to finish
        album = None
        for _ in range(60):
            r = client.get(f"/api/albums/{album_id}")
            assert r.status_code == 200
            album = r.json()
            if album["status"] in ("ready", "error"):
                break
            time.sleep(0.25)

        assert album is not None
        assert album["status"] == "ready", album.get("error_message")
        assert album["total_photos"] == 3
        assert album["analyzed_photos"] == 3

        selected_album_res = client.post(
            "/api/albums",
            json={
                "folder_path": str(shoot_dir),
                "selected_files": [str(shoot_dir / "01_landscape_sharp.jpg")],
                "include_subfolders": True,
            },
        )
        assert selected_album_res.status_code == 200
        selected_album_id = selected_album_res.json()["id"]
        selected_album = None
        for _ in range(60):
            r = client.get(f"/api/albums/{selected_album_id}")
            selected_album = r.json()
            if selected_album["status"] in ("ready", "error"):
                break
            time.sleep(0.25)
        assert selected_album is not None
        assert selected_album["status"] == "ready", selected_album.get("error_message")
        assert selected_album["total_photos"] == 1
        selected_photos = client.get(f"/api/albums/{selected_album_id}/photos").json()
        selected_photo_id = selected_photos[0]["id"]

        cross_album_patch = client.patch(
            f"/api/albums/{album_id}/photos/batch",
            json={"photo_ids": [selected_photo_id], "rating": 1},
        )
        assert cross_album_patch.status_code == 400
        selected_photo_after_patch = client.get(
            f"/api/albums/{selected_album_id}/photos"
        ).json()[0]
        assert selected_photo_after_patch["rating"] == 0

        photos_res = client.get(f"/api/albums/{album_id}/photos")
        assert photos_res.status_code == 200
        by_name = {p["file_name"]: p for p in photos_res.json()}

        assert by_name["01_landscape_sharp.jpg"]["ai_status"] == "selected"
        assert by_name["02_landscape_blur.jpg"]["ai_status"] in ("blurry", "duplicate")
        assert by_name["03_accidental_black.jpg"]["ai_status"] == "accidental"

        # Test batch update + instant re-cull + XMP export
        sharp_id = by_name["01_landscape_sharp.jpg"]["id"]
        correction_res = client.patch(
            f"/api/albums/{album_id}/photos/{sharp_id}/corrections",
            json={"category_correction": "product", "person_correction": False},
        )
        assert correction_res.status_code == 200
        assert correction_res.json()["category_correction"] == "product"
        assert correction_res.json()["person_correction"] is False
        assert correction_res.json()["has_person"] is False

        patch_res = client.patch(
            f"/api/albums/{album_id}/photos/batch",
            json={"photo_ids": [sharp_id], "rating": 5, "user_flag": "pick"},
        )
        assert patch_res.status_code == 200

        reanalyze_res = client.post(f"/api/albums/{album_id}/reanalyze")
        assert reanalyze_res.status_code == 200
        reanalyzed_album = None
        for _ in range(60):
            reanalyzed_album = client.get(f"/api/albums/{album_id}").json()
            if (
                reanalyzed_album["status"] in ("ready", "error")
                and not pipeline.is_album_pipeline_active(album_id)
            ):
                break
            time.sleep(0.25)
        assert reanalyzed_album is not None
        assert reanalyzed_album["status"] == "ready", reanalyzed_album.get("error_message")
        refreshed_photos = client.get(f"/api/albums/{album_id}/photos").json()
        refreshed_sharp_photo = next(photo for photo in refreshed_photos if photo["id"] == sharp_id)
        assert refreshed_sharp_photo["rating"] == 5
        assert refreshed_sharp_photo["user_flag"] == "pick"
        assert refreshed_sharp_photo["category_correction"] == "product"
        assert refreshed_sharp_photo["person_correction"] is False

        recull_res = client.post(
            f"/api/albums/{album_id}/recull",
            json={"culling_mode": "automated", "session_profile": "landscape", "aggressiveness": "aggressive"},
        )
        assert recull_res.status_code == 200

        export_res = client.post(
            f"/api/albums/{album_id}/export",
            json={"mode": "xmp_sidecar", "write_xmp_for_all": True},
        )
        assert export_res.status_code == 200
        assert export_res.json()["xmp_written"] == 3
        assert (shoot_dir / "01_landscape_sharp.xmp").exists()

        destination = tmp_path / "moved"
        move_res = client.post(
            f"/api/albums/{selected_album_id}/export",
            json={
                "mode": "move_selected",
                "destination_folder": str(destination),
                "include_paired_raw": False,
                "filter_scope": "custom_ids",
                "photo_ids": [selected_photo_id],
                "write_xmp_for_all": False,
            },
        )
        assert move_res.status_code == 200, move_res.text
        moved_file = destination / "01_landscape_sharp.jpg"
        assert moved_file.exists()
        assert not (shoot_dir / "01_landscape_sharp.jpg").exists()

        moved_album_photo = client.get(
            f"/api/albums/{selected_album_id}/photos"
        ).json()[0]
        assert moved_album_photo["file_path"] == str(moved_file)
        moved_shared_photo = client.get(f"/api/albums/{album_id}/photos").json()
        shared_photo = next(photo for photo in moved_shared_photo if photo["id"] == by_name["01_landscape_sharp.jpg"]["id"])
        assert shared_photo["file_path"] == str(moved_file)

        shared_disk_delete = client.request(
            "DELETE",
            f"/api/albums/{selected_album_id}/photos",
            json={"photo_ids": [selected_photo_id], "send_to_trash": True},
        )
        assert shared_disk_delete.status_code == 409
        assert moved_file.exists()

        cross_album_remove = client.request(
            "DELETE",
            f"/api/albums/{album_id}/photos",
            json={"photo_ids": [selected_photo_id]},
        )
        assert cross_album_remove.status_code == 400

        remove_res = client.request(
            "DELETE",
            f"/api/albums/{selected_album_id}/photos",
            json={"photo_ids": [selected_photo_id]},
        )
        assert remove_res.status_code == 200
        assert remove_res.json()["removed_count"] == 1
        assert moved_file.exists()
        assert client.get(f"/api/albums/{selected_album_id}/photos").json() == []
        remaining_album = client.get(f"/api/albums/{selected_album_id}").json()
        assert remaining_album["total_photos"] == 0
        assert remaining_album["analyzed_photos"] == 0
        assert any(
            photo["file_path"] == str(moved_file)
            for photo in client.get(f"/api/albums/{album_id}/photos").json()
        )

        black_photo_id = by_name["03_accidental_black.jpg"]["id"]
        disk_remove = client.request(
            "DELETE",
            f"/api/albums/{album_id}/photos",
            json={"photo_ids": [black_photo_id], "send_to_trash": True},
        )
        assert disk_remove.status_code == 200
        assert disk_remove.json()["trashed_files"] == 1
        assert not (shoot_dir / "03_accidental_black.jpg").exists()
        assert (trash_dir / "03_accidental_black.jpg").exists()
