from __future__ import annotations

from typing import Optional, Tuple

import cv2
import numpy as np
import torch
from PIL import Image

from .model_manager import get_clip_bundle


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

    bundle = get_clip_bundle()
    if bundle is not None:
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
            probabilities = torch.softmax(similarities * scale, dim=0)
            best_idx = int(torch.argmax(similarities).item())
            category_confidence = float(probabilities[best_idx].item())
            sims = similarities.detach().cpu().numpy()
            category = labels[best_idx]
            if category == "accidental" and float(sims[best_idx]) > 0.27:
                clip_accidental = True
            emb = img_feat.squeeze(0).detach().cpu().numpy().astype(np.float32)
    else:
        emb = _fallback_visual_embedding(bgr_img)

    if category == "accidental":
        category = "portrait" if face_count > 0 or has_person else "landscape"
        category_confidence = 0.0

    return category, category_confidence, emb, dhash_hex, clip_accidental
