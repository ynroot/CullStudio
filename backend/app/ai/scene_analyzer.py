from __future__ import annotations

import json
import logging
from functools import lru_cache
from typing import List, Optional, Tuple

import cv2
import numpy as np
import torch
from PIL import Image

from .. import config
from .model_manager import get_clip_bundle

logger = logging.getLogger(__name__)


@lru_cache(maxsize=1)
def _scene_confidence_temperature() -> float:
    if config.SCENE_CONFIDENCE_TEMPERATURE_OVERRIDE is not None:
        return config.SCENE_CONFIDENCE_TEMPERATURE
    if not config.SCENE_CALIBRATION_PATH.is_file():
        return config.SCENE_CONFIDENCE_TEMPERATURE
    try:
        calibration = json.loads(config.SCENE_CALIBRATION_PATH.read_text(encoding="utf-8"))
        temperature = float(calibration["temperature"])
        if not np.isfinite(temperature) or not 0.05 <= temperature <= 20.0:
            raise ValueError("temperature must be between 0.05 and 20")
        return temperature
    except (OSError, KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
        logger.warning("Ignoring invalid scene calibration file: %s", exc)
        return config.SCENE_CONFIDENCE_TEMPERATURE


def scene_classification_outputs(
    pil_img: Image.Image,
) -> Optional[Tuple[List[str], np.ndarray, np.ndarray, np.ndarray, np.ndarray]]:
    """Returns labels, uncalibrated logits, calibrated probabilities, image embedding, and cosine scores."""
    bundle = get_clip_bundle()
    if bundle is None:
        return None

    model, preprocess, _tok, text_features, labels, device = bundle
    with torch.no_grad():
        inp = preprocess(pil_img).unsqueeze(0).to(device)
        img_feat = model.encode_image(inp)
        img_feat = img_feat / img_feat.norm(dim=-1, keepdim=True)
        similarities = (img_feat @ text_features.T).squeeze(0)
        logit_scale = getattr(model, "logit_scale", None)
        scale = (
            float(torch.exp(logit_scale).clamp(max=100.0).item())
            if logit_scale is not None
            else 1.0
        )
        logits = similarities * scale
        probabilities = torch.softmax(logits / _scene_confidence_temperature(), dim=0)

    return (
        labels,
        logits.detach().cpu().numpy(),
        probabilities.detach().cpu().numpy(),
        img_feat.squeeze(0).detach().cpu().numpy().astype(np.float32),
        similarities.detach().cpu().numpy(),
    )


def compute_dhash(bgr_img: np.ndarray, hash_size: int = 8) -> str:
    gray = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2GRAY)
    resized = cv2.resize(gray, (hash_size + 1, hash_size), interpolation=cv2.INTER_AREA)
    diff = resized[:, 1:] > resized[:, :-1]
    val = 0
    for bit in diff.flatten():
        val = (val << 1) | int(bool(bit))
    return f"{val:016x}"


def _fallback_visual_embedding(bgr_img: np.ndarray) -> np.ndarray:
    """Deterministic L2-normalized spatial color + gradient embedding for offline duplicate clustering."""
    small = cv2.resize(bgr_img, (96, 96), interpolation=cv2.INTER_AREA)
    hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
    gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY).astype(np.float32)

    feats = []
    # 2x2 spatial grid HSV histograms (4 * 32 = 128 dims)
    for r in range(2):
        for c in range(2):
            patch = hsv[r * 48:(r + 1) * 48, c * 48:(c + 1) * 48]
            h_hist = cv2.calcHist([patch], [0], None, [16], [0, 180]).flatten()
            s_hist = cv2.calcHist([patch], [1], None, [8], [0, 256]).flatten()
            v_hist = cv2.calcHist([patch], [2], None, [8], [0, 256]).flatten()
            feats.extend([h_hist, s_hist, v_hist])

    # Downsampled luminance structure (16x16 = 256 dims)
    tiny = cv2.resize(gray, (16, 16), interpolation=cv2.INTER_AREA).flatten()
    tiny = (tiny - np.mean(tiny)) / (np.std(tiny) + 1e-5)
    feats.append(tiny)

    vec = np.concatenate([f.astype(np.float32) for f in feats])
    norm = float(np.linalg.norm(vec))
    if norm > 1e-8:
        vec = vec / norm
    return vec.astype(np.float32)


def analyze_scene_and_embedding(
    pil_img: Image.Image,
    bgr_img: np.ndarray,
    face_count: int,
    has_person: bool = False,
) -> Tuple[str, float, np.ndarray, str, bool]:
    """Returns (category, confidence, embedding, dhash_hex, accidental_flag)."""
    dhash_hex = compute_dhash(bgr_img)
    clip_accidental = False
    category = "portrait" if face_count > 0 or has_person else "landscape"
    category_confidence = 0.0

    classification = scene_classification_outputs(pil_img)
    if classification is not None:
        labels, _logits, probabilities, emb, similarities = classification
        best_idx = int(np.argmax(similarities))
        category_confidence = float(probabilities[best_idx])
        category = labels[best_idx]
        if category == "accidental" and float(similarities[best_idx]) > 0.27:
            clip_accidental = True
    else:
        emb = _fallback_visual_embedding(bgr_img)

    if category == "accidental":
        category = "portrait" if face_count > 0 or has_person else "landscape"
        category_confidence = 0.0

    category = apply_scene_sanity_rules(category, face_count=face_count, has_person=has_person, confidence=category_confidence)

    return category, category_confidence, emb, dhash_hex, clip_accidental


def apply_scene_sanity_rules(category: str, *, face_count: int, has_person: bool, confidence: float = 0.0) -> str:
    """Reconcile the CLIP scene label with face/person detection.

    CLIP zero-shot labels are accepted blindly otherwise, which produced
    wedding portraits filed under "landscape" and empty scenery filed
    under "portrait" in real albums. Face/person detection is the more
    reliable signal for the people-vs-scenery split:
    - a detected face/person cannot be a pure landscape/product scene;
    - no person at all cannot be a portrait/wedding/sports scene.
    """
    people_present = face_count > 0 or has_person
    # The backup HOG person detector fires on trees/textures; when CLIP is
    # confident this is scenery and no face was found, trust CLIP over HOG.
    if face_count == 0 and category in {"landscape", "product"} and confidence >= 0.55:
        return category
    if people_present and category in {"landscape", "product"}:
        return "portrait"
    # Symmetric guard: face/person detection misses small, turned or
    # traditional-attire wedding subjects; when CLIP is confident this
    # is a people scene, trust CLIP over the missed detection.
    if not people_present and category in {"portrait", "wedding_event", "sports_action"} and confidence >= 0.55:
        return category
    if not people_present and category in {"portrait", "wedding_event", "sports_action"}:
        return "landscape"
    return category
