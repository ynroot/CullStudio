from __future__ import annotations

import numpy as np
import torch
from PIL import Image

from app.ai import scene_analyzer
from app.ai.model_manager import SCENE_PROMPTS
from app.models_schema import CullingSettings
from app.ai.decision_engine import _resolve_category


class _FakeClipModel:
    logit_scale = torch.tensor(2.0)

    def encode_image(self, _image: torch.Tensor) -> torch.Tensor:
        image_feature = torch.zeros((1, len(SCENE_PROMPTS)))
        image_feature[0, 3] = 1.0
        return image_feature


def test_scene_prompt_sets_include_multiple_descriptions_per_category():
    assert all(len(prompts) > 1 for _, prompts in SCENE_PROMPTS)


def test_clip_scene_category_is_not_overridden_by_face_count(monkeypatch):
    labels = [label for label, _ in SCENE_PROMPTS]
    bundle = (
        _FakeClipModel(),
        lambda _image: torch.zeros(len(labels)),
        None,
        torch.eye(len(labels)),
        labels,
        "cpu",
    )
    monkeypatch.setattr(scene_analyzer, "get_clip_bundle", lambda: bundle)

    category, confidence, _embedding, _dhash, _accidental = (
        scene_analyzer.analyze_scene_and_embedding(
            Image.new("RGB", (16, 16)),
            np.zeros((16, 16, 3), dtype=np.uint8),
            face_count=5,
            has_person=True,
        )
    )

    assert category == "sports_action"
    assert confidence > 0.9


def test_offline_fallback_does_not_infer_wedding_from_group_size(monkeypatch):
    monkeypatch.setattr(scene_analyzer, "get_clip_bundle", lambda: None)

    category, confidence, *_ = scene_analyzer.analyze_scene_and_embedding(
        Image.new("RGB", (16, 16)),
        np.zeros((16, 16, 3), dtype=np.uint8),
        face_count=5,
        has_person=True,
    )

    assert category == "portrait"
    assert confidence == 0.0


def test_auto_profile_keeps_detected_scene_when_multiple_faces_are_present():
    settings = CullingSettings(session_profile="auto")
    photo = {
        "detected_category": "sports_action",
        "face_count": 5,
        "has_person": True,
    }

    assert _resolve_category(photo, settings) == "sports_action"


def test_scene_sanity_rules_reconcile_people_and_scenery():
    from app.ai.scene_analyzer import apply_scene_sanity_rules

    # Face/person present cannot be pure scenery.
    assert apply_scene_sanity_rules("landscape", face_count=1, has_person=True) == "portrait"
    assert apply_scene_sanity_rules("product", face_count=0, has_person=True) == "portrait"
    # Wedding with people stays wedding.
    assert apply_scene_sanity_rules("wedding_event", face_count=2, has_person=True) == "wedding_event"
    # No person cannot be portrait/wedding/sports.
    assert apply_scene_sanity_rules("portrait", face_count=0, has_person=False) == "landscape"
    assert apply_scene_sanity_rules("wedding_event", face_count=0, has_person=False) == "landscape"
    # Consistent labels pass through.
    assert apply_scene_sanity_rules("landscape", face_count=0, has_person=False) == "landscape"
    assert apply_scene_sanity_rules("portrait", face_count=1, has_person=True) == "portrait"
    # Confident scenery + no face: weak HOG person signal must not force portrait.
    assert apply_scene_sanity_rules("landscape", face_count=0, has_person=True, confidence=0.8) == "landscape"
    # Low-confidence scenery + person signal still reconciles to portrait.
    assert apply_scene_sanity_rules("landscape", face_count=0, has_person=True, confidence=0.3) == "portrait"
    # Confident people scene + missed face/person detection stays people:
    # wedding subjects can be small, turned, or in traditional attire.
    assert apply_scene_sanity_rules("wedding_event", face_count=0, has_person=False, confidence=0.8) == "wedding_event"
    assert apply_scene_sanity_rules("portrait", face_count=0, has_person=False, confidence=0.8) == "portrait"
    # Low-confidence people scene + no person still reconciles to landscape.
    assert apply_scene_sanity_rules("wedding_event", face_count=0, has_person=False, confidence=0.3) == "landscape"
