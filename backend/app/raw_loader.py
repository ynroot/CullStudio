from __future__ import annotations

import hashlib
import io
import json
import os
import subprocess
import threading
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import unquote, urlparse

import exifread
import rawpy
from PIL import Image, ImageOps

from . import config


def _parse_ratio(tag_val: Any) -> Optional[float]:
    try:
        vals = getattr(tag_val, "values", None)
        if not vals:
            return None
        v = vals[0]
        if hasattr(v, "num") and hasattr(v, "den"):
            return float(v.num) / float(v.den) if v.den else None
        return float(v)
    except Exception:
        return None


def _parse_shutter(tag_val: Any) -> str:
    try:
        vals = getattr(tag_val, "values", None)
        if not vals:
            return ""
        v = vals[0]
        if hasattr(v, "num") and hasattr(v, "den") and v.den:
            if v.num == 0:
                return ""
            val = float(v.num) / float(v.den)
            if val < 1.0:
                denom = round(1.0 / val)
                return f"1/{denom}s"
            return f"{val:.1f}s"
        return str(tag_val)
    except Exception:
        return ""


def extract_exif(file_path: Path) -> Dict[str, Any]:
    meta: Dict[str, Any] = {
        "captured_at": None,
        "captured_ts": float(file_path.stat().st_mtime),
        "camera_model": "",
        "lens_model": "",
        "iso": None,
        "aperture": None,
        "shutter_speed": "",
        "focal_length": None,
    }
    try:
        with open(file_path, "rb") as f:
            tags = exifread.process_file(f, details=False)
        dt_tag = tags.get("EXIF DateTimeOriginal") or tags.get("Image DateTime")
        if dt_tag:
            raw_dt = str(dt_tag).strip()
            for fmt in ("%Y:%m:%d %H:%M:%S", "%Y-%m-%d %H:%M:%S"):
                try:
                    dt = datetime.strptime(raw_dt[:19], fmt)
                    meta["captured_at"] = dt.isoformat()
                    meta["captured_ts"] = dt.timestamp()
                    break
                except ValueError:
                    continue

        model = tags.get("Image Model")
        if model:
            meta["camera_model"] = str(model).strip()
        lens = tags.get("EXIF LensModel") or tags.get("MakerNote LensModel")
        if lens:
            meta["lens_model"] = str(lens).strip()
        iso = tags.get("EXIF ISOSpeedRatings")
        if iso and getattr(iso, "values", None):
            try:
                meta["iso"] = int(iso.values[0])
            except Exception:
                pass
        fnum = tags.get("EXIF FNumber")
        if fnum:
            ap = _parse_ratio(fnum)
            if ap:
                meta["aperture"] = round(ap, 1)
        exp = tags.get("EXIF ExposureTime")
        if exp:
            meta["shutter_speed"] = _parse_shutter(exp)
        fl = tags.get("EXIF FocalLength")
        if fl:
            fl_val = _parse_ratio(fl)
            if fl_val:
                meta["focal_length"] = round(fl_val, 1)
    except Exception:
        pass
    return meta


def normalize_folder_input(raw_path: str) -> Path:
    """Normalizes user-entered or dragged paths (handles quotes, file:// URLs, ~, and missing leading '/')."""
    cleaned = (raw_path or "").strip()
    if len(cleaned) >= 2 and (
        (cleaned[0] == '"' and cleaned[-1] == '"') or (cleaned[0] == "'" and cleaned[-1] == "'")
    ):
        cleaned = cleaned[1:-1].strip()

    if cleaned.startswith("file://"):
        parsed = urlparse(cleaned)
        cleaned = unquote(parsed.path or "")

    if not cleaned:
        return Path("")

    candidate = Path(cleaned).expanduser()
    if candidate.exists():
        return candidate

    # Common macOS/Linux user mistake: pasting "Users/name/Pictures/..." without leading "/"
    if not candidate.is_absolute():
        rooted = Path("/" + cleaned.lstrip("/"))
        if rooted.exists():
            return rooted
        home_rel = Path.home() / cleaned
        if home_rel.exists():
            return home_rel

    return candidate


def _build_scanned_items(
    files: List[Path],
    group_raw_jpeg_pairs: bool = True,
    cancel_event: Optional[threading.Event] = None,
) -> List[Dict[str, Any]]:
    files = sorted(set(files), key=lambda x: str(x).lower())

    if not group_raw_jpeg_pairs:
        items = []
        for p in files:
            if cancel_event and cancel_event.is_set():
                break
            meta = extract_exif(p)
            items.append(
                {
                    "file_path": str(p),
                    "paired_raw_path": None,
                    "file_name": p.name,
                    "extension": p.suffix.lower(),
                    "is_raw": p.suffix.lower() in config.RAW_EXTENSIONS,
                    **meta,
                }
            )
        return items

    # Group by (parent_dir, lowercase_stem) to pair RAW + JPEG
    grouped: Dict[Tuple[Path, str], Dict[str, List[Path]]] = {}
    for p in files:
        if cancel_event and cancel_event.is_set():
            return []
        key = (p.parent, p.stem.lower())
        bucket = grouped.setdefault(key, {"raw": [], "std": []})
        if p.suffix.lower() in config.RAW_EXTENSIONS:
            bucket["raw"].append(p)
        else:
            bucket["std"].append(p)

    items = []
    for (_parent, _stem), bucket in grouped.items():
        if cancel_event and cancel_event.is_set():
            break
        if bucket["raw"] and bucket["std"]:
            primary = bucket["std"][0]
            paired_raw = bucket["raw"][0]
            meta = extract_exif(paired_raw)
            if not meta["captured_at"]:
                meta = extract_exif(primary)
            items.append(
                {
                    "file_path": str(primary),
                    "paired_raw_path": str(paired_raw),
                    "file_name": f"{primary.name} + {paired_raw.suffix.upper().lstrip('.')}",
                    "extension": paired_raw.suffix.lower(),
                    "is_raw": True,
                    **meta,
                }
            )
            # Extra variants with the same stem are their own photos,
            # never silently discarded.
            for p in bucket["std"][1:] + bucket["raw"][1:]:
                meta = extract_exif(p)
                items.append(
                    {
                        "file_path": str(p),
                        "paired_raw_path": None,
                        "file_name": p.name,
                        "extension": p.suffix.lower(),
                        "is_raw": p.suffix.lower() in config.RAW_EXTENSIONS,
                        **meta,
                    }
                )
        else:
            for p in bucket["raw"] + bucket["std"]:
                meta = extract_exif(p)
                items.append(
                    {
                        "file_path": str(p),
                        "paired_raw_path": None,
                        "file_name": p.name,
                        "extension": p.suffix.lower(),
                        "is_raw": p.suffix.lower() in config.RAW_EXTENSIONS,
                        **meta,
                    }
                )

    items.sort(key=lambda x: (x["captured_ts"], x["file_name"].lower()))
    return items


def _collect_supported_files(
    folder_path: Path,
    include_subfolders: bool,
    cancel_event: Optional[threading.Event] = None,
) -> List[Path]:
    iterator = folder_path.rglob("*") if include_subfolders else folder_path.glob("*")
    files: List[Path] = []
    for p in iterator:
        if cancel_event and cancel_event.is_set():
            break
        if not p.is_file():
            continue
        if p.name.startswith(".") or p.name.startswith("._"):
            continue
        if p.suffix.lower() in config.SUPPORTED_EXTENSIONS:
            files.append(p)
    return files


def scan_folder(
    folder_path: Path,
    include_subfolders: bool = True,
    group_raw_jpeg_pairs: bool = True,
    cancel_event: Optional[threading.Event] = None,
) -> List[Dict[str, Any]]:
    if not folder_path.exists() or not folder_path.is_dir():
        raise FileNotFoundError(f"Pasta não encontrada: {folder_path}")

    files = _collect_supported_files(
        folder_path,
        include_subfolders=include_subfolders,
        cancel_event=cancel_event,
    )
    if cancel_event and cancel_event.is_set():
        return []
    return _build_scanned_items(
        files,
        group_raw_jpeg_pairs=group_raw_jpeg_pairs,
        cancel_event=cancel_event,
    )


def scan_selected_files(
    file_paths: List[str],
    group_raw_jpeg_pairs: bool = True,
    cancel_event: Optional[threading.Event] = None,
) -> List[Dict[str, Any]]:
    files: List[Path] = []
    for raw in file_paths:
        if cancel_event and cancel_event.is_set():
            return []
        p = normalize_folder_input(raw)
        if not p.exists() or not p.is_file():
            continue
        if p.name.startswith(".") or p.name.startswith("._"):
            continue
        if p.suffix.lower() in config.SUPPORTED_EXTENSIONS:
            files.append(p)
    if cancel_event and cancel_event.is_set():
        return []
    return _build_scanned_items(
        files,
        group_raw_jpeg_pairs=group_raw_jpeg_pairs,
        cancel_event=cancel_event,
    )


def inspect_folder_contents(
    raw_path: str,
    include_subfolders: bool = True,
    selected_files: Optional[List[str]] = None,
) -> Dict[str, Any]:
    if selected_files:
        valid_files: List[Path] = []
        for f in selected_files:
            p = normalize_folder_input(f)
            if p.exists() and p.is_file() and p.suffix.lower() in config.SUPPORTED_EXTENSIONS:
                valid_files.append(p)
        resolved = normalize_folder_input(raw_path) if raw_path.strip() else (
            valid_files[0].parent if valid_files else Path("")
        )
        raw_cnt = sum(1 for p in valid_files if p.suffix.lower() in config.RAW_EXTENSIONS)
        std_cnt = len(valid_files) - raw_cnt
        return {
            "exists": len(valid_files) > 0,
            "is_dir": resolved.is_dir() if str(resolved) else False,
            "resolved_path": str(resolved) if str(resolved) else "",
            "folder_name": resolved.name if str(resolved) else "",
            "total_photos": len(valid_files),
            "top_level_photos": len(valid_files),
            "raw_count": raw_cnt,
            "standard_count": std_cnt,
            "selected_count": len(valid_files),
            "message": (
                f"{len(valid_files)} fotografia(s) selecionada(s)."
                if valid_files
                else "Nenhuma fotografia compatível nos ficheiros selecionados."
            ),
        }

    resolved = normalize_folder_input(raw_path)
    if not str(resolved) or not resolved.exists():
        return {
            "exists": False,
            "is_dir": False,
            "resolved_path": str(resolved) if str(resolved) else "",
            "folder_name": "",
            "total_photos": 0,
            "top_level_photos": 0,
            "raw_count": 0,
            "standard_count": 0,
            "selected_count": 0,
            "message": "Pasta não encontrada. Verifica o caminho ou usa 'Escolher Pasta'.",
        }

    if resolved.is_file():
        is_supported = resolved.suffix.lower() in config.SUPPORTED_EXTENSIONS
        is_raw = resolved.suffix.lower() in config.RAW_EXTENSIONS
        return {
            "exists": True,
            "is_dir": False,
            "resolved_path": str(resolved.parent),
            "folder_name": resolved.parent.name,
            "total_photos": 1 if is_supported else 0,
            "top_level_photos": 1 if is_supported else 0,
            "raw_count": 1 if (is_supported and is_raw) else 0,
            "standard_count": 1 if (is_supported and not is_raw) else 0,
            "selected_count": 1 if is_supported else 0,
            "message": (
                f"Ficheiro detetado ({resolved.name}). Será importado da pasta {resolved.parent.name}."
                if is_supported
                else "O ficheiro selecionado não tem um formato de imagem compatível."
            ),
        }

    top_files = _collect_supported_files(resolved, include_subfolders=False)
    all_files = _collect_supported_files(resolved, include_subfolders=True) if include_subfolders else top_files
    raw_cnt = sum(1 for p in all_files if p.suffix.lower() in config.RAW_EXTENSIONS)
    std_cnt = len(all_files) - raw_cnt

    if len(all_files) == 0 and not include_subfolders:
        sub_files = _collect_supported_files(resolved, include_subfolders=True)
        if sub_files:
            msg = f"0 fotos na raiz, mas existem {len(sub_files)} fotos em subpastas. Ativa 'Incluir subpastas'."
        else:
            msg = "Nenhuma fotografia compatível (RAW/JPEG/HEIC/PNG) encontrada nesta pasta."
    elif len(all_files) == 0:
        msg = "Nenhuma fotografia compatível (RAW/JPEG/HEIC/PNG) encontrada nesta pasta."
    else:
        msg = f"{len(all_files)} fotografia(s) pronta(s) a importar ({raw_cnt} RAW · {std_cnt} JPEG/HEIC/PNG)."

    return {
        "exists": True,
        "is_dir": True,
        "resolved_path": str(resolved),
        "folder_name": resolved.name or str(resolved),
        "total_photos": len(all_files),
        "top_level_photos": len(top_files),
        "raw_count": raw_cnt,
        "standard_count": std_cnt,
        "selected_count": 0,
        "message": msg,
    }


def _load_pil_from_raw(raw_path: Path) -> Image.Image:
    try:
        with rawpy.imread(str(raw_path)) as raw:
            try:
                thumb = raw.extract_thumb()
                if thumb.format == rawpy.ThumbFormat.JPEG:
                    img = Image.open(io.BytesIO(thumb.data))
                    img.load()
                    return ImageOps.exif_transpose(img).convert("RGB")
                if thumb.format == rawpy.ThumbFormat.BITMAP:
                    return Image.fromarray(thumb.data).convert("RGB")
            except Exception:
                pass
            rgb = raw.postprocess(use_camera_wb=True, half_size=True, no_auto_bright=False)
            return Image.fromarray(rgb).convert("RGB")
    except Exception:
        # Fallback to macOS native sips for brand-new RAW cameras
        tmp_out = config.CACHE_DIR / f"sips_{hashlib.md5(str(raw_path).encode()).hexdigest()}.jpg"
        subprocess.run(
            ["sips", "-s", "format", "jpeg", "-Z", "1800", str(raw_path), "--out", str(tmp_out)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        img = Image.open(tmp_out)
        img.load()
        tmp_out.unlink(missing_ok=True)
        return img.convert("RGB")


def load_image_and_cache_derivatives(
    album_id: int,
    photo_id: int,
    file_path: str,
    is_raw: bool,
) -> Tuple[Image.Image, str, str, int, int]:
    """Loads preview PIL image and writes fast cached thumb + preview JPEGs."""
    src = Path(file_path)
    album_cache = config.CACHE_DIR / f"album_{album_id}"
    album_cache.mkdir(parents=True, exist_ok=True)

    thumb_path = album_cache / f"{photo_id}_thumb.jpg"
    preview_path = album_cache / f"{photo_id}_preview.jpg"
    # Sidecar recording which source file the derivatives were built
    # from, so a replaced/moved original invalidates the cache instead
    # of silently showing the old preview. It also remembers the
    # original dimensions: a cache hit must never report the preview
    # size (<=1600px) as the photo size.
    sidecar_path = album_cache / f"{photo_id}_derivatives.json"

    def _source_fingerprint() -> Optional[Dict[str, Any]]:
        try:
            stat = src.stat()
        except OSError:
            return None
        return {
            "source_path": str(src),
            "source_size": stat.st_size,
            "source_mtime_ns": stat.st_mtime_ns,
        }

    def _read_sidecar() -> Optional[Dict[str, Any]]:
        try:
            data = json.loads(sidecar_path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else None
        except Exception:
            return None

    if preview_path.exists() and thumb_path.exists():
        fingerprint = _source_fingerprint()
        sidecar = _read_sidecar()
        if fingerprint is not None and sidecar is not None and all(
            sidecar.get(key) == value for key, value in fingerprint.items()
        ):
            img = Image.open(preview_path)
            img.load()
            return (
                img.convert("RGB"),
                str(thumb_path),
                str(preview_path),
                int(sidecar.get("orig_width") or 0),
                int(sidecar.get("orig_height") or 0),
            )
        if fingerprint is None:
            # Source is gone (moved/deleted) but derivatives remain:
            # keep showing them, with the recorded original size when
            # known. 0 means "unknown" and callers keep stored dims.
            img = Image.open(preview_path)
            img.load()
            return (
                img.convert("RGB"),
                str(thumb_path),
                str(preview_path),
                int((sidecar or {}).get("orig_width") or 0),
                int((sidecar or {}).get("orig_height") or 0),
            )
        # Source changed (or legacy cache without a sidecar): fall
        # through and regenerate the derivatives from the current file.

    if src.suffix.lower() in config.RAW_EXTENSIONS:
        img = _load_pil_from_raw(src)
    else:
        try:
            img = Image.open(src)
            img = ImageOps.exif_transpose(img).convert("RGB")
        except Exception:
            if is_raw:
                img = _load_pil_from_raw(src)
            else:
                # Try macOS sips for HEIC/unusual formats if Pillow lacks plugin
                subprocess.run(
                    ["sips", "-s", "format", "jpeg", "-Z", "1800", str(src), "--out", str(preview_path)],
                    check=True,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                img = Image.open(preview_path).convert("RGB")

    orig_w, orig_h = img.size

    # Write preview (max 1600px long edge)
    prev_img = img.copy()
    prev_img.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
    prev_img.save(preview_path, "JPEG", quality=88, optimize=True)

    # Write thumb (max 420px long edge)
    thumb_img = prev_img.copy()
    thumb_img.thumbnail((420, 420), Image.Resampling.LANCZOS)
    thumb_img.save(thumb_path, "JPEG", quality=82, optimize=True)

    fingerprint = _source_fingerprint()
    if fingerprint is not None:
        try:
            sidecar_path.write_text(
                json.dumps(
                    {**fingerprint, "orig_width": orig_w, "orig_height": orig_h}
                ),
                encoding="utf-8",
            )
        except OSError:
            pass

    return prev_img, str(thumb_path), str(preview_path), orig_w, orig_h
