from __future__ import annotations

import sys
import types

import numpy as np

from app.ai import face_analyzer


class _FakeResult:
    face_landmarks = []


class _FakeLandmarker:
    def detect(self, _image):
        return _FakeResult()


def test_no_face_from_mediapipe_does_not_fall_back_to_haar(monkeypatch):
    """MediaPipe ran and found nothing: trust it, do not run Haar.

    The Haar cascades fire on trees/textures and stored fake faces in
    landscapes, which then showed under "Faces only" and forced the
    Portrait scene. Haar is only for MediaPipe being unavailable.
    """
    fake_mp = types.SimpleNamespace(
        Image=lambda image_format, data: object(),
        ImageFormat=types.SimpleNamespace(SRGB="srgb"),
    )
    monkeypatch.setitem(sys.modules, "mediapipe", fake_mp)
    monkeypatch.setattr(face_analyzer, "_get_landmarker", lambda: _FakeLandmarker())

    def _haar_must_not_run(*_args, **_kwargs):
        raise AssertionError("Haar fallback ran after MediaPipe found no face")

    monkeypatch.setattr(face_analyzer, "_fallback_opencv_faces", _haar_must_not_run)

    faces = face_analyzer.analyze_faces(
        np.zeros((64, 64, 3), dtype=np.uint8), album_id=1, photo_id=1
    )

    assert faces == []
