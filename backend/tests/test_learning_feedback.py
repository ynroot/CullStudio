from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from app import database
from app.ai.decision_engine import run_culling_decisions
from app.models_schema import CullingSettings


def _create_album(tmp_path: Path, monkeypatch) -> tuple[int, list[int]]:
    data_dir = tmp_path / "data"
    monkeypatch.setattr("app.config.DATA_DIR", data_dir)
    monkeypatch.setattr("app.config.CACHE_DIR", data_dir / "cache")
    monkeypatch.setattr("app.config.DB_PATH", data_dir / "test.db")
    database.init_db()
    album_id = database.create_album("Learning test", str(tmp_path), CullingSettings())
    items = [
        {
            "file_path": str(tmp_path / f"photo-{index}.jpg"),
            "file_name": f"photo-{index}.jpg",
            "extension": ".jpg",
            "is_raw": False,
            "captured_ts": float(index),
        }
        for index in range(2)
    ]
    return album_id, database.insert_photos_bulk(album_id, items)


def _save_analysis(photo_id: int, category: str, embedding: np.ndarray, faces=None) -> None:
    database.save_photo_analysis(
        photo_id,
        {
            "detected_category": category,
            "detected_category_confidence": 0.7,
            "global_sharpness": 80.0,
            "subject_sharpness": 80.0,
            "exposure_score": 80.0,
            "composition_score": 80.0,
            "has_person": bool(faces),
        },
        faces=faces or [],
        embedding=embedding,
    )


def test_corrections_persist_apply_to_culling_and_suggest_for_similar_photos(
    tmp_path: Path, monkeypatch
):
    album_id, photo_ids = _create_album(tmp_path, monkeypatch)
    embedding = np.asarray([1.0, 0.0, 0.0], dtype=np.float32)
    detected_face = {
        "bbox_norm": [0.1, 0.1, 0.6, 0.6],
        "eye_sharpness": 90.0,
        "face_sharpness": 90.0,
    }
    _save_analysis(photo_ids[0], "portrait", embedding, [detected_face])
    _save_analysis(photo_ids[1], "landscape", embedding)

    assert database.update_photo_corrections(
        album_id,
        photo_ids[0],
        category_correction="product",
        update_category=True,
        person_correction=False,
        update_person=True,
    )

    photos = {photo.id: photo for photo in database.get_album_photos(album_id)}
    corrected = photos[photo_ids[0]]
    similar = photos[photo_ids[1]]
    assert corrected.category_correction == "product"
    assert corrected.person_correction is False
    assert corrected.has_person is False
    assert corrected.face_count == 0
    assert len(corrected.faces) == 1
    assert similar.learned_category == "product"
    assert similar.learned_category_similarity == 1.0
    assert similar.learned_person is False

    corrected_features = next(
        feature
        for feature in database.get_album_features_for_culling(album_id)
        if feature["id"] == photo_ids[0]
    )
    decision = run_culling_decisions(
        [corrected_features],
        CullingSettings(session_profile="portrait"),
    )[0]
    assert json.loads(decision["decision_details_json"])["category"] == "product"

    _save_analysis(photo_ids[0], "landscape", embedding)
    persisted = next(
        photo for photo in database.get_album_photos(album_id) if photo.id == photo_ids[0]
    )
    assert persisted.category_correction == "product"
    assert persisted.person_correction is False
