from __future__ import annotations

import errno
import os
import shutil
from pathlib import Path

import pytest

from app.models_schema import ExportRequest, PhotoOut
from app.xmp_exporter import export_photos


def _make_photo(pid: int, path: Path, status: str, paired_raw: Path | None = None) -> PhotoOut:
    return PhotoOut(
        id=pid,
        album_id=1,
        file_path=str(path),
        paired_raw_path=str(paired_raw) if paired_raw else None,
        file_name=path.name,
        extension=path.suffix.lower(),
        is_raw=paired_raw is not None,
        width=1000,
        height=800,
        ai_status=status,  # type: ignore[arg-type]
    )


def test_export_writes_xmp_and_copies_paired_raw(tmp_path: Path):
    src_dir = tmp_path / "shoot"
    dest_dir = tmp_path / "keepers"
    src_dir.mkdir()

    jpg1 = src_dir / "IMG_001.jpg"
    raw1 = src_dir / "IMG_001.CR3"
    jpg2 = src_dir / "IMG_002.jpg"
    jpg1.write_bytes(b"fakejpg1")
    raw1.write_bytes(b"fakeraw1")
    jpg2.write_bytes(b"fakejpg2")

    photos = [
        _make_photo(1, jpg1, "selected", raw1),
        _make_photo(2, jpg2, "duplicate", None),
    ]

    res = export_photos(
        photos,
        ExportRequest(
            mode="copy_selected",
            destination_folder=str(dest_dir),
            include_paired_raw=True,
            write_xmp_for_all=True,
        ),
    )

    assert res["ok"] is True
    assert res["selected_count"] == 1
    assert res["xmp_written"] == 3  # jpg1 + raw1 + jpg2
    assert (src_dir / "IMG_001.xmp").exists()
    assert 'xmp:Rating="5"' in (src_dir / "IMG_001.xmp").read_text()
    assert 'xmp:Label="Green"' in (src_dir / "IMG_001.xmp").read_text()
    assert 'xmp:Label="Yellow"' in (src_dir / "IMG_002.xmp").read_text()
    assert (dest_dir / "IMG_001.jpg").exists()
    assert (dest_dir / "IMG_001.CR3").exists()
    assert (dest_dir / "IMG_001.xmp").exists()
    assert not (dest_dir / "IMG_002.jpg").exists()


def test_copy_refuses_destination_collision_without_touching_source_or_xmp(tmp_path: Path):
    source = tmp_path / "source.jpg"
    destination = tmp_path / "destination"
    source.write_bytes(b"source")
    destination.mkdir()
    existing = destination / source.name
    existing.write_bytes(b"keep existing")

    with pytest.raises(ValueError, match="já existe no destino"):
        export_photos(
            [_make_photo(1, source, "selected")],
            ExportRequest(
                mode="copy_selected",
                destination_folder=str(destination),
                write_xmp_for_all=True,
            ),
        )

    assert source.read_bytes() == b"source"
    assert existing.read_bytes() == b"keep existing"
    assert not source.with_suffix(".xmp").exists()


def test_copy_rolls_back_sidecars_and_destination_when_staging_fails(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    source_dir = tmp_path / "shoot"
    destination = tmp_path / "keepers"
    source_dir.mkdir()
    jpg = source_dir / "IMG_001.jpg"
    raw = source_dir / "IMG_001.CR3"
    jpg.write_bytes(b"jpg")
    raw.write_bytes(b"raw")
    original_copy2 = shutil.copy2

    def fail_on_raw(source: str | Path, target: str | Path):
        if Path(source) == raw:
            raise OSError("simulated staging failure")
        return original_copy2(source, target)

    monkeypatch.setattr("app.xmp_exporter.shutil.copy2", fail_on_raw)
    with pytest.raises(OSError, match="simulated staging failure"):
        export_photos(
            [_make_photo(1, jpg, "selected", raw)],
            ExportRequest(
                mode="copy_selected",
                destination_folder=str(destination),
                write_xmp_for_all=True,
            ),
        )

    assert jpg.exists() and raw.exists()
    assert not jpg.with_suffix(".xmp").exists()
    assert list(destination.iterdir()) == []


def test_copy_rolls_back_already_committed_files_when_commit_fails(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    source_dir = tmp_path / "shoot"
    destination = tmp_path / "keepers"
    source_dir.mkdir()
    jpg = source_dir / "IMG_001.jpg"
    raw = source_dir / "IMG_001.CR3"
    jpg.write_bytes(b"jpg")
    raw.write_bytes(b"raw")
    original_link = os.link

    def fail_on_raw(source: str | Path, target: str | Path, *args, **kwargs):
        if Path(target).suffix == ".CR3":
            raise OSError("simulated commit failure")
        return original_link(source, target, *args, **kwargs)

    monkeypatch.setattr("app.xmp_exporter.os.link", fail_on_raw)
    with pytest.raises(OSError, match="simulated commit failure"):
        export_photos(
            [_make_photo(1, jpg, "selected", raw)],
            ExportRequest(
                mode="copy_selected",
                destination_folder=str(destination),
                write_xmp_for_all=True,
            ),
        )

    assert jpg.exists() and raw.exists()
    assert not jpg.with_suffix(".xmp").exists()
    assert list(destination.iterdir()) == []


def test_copy_falls_back_to_atomic_rename_when_destination_has_no_hardlinks(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    source = tmp_path / "source.jpg"
    destination = tmp_path / "keepers"
    source.write_bytes(b"photo")

    def unsupported_hardlink(*_args, **_kwargs):
        raise OSError(errno.EPERM, "hard links are unavailable")

    monkeypatch.setattr("app.xmp_exporter.os.link", unsupported_hardlink)
    result = export_photos(
        [_make_photo(1, source, "selected")],
        ExportRequest(
            mode="copy_selected",
            destination_folder=str(destination),
            write_xmp_for_all=False,
        ),
    )

    assert source.read_bytes() == b"photo"
    assert (destination / source.name).read_bytes() == b"photo"
    assert result["files_transferred"] == 1


def test_copy_preserves_source_subfolders_for_media_raw_and_xmp(tmp_path: Path):
    source_root = tmp_path / "shoot"
    photo_dir = source_root / "2026" / "ceremony"
    raw_dir = source_root / "2026" / "raw"
    destination = tmp_path / "keepers"
    photo_dir.mkdir(parents=True)
    raw_dir.mkdir(parents=True)
    jpg = photo_dir / "IMG_001.jpg"
    raw = raw_dir / "IMG_001.CR3"
    jpg.write_bytes(b"jpg")
    raw.write_bytes(b"raw")

    result = export_photos(
        [_make_photo(1, jpg, "selected", raw)],
        ExportRequest(
            mode="copy_selected",
            destination_folder=str(destination),
            include_paired_raw=True,
            preserve_folder_structure=True,
            write_xmp_for_all=False,
        ),
        source_folder=str(source_root),
    )

    copied_jpg = destination / "2026" / "ceremony" / "IMG_001.jpg"
    copied_raw = destination / "2026" / "raw" / "IMG_001.CR3"
    assert copied_jpg.read_bytes() == b"jpg"
    assert copied_raw.read_bytes() == b"raw"
    assert copied_jpg.with_suffix(".xmp").exists()
    assert copied_raw.with_suffix(".xmp").exists()
    assert result["exported_paths"] == [str(copied_jpg), str(copied_raw)]


def test_copy_preserve_structure_rejects_files_outside_source_folder(tmp_path: Path):
    source_root = tmp_path / "shoot"
    outside = tmp_path / "outside" / "photo.jpg"
    source_root.mkdir()
    outside.parent.mkdir()
    outside.write_bytes(b"photo")
    destination = tmp_path / "keepers"

    with pytest.raises(ValueError, match="não está dentro da pasta de origem"):
        export_photos(
            [_make_photo(1, outside, "selected")],
            ExportRequest(
                mode="copy_selected",
                destination_folder=str(destination),
                preserve_folder_structure=True,
                write_xmp_for_all=False,
            ),
            source_folder=str(source_root),
        )

    assert not outside.with_suffix(".xmp").exists()
    assert not destination.exists()


def test_move_updates_album_paths_before_removing_sources(tmp_path: Path):
    source_dir = tmp_path / "shoot"
    destination = tmp_path / "keepers"
    source_dir.mkdir()
    jpg = source_dir / "IMG_001.jpg"
    raw = source_dir / "IMG_001.CR3"
    jpg.write_bytes(b"jpg")
    raw.write_bytes(b"raw")
    captured_updates = {}

    result = export_photos(
        [_make_photo(1, jpg, "selected", raw)],
        ExportRequest(
            mode="move_selected",
            destination_folder=str(destination),
            include_paired_raw=True,
            write_xmp_for_all=True,
        ),
        on_move=lambda updates: captured_updates.update(updates),
    )

    assert captured_updates == {
        1: (str(destination / "IMG_001.jpg"), str(destination / "IMG_001.CR3"))
    }
    assert not jpg.exists() and not raw.exists()
    assert (destination / "IMG_001.jpg").read_bytes() == b"jpg"
    assert (destination / "IMG_001.CR3").read_bytes() == b"raw"
    assert (destination / "IMG_001.xmp").exists()
    assert result["files_transferred"] == 2


def test_move_rolls_back_destinations_if_album_path_update_fails(tmp_path: Path):
    source_dir = tmp_path / "shoot"
    destination = tmp_path / "keepers"
    source_dir.mkdir()
    source = source_dir / "photo.jpg"
    source.write_bytes(b"photo")

    def fail_database_update(_updates):
        raise ValueError("database update failed")

    with pytest.raises(ValueError, match="database update failed"):
        export_photos(
            [_make_photo(1, source, "selected")],
            ExportRequest(
                mode="move_selected",
                destination_folder=str(destination),
                write_xmp_for_all=True,
            ),
            on_move=fail_database_update,
        )

    assert source.read_bytes() == b"photo"
    assert not source.with_suffix(".xmp").exists()
    assert list(destination.iterdir()) == []


def test_malformed_existing_xmp_is_not_overwritten(tmp_path: Path):
    source = tmp_path / "photo.jpg"
    sidecar = source.with_suffix(".xmp")
    source.write_bytes(b"photo")
    sidecar.write_text("<not-xml", encoding="utf-8")

    with pytest.raises(ValueError, match="Sidecar XMP inválido"):
        export_photos(
            [_make_photo(1, source, "selected")],
            ExportRequest(mode="xmp_sidecar", write_xmp_for_all=True),
        )

    assert sidecar.read_text(encoding="utf-8") == "<not-xml"
