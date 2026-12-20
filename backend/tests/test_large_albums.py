from __future__ import annotations

import os
import time
from collections import defaultdict
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from app import config, database
from app.ai.learning import (
    MIN_SIMILARITY,
    prepare_learning_examples,
    suggest_corrections,
    suggest_corrections_batch,
)
from app.models_schema import CullingSettings


def _setup(tmp_path: Path, monkeypatch) -> Path:
    data_dir = tmp_path / "data"
    monkeypatch.setattr(config, "DATA_DIR", data_dir)
    monkeypatch.setattr(config, "CACHE_DIR", data_dir / "cache")
    monkeypatch.setattr(config, "DB_PATH", data_dir / "test.db")
    (data_dir / "cache").mkdir(parents=True, exist_ok=True)
    database.init_db()
    return data_dir


def _album_with_photo(tmp_path: Path) -> tuple[int, int]:
    album_id = database.create_album("Large", str(tmp_path), CullingSettings())
    photo_ids = database.insert_photos_bulk(
        album_id,
        [
            {
                "file_path": str(tmp_path / "photo.jpg"),
                "file_name": "photo.jpg",
                "extension": ".jpg",
                "is_raw": False,
                "width": 6000,
                "height": 4000,
            }
        ],
    )
    return album_id, photo_ids[0]


def test_delete_album_removes_its_cache_directory(tmp_path, monkeypatch):
    data_dir = _setup(tmp_path, monkeypatch)
    album_id, photo_id = _album_with_photo(tmp_path)
    album_cache = data_dir / "cache" / f"album_{album_id}"
    album_cache.mkdir(parents=True)
    (album_cache / f"{photo_id}_thumb.jpg").write_bytes(b"thumb")
    (album_cache / f"{photo_id}_face_0.jpg").write_bytes(b"crop")
    other_cache = data_dir / "cache" / "album_999999"
    other_cache.mkdir()
    (other_cache / "keep.jpg").write_bytes(b"orphan")

    database.delete_album(album_id)

    assert not album_cache.exists()
    assert database.get_album(album_id) is None
    # Orphan cleanup runs at startup and removes unknown album caches.
    database.init_db()
    assert not other_cache.exists()


def test_remove_album_photos_removes_derivatives_only(tmp_path, monkeypatch):
    data_dir = _setup(tmp_path, monkeypatch)
    album_id, photo_id = _album_with_photo(tmp_path)
    album_cache = data_dir / "cache" / f"album_{album_id}"
    album_cache.mkdir(parents=True)
    thumb = album_cache / f"{photo_id}_thumb.jpg"
    preview = album_cache / f"{photo_id}_preview.jpg"
    sidecar = album_cache / f"{photo_id}_derivatives.json"
    for path in (thumb, preview, sidecar):
        path.write_bytes(b"x")
    with database.get_conn() as conn:
        conn.execute(
            "UPDATE photos SET thumb_path = ?, preview_path = ? WHERE id = ?",
            (str(thumb), str(preview), photo_id),
        )

    removed, trashed, warnings = database.remove_album_photos(album_id, [photo_id])

    assert (removed, trashed, warnings) == (1, 0, [])
    assert not thumb.exists()
    assert not preview.exists()
    assert not sidecar.exists()
    assert album_cache.exists()  # the album itself stays


def test_derivative_cache_hit_keeps_original_dimensions(tmp_path, monkeypatch):
    data_dir = _setup(tmp_path, monkeypatch)
    from app.raw_loader import load_image_and_cache_derivatives

    source = tmp_path / "big.jpg"
    Image.new("RGB", (3200, 2000), (120, 40, 40)).save(source, "JPEG")

    _img, _thumb, _preview, width, height = load_image_and_cache_derivatives(
        album_id=7, photo_id=11, file_path=str(source), is_raw=False
    )
    assert (width, height) == (3200, 2000)

    # Cache hit: preview is <=1600px, but reported size stays original.
    _img, _thumb, _preview, width, height = load_image_and_cache_derivatives(
        album_id=7, photo_id=11, file_path=str(source), is_raw=False
    )
    assert (width, height) == (3200, 2000)

    # Replacing the source file invalidates the derivatives.
    Image.new("RGB", (800, 600), (40, 120, 40)).save(source, "JPEG")
    future = time.time() + 5
    os.utime(source, (future, future))
    img, _thumb, _preview, width, height = load_image_and_cache_derivatives(
        album_id=7, photo_id=11, file_path=str(source), is_raw=False
    )
    assert (width, height) == (800, 600)
    assert img.size == (800, 600)


def _reference_suggest(embedding, examples, photo_id):
    """Original per-photo algorithm, kept as the equivalence oracle."""

    def recommend(label_key):
        vector = np.asarray(embedding, dtype=np.float32).reshape(-1)
        norm = float(np.linalg.norm(vector))
        if norm <= 1e-8:
            return None
        vector = vector / norm
        candidates = []
        for example in examples:
            if int(example["id"]) == photo_id or example.get(label_key) is None:
                continue
            candidate = np.asarray(example["embedding"], dtype=np.float32).reshape(-1)
            if candidate.size != vector.size:
                continue
            candidate_norm = float(np.linalg.norm(candidate))
            if candidate_norm <= 1e-8:
                continue
            similarity = float(np.dot(vector, candidate / candidate_norm))
            if similarity >= MIN_SIMILARITY:
                candidates.append((example[label_key], similarity))
        if not candidates:
            return None
        candidates.sort(key=lambda item: item[1], reverse=True)
        neighbors = candidates[:3]
        votes = defaultdict(float)
        for label, similarity in neighbors:
            votes[label] += similarity
        winner = max(votes, key=votes.get)
        if votes[winner] / sum(votes.values()) < 0.75:
            return None
        return winner, next(s for label, s in neighbors if label == winner)

    suggestions = {}
    category = recommend("category_correction")
    if category is not None:
        suggestions["learned_category"] = category[0]
        suggestions["learned_category_similarity"] = round(category[1], 4)
    person = recommend("person_correction")
    if person is not None:
        suggestions["learned_person"] = bool(person[0])
        suggestions["learned_person_similarity"] = round(person[1], 4)
    return suggestions


def test_learning_batch_matches_reference_semantics():
    rng = np.random.default_rng(42)
    centers = [rng.normal(size=16).astype(np.float32) for _ in range(4)]
    examples = []
    for index in range(120):
        center = centers[index % 4]
        examples.append(
            {
                "id": index + 1,
                "embedding": center + rng.normal(scale=0.05, size=16).astype(np.float32),
                "category_correction": ["portrait", "landscape", None, "product"][index % 4],
                "person_correction": [True, False, None, True][index % 4],
            }
        )
    # A different-dimension example and a zero embedding must be ignored.
    examples.append(
        {
            "id": 999,
            "embedding": np.ones(8, dtype=np.float32),
            "category_correction": "portrait",
            "person_correction": True,
        }
    )
    examples.append(
        {
            "id": 1000,
            "embedding": np.zeros(16, dtype=np.float32),
            "category_correction": "landscape",
            "person_correction": False,
        }
    )

    photos = [
        centers[i % 4] + rng.normal(scale=0.05, size=16).astype(np.float32)
        for i in range(40)
    ]
    photo_ids = list(range(1, 41))  # overlaps example ids: self-exclusion
    prepared = prepare_learning_examples(examples)
    batch = suggest_corrections_batch(photos, photo_ids, prepared)

    for embedding, photo_id, result in zip(photos, photo_ids, batch):
        expected = _reference_suggest(embedding, examples, photo_id)
        assert result == expected
        assert suggest_corrections(embedding, examples, photo_id) == expected


def test_get_album_photos_without_corrections_still_lists(tmp_path, monkeypatch):
    _setup(tmp_path, monkeypatch)
    album_id, photo_id = _album_with_photo(tmp_path)
    database.save_photo_analysis(
        photo_id,
        {"detected_category": "landscape", "width": 6000, "height": 4000},
        faces=[],
        embedding=np.ones(16, dtype=np.float32),
    )
    photos = database.get_album_photos(album_id)
    assert len(photos) == 1
    assert photos[0].width == 6000
    assert photos[0].learned_category is None


def test_large_album_request_caps_accept_20001_items():
    # Export already allowed 200k; remove/import/batch must match so a
    # filtered selection on a >20k album does not fail validation.
    from pydantic import ValidationError

    from app.models_schema import (
        BatchUpdatePhotosRequest,
        CreateAlbumRequest,
        InspectFolderRequest,
        RemoveAlbumPhotosRequest,
    )

    ids = list(range(20001))
    assert len(RemoveAlbumPhotosRequest(photo_ids=ids).photo_ids) == 20001
    assert len(BatchUpdatePhotosRequest(photo_ids=ids).photo_ids) == 20001
    files = [f"/photos/{i}.jpg" for i in range(20001)]
    assert len(
        CreateAlbumRequest(folder_path="/photos", selected_files=files).selected_files
    ) == 20001
    assert len(
        InspectFolderRequest(folder_path="/photos", selected_files=files).selected_files
    ) == 20001
    with pytest.raises(ValidationError):
        RemoveAlbumPhotosRequest(photo_ids=list(range(200001)))
