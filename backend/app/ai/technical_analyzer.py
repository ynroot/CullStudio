from __future__ import annotations

import math
from typing import Any, Dict, Tuple

import cv2
import numpy as np


def compute_sharpness_score(gray_roi: np.ndarray) -> float:
    """Returns a 0..100 sharpness score using Tenengrad + Laplacian variance."""
    if gray_roi.size < 64 or gray_roi.shape[0] < 8 or gray_roi.shape[1] < 8:
        return 0.0
    g = gray_roi.astype(np.float32)
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    tenengrad = float(np.mean(gx * gx + gy * gy))

    lap = cv2.Laplacian(g, cv2.CV_32F, ksize=3)
    lap_var = float(np.var(lap))

    # Combine both signals on a perceptual log-sigmoid scale (calibrated for 1000-1600px previews)
    combined = 0.60 * math.sqrt(max(tenengrad, 0.0)) + 0.40 * math.sqrt(max(lap_var, 0.0))
    # Typical sharp photo combined ~ 25..75, blurry ~ 2..12
    score = 100.0 * (1.0 - math.exp(-combined / 26.0))
    return round(float(np.clip(score, 0.0, 100.0)), 2)


def compute_motion_blur_ratio(gray: np.ndarray) -> float:
    """Estimates directional motion blur anisotropy in 0..1."""
    if gray.shape[0] < 32 or gray.shape[1] < 32:
        return 0.0
    g = gray.astype(np.float32)
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    ex = float(np.mean(np.abs(gx)))
    ey = float(np.mean(np.abs(gy)))
    anisotropy = abs(ex - ey) / (ex + ey + 1e-5)
    return round(float(np.clip(anisotropy, 0.0, 1.0)), 3)


def compute_saliency_map(bgr_small: np.ndarray) -> np.ndarray:
    """Fast spectral-residual saliency map normalized to 0..1."""
    gray = cv2.cvtColor(bgr_small, cv2.COLOR_BGR2GRAY).astype(np.float32)
    f = np.fft.fft2(gray)
    log_amp = np.log(np.abs(f) + 1e-6)
    phase = np.angle(f)
    avg_log = cv2.blur(log_amp, (3, 3))
    spectral_residual = log_amp - avg_log
    sal = np.abs(np.fft.ifft2(np.exp(spectral_residual + 1j * phase))) ** 2
    sal = cv2.GaussianBlur(sal.astype(np.float32), (9, 9), 2.5)
    mx = float(sal.max())
    if mx > 1e-8:
        sal = sal / mx
    return sal


def analyze_technical_metrics(bgr_img: np.ndarray) -> Dict[str, Any]:
    h, w = bgr_img.shape[:2]
    scale = min(1.0, 1024.0 / max(h, w, 1))
    if scale < 1.0:
        work = cv2.resize(bgr_img, (max(16, int(w * scale)), max(16, int(h * scale))), interpolation=cv2.INTER_AREA)
    else:
        work = bgr_img

    gray = cv2.cvtColor(work, cv2.COLOR_BGR2GRAY)
    wh, ww = gray.shape[:2]

    # 3x3 zone sharpness for global landscape evaluation
    zone_scores = []
    for r in range(3):
        for c in range(3):
            y0, y1 = int(r * wh / 3), int((r + 1) * wh / 3)
            x0, x1 = int(c * ww / 3), int((c + 1) * ww / 3)
            zone_scores.append(compute_sharpness_score(gray[y0:y1, x0:x1]))

    global_sharpness = float(np.mean(zone_scores))
    center_sharpness = zone_scores[4]

    # Saliency-weighted subject sharpness (ignores creamy bokeh backgrounds)
    sal_input = cv2.resize(work, (128, max(16, int(128 * wh / max(ww, 1)))), interpolation=cv2.INTER_AREA)
    sal = compute_saliency_map(sal_input)
    sal_full = cv2.resize(sal, (ww, wh), interpolation=cv2.INTER_LINEAR)

    # Evaluate blocks of 4x4 grid weighted by saliency
    block_scores = []
    block_weights = []
    for r in range(4):
        for c in range(4):
            y0, y1 = int(r * wh / 4), int((r + 1) * wh / 4)
            x0, x1 = int(c * ww / 4), int((c + 1) * ww / 4)
            s_val = compute_sharpness_score(gray[y0:y1, x0:x1])
            w_val = float(np.mean(sal_full[y0:y1, x0:x1])) + 0.05
            block_scores.append(s_val)
            block_weights.append(w_val)

    # Top salient blocks score
    paired = sorted(zip(block_weights, block_scores), reverse=True)
    top_k = paired[:4]
    subject_sharpness = float(
        sum(wt * sc for wt, sc in top_k) / max(sum(wt for wt, _ in top_k), 1e-6)
    )
    subject_sharpness = max(subject_sharpness, center_sharpness * 0.9)

    motion_blur_ratio = compute_motion_blur_ratio(gray)

    # Exposure & dynamic range
    mean_lum = float(np.mean(gray))
    std_lum = float(np.std(gray))
    clipped_highlights_pct = float(np.mean(gray >= 251) * 100.0)
    crushed_shadows_pct = float(np.mean(gray <= 4) * 100.0)

    # Ideal mean luminance ~90..165, dynamic contrast std ~35..75, low clipping
    mean_penalty = max(0.0, abs(mean_lum - 125.0) - 32.0) * 0.65
    clip_penalty = clipped_highlights_pct * 1.45 + crushed_shadows_pct * 0.95
    flat_penalty = max(0.0, 26.0 - std_lum) * 1.1
    exposure_score = float(np.clip(100.0 - mean_penalty - clip_penalty - flat_penalty, 0.0, 100.0))

    # Composition: balance of salient mass toward thirds + edge margin cleanliness
    ys, xs = np.mgrid[0:sal.shape[0], 0:sal.shape[1]]
    sal_sum = float(np.sum(sal)) + 1e-6
    cy = float(np.sum(ys * sal) / sal_sum) / max(sal.shape[0], 1)
    cx = float(np.sum(xs * sal) / sal_sum) / max(sal.shape[1], 1)
    thirds_pts = [(1 / 3, 1 / 3), (2 / 3, 1 / 3), (1 / 3, 2 / 3), (2 / 3, 2 / 3), (0.5, 0.45)]
    min_dist = min(math.hypot(cx - tx, cy - ty) for tx, ty in thirds_pts)
    composition_score = float(np.clip(95.0 - min_dist * 120.0, 25.0, 98.0))

    # Accidental frame (lens cap, pocket, black/white solid, extreme smear)
    is_accidental = bool(
        std_lum < 7.5
        or mean_lum < 8.0
        or mean_lum > 249.0
        or (global_sharpness < 7.0 and subject_sharpness < 9.0)
    )

    return {
        "global_sharpness": round(global_sharpness, 2),
        "subject_sharpness": round(subject_sharpness, 2),
        "motion_blur_ratio": round(motion_blur_ratio, 3),
        "exposure_score": round(exposure_score, 2),
        "clipped_highlights_pct": round(clipped_highlights_pct, 2),
        "crushed_shadows_pct": round(crushed_shadows_pct, 2),
        "composition_score": round(composition_score, 2),
        "is_accidental": is_accidental,
        "mean_lum": round(mean_lum, 2),
        "std_lum": round(std_lum, 2),
    }
