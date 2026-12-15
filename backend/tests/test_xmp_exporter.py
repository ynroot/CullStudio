from __future__ import annotations

from pathlib import Path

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
    assert not (dest_dir / "IMG_002.jpg").exists()
