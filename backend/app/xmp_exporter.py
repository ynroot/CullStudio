from __future__ import annotations

import errno
import os
import shutil
import sys
import tempfile
import uuid
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Callable, Dict, List, Optional, Tuple, Union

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


def _sidecar_key(sidecar: Path, platform: str | None = None) -> str:
    """Identity of a sidecar file for shared-sidecar detection.

    Resolved, so symlinked folders pointing at the same file share
    one key. Casefolded only on case-insensitive platforms
    (macOS/Windows): IMG_1.jpg and img_1.JPG resolve to the same
    IMG_1.xmp there and must conflict, while on Linux they are
    genuinely different files and must never merge.
    """
    resolved = str(sidecar.resolve(strict=False))
    if (platform or sys.platform) in ("darwin", "win32"):
        return resolved.casefold()
    return resolved


def write_xmp_sidecar(media_path: Path, rating: int, label: str) -> Path:
    xmp_path = media_path.with_suffix(".xmp")
    _atomic_write(xmp_path, _build_xmp_content(media_path, rating, label))
    return xmp_path


def _atomic_write(path: Path, content: bytes) -> None:
    temp_path = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        with temp_path.open("xb") as temp_file:
            temp_file.write(content)
            temp_file.flush()
            os.fsync(temp_file.fileno())
        os.replace(temp_path, path)
    finally:
        temp_path.unlink(missing_ok=True)


def _build_xmp_content(media_path: Path, rating: int, label: str) -> bytes:
    xmp_path = media_path.with_suffix(".xmp")
    if not xmp_path.exists():
        return XMP_TEMPLATE.format(rating=rating, label=label).encode("utf-8")

    try:
        ET.register_namespace("x", "adobe:ns:meta/")
        ET.register_namespace("rdf", "http://www.w3.org/1999/02/22-rdf-syntax-ns#")
        ET.register_namespace("xmp", "http://ns.adobe.com/xap/1.0/")
        tree = ET.parse(str(xmp_path))
    except ET.ParseError as exc:
        raise ValueError(f"Sidecar XMP inválido: {xmp_path}") from exc

    root = tree.getroot()
    desc = root.find(".//{http://www.w3.org/1999/02/22-rdf-syntax-ns#}Description")
    if desc is None:
        raise ValueError(f"Sidecar XMP sem descrição RDF: {xmp_path}")
    desc.set("{http://ns.adobe.com/xap/1.0/}Rating", str(rating))
    if label:
        desc.set("{http://ns.adobe.com/xap/1.0/}Label", label)
    else:
        desc.attrib.pop("{http://ns.adobe.com/xap/1.0/}Label", None)
    return ET.tostring(root, encoding="utf-8", xml_declaration=False)


def _filter_target_photos(photos: List[PhotoOut], req: ExportRequest) -> List[PhotoOut]:
    if req.filter_scope == "all":
        return list(photos)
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


# Export warnings are structured ({code, path/detail/count}) so the
# frontend can render them in the UI language; plain strings from
# older backends still render as-is there. At most MAX_EXPORT_WARNINGS
# are returned, plus one warnings_truncated summary with the omitted
# count -- a huge album with many missing files must not produce an
# unbounded response or an unscrollable modal list.
ExportWarning = Dict[str, Union[str, int]]
MAX_EXPORT_WARNINGS = 20


def export_photos(
    photos: List[PhotoOut],
    req: ExportRequest,
    on_move: Optional[Callable[[Dict[int, Tuple[str, Optional[str]]]], None]] = None,
    source_folder: Optional[str] = None,
) -> Dict[str, object]:
    targets = _filter_target_photos(photos, req)
    target_ids = {p.id for p in targets}
    # Targets first: if a target and a non-target ever contend for the
    # same sidecar, the photo actually being exported wins.
    xmp_pool = (
        targets + [p for p in photos if p.id not in target_ids]
        if req.write_xmp_for_all
        else targets
    )
    # Keyed by _sidecar_key (resolved, casefolded where the FS is
    # case-insensitive); the original first-seen path is preserved
    # for writing/messages. Targets are pooled first, so a shared
    # sidecar keeps the target photo's path spelling.
    xmp_updates: Dict[str, Tuple[Path, bytes]] = {}
    # Scope per sidecar for the write phase: True when any TARGET
    # photo needs this sidecar (shared target+non-target counts as
    # target), False only for sidecars no exported photo needs.
    xmp_sidecar_is_target: Dict[str, bool] = {}
    xmp_sidecar_counts: Dict[str, int] = {}
    xmp_written = 0
    warnings: List[ExportWarning] = []
    warnings_omitted = 0

    def add_warning(warning: ExportWarning) -> None:
        nonlocal warnings_omitted
        if len(warnings) < MAX_EXPORT_WARNINGS:
            warnings.append(warning)
        else:
            warnings_omitted += 1

    for photo in xmp_pool:
        in_scope = photo.id in target_ids
        rating, label = resolve_xmp_rating_and_label(photo)
        sources = [Path(photo.file_path)]
        if req.include_paired_raw and photo.paired_raw_path:
            sources.append(Path(photo.paired_raw_path))
        for source in sources:
            # With write_xmp_for_all, one missing/corrupt file outside
            # the export scope must not block exporting healthy
            # selected photos: skip it with a warning. Problems inside
            # the scope still fail loudly.
            if not source.is_file():
                if in_scope:
                    raise ValueError(f"Ficheiro de origem não encontrado: {source}")
                add_warning({"code": "xmp_missing_non_target", "path": str(source)})
                continue
            sidecar = source.with_suffix(".xmp")
            try:
                content = _build_xmp_content(source, rating, label)
            except ValueError:
                if in_scope:
                    raise
                add_warning({"code": "xmp_invalid_non_target", "path": str(sidecar)})
                continue
            except OSError:
                # Unreadable sidecar outside the scope (permissions,
                # sidecar path is a directory, ...): warn, never block
                # exporting the selected photos.
                if in_scope:
                    raise
                add_warning({"code": "xmp_unreadable_non_target", "path": str(sidecar)})
                continue
            key = _sidecar_key(sidecar)
            if key in xmp_updates and xmp_updates[key][1] != content:
                if in_scope:
                    raise ValueError(f"Mais de uma fotografia tenta atualizar o mesmo XMP: {sidecar}")
                add_warning({"code": "xmp_conflict_non_target", "path": str(sidecar)})
                continue
            if key not in xmp_updates:
                xmp_updates[key] = (sidecar, content)
            xmp_sidecar_is_target[key] = (
                xmp_sidecar_is_target.get(key, False) or in_scope
            )
            xmp_sidecar_counts[key] = xmp_sidecar_counts.get(key, 0) + 1
            xmp_written += 1

    transfer_records: List[Tuple[Path, Path, bool]] = []
    path_updates: Dict[int, Tuple[str, Optional[str]]] = {}
    destination_dir: Optional[Path] = None

    if req.mode in ("copy_selected", "move_selected"):
        if not req.destination_folder:
            raise ValueError("Pasta de destino é obrigatória para copiar ou mover ficheiros.")
        if req.mode == "move_selected" and on_move is None:
            raise ValueError("A operação de mover exige persistir os novos caminhos do álbum.")

        destination_dir = Path(req.destination_folder).expanduser()
        if destination_dir.exists() and not destination_dir.is_dir():
            raise ValueError(f"A pasta de destino não é uma pasta: {destination_dir}")

        source_destinations: Dict[Path, Path] = {}
        media_destinations: Dict[Path, Path] = {}
        media_sources: set[Path] = set()
        sidecar_sources: set[Path] = set()
        source_root: Optional[Path] = None

        if req.preserve_folder_structure:
            if not source_folder:
                raise ValueError("A pasta de origem é obrigatória para preservar a estrutura.")
            source_root = Path(source_folder).expanduser().resolve()
            if not source_root.is_dir():
                raise ValueError(f"A pasta de origem não foi encontrada: {source_root}")

        sidecar_transfer_keys: set[str] = set()

        def add_transfer(source: Path, is_media: bool) -> Path:
            if not source.is_file() and _sidecar_key(source) not in xmp_updates:
                raise ValueError(f"Ficheiro de origem não encontrado: {source}")
            source_key = source.resolve()
            if source_root is None:
                relative_path = Path(source.name)
            else:
                try:
                    relative_path = source.resolve().relative_to(source_root)
                except ValueError as exc:
                    raise ValueError(
                        f"O ficheiro não está dentro da pasta de origem: {source}"
                    ) from exc
            destination = destination_dir / relative_path
            previous = source_destinations.get(destination)
            if previous is not None and previous != source_key:
                raise ValueError(f"Vários ficheiros têm o mesmo nome de destino: {destination}")
            source_destinations[destination] = source_key
            if previous is None:
                transfer_records.append((source, destination, is_media))
            if is_media:
                media_destinations[source] = destination
                media_sources.add(source)
            else:
                sidecar_sources.add(source)
            return destination

        for photo in targets:
            sources = [Path(photo.file_path)]
            paired_source = Path(photo.paired_raw_path) if req.include_paired_raw and photo.paired_raw_path else None
            if paired_source:
                sources.append(paired_source)

            for source in sources:
                add_transfer(source, is_media=True)
                sidecar = source.with_suffix(".xmp")
                sidecar_key = _sidecar_key(sidecar)
                # Case-variant/symlinked sources share one sidecar
                # file: transfer it once (first spelling wins), or
                # the second copy/move would collide with itself.
                if sidecar_key not in sidecar_transfer_keys and (
                    sidecar.exists() or sidecar_key in xmp_updates
                ):
                    sidecar_transfer_keys.add(sidecar_key)
                    add_transfer(sidecar, is_media=False)

            new_main_path = str(media_destinations[Path(photo.file_path)])
            new_paired_path = (
                str(media_destinations[paired_source])
                if paired_source
                else photo.paired_raw_path
            )
            path_updates[photo.id] = (new_main_path, new_paired_path)

        for _source, destination, _is_media in transfer_records:
            if destination.exists():
                raise ValueError(f"O ficheiro já existe no destino: {destination}")

        if destination_dir.exists():
            destination_dir.mkdir(parents=True, exist_ok=True)
        else:
            destination_dir.mkdir(parents=True, exist_ok=True)

    xmp_backups: Dict[str, Tuple[Path, Optional[bytes]]] = {}
    committed_destinations: List[Path] = []
    database_committed = False

    try:
        for key, (sidecar, content) in xmp_updates.items():
            try:
                original = sidecar.read_bytes() if sidecar.exists() else None
                xmp_backups[key] = (sidecar, original)
                _atomic_write(sidecar, content)
            except OSError as exc:
                if xmp_sidecar_is_target.get(key, True):
                    raise
                # Non-target-only sidecar failed at write time
                # (read-only file/folder, vanished, ...): warn and
                # skip instead of blocking the export. _atomic_write
                # replaces via temp file, so a failed write leaves
                # the original sidecar intact; drop its backup entry
                # so a later rollback never touches it either.
                xmp_backups.pop(key, None)
                xmp_written -= xmp_sidecar_counts.get(key, 1)
                add_warning(
                    {
                        "code": "xmp_write_failed_non_target",
                        "path": str(sidecar),
                        "detail": str(exc),
                    }
                )
                continue

        if destination_dir is not None:
            with tempfile.TemporaryDirectory(prefix=".cullstudio-export-", dir=destination_dir) as stage_dir:
                staged: List[Tuple[Path, Path, bool]] = []
                for index, (source, destination, is_media) in enumerate(transfer_records):
                    stage_path = Path(stage_dir) / str(index)
                    shutil.copy2(source, stage_path)
                    staged.append((stage_path, destination, is_media))

                for stage_path, destination, _is_media in staged:
                    destination.parent.mkdir(parents=True, exist_ok=True)
                    try:
                        os.link(stage_path, destination)
                    except OSError as exc:
                        unsupported_hardlink = {
                            errno.EPERM,
                            errno.EACCES,
                            errno.EXDEV,
                            errno.EOPNOTSUPP,
                            errno.ENOTSUP,
                        }
                        if exc.errno not in unsupported_hardlink:
                            raise
                        if destination.exists():
                            raise FileExistsError(
                                errno.EEXIST,
                                "O ficheiro já existe no destino.",
                                str(destination),
                            ) from exc
                        os.rename(stage_path, destination)
                    committed_destinations.append(destination)

            if req.mode == "move_selected":
                assert on_move is not None
                on_move(path_updates)
                database_committed = True
                for source in [*media_sources, *sidecar_sources]:
                    try:
                        source.unlink()
                    except OSError as exc:
                        add_warning(
                            {
                                "code": "remove_source_failed",
                                "path": str(source),
                                "detail": str(exc),
                            }
                        )

    except Exception as exc:
        if not database_committed:
            rollback_errors: List[str] = []
            for destination in reversed(committed_destinations):
                try:
                    destination.unlink(missing_ok=True)
                except OSError as rollback_exc:
                    rollback_errors.append(f"{destination}: {rollback_exc}")
            for sidecar, original in xmp_backups.values():
                try:
                    if original is None:
                        sidecar.unlink(missing_ok=True)
                    else:
                        _atomic_write(sidecar, original)
                except OSError as rollback_exc:
                    rollback_errors.append(f"{sidecar}: {rollback_exc}")
            if rollback_errors:
                raise RuntimeError(
                    f"A exportação falhou ({exc}) e o rollback foi incompleto: {'; '.join(rollback_errors)}"
                ) from exc
        raise

    if req.mode in ("copy_selected", "move_selected"):
        exported_paths = [
            str(destination)
            for _source, destination, is_media in transfer_records
            if is_media
        ]
        files_transferred = len(exported_paths)
    else:
        exported_paths = [
            p.paired_raw_path if (req.include_paired_raw and p.paired_raw_path) else p.file_path
            for p in targets
        ]
        files_transferred = 0

    return {
        "ok": True,
        "mode": req.mode,
        "selected_count": len(targets),
        "xmp_written": xmp_written,
        "files_transferred": files_transferred,
        "exported_paths": exported_paths,
        "warnings": (
            warnings + [{"code": "warnings_truncated", "count": warnings_omitted}]
            if warnings_omitted
            else warnings
        ),
    }
