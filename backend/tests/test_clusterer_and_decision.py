from __future__ import annotations

import json

import numpy as np

from app.ai.clusterer import cluster_duplicates
from app.ai.decision_engine import run_culling_decisions
from app.models_schema import CullingSettings


def _unit_vec(seed: int, dim: int = 32) -> np.ndarray:
    rng = np.random.default_rng(seed)
    v = rng.normal(size=dim).astype(np.float32)
    return v / np.linalg.norm(v)


def test_cluster_duplicates_groups_bursts_and_separates_scenes():
    base_a = _unit_vec(1)
    near_a = (base_a + 0.03 * _unit_vec(2))
    near_a = (near_a / np.linalg.norm(near_a)).astype(np.float32)
    scene_b = _unit_vec(99)

    photos = [
        {"id": 1, "file_name": "IMG_01.jpg", "captured_ts": 100.0, "embedding": base_a, "dhash_int": "0f0f0f0f0f0f0f0f"},
        {"id": 2, "file_name": "IMG_02.jpg", "captured_ts": 101.0, "embedding": near_a, "dhash_int": "0f0f0f0f0f0f0f0e"},
        {"id": 3, "file_name": "IMG_03.jpg", "captured_ts": 102.0, "embedding": scene_b, "dhash_int": "f0f0f0f0f0f0f0f0"},
    ]
    stacks = cluster_duplicates(photos, similarity_threshold=0.85, time_window_sec=10.0)
    assert len(stacks) == 2
    assert [p["id"] for p in stacks[0]] == [1, 2]
    assert [p["id"] for p in stacks[1]] == [3]


def test_portrait_culling_rejects_closed_eyes_and_blurry_and_picks_best():
    emb = _unit_vec(7)
    photos = [
        {
            "id": 10,
            "file_name": "PORT_CLOSED.jpg",
            "captured_ts": 200.0,
            "detected_category": "portrait",
            "face_count": 1,
            "global_sharpness": 75.0,
            "subject_sharpness": 80.0,
            "exposure_score": 82.0,
            "composition_score": 78.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "aaaaaaaaaaaaaaaa",
            "faces": [
                {"blink_left": 0.90, "blink_right": 0.85, "eye_sharpness": 82.0, "smile_score": 0.7, "jaw_open": 0.1}
            ],
        },
        {
            "id": 11,
            "file_name": "PORT_BLURRY.jpg",
            "captured_ts": 201.0,
            "detected_category": "portrait",
            "face_count": 1,
            "global_sharpness": 20.0,
            "subject_sharpness": 22.0,
            "exposure_score": 82.0,
            "composition_score": 78.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "aaaaaaaaaaaaaaaa",
            "faces": [
                {"blink_left": 0.05, "blink_right": 0.06, "eye_sharpness": 18.0, "smile_score": 0.6, "jaw_open": 0.1}
            ],
        },
        {
            "id": 12,
            "file_name": "PORT_WINNER.jpg",
            "captured_ts": 202.0,
            "detected_category": "portrait",
            "face_count": 1,
            "global_sharpness": 76.0,
            "subject_sharpness": 85.0,
            "exposure_score": 88.0,
            "composition_score": 84.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "aaaaaaaaaaaaaaaa",
            "faces": [
                {"blink_left": 0.04, "blink_right": 0.05, "eye_sharpness": 89.0, "smile_score": 0.85, "jaw_open": 0.12}
            ],
        },
        {
            "id": 13,
            "file_name": "PORT_DUP.jpg",
            "captured_ts": 203.0,
            "detected_category": "portrait",
            "face_count": 1,
            "global_sharpness": 72.0,
            "subject_sharpness": 78.0,
            "exposure_score": 80.0,
            "composition_score": 75.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "aaaaaaaaaaaaaaaa",
            "faces": [
                {"blink_left": 0.08, "blink_right": 0.07, "eye_sharpness": 74.0, "smile_score": 0.4, "jaw_open": 0.1}
            ],
        },
    ]

    settings = CullingSettings(culling_mode="automated", session_profile="portrait", aggressiveness="balanced")
    decisions = {d["photo_id"]: d for d in run_culling_decisions(photos, settings)}

    assert decisions[10]["ai_status"] == "closed_eyes"
    assert decisions[11]["ai_status"] == "blurry"
    assert decisions[12]["ai_status"] == "selected"
    assert decisions[12]["is_stack_key"] == 1
    assert decisions[13]["ai_status"] == "duplicate"
    assert "PORT_WINNER.jpg" in decisions[13]["decision_reason"]


def test_shallow_depth_portrait_uses_sharp_eyes_over_soft_background_and_person_average():
    emb = _unit_vec(18)
    photos = [
        {
            "id": 18,
            "file_name": "PORTRAIT_SHARP_EYES_SOFT_BACKGROUND.jpg",
            "captured_ts": 250.0,
            "detected_category": "portrait",
            "face_count": 1,
            "has_person": True,
            "person_sharpness": 35.0,
            "global_sharpness": 16.0,
            "subject_sharpness": 20.0,
            "exposure_score": 82.0,
            "composition_score": 78.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "abababababababab",
            "faces": [
                {"blink_left": 0.05, "blink_right": 0.05, "eye_sharpness": 78.0, "smile_score": 0.7}
            ],
        },
        {
            "id": 19,
            "file_name": "PORTRAIT_SHARP_BACKGROUND_SOFT_EYES.jpg",
            "captured_ts": 251.0,
            "detected_category": "portrait",
            "face_count": 1,
            "has_person": True,
            "person_sharpness": 60.0,
            "global_sharpness": 90.0,
            "subject_sharpness": 92.0,
            "exposure_score": 82.0,
            "composition_score": 78.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "abababababababab",
            "faces": [
                {"blink_left": 0.05, "blink_right": 0.05, "eye_sharpness": 55.0, "smile_score": 0.7}
            ],
        },
    ]

    settings = CullingSettings(
        culling_mode="automated",
        session_profile="portrait",
        aggressiveness="balanced",
    )
    decisions = {d["photo_id"]: d for d in run_culling_decisions(photos, settings)}

    assert decisions[18]["ai_status"] == "selected"
    assert decisions[18]["is_stack_key"] == 1
    assert decisions[19]["ai_status"] == "duplicate"


def test_landscape_culling_uses_global_sharpness_and_exposure():
    emb = _unit_vec(21)
    photos = [
        {
            "id": 20,
            "file_name": "LAND_SHARP.jpg",
            "captured_ts": 300.0,
            "detected_category": "landscape",
            "face_count": 0,
            "global_sharpness": 84.0,
            "subject_sharpness": 82.0,
            "exposure_score": 89.0,
            "composition_score": 85.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "1234567890abcdef",
            "faces": [],
        },
        {
            "id": 21,
            "file_name": "LAND_SOFT.jpg",
            "captured_ts": 301.0,
            "detected_category": "landscape",
            "face_count": 0,
            "global_sharpness": 65.0,
            "subject_sharpness": 64.0,
            "exposure_score": 70.0,
            "composition_score": 70.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "1234567890abcdef",
            "faces": [],
        },
    ]
    settings = CullingSettings(culling_mode="automated", session_profile="landscape")
    decisions = {d["photo_id"]: d for d in run_culling_decisions(photos, settings)}
    assert decisions[20]["ai_status"] == "selected"
    assert decisions[21]["ai_status"] == "duplicate"


def test_eye_focus_threshold_rejects_soft_eyes_and_require_eyes_rejects_no_faces():
    emb = _unit_vec(43)
    photos = [
        {
            "id": 28,
            "file_name": "SOFT_EYES.jpg",
            "captured_ts": 390.0,
            "detected_category": "portrait",
            "face_count": 1,
            "has_person": True,
            "person_sharpness": 85.0,
            "global_sharpness": 82.0,
            "subject_sharpness": 82.0,
            "exposure_score": 85.0,
            "composition_score": 80.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "cccccccccccccccc",
            "faces": [{"blink_left": 0.05, "blink_right": 0.05, "eye_sharpness": 35.0, "smile_score": 0.7}],
        },
        {
            "id": 29,
            "file_name": "NO_FACE.jpg",
            "captured_ts": 391.0,
            "detected_category": "portrait",
            "face_count": 0,
            "has_person": False,
            "global_sharpness": 82.0,
            "subject_sharpness": 82.0,
            "exposure_score": 85.0,
            "composition_score": 80.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "cccccccccccccccd",
            "faces": [],
        },
    ]
    settings = CullingSettings(
        culling_mode="automated",
        session_profile="portrait",
        sharpness_min_threshold=40.0,
        eye_sharpness_threshold=40.0,
        require_detected_eyes=True,
    )
    decisions = {d["photo_id"]: d for d in run_culling_decisions(photos, settings)}

    assert decisions[28]["ai_status"] == "blurry"
    assert "Olhos fora de foco" in decisions[28]["decision_reason"]
    assert decisions[29]["ai_status"] == "blurry"
    assert "Nenhum olho" in decisions[29]["decision_reason"]


def test_people_focus_is_checked_even_for_landscape_and_background_cannot_mask_blur():
    emb = _unit_vec(44)
    photos = [
        {
            "id": 30,
            "file_name": "BACKGROUND_FOCUSED.jpg",
            "captured_ts": 400.0,
            "detected_category": "landscape",
            "face_count": 1,
            "has_person": True,
            "person_sharpness": 24.0,
            "eye_sharpness": 20.0,
            "global_sharpness": 95.0,
            "subject_sharpness": 92.0,
            "exposure_score": 85.0,
            "composition_score": 80.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "bbbbbbbbbbbbbbbb",
            "faces": [],
        },
        {
            "id": 31,
            "file_name": "PERSON_FOCUSED.jpg",
            "captured_ts": 401.0,
            "detected_category": "landscape",
            "face_count": 1,
            "has_person": True,
            "person_sharpness": 78.0,
            "eye_sharpness": 80.0,
            "global_sharpness": 42.0,
            "subject_sharpness": 44.0,
            "exposure_score": 85.0,
            "composition_score": 80.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "bbbbbbbbbbbbbbbb",
            "faces": [],
        },
    ]

    settings = CullingSettings(
        culling_mode="automated",
        session_profile="landscape",
        sharpness_min_threshold=40.0,
    )
    decisions = {d["photo_id"]: d for d in run_culling_decisions(photos, settings)}

    assert decisions[30]["ai_status"] == "blurry"
    assert "Olhos fora de foco" in decisions[30]["decision_reason"]
    assert decisions[31]["ai_status"] == "selected"


def test_person_focus_ranks_burst_when_both_photos_pass_threshold():
    emb = _unit_vec(45)
    photos = [
        {
            "id": 40,
            "file_name": "BACKGROUND_SHARPER.jpg",
            "captured_ts": 500.0,
            "detected_category": "landscape",
            "face_count": 1,
            "has_person": True,
            "person_sharpness": 52.0,
            "eye_sharpness": 50.0,
            "global_sharpness": 96.0,
            "subject_sharpness": 94.0,
            "exposure_score": 85.0,
            "composition_score": 80.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "cccccccccccccccc",
            "faces": [],
        },
        {
            "id": 41,
            "file_name": "PERSON_SHARPER.jpg",
            "captured_ts": 501.0,
            "detected_category": "landscape",
            "face_count": 1,
            "has_person": True,
            "person_sharpness": 88.0,
            "eye_sharpness": 86.0,
            "global_sharpness": 45.0,
            "subject_sharpness": 46.0,
            "exposure_score": 85.0,
            "composition_score": 80.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "cccccccccccccccc",
            "faces": [],
        },
    ]

    settings = CullingSettings(culling_mode="automated", session_profile="landscape")
    decisions = {d["photo_id"]: d for d in run_culling_decisions(photos, settings)}

    assert decisions[41]["ai_status"] == "selected"
    assert decisions[40]["ai_status"] == "duplicate"


def test_ai_assisted_keeps_decisions_pending_and_exposes_recommendations():
    emb = _unit_vec(46)
    photos = [
        {
            "id": 50,
            "file_name": "BURST_BEST.jpg",
            "captured_ts": 600.0,
            "detected_category": "landscape",
            "face_count": 0,
            "global_sharpness": 90.0,
            "subject_sharpness": 90.0,
            "exposure_score": 90.0,
            "composition_score": 85.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "dddddddddddddddd",
            "faces": [],
        },
        {
            "id": 51,
            "file_name": "BURST_OTHER.jpg",
            "captured_ts": 601.0,
            "detected_category": "landscape",
            "face_count": 0,
            "global_sharpness": 65.0,
            "subject_sharpness": 65.0,
            "exposure_score": 75.0,
            "composition_score": 70.0,
            "is_accidental": False,
            "embedding": emb,
            "dhash_int": "dddddddddddddddd",
            "faces": [],
        },
    ]

    settings = CullingSettings(culling_mode="ai_assisted", session_profile="landscape")
    decisions = {d["photo_id"]: d for d in run_culling_decisions(photos, settings)}

    assert decisions[50]["ai_status"] == "pending"
    assert decisions[51]["ai_status"] == "pending"
    assert json.loads(decisions[50]["decision_details_json"])["ai_suggestion"] == "selected"
    assert json.loads(decisions[51]["decision_details_json"])["ai_suggestion"] == "duplicate"


def test_cluster_duplicates_finds_exact_duplicate_far_apart():
    base = _unit_vec(5)
    photos = [
        {"id": 1, "file_name": "IMG_01.jpg", "captured_ts": 100.0, "embedding": base, "dhash_int": "0123456789abcdef"},
    ]
    # 20 unrelated photos between the original and its exact copy: far
    # beyond the recent-cluster window and any burst time window.
    for i in range(20):
        photos.append(
            {
                "id": 10 + i,
                "file_name": f"IMG_{10 + i}.jpg",
                "captured_ts": 200.0 + i * 60.0,
                "embedding": _unit_vec(1000 + i),
                "dhash_int": f"{0xF0F0F0F0F0F0F0F0 ^ (i * 0x1111111111111111):016x}",
            }
        )
    photos.append(
        {"id": 99, "file_name": "IMG_99.jpg", "captured_ts": 99999.0, "embedding": base.copy(), "dhash_int": "0123456789abcdef"}
    )
    stacks = cluster_duplicates(photos, similarity_threshold=0.86, time_window_sec=12.0)
    dup_stack = [s for s in stacks if any(p["id"] == 1 for p in s)][0]
    assert [p["id"] for p in dup_stack] == [1, 99]
    assert len(stacks) == 21


def test_cluster_duplicates_keeps_merely_similar_far_apart_separate():
    base = _unit_vec(6)
    # Similar (cos ~0.9) but not near-identical: outside the time window
    # this must stay separate, e.g. two different shots of the same scene.
    similar = base + 0.45 * _unit_vec(7)
    similar = (similar / np.linalg.norm(similar)).astype(np.float32)
    photos = [
        {"id": 1, "file_name": "A.jpg", "captured_ts": 100.0, "embedding": base, "dhash_int": "0123456789abcdef"},
        {"id": 2, "file_name": "B.jpg", "captured_ts": 100000.0, "embedding": similar, "dhash_int": "0123456789abcde0"},
    ]
    stacks = cluster_duplicates(photos, similarity_threshold=0.86, time_window_sec=12.0)
    assert len(stacks) == 2


def test_cluster_duplicates_finds_tilted_copy_far_apart():
    base = _unit_vec(8)
    # Tilted/cropped copy: embedding cos ~0.96, dHash similarity ~0.75,
    # blended ~0.92 -- below the old exact-duplicate bar, above the new one.
    tilted = base + 0.29 * _unit_vec(9)
    tilted = (tilted / np.linalg.norm(tilted)).astype(np.float32)
    photos = [
        {"id": 1, "file_name": "A.jpg", "captured_ts": 100.0, "embedding": base, "dhash_int": "0123456789abcdef"},
        {"id": 2, "file_name": "B.jpg", "captured_ts": 100000.0, "embedding": tilted, "dhash_int": "0123456700000000"},
    ]
    stacks = cluster_duplicates(photos, similarity_threshold=0.86, time_window_sec=12.0)
    assert len(stacks) == 1


def test_cluster_duplicates_mixed_embedding_dimensions_do_not_crash():
    # CLIP unavailable early (384-dim fallback), loaded later (512-dim):
    # one album can legitimately contain both. Distant-duplicate
    # merging must cluster within each dimension and compare across
    # dimensions by dHash only, never stack mixed shapes.
    fallback = _unit_vec(21, dim=384)
    clip_base = _unit_vec(22, dim=512)
    clip_near = clip_base + 0.29 * _unit_vec(23, dim=512)
    clip_near = (clip_near / np.linalg.norm(clip_near)).astype(np.float32)
    photos = [
        {"id": 1, "file_name": "A.jpg", "captured_ts": 100.0, "embedding": fallback, "dhash_int": "0123456789abcdef"},
        # Exact structural copy of A, but analyzed after CLIP loaded.
        {"id": 2, "file_name": "A_copy.jpg", "captured_ts": 100000.0, "embedding": _unit_vec(24, dim=512), "dhash_int": "0123456789abcdef"},
        {"id": 3, "file_name": "B.jpg", "captured_ts": 200000.0, "embedding": clip_base, "dhash_int": "0123456700000000"},
        {"id": 4, "file_name": "B_tilted.jpg", "captured_ts": 300000.0, "embedding": clip_near, "dhash_int": "012345670000000f"},
        {"id": 5, "file_name": "C.jpg", "captured_ts": 400000.0, "embedding": _unit_vec(25, dim=384), "dhash_int": "fedcba9876543210"},
    ]
    stacks = cluster_duplicates(photos, similarity_threshold=0.86, time_window_sec=12.0)
    by_first = {s[0]["id"]: [p["id"] for p in s] for s in stacks}
    assert by_first[1] == [1, 2]  # cross-dimension, identical dHash
    assert by_first[3] == [3, 4]  # same-dimension near duplicate
    assert by_first[5] == [5]
    assert len(stacks) == 3


def _with_cosine(base: np.ndarray, seed: int, cos_target: float) -> np.ndarray:
    """Unit vector at an exact cosine to base (orthogonal component)."""
    other = _unit_vec(seed, dim=base.size)
    ortho = other - float(np.dot(other, base)) * base
    ortho = ortho / np.linalg.norm(ortho)
    vec = cos_target * base + float(np.sqrt(1.0 - cos_target**2)) * ortho
    return vec.astype(np.float32)


def test_cluster_duplicates_same_shape_dhash_strong_below_cos_guard():
    # Same-shape pair failing the cos >= 0.94 guard (cos 0.93) but with
    # near-identical structure (dHash 1 bit apart, sim ~0.984) and
    # blended ~0.94: must merge like a cross-shape pair would, instead
    # of being skipped by both passes. Threshold 0.90 keeps the burst
    # pass (bar 0.96) from merging them first, isolating the distant
    # rescue band.
    base = _unit_vec(31, dim=512)
    copy = _with_cosine(base, 32, 0.93)
    photos = [
        {"id": 1, "file_name": "A.jpg", "captured_ts": 100.0, "embedding": base, "dhash_int": "0123456789abcdef"},
        {"id": 2, "file_name": "A_copy.jpg", "captured_ts": 100000.0, "embedding": copy, "dhash_int": "0123456789abcdee"},
    ]
    stacks = cluster_duplicates(photos, similarity_threshold=0.90, time_window_sec=12.0)
    assert len(stacks) == 1
    assert [p["id"] for p in stacks[0]] == [1, 2]


def test_cluster_duplicates_malformed_embeddings_use_dhash_only():
    # 0-d / 2-d / empty embeddings are not eligible shapes: they must
    # not crash similarity or be skipped as "same shape handled";
    # dHash comparison decides.
    photos = [
        {"id": 1, "file_name": "A.jpg", "captured_ts": 100.0, "embedding": np.zeros((2, 2), dtype=np.float32), "dhash_int": "0123456789abcdef"},
        {"id": 2, "file_name": "A_copy.jpg", "captured_ts": 100000.0, "embedding": np.array(1.0, dtype=np.float32), "dhash_int": "0123456789abcdee"},
        {"id": 3, "file_name": "B.jpg", "captured_ts": 200000.0, "embedding": np.array([], dtype=np.float32), "dhash_int": "fedcba9876543210"},
    ]
    stacks = cluster_duplicates(photos, similarity_threshold=0.86, time_window_sec=12.0)
    by_first = {s[0]["id"]: [p["id"] for p in s] for s in stacks}
    assert by_first[1] == [1, 2]
    assert by_first[3] == [3]
