from __future__ import annotations

import hashlib
import logging
import os
import shutil
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import torch

from .. import config

logger = logging.getLogger(__name__)

_lock = threading.Lock()
_clip_bundle: Optional[Tuple[Any, Any, Any, torch.Tensor, List[str], str]] = None
# A failed load/download is retried after a cooldown instead of
# latching for the whole process lifetime (transient network errors).
_RETRY_COOLDOWN_SECONDS = 60.0
_clip_failed_at: Optional[float] = None
_clip_error: Optional[str] = None
_face_landmarker_path: Optional[Path] = None
_face_failed_at: Optional[float] = None

SCENE_PROMPTS: List[Tuple[str, List[str]]] = [
    (
        "portrait",
        [
            "a professional portrait photograph of one person",
            "a close-up headshot focused on a person's face and expression",
            "a posed portrait photograph of a couple",
        ],
    ),
    (
        "wedding_event",
        [
            "a photograph of a wedding ceremony with a bride and groom",
            "a wedding reception with guests celebrating",
            "a formal celebration or ceremony with people gathered together",
            "a groom in a suit beside a bride in a wedding dress and veil",
            "an emotional close-up moment between a bride and groom",
            "a couple in traditional wedding attire during a wedding ceremony",
            "a bride and groom signing documents at a wedding ceremony",
        ],
    ),
    (
        "landscape",
        [
            "a wide photograph of mountains, coast, forest, or natural scenery",
            "a cityscape or architectural photograph showing buildings and streets",
            "a scenic outdoor view with the environment as the main subject",
        ],
    ),
    (
        "sports_action",
        [
            "a sports photograph of an athlete competing in a game",
            "an action photograph of a person running, jumping, or moving quickly",
            "a wildlife photograph of an animal moving in its natural environment",
        ],
    ),
    (
        "product",
        [
            "a studio photograph of a product or object for sale",
            "a still life photograph of food, flowers, or arranged objects",
            "a close-up photograph of an object or small detail",
        ],
    ),
    (
        "accidental",
        [
            "an accidental photograph of a pocket, floor, or lens cap",
            "a completely obstructed or unintentionally captured photograph",
            "a severely blurred accidental camera shot",
        ],
    ),
]


def _face_model_hash_ok(path: Path) -> bool:
    try:
        digest = hashlib.sha256()
        with path.open("rb") as fh:
            for chunk in iter(lambda: fh.read(1024 * 1024), b""):
                digest.update(chunk)
        return digest.hexdigest() == config.FACE_LANDMARKER_SHA256
    except OSError:
        return False


def ensure_face_landmarker_model() -> Optional[Path]:
    global _face_landmarker_path, _face_failed_at
    if _face_landmarker_path and _face_landmarker_path.exists():
        return _face_landmarker_path
    with _lock:
        if _face_landmarker_path and _face_landmarker_path.exists():
            return _face_landmarker_path
        target = config.FACE_LANDMARKER_PATH
        existing_untrusted = False
        if target.exists() and target.stat().st_size > 100_000:
            if _face_model_hash_ok(target):
                _face_landmarker_path = target
                return target
            # Never load it, but do not destroy it until a verified
            # replacement can actually be downloaded (offline/cooldown).
            existing_untrusted = True
            logger.warning(
                "Existing FaceLandmarker model failed SHA256 verification; "
                "refusing to load it."
            )
        if _face_failed_at is not None and time.monotonic() - _face_failed_at < _RETRY_COOLDOWN_SECONDS:
            return None
        if os.environ.get("CULLSTUDIO_OFFLINE") == "1":
            _clip_error = "offline mode (CULLSTUDIO_OFFLINE=1)"
            return None
        if existing_untrusted:
            try:
                target.unlink(missing_ok=True)
            except OSError as exc:
                logger.warning(
                    "Could not remove untrusted FaceLandmarker model (%s); "
                    "using OpenCV fallback.", exc,
                )
                return None
        tmp = target.with_suffix(".tmp")
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            with urllib.request.urlopen(config.FACE_LANDMARKER_URL, timeout=30) as response, tmp.open("wb") as out:
                shutil.copyfileobj(response, out)
            if tmp.stat().st_size <= 100_000:
                raise ValueError("downloaded model file is unexpectedly small")
            if not _face_model_hash_ok(tmp):
                raise ValueError(
                    "downloaded FaceLandmarker model failed SHA256 verification"
                )
            tmp.replace(target)
            _face_landmarker_path = target
            logger.info("Downloaded MediaPipe FaceLandmarker model to %s", target)
            return target
        except Exception as exc:
            _face_failed_at = time.monotonic()
            tmp.unlink(missing_ok=True)
            logger.warning("Could not download FaceLandmarker model (%s); using OpenCV fallback.", exc)
            return None


def get_clip_bundle() -> Optional[Tuple[Any, Any, Any, torch.Tensor, List[str], str]]:
    """Returns (model, preprocess, tokenizer, text_features, labels, device) or None."""
    global _clip_bundle, _clip_failed_at, _clip_error
    if _clip_bundle is not None:
        return _clip_bundle
    with _lock:
        if _clip_bundle is not None:
            return _clip_bundle
        if _clip_failed_at is not None and time.monotonic() - _clip_failed_at < _RETRY_COOLDOWN_SECONDS:
            return None
        if os.environ.get("CULLSTUDIO_OFFLINE") == "1":
            _clip_error = "offline mode (CULLSTUDIO_OFFLINE=1)"
            return None
        try:
            import open_clip

            device = "mps" if torch.backends.mps.is_available() else "cpu"
            model, _, preprocess = open_clip.create_model_and_transforms(
                config.CLIP_MODEL_NAME,
                pretrained=config.CLIP_PRETRAINED,
                device=device,
            )
            model.eval()
            tokenizer = open_clip.get_tokenizer(config.CLIP_MODEL_NAME)
            labels = [label for label, _ in SCENE_PROMPTS]
            class_features = []
            with torch.no_grad():
                for _label, prompts in SCENE_PROMPTS:
                    tokens = tokenizer(prompts).to(device)
                    prompt_features = model.encode_text(tokens)
                    prompt_features = prompt_features / prompt_features.norm(dim=-1, keepdim=True)
                    class_feature = prompt_features.mean(dim=0)
                    class_feature = class_feature / class_feature.norm()
                    class_features.append(class_feature)
                text_features = torch.stack(class_features)
            _clip_error = None
            _clip_bundle = (model, preprocess, tokenizer, text_features, labels, device)
            logger.info("Loaded OpenCLIP %s (%s) on %s", config.CLIP_MODEL_NAME, config.CLIP_PRETRAINED, device)
            return _clip_bundle
        except Exception as exc:
            _clip_failed_at = time.monotonic()
            _clip_error = f"{type(exc).__name__}: {exc}"
            logger.warning("Could not load OpenCLIP (%s); using local visual embedding fallback.", exc)
            return None


def get_ai_runtime_status() -> Dict[str, Any]:
    return {
        "mps_available": bool(torch.backends.mps.is_available()),
        "face_landmarker_cached": config.FACE_LANDMARKER_PATH.exists(),
        "clip_loaded": _clip_bundle is not None,
        "clip_error": _clip_error,
        "clip_model": f"{config.CLIP_MODEL_NAME}/{config.CLIP_PRETRAINED}",
    }
