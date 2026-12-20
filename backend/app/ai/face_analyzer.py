from __future__ import annotations

import math
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np

from .. import config
from .model_manager import ensure_face_landmarker_model
from .technical_analyzer import compute_sharpness_score

# Standard MediaPipe FaceMesh eye contour indices
LEFT_EYE_INDICES = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]
RIGHT_EYE_INDICES = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398]

# 6-point EAR subsets (outer, upper1, upper2, inner, lower2, lower1)
LEFT_EAR_PTS = (33, 160, 158, 133, 153, 144)
RIGHT_EAR_PTS = (362, 385, 387, 263, 373, 380)

_thread_local = threading.local()


def _get_landmarker():
    if getattr(_thread_local, "landmarker_init", False):
        return getattr(_thread_local, "landmarker", None)
    _thread_local.landmarker_init = True
    _thread_local.landmarker = None

    model_path = ensure_face_landmarker_model()
    if model_path is None:
        return None
    try:
        import mediapipe as mp

        BaseOptions = mp.tasks.BaseOptions
        FaceLandmarker = mp.tasks.vision.FaceLandmarker
        FaceLandmarkerOptions = mp.tasks.vision.FaceLandmarkerOptions
        RunningMode = mp.tasks.vision.RunningMode

        options = FaceLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=str(model_path)),
            running_mode=RunningMode.IMAGE,
            num_faces=10,
            min_face_detection_confidence=0.45,
            min_face_presence_confidence=0.45,
            output_face_blendshapes=True,
            output_facial_transformation_matrixes=False,
        )
        _thread_local.landmarker = FaceLandmarker.create_from_options(options)
        return _thread_local.landmarker
    except Exception:
        return None


def _compute_ear(landmarks: Any, pts: Tuple[int, int, int, int, int, int], w: int, h: int) -> float:
    p1, p2, p3, p4, p5, p6 = [landmarks[i] for i in pts]
    def dist(a: Any, b: Any) -> float:
        return math.hypot((a.x - b.x) * w, (a.y - b.y) * h)
    horiz = dist(p1, p4)
    if horiz < 1e-4:
        return 0.3
    ear = (dist(p2, p6) + dist(p3, p5)) / (2.0 * horiz)
    return float(ear)


def _crop_and_save(
    bgr_img: np.ndarray,
    x0: int,
    y0: int,
    x1: int,
    y1: int,
    out_path: Path,
    target_size: int = 224,
) -> Optional[str]:
    h, w = bgr_img.shape[:2]
    x0 = max(0, min(w - 1, x0))
    y0 = max(0, min(h - 1, y0))
    x1 = max(x0 + 1, min(w, x1))
    y1 = max(y0 + 1, min(h, y1))
    crop = bgr_img[y0:y1, x0:x1]
    if crop.size == 0:
        return None
    ch, cw = crop.shape[:2]
    scale = target_size / max(ch, cw, 1)
    if scale != 1.0:
        interp = cv2.INTER_CUBIC if scale > 1.0 else cv2.INTER_AREA
        crop = cv2.resize(crop, (max(16, int(cw * scale)), max(16, int(ch * scale))), interpolation=interp)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out_path), crop, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
    return str(out_path)


def _eye_box_from_indices(
    landmarks: Any,
    indices: List[int],
    w: int,
    h: int,
    pad_ratio: float = 0.55,
) -> Tuple[int, int, int, int]:
    xs = [landmarks[i].x * w for i in indices]
    ys = [landmarks[i].y * h for i in indices]
    x0, x1 = min(xs), max(xs)
    y0, y1 = min(ys), max(ys)
    ew = max(8.0, x1 - x0)
    eh = max(6.0, y1 - y0)
    cx = (x0 + x1) * 0.5
    cy = (y0 + y1) * 0.5
    half_box = max(ew * (0.5 + pad_ratio), eh * (1.2 + pad_ratio))
    return (
        int(max(0, cx - half_box)),
        int(max(0, cy - half_box * 0.75)),
        int(min(w, cx + half_box)),
        int(min(h, cy + half_box * 0.75)),
    )


def _iou(box_a: Tuple[int, int, int, int], box_b: Tuple[int, int, int, int]) -> float:
    ax, ay, aw, ah = box_a
    bx, by, bw, bh = box_b
    x0 = max(ax, bx)
    y0 = max(ay, by)
    x1 = min(ax + aw, bx + bw)
    y1 = min(ay + ah, by + bh)
    inter = max(0, x1 - x0) * max(0, y1 - y0)
    if inter <= 0:
        return 0.0
    union = aw * ah + bw * bh - inter
    return inter / max(union, 1)


def _fallback_opencv_faces(
    bgr_img: np.ndarray,
    faces_dir: Path,
    photo_id: int,
) -> List[Dict[str, Any]]:
    gray = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2GRAY)
    h, w = gray.shape[:2]
    face_cascade = cv2.CascadeClassifier(
        cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
    )
    profile_cascade = cv2.CascadeClassifier(
        cv2.data.haarcascades + "haarcascade_profileface.xml"
    )
    eye_cascade = cv2.CascadeClassifier(
        cv2.data.haarcascades + "haarcascade_eye.xml"
    )

    candidates: List[Tuple[int, int, int, int]] = []
    frontal = face_cascade.detectMultiScale(gray, scaleFactor=1.15, minNeighbors=5, minSize=(40, 40))
    for fx, fy, fw, fh in frontal:
        candidates.append((int(fx), int(fy), int(fw), int(fh)))

    prof_l = profile_cascade.detectMultiScale(gray, scaleFactor=1.15, minNeighbors=5, minSize=(42, 42))
    for fx, fy, fw, fh in prof_l:
        candidates.append((int(fx), int(fy), int(fw), int(fh)))

    flipped = cv2.flip(gray, 1)
    prof_r = profile_cascade.detectMultiScale(flipped, scaleFactor=1.15, minNeighbors=5, minSize=(42, 42))
    for fx, fy, fw, fh in prof_r:
        candidates.append((int(w - fx - fw), int(fy), int(fw), int(fh)))

    # Deduplicate overlapping boxes (keep larger first)
    candidates.sort(key=lambda b: b[2] * b[3], reverse=True)
    detected: List[Tuple[int, int, int, int]] = []
    for box in candidates:
        if all(_iou(box, kept) < 0.35 for kept in detected):
            detected.append(box)

    faces: List[Dict[str, Any]] = []
    for idx, (fx, fy, fw, fh) in enumerate(detected[:10]):
        pad_x = int(fw * 0.18)
        pad_y = int(fh * 0.22)
        x0, y0 = max(0, fx - pad_x), max(0, fy - pad_y)
        x1, y1 = min(w, fx + fw + pad_x), min(h, fy + fh + pad_y)
        face_gray = gray[y0:y1, x0:x1]
        face_sharp = compute_sharpness_score(face_gray)

        upper_face = gray[fy: fy + int(fh * 0.6), fx: fx + fw]
        eyes = eye_cascade.detectMultiScale(upper_face, scaleFactor=1.1, minNeighbors=4, minSize=(14, 14))
        blink_est = 0.15 if len(eyes) >= 2 else (0.25 if len(eyes) == 1 else 0.35)
        eye_band = gray[
            fy + int(fh * 0.18): fy + int(fh * 0.52),
            fx + int(fw * 0.12): fx + int(fw * 0.88),
        ]
        eye_band_sharp = compute_sharpness_score(eye_band)
        eye_sharp = round(0.55 * eye_band_sharp + 0.45 * face_sharp, 2)
        left_eye_crop = None
        right_eye_crop = None
        if len(eyes) >= 1:
            ex, ey, ew, eh = eyes[0]
            e1_sharp = compute_sharpness_score(upper_face[ey:ey + eh, ex:ex + ew])
            eye_sharp = e1_sharp
            left_eye_crop = _crop_and_save(
                bgr_img, fx + ex - 8, fy + ey - 8, fx + ex + ew + 8, fy + ey + eh + 8,
                faces_dir / f"{photo_id}_f{idx}_le.jpg", 140,
            )
        if len(eyes) >= 2:
            ex, ey, ew, eh = eyes[1]
            e2_sharp = compute_sharpness_score(upper_face[ey:ey + eh, ex:ex + ew])
            eye_sharp = round(max(eye_sharp, e2_sharp) * 0.6 + min(eye_sharp, e2_sharp) * 0.4, 2)
            right_eye_crop = _crop_and_save(
                bgr_img, fx + ex - 8, fy + ey - 8, fx + ex + ew + 8, fy + ey + eh + 8,
                faces_dir / f"{photo_id}_f{idx}_re.jpg", 140,
            )

        face_crop = _crop_and_save(
            bgr_img, x0, y0, x1, y1, faces_dir / f"{photo_id}_f{idx}_face.jpg", 224
        )
        face_mean = float(np.mean(face_gray)) if face_gray.size > 0 else 128.0
        face_exp = float(np.clip(100.0 - abs(face_mean - 135.0) * 0.7, 0.0, 100.0))

        faces.append(
            {
                "bbox_norm": [
                    round(x0 / max(w, 1), 4),
                    round(y0 / max(h, 1), 4),
                    round(x1 / max(w, 1), 4),
                    round(y1 / max(h, 1), 4),
                ],
                "crop_path": face_crop,
                "left_eye_crop_path": left_eye_crop,
                "right_eye_crop_path": right_eye_crop,
                "blink_left": blink_est,
                "blink_right": blink_est,
                "eyes_closed": blink_est >= 0.55,
                "smile_score": 0.5,
                "jaw_open": 0.1,
                "eye_sharpness": eye_sharp,
                "face_sharpness": face_sharp,
                "face_exposure": round(face_exp, 2),
            }
        )
    return faces


def _get_hog_person_detector():
    hog = getattr(_thread_local, "hog_person", None)
    if hog is None:
        hog = cv2.HOGDescriptor()
        hog.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())
        _thread_local.hog_person = hog
    return hog


def analyze_person_focus(bgr_img: np.ndarray) -> Tuple[bool, Optional[float]]:
    """Detects people (full-body/back/profile) when no frontal face is found and measures focus on them."""
    h, w = bgr_img.shape[:2]
    if h < 64 or w < 64:
        return False, None

    target_w = 640
    scale = min(1.0, target_w / max(w, 1))
    work = (
        cv2.resize(bgr_img, (max(64, int(w * scale)), max(64, int(h * scale))), interpolation=cv2.INTER_AREA)
        if scale < 1.0
        else bgr_img
    )
    wh, ww = work.shape[:2]
    if wh < 128 or ww < 64:
        return False, None

    try:
        hog = _get_hog_person_detector()
        rects, weights = hog.detectMultiScale(
            work, winStride=(8, 8), padding=(8, 8), scale=1.06
        )
    except Exception:
        return False, None

    if len(rects) == 0:
        return False, None

    gray = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2GRAY)
    inv_scale = 1.0 / scale
    weighted_sum = 0.0
    weight_total = 0.0

    for (rx, ry, rw, rh), score in zip(rects, weights):
        conf = float(score[0]) if isinstance(score, (list, tuple, np.ndarray)) else float(score)
        if conf < 0.70:  # HOG fires on trees/textures below this
            continue
        x0 = max(0, int(rx * inv_scale))
        y0 = max(0, int(ry * inv_scale))
        x1 = min(w, int((rx + rw) * inv_scale))
        y1 = min(h, int((ry + rh) * inv_scale))
        pw = x1 - x0
        ph = y1 - y0
        if pw < 24 or ph < 48:
            continue

        head_y1 = y0 + max(16, int(ph * 0.42))
        head_x0 = x0 + int(pw * 0.15)
        head_x1 = x1 - int(pw * 0.15)
        head_roi = gray[y0:head_y1, max(x0, head_x0):max(x0 + 8, head_x1)]
        body_roi = gray[y0:y1, x0:x1]

        head_sharp = compute_sharpness_score(head_roi)
        body_sharp = compute_sharpness_score(body_roi)
        person_sharp = 0.65 * head_sharp + 0.35 * body_sharp

        area_norm = (pw * ph) / max(w * h, 1)
        wt = max(1e-4, area_norm) ** 0.75
        weighted_sum += wt * person_sharp
        weight_total += wt

    if weight_total <= 0.0:
        return False, None

    return True, round(weighted_sum / weight_total, 2)


def analyze_faces(
    bgr_img: np.ndarray,
    album_id: int,
    photo_id: int,
) -> List[Dict[str, Any]]:
    faces_dir = config.CACHE_DIR / f"album_{album_id}" / "faces"
    h, w = bgr_img.shape[:2]
    gray = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2GRAY)

    landmarker = _get_landmarker()
    if landmarker is None:
        return _fallback_opencv_faces(bgr_img, faces_dir, photo_id)

    try:
        import mediapipe as mp

        rgb = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2RGB)
        mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
        result = landmarker.detect(mp_image)
    except Exception:
        return _fallback_opencv_faces(bgr_img, faces_dir, photo_id)

    if not result.face_landmarks:
        # MediaPipe ran and found no face: trust it. The Haar fallback
        # fires on trees/textures and stored fake faces in landscapes,
        # which then showed under "Faces only" and forced Portrait.
        # Haar is only for when MediaPipe is unavailable or errors.
        return []

    faces: List[Dict[str, Any]] = []
    for idx, lm in enumerate(result.face_landmarks):
        xs = [p.x for p in lm]
        ys = [p.y for p in lm]
        min_x, max_x = max(0.0, min(xs)), min(1.0, max(xs))
        min_y, max_y = max(0.0, min(ys)), min(1.0, max(ys))
        fw_norm = max(0.01, max_x - min_x)
        fh_norm = max(0.01, max_y - min_y)

        # Pad face crop nicely (includes forehead & chin)
        cx0 = int(max(0, (min_x - fw_norm * 0.22) * w))
        cy0 = int(max(0, (min_y - fh_norm * 0.28) * h))
        cx1 = int(min(w, (max_x + fw_norm * 0.22) * w))
        cy1 = int(min(h, (max_y + fh_norm * 0.18) * h))

        blend_map: Dict[str, float] = {}
        if result.face_blendshapes and idx < len(result.face_blendshapes):
            blend_map = {
                b.category_name: float(b.score)
                for b in result.face_blendshapes[idx]
            }

        blink_left = blend_map.get("eyeBlinkLeft", 0.0)
        blink_right = blend_map.get("eyeBlinkRight", 0.0)

        # Cross-check with EAR (helps on very small faces)
        ear_l = _compute_ear(lm, LEFT_EAR_PTS, w, h)
        ear_r = _compute_ear(lm, RIGHT_EAR_PTS, w, h)
        if "eyeBlinkLeft" not in blend_map:
            blink_left = float(np.clip((0.24 - ear_l) / 0.12, 0.0, 1.0))
            blink_right = float(np.clip((0.24 - ear_r) / 0.12, 0.0, 1.0))

        smile_score = 0.5 * (
            blend_map.get("mouthSmileLeft", 0.0) + blend_map.get("mouthSmileRight", 0.0)
        )
        jaw_open = blend_map.get("jawOpen", 0.0)

        # Eye boxes & sharpness directly on eye region
        lx0, ly0, lx1, ly1 = _eye_box_from_indices(lm, LEFT_EYE_INDICES, w, h)
        rx0, ry0, rx1, ry1 = _eye_box_from_indices(lm, RIGHT_EYE_INDICES, w, h)

        left_eye_sharp = compute_sharpness_score(gray[ly0:ly1, lx0:lx1])
        right_eye_sharp = compute_sharpness_score(gray[ry0:ry1, rx0:rx1])
        eye_sharpness = round(max(left_eye_sharp, right_eye_sharp) * 0.6 + min(left_eye_sharp, right_eye_sharp) * 0.4, 2)

        face_gray = gray[cy0:cy1, cx0:cx1]
        face_sharpness = compute_sharpness_score(face_gray)
        face_mean = float(np.mean(face_gray)) if face_gray.size > 0 else 128.0
        face_clip = float(np.mean(face_gray >= 250) * 100.0) if face_gray.size > 0 else 0.0
        face_exp = float(np.clip(100.0 - abs(face_mean - 135.0) * 0.6 - face_clip * 1.6, 0.0, 100.0))

        face_crop = _crop_and_save(bgr_img, cx0, cy0, cx1, cy1, faces_dir / f"{photo_id}_f{idx}_face.jpg", 240)
        le_crop = _crop_and_save(bgr_img, lx0, ly0, lx1, ly1, faces_dir / f"{photo_id}_f{idx}_le.jpg", 140)
        re_crop = _crop_and_save(bgr_img, rx0, ry0, rx1, ry1, faces_dir / f"{photo_id}_f{idx}_re.jpg", 140)

        faces.append(
            {
                "bbox_norm": [
                    round(cx0 / max(w, 1), 4),
                    round(cy0 / max(h, 1), 4),
                    round(cx1 / max(w, 1), 4),
                    round(cy1 / max(h, 1), 4),
                ],
                "crop_path": face_crop,
                "left_eye_crop_path": le_crop,
                "right_eye_crop_path": re_crop,
                "blink_left": round(float(blink_left), 3),
                "blink_right": round(float(blink_right), 3),
                "eyes_closed": bool(max(blink_left, blink_right) >= 0.48),
                "smile_score": round(float(smile_score), 3),
                "jaw_open": round(float(jaw_open), 3),
                "eye_sharpness": eye_sharpness,
                "face_sharpness": face_sharpness,
                "face_exposure": round(face_exp, 2),
            }
        )

    return faces
