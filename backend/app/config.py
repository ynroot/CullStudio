from __future__ import annotations

import math
import os
from pathlib import Path
from typing import Dict, Any

DATA_DIR = Path(
    os.environ.get("CULLSTUDIO_DATA_DIR", Path.home() / ".cullstudio")
).expanduser()
CACHE_DIR = DATA_DIR / "cache"
MODELS_DIR = DATA_DIR / "models"
DB_PATH = DATA_DIR / "cullstudio.db"
MPL_DIR = CACHE_DIR / "matplotlib"

for _d in (DATA_DIR, CACHE_DIR, MODELS_DIR, MPL_DIR):
    _d.mkdir(parents=True, exist_ok=True)
    # Photo paths, face crops, embeddings and logs live here: keep the
    # data tree private to this user (no-op where chmod is unsupported).
    try:
        _d.chmod(0o700)
    except OSError:
        pass

os.environ.setdefault("MPLCONFIGDIR", str(MPL_DIR))

RAW_EXTENSIONS = {
    ".cr2", ".cr3", ".nef", ".nrw", ".arw", ".sr2", ".srf",
    ".raf", ".orf", ".rw2", ".pef", ".dng", ".srw", ".iiq",
    ".3fr", ".erf", ".kdc", ".dcr", ".mef", ".mos", ".mrw",
}

STANDARD_EXTENSIONS = {
    ".jpg", ".jpeg", ".png", ".heic", ".heif", ".webp", ".tif", ".tiff",
}

SUPPORTED_EXTENSIONS = RAW_EXTENSIONS | STANDARD_EXTENSIONS

FACE_LANDMARKER_URL = (
    "https://storage.googleapis.com/mediapipe-models/"
    "face_landmarker/face_landmarker/float16/1/face_landmarker.task"
)
FACE_LANDMARKER_PATH = MODELS_DIR / "face_landmarker.task"
# Pinned SHA256 of the float16/1 face_landmarker.task from Google
# storage (verified 2026-12-19). Downloads and existing files that do
# not match are refused instead of being loaded into MediaPipe.
FACE_LANDMARKER_SHA256 = (
    "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff"
)

CLIP_MODEL_NAME = os.environ.get("CULLSTUDIO_CLIP_MODEL", "ViT-B-32")
CLIP_PRETRAINED = os.environ.get("CULLSTUDIO_CLIP_PRETRAINED", "openai")
SCENE_CALIBRATION_PATH = DATA_DIR / "scene_calibration.json"
SCENE_CONFIDENCE_TEMPERATURE_OVERRIDE = os.environ.get(
    "CULLSTUDIO_SCENE_CONFIDENCE_TEMPERATURE"
)
SCENE_CONFIDENCE_TEMPERATURE = float(
    SCENE_CONFIDENCE_TEMPERATURE_OVERRIDE or "1.0"
)
if not math.isfinite(SCENE_CONFIDENCE_TEMPERATURE) or not 0.05 <= SCENE_CONFIDENCE_TEMPERATURE <= 20.0:
    raise ValueError("CULLSTUDIO_SCENE_CONFIDENCE_TEMPERATURE must be between 0.05 and 20.")

AGGRESSIVENESS_PRESETS: Dict[str, Dict[str, Any]] = {
    "conservative": {
        "duplicate_similarity_threshold": 0.91,
        "duplicate_time_window_sec": 8.0,
        "closed_eyes_tolerance": 0.68,
        "sharpness_min_threshold": 28.0,
        "max_keepers_per_stack": 2,
        "keep_singletons_even_if_soft": True,
        "exposure_reject_threshold": 15.0,
    },
    "balanced": {
        "duplicate_similarity_threshold": 0.86,
        "duplicate_time_window_sec": 12.0,
        "closed_eyes_tolerance": 0.48,
        "sharpness_min_threshold": 40.0,
        "max_keepers_per_stack": 1,
        "keep_singletons_even_if_soft": False,
        "exposure_reject_threshold": 25.0,
    },
    "aggressive": {
        "duplicate_similarity_threshold": 0.80,
        "duplicate_time_window_sec": 18.0,
        "closed_eyes_tolerance": 0.35,
        "sharpness_min_threshold": 52.0,
        "max_keepers_per_stack": 1,
        "keep_singletons_even_if_soft": False,
        "exposure_reject_threshold": 35.0,
    },
}

SCENE_CATEGORY_WEIGHTS: Dict[str, Dict[str, float]] = {
    "portrait": {
        "eye_sharpness": 0.36,
        "eyes_open": 0.28,
        "expression": 0.16,
        "exposure": 0.10,
        "global_sharpness": 0.05,
        "composition": 0.05,
    },
    "wedding_event": {
        "eye_sharpness": 0.30,
        "eyes_open": 0.28,
        "expression": 0.20,
        "exposure": 0.10,
        "global_sharpness": 0.07,
        "composition": 0.05,
    },
    "landscape": {
        "eye_sharpness": 0.00,
        "eyes_open": 0.00,
        "expression": 0.00,
        "exposure": 0.32,
        "global_sharpness": 0.42,
        "composition": 0.26,
    },
    "sports_action": {
        "eye_sharpness": 0.15,
        "eyes_open": 0.10,
        "expression": 0.05,
        "exposure": 0.15,
        "global_sharpness": 0.40,
        "composition": 0.15,
    },
    "product": {
        "eye_sharpness": 0.00,
        "eyes_open": 0.00,
        "expression": 0.00,
        "exposure": 0.28,
        "global_sharpness": 0.50,
        "composition": 0.22,
    },
}
