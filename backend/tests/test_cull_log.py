from __future__ import annotations

from app import cull_log


def test_record_list_get_and_export_cull_run(tmp_path, monkeypatch):
    monkeypatch.setattr(cull_log, "LOG_DIR", tmp_path)
    path = cull_log.record_cull_run(
        album_id=3,
        album_name="Demo",
        kind="cull",
        settings={"aggressiveness": "balanced"},
        ai_runtime={"clip_loaded": False, "clip_error": "boom", "clip_model": "ViT-B-32/openai", "face_landmarker_cached": True},
        features=[{"id": 1, "file_name": "IMG_1.jpg", "detected_category": "landscape", "face_count": 0}],
        decisions=[{"photo_id": 1, "ai_status": "selected", "score": 80, "category": "landscape", "decision_reason": "ok", "stack_id": 1, "is_stack_key": 1}],
        duration_sec=1.5,
    )
    assert path is not None and path.is_file()
    runs = cull_log.list_cull_runs()
    assert len(runs) == 1 and runs[0]["album_name"] == "Demo"
    run = cull_log.get_cull_run(runs[0]["run_id"])
    assert run["ai_usage"]["clip_scene_model"]["photos_fallback"] == 1
    assert run["summary"]["decisions"] == {"selected": 1}
    assert "IMG_1.jpg" in cull_log.render_txt(run)
    assert "IMG_1.jpg" in cull_log.render_csv(run)
    report = cull_log.render_report(run)
    assert "Easy report" in report
    assert "Keepers" in report and "IMG_1.jpg" in report
    assert "Scene AI: unavailable" in report
    assert cull_log.get_cull_run("../../etc/passwd") is None
