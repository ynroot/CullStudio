from __future__ import annotations

import json
from typing import Any, Dict, List, Tuple

from .. import config
from ..models_schema import CullingSettings
from .clusterer import cluster_duplicates


def _resolve_category(photo: Dict[str, Any], settings: CullingSettings) -> str:
    correction = str(photo.get("category_correction") or "")
    if correction in config.SCENE_CATEGORY_WEIGHTS:
        return correction
    if settings.session_profile != "auto":
        return settings.session_profile
    detected = str(photo.get("detected_category") or "")
    face_count = int(photo.get("face_count") or 0)
    if detected in config.SCENE_CATEGORY_WEIGHTS:
        return detected
    has_person = bool(photo.get("has_person")) or face_count > 0
    return "portrait" if has_person else "landscape"


def _evaluate_faces(photo: Dict[str, Any], settings: CullingSettings) -> Tuple[bool, float, float, float]:
    """Returns (any_closed_eyes, eyes_open_score, eye_sharpness, expression_score)."""
    faces = photo.get("faces") or []
    if not faces:
        focus = photo.get("eye_sharpness")
        if focus is None:
            focus = photo.get("person_sharpness", photo.get("subject_sharpness", 0.0))
        return False, 100.0, float(focus), 60.0

    tol = settings.closed_eyes_tolerance
    closed_faces = 0
    eye_open_vals: List[float] = []
    eye_sharp_vals: List[float] = []
    expr_vals: List[float] = []

    for f in faces:
        max_blink = max(float(f.get("blink_left", 0.0)), float(f.get("blink_right", 0.0)))
        if max_blink >= tol:
            closed_faces += 1
        eye_open_vals.append(max(0.0, (1.0 - max_blink) * 100.0))
        eye_sharp_vals.append(float(f.get("eye_sharpness", 0.0)))

        smile = float(f.get("smile_score", 0.0))
        jaw = float(f.get("jaw_open", 0.0))
        # Reward natural smile; slight penalty for awkward wide jaw without smile (mid-speech)
        speech_penalty = max(0.0, jaw - 0.35 - smile * 0.4) * 55.0
        expr = max(0.0, min(100.0, 58.0 + smile * 42.0 - speech_penalty))
        expr_vals.append(expr)

    any_closed = closed_faces > 0
    eyes_open_score = sum(eye_open_vals) / len(eye_open_vals)
    eye_sharpness = max(eye_sharp_vals) * 0.65 + (sum(eye_sharp_vals) / len(eye_sharp_vals)) * 0.35
    expression_score = sum(expr_vals) / len(expr_vals)
    return any_closed, round(eyes_open_score, 2), round(eye_sharpness, 2), round(expression_score, 2)


def compute_category_score(
    photo: Dict[str, Any],
    category: str,
    eyes_open_score: float,
    eye_sharpness: float,
    expression_score: float,
) -> float:
    weights = config.SCENE_CATEGORY_WEIGHTS.get(category, config.SCENE_CATEGORY_WEIGHTS["landscape"])
    global_sharp = float(photo.get("global_sharpness", 0.0))
    subject_sharp = float(photo.get("subject_sharpness", 0.0))
    exposure = float(photo.get("exposure_score", 50.0))
    composition = float(photo.get("composition_score", 50.0))

    effective_eye_or_subject_sharp = (
        eye_sharpness if int(photo.get("face_count") or 0) > 0 else subject_sharp
    )
    score = (
        weights["eye_sharpness"] * effective_eye_or_subject_sharp
        + weights["eyes_open"] * eyes_open_score
        + weights["expression"] * expression_score
        + weights["exposure"] * exposure
        + weights["global_sharpness"] * (subject_sharp if category in ("sports_action", "product") else global_sharp)
        + weights["composition"] * composition
    )
    return round(float(max(0.0, min(100.0, score))), 2)


def _person_focus_score(photo: Dict[str, Any], eye_sharpness: float) -> float | None:
    face_count = int(photo.get("face_count") or 0)
    if not bool(photo.get("has_person")) and face_count == 0:
        return None

    person_sharpness = photo.get("person_sharpness")
    if person_sharpness is None:
        person_sharpness = (
            eye_sharpness if face_count > 0 else photo.get("subject_sharpness", 0.0)
        )

    # Sharp eyes are stronger evidence of portrait focus than a soft background or body.
    focus_score = float(person_sharpness)
    if face_count > 0:
        focus_score = max(focus_score, eye_sharpness)
    return focus_score


def _check_technical_failure(
    photo: Dict[str, Any],
    category: str,
    any_closed_eyes: bool,
    eye_sharpness: float,
    settings: CullingSettings,
) -> Tuple[str | None, str]:
    if bool(photo.get("is_accidental")):
        return "accidental", "Foto acidental ou sem detalhe útil detetada"

    sharp_threshold = settings.sharpness_min_threshold

    if any_closed_eyes and category in ("portrait", "wedding_event"):
        return "closed_eyes", "Olhos fechados ou a piscar detetados"

    face_count = int(photo.get("face_count") or 0)
    if (
        settings.require_detected_eyes
        and category in ("portrait", "wedding_event")
        and face_count == 0
    ):
        return "blurry", "Nenhum olho de pessoa foi detetado"

    person_focus = _person_focus_score(photo, eye_sharpness)
    if person_focus is not None:
        if face_count > 0 and eye_sharpness < settings.eye_sharpness_threshold:
            return "blurry", (
                f"Olhos fora de foco ({eye_sharpness:.0f} "
                f"< {settings.eye_sharpness_threshold:.0f})"
            )
        relevant_sharp = person_focus
        if relevant_sharp < sharp_threshold:
            return "blurry", f"Pessoa/rosto fora de foco ({relevant_sharp:.0f} < {sharp_threshold:.0f})"
    elif category in ("sports_action", "product"):
        relevant_sharp = float(photo.get("subject_sharpness", 0.0))
    else:
        relevant_sharp = max(
            float(photo.get("global_sharpness", 0.0)),
            float(photo.get("subject_sharpness", 0.0)) * 0.90,
        )

    if relevant_sharp < sharp_threshold:
        return "blurry", f"Nitidez insuficiente ({relevant_sharp:.0f} < {sharp_threshold:.0f})"

    exposure_score = float(photo.get("exposure_score", 50.0))
    if exposure_score < settings.exposure_reject_threshold:
        return "bad_exposure", f"Exposição crítica ({exposure_score:.0f}/100)"

    return None, ""


def run_culling_decisions(
    photos: List[Dict[str, Any]],
    settings: CullingSettings,
) -> List[Dict[str, Any]]:
    """Clusters duplicates and assigns Aftershoot-style culling statuses and reasons."""
    if not photos:
        return []

    clusters = cluster_duplicates(
        photos,
        similarity_threshold=settings.duplicate_similarity_threshold,
        time_window_sec=settings.duplicate_time_window_sec,
    )

    decisions: List[Dict[str, Any]] = []

    for stack_idx, group in enumerate(clusters, start=1):
        stack_size = len(group)
        evaluated: List[Dict[str, Any]] = []

        for p in group:
            category = _resolve_category(p, settings)
            any_closed, eyes_open_score, eye_sharp, expr_score = _evaluate_faces(p, settings)
            score = compute_category_score(p, category, eyes_open_score, eye_sharp, expr_score)
            fail_status, fail_reason = _check_technical_failure(
                p, category, any_closed, eye_sharp, settings
            )
            evaluated.append(
                {
                    "photo": p,
                    "category": category,
                    "score": score,
                    "any_closed": any_closed,
                    "eyes_open_score": eyes_open_score,
                    "eye_sharpness": eye_sharp,
                    "expression_score": expr_score,
                    "fail_status": fail_status,
                    "fail_reason": fail_reason,
                }
            )

        # Sort candidates by health first, then highest score
        def rank_key(item: Dict[str, Any]) -> Tuple[int, float, float]:
            photo = item["photo"]
            person_focus = _person_focus_score(photo, item["eye_sharpness"])
            focus_score = person_focus if person_focus is not None else item["score"]
            return (1 if item["fail_status"] is None else 0, focus_score, item["score"])

        ranked = sorted(evaluated, key=rank_key, reverse=True)

        healthy = [e for e in ranked if e["fail_status"] is None]
        max_keepers = settings.max_keepers_per_stack
        winners = healthy[:max_keepers]

        # Conservative fallback: if a singleton has a mild issue and keep_singletons_even_if_soft is enabled
        if (
            not winners
            and stack_size == 1
            and settings.keep_singletons_even_if_soft
            and ranked[0]["fail_status"] not in ("accidental",)
        ):
            winners = [ranked[0]]

        winner_ids = {w["photo"]["id"] for w in winners}
        key_item = winners[0] if winners else ranked[0]
        key_id = key_item["photo"]["id"]
        key_name = key_item["photo"]["file_name"]

        for item in evaluated:
            p = item["photo"]
            pid = p["id"]
            is_key = pid == key_id and pid in winner_ids

            if settings.culling_mode == "manual":
                status = "pending"
                suggestion = None
                reason = f"Modo Manual · Score {item['score']:.0f}/100 ({item['category']})"
            elif pid in winner_ids:
                suggestion = "selected"
                if stack_size > 1:
                    reason = (
                        f"Melhor do Stack #{stack_idx} ({stack_size} fotos) · "
                        f"Score {item['score']:.0f}/100 ({item['category']})"
                    )
                else:
                    reason = f"Selecionada · Score {item['score']:.0f}/100 ({item['category']})"
            elif item["fail_status"] is not None:
                suggestion = item["fail_status"]
                reason = item["fail_reason"]
                if stack_size > 1:
                    reason += f" · Stack #{stack_idx}"
            else:
                suggestion = "duplicate"
                reason = (
                    f"Duplicado no Stack #{stack_idx} · "
                    f"Vencedora: {key_name} ({key_item['score']:.0f} vs {item['score']:.0f})"
                )

            if settings.culling_mode == "ai_assisted":
                status = "pending"
            elif settings.culling_mode != "manual":
                status = suggestion or "pending"

            details = {
                "category": item["category"],
                "score": item["score"],
                "eye_sharpness": item["eye_sharpness"],
                "eyes_open_score": item["eyes_open_score"],
                "expression_score": item["expression_score"],
                "global_sharpness": p.get("global_sharpness", 0.0),
                "subject_sharpness": p.get("subject_sharpness", 0.0),
                "person_sharpness": p.get("person_sharpness"),
                "exposure_score": p.get("exposure_score", 50.0),
                "composition_score": p.get("composition_score", 50.0),
                "stack_winner_id": key_id,
                "stack_winner_name": key_name,
                "ai_suggestion": suggestion if settings.culling_mode == "ai_assisted" else None,
            }

            decisions.append(
                {
                    "photo_id": pid,
                    "overall_score": item["score"],
                    "stack_id": stack_idx,
                    "stack_size": stack_size,
                    "is_stack_key": int(is_key),
                    "ai_status": status,
                    "decision_reason": reason,
                    "decision_details_json": json.dumps(details),
                }
            )

    return decisions
