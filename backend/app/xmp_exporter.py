from __future__ import annotations

import shutil
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from .models_schema import ExportRequest, PhotoOut

XMP_TEMPLATE = """<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="CullStudio 1.0">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
      xmlns:xmp="http://ns.adobe.com/xap/1.0/"
      xmp:Rating="{rating}"
      xmp:Label="{label}">
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>
"""

COLOR_MAP = {
    "red": "Red",
    "yellow": "Yellow",
    "green": "Green",
    "blue": "Blue",
    "purple": "Purple",
}


def resolve_xmp_rating_and_label(photo: PhotoOut) -> Tuple[int, str]:
    # Explicit user rating/label takes precedence
    if photo.rating > 0:
        rating = photo.rating
    elif photo.user_flag == "pick" or photo.ai_status == "selected":
        rating = 5
    elif photo.ai_status == "duplicate":
        rating = 2
    else:
        rating = 0

    if photo.color_label != "none":
        label = COLOR_MAP.get(photo.color_label, "")
    elif photo.user_flag == "pick" or photo.ai_status == "selected":
        label = "Green"
    elif photo.ai_status == "duplicate":
        label = "Yellow"
    elif photo.ai_status in ("blurry", "closed_eyes", "bad_exposure", "accidental") or photo.user_flag == "reject":
        label = "Red"
    else:
        label = ""

    return rating, label


def write_xmp_sidecar(media_path: Path, rating: int, label: str) -> Path:
    xmp_path = media_path.with_suffix(".xmp")
    if xmp_path.exists():
        try:
            ET.register_namespace("x", "adobe:ns:meta/")
            ET.register_namespace("rdf", "http://www.w3.org/1999/02/22-rdf-syntax-ns#")
            ET.register_namespace("xmp", "http://ns.adobe.com/xap/1.0/")
            tree = ET.parse(str(xmp_path))
            root = tree.getroot()
            desc = root.find(".//{http://www.w3.org/1999/02/22-rdf-syntax-ns#}Description")
            if desc is not None:
                desc.set("{http://ns.adobe.com/xap/1.0/}Rating", str(rating))
                if label:
                    desc.set("{http://ns.adobe.com/xap/1.0/}Label", label)
                tree.write(str(xmp_path), encoding="utf-8", xml_declaration=False)
                return xmp_path
        except Exception:
            pass

    content = XMP_TEMPLATE.format(rating=rating, label=label)
    xmp_path.write_text(content, encoding="utf-8")
    return xmp_path


def _filter_target_photos(photos: List[PhotoOut], req: ExportRequest) -> List[PhotoOut]:
    if req.filter_scope == "custom_ids" and req.photo_ids is not None:
        id_set = set(req.photo_ids)
        return [p for p in photos if p.id in id_set]
    if req.filter_scope == "rating_gte_1":
        return [p for p in photos if p.rating >= 1]
    # selected_or_picked
    return [
        p
        for p in photos
        if (p.user_flag == "pick") or (p.ai_status == "selected" and p.user_flag != "reject")
    ]


def export_photos(photos: List[PhotoOut], req: ExportRequest) -> Dict[str, object]:
    targets = _filter_target_photos(photos, req)
    xmp_written = 0
    files_transferred = 0
    exported_paths: List[str] = []

    if req.write_xmp_for_all:
        xmp_pool = photos
    else:
        xmp_pool = targets

    for p in xmp_pool:
        rating, label = resolve_xmp_rating_and_label(p)
        src = Path(p.file_path)
        if src.exists():
            write_xmp_sidecar(src, rating, label)
            xmp_written += 1
        if req.include_paired_raw and p.paired_raw_path:
            raw_p = Path(p.paired_raw_path)
            if raw_p.exists():
                write_xmp_sidecar(raw_p, rating, label)
                xmp_written += 1

    if req.mode in ("copy_selected", "move_selected"):
        if not req.destination_folder:
            raise ValueError("Pasta de destino é obrigatória para copiar ou mover ficheiros.")
        dest_dir = Path(req.destination_folder)
        dest_dir.mkdir(parents=True, exist_ok=True)
        transfer = shutil.copy2 if req.mode == "copy_selected" else shutil.move

        for p in targets:
            candidates = [Path(p.file_path)]
            if req.include_paired_raw and p.paired_raw_path:
                candidates.append(Path(p.paired_raw_path))
            for src in candidates:
                if not src.exists():
                    continue
                dest = dest_dir / src.name
                transfer(str(src), str(dest))
                exported_paths.append(str(dest))
                files_transferred += 1
                xmp_src = src.with_suffix(".xmp")
                if xmp_src.exists():
                    transfer(str(xmp_src), str(dest_dir / xmp_src.name))
    else:
        exported_paths = [
            p.paired_raw_path if (req.include_paired_raw and p.paired_raw_path) else p.file_path
            for p in targets
        ]

    return {
        "ok": True,
        "mode": req.mode,
        "selected_count": len(targets),
        "xmp_written": xmp_written,
        "files_transferred": files_transferred,
        "exported_paths": exported_paths,
    }
