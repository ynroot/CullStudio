from __future__ import annotations

import asyncio
import os
import secrets
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, PlainTextResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.staticfiles import StaticFiles

from . import config, cull_log, database, pipeline
from .ai.model_manager import (
    ensure_face_landmarker_model,
    get_ai_runtime_status,
    get_clip_bundle,
)
from .models_schema import (
    AlbumSummary,
    BatchUpdatePhotosRequest,
    BrowseFolderEntry,
    BrowseFoldersResponse,
    CreateAlbumRequest,
    CullingSettings,
    ExportRequest,
    InspectFolderRequest,
    InspectFolderResponse,
    PhotoCorrectionRequest,
    PhotoOut,
    RemoveAlbumPhotosRequest,
)
from .raw_loader import (
    inspect_folder_contents,
    normalize_folder_input,
    scan_folder,
    scan_selected_files,
)
from .xmp_exporter import export_photos


class ConnectionManager:
    def __init__(self) -> None:
        self._rooms: Dict[int, Set[WebSocket]] = {}

    async def connect(self, album_id: int, ws: WebSocket) -> None:
        await ws.accept()
        self._rooms.setdefault(album_id, set()).add(ws)

    def disconnect(self, album_id: int, ws: WebSocket) -> None:
        room = self._rooms.get(album_id)
        if room and ws in room:
            room.remove(ws)

    async def broadcast(self, album_id: int, payload: Dict[str, Any]) -> None:
        room = list(self._rooms.get(album_id, ()))
        for ws in room:
            try:
                await ws.send_json(payload)
            except Exception:
                self.disconnect(album_id, ws)


ws_manager = ConnectionManager()
_main_loop: asyncio.AbstractEventLoop | None = None


def _threadsafe_broadcast(album_id: int, payload: Dict[str, Any]) -> None:
    if _main_loop and _main_loop.is_running():
        asyncio.run_coroutine_threadsafe(ws_manager.broadcast(album_id, payload), _main_loop)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global _main_loop
    database.init_db()
    _main_loop = asyncio.get_running_loop()
    pipeline.set_ws_broadcaster(_threadsafe_broadcast)
    yield


# No interactive docs/OpenAPI in the shipped backend: the API surface
# is for our own renderer only.
app = FastAPI(
    title="CullStudio AI Backend",
    version="1.0.0",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

# Belt-and-braces against DNS rebinding: only loopback Host headers.
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"]
)

# Only our own renderer may call this API: the packaged app (file://,
# which sends Origin "null") and the Vite dev server. A wildcard here
# would let any website the user visits talk to the local backend.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "null",
        "http://127.0.0.1:5173",
        "http://localhost:5173",
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-CullStudio-Token"],
)


def _expected_api_token() -> str:
    """Per-launch token set by Electron when it spawns this backend."""
    return os.environ.get("CULLSTUDIO_API_TOKEN", "")


def _token_matches(provided: str | None) -> bool:
    expected = _expected_api_token()
    if not expected:
        # Fail closed: without a configured token the API stays locked,
        # unless a developer explicitly opts into the open dev mode.
        return os.environ.get("CULLSTUDIO_DEV_NO_AUTH") == "1"
    return bool(provided) and secrets.compare_digest(provided, expected)


@app.middleware("http")
async def require_api_token(request: Request, call_next):
    if request.method == "OPTIONS" or not request.url.path.startswith("/api/"):
        return await call_next(request)
    if _token_matches(request.headers.get("x-cullstudio-token")):
        return await call_next(request)
    # <img> tags cannot send headers: cached thumbnails may carry the
    # token as a query parameter, for GET /api/cache/* only.
    if request.method == "GET" and request.url.path.startswith("/api/cache/"):
        if _token_matches(request.query_params.get("token")):
            return await call_next(request)
    return JSONResponse(status_code=401, content={"detail": "Unauthorized"})

config.CACHE_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/api/cache", StaticFiles(directory=str(config.CACHE_DIR)), name="cache")


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {
        "ok": True,
        "ai": get_ai_runtime_status(),
    }


@app.get("/api/cull-logs")
def list_cull_logs() -> List[Dict[str, Any]]:
    return cull_log.list_cull_runs()


@app.get("/api/cull-logs/{run_id}")
def get_cull_log(run_id: str) -> Dict[str, Any]:
    run = cull_log.get_cull_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="Cull log not found")
    return run


@app.get("/api/cull-logs/{run_id}/export")
def export_cull_log(run_id: str, format: str = "txt") -> PlainTextResponse:
    run = cull_log.get_cull_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="Cull log not found")
    if format == "json":
        import json as _json
        body, media, ext = _json.dumps(run, indent=2, ensure_ascii=False), "application/json", "json"
    elif format == "report":
        body, media, ext = cull_log.render_report(run), "text/plain", "txt"
    elif format == "csv":
        body, media, ext = cull_log.render_csv(run), "text/csv", "csv"
    else:
        body, media, ext = cull_log.render_txt(run), "text/plain", "txt"
    return PlainTextResponse(
        body,
        media_type=media,
        headers={"Content-Disposition": f'attachment; filename="cull-log-{run_id}.{ext}"'},
    )


@app.get("/api/presets")
def get_presets() -> Dict[str, Any]:
    return {
        "aggressiveness": config.AGGRESSIVENESS_PRESETS,
        "category_weights": config.SCENE_CATEGORY_WEIGHTS,
    }


@app.post("/api/models/warmup")
def warmup_models() -> Dict[str, Any]:
    ensure_face_landmarker_model()
    get_clip_bundle()
    return {"ok": True, "ai": get_ai_runtime_status()}


@app.post("/api/folders/inspect", response_model=InspectFolderResponse)
def inspect_folder(req: InspectFolderRequest) -> InspectFolderResponse:
    data = inspect_folder_contents(
        raw_path=req.folder_path,
        include_subfolders=req.include_subfolders,
        selected_files=req.selected_files,
    )
    return InspectFolderResponse(**data)


@app.get("/api/folders/browse", response_model=BrowseFoldersResponse)
def browse_folders(path: str = "") -> BrowseFoldersResponse:
    home = Path.home()
    quick_candidates = [
        ("Fotografias (Pictures)", home / "Pictures"),
        ("Ambiente de Trabalho (Desktop)", home / "Desktop"),
        ("Transferências (Downloads)", home / "Downloads"),
        ("Pasta Pessoal (Home)", home),
    ]
    quick_roots: List[BrowseFolderEntry] = []
    for label, qp in quick_candidates:
        if qp.exists() and qp.is_dir():
            quick_roots.append(BrowseFolderEntry(name=label, path=str(qp), photo_count=0))

    target = normalize_folder_input(path) if path.strip() else (home / "Pictures")
    if not target.exists() or not target.is_dir():
        target = home if home.exists() and home.is_dir() else Path("/")

    directories: List[BrowseFolderEntry] = []
    try:
        entries = sorted(target.iterdir(), key=lambda p: p.name.lower())
        for p in entries:
            if p.name.startswith("."):
                continue
            if not p.is_dir():
                continue
            photo_cnt = 0
            try:
                for child in p.iterdir():
                    if child.is_file() and child.suffix.lower() in config.SUPPORTED_EXTENSIONS:
                        photo_cnt += 1
            except PermissionError:
                pass
            directories.append(BrowseFolderEntry(name=p.name, path=str(p), photo_count=photo_cnt))
    except PermissionError:
        pass

    parent = str(target.parent) if target.parent != target else None
    return BrowseFoldersResponse(
        current_path=str(target),
        parent_path=parent,
        quick_roots=quick_roots,
        directories=directories,
    )


@app.get("/api/albums", response_model=List[AlbumSummary])
def list_albums() -> List[AlbumSummary]:
    return database.list_albums()


@app.post("/api/albums", response_model=AlbumSummary)
def create_album(req: CreateAlbumRequest) -> AlbumSummary:
    selected_files = [str(normalize_folder_input(f)) for f in (req.selected_files or []) if f.strip()]
    folder = normalize_folder_input(req.folder_path)

    # If the user passed a single photo path instead of a folder, resolve its parent + select that photo
    if not selected_files and folder.exists() and folder.is_file():
        if folder.suffix.lower() not in config.SUPPORTED_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"O ficheiro selecionado não é uma fotografia compatível: {folder.name}",
            )
        selected_files = [str(folder)]
        folder = folder.parent

    if selected_files:
        scanned_preview = scan_selected_files(
            selected_files, group_raw_jpeg_pairs=req.settings.group_raw_jpeg_pairs
        )
        if not scanned_preview:
            raise HTTPException(
                status_code=400,
                detail="Nenhuma fotografia compatível encontrada nos ficheiros selecionados.",
            )
        if not folder.exists() or not folder.is_dir():
            folder = Path(scanned_preview[0]["file_path"]).parent
    else:
        if not folder.exists() or not folder.is_dir():
            raise HTTPException(
                status_code=400,
                detail=f"Pasta não encontrada: {req.folder_path}. Usa o botão 'Escolher Pasta' ou verifica a barra '/' inicial.",
            )
        scanned_preview = scan_folder(
            folder,
            include_subfolders=req.include_subfolders,
            group_raw_jpeg_pairs=req.settings.group_raw_jpeg_pairs,
        )
        if not scanned_preview:
            hint = (
                " (experimenta ativar 'Incluir subpastas')"
                if not req.include_subfolders
                else ""
            )
            raise HTTPException(
                status_code=400,
                detail=f"Nenhuma fotografia compatível (RAW/JPEG/HEIC/PNG) encontrada em {folder}{hint}.",
            )

    name = (req.name or "").strip() or folder.name or "Álbum"
    album_id = database.create_album(name=name, folder_path=str(folder), settings=req.settings)
    pipeline.start_album_pipeline_background(
        album_id=album_id,
        folder_path=str(folder),
        include_subfolders=req.include_subfolders,
        settings=req.settings,
        selected_files=selected_files or None,
        scanned_items=scanned_preview,
    )
    album = database.get_album(album_id)
    assert album is not None
    return album


@app.get("/api/albums/{album_id}", response_model=AlbumSummary)
def get_album(album_id: int) -> AlbumSummary:
    album = database.get_album(album_id)
    if not album:
        raise HTTPException(status_code=404, detail="Álbum não encontrado")
    return album


@app.delete("/api/albums/{album_id}")
def delete_album(album_id: int) -> Dict[str, bool]:
    album = database.get_album(album_id)
    if not album:
        raise HTTPException(status_code=404, detail="Álbum não encontrado")
    if not pipeline.cancel_album_pipeline(album_id, wait=True, timeout=60):
        raise HTTPException(
            status_code=409,
            detail="O processamento ainda está a terminar. Tenta apagar o álbum novamente.",
        )
    database.delete_album(album_id)
    return {"ok": True}


@app.post("/api/albums/{album_id}/cancel")
def cancel_album(album_id: int) -> Dict[str, bool]:
    if not database.get_album(album_id):
        raise HTTPException(status_code=404, detail="Álbum não encontrado")
    stopped = pipeline.cancel_album_pipeline(album_id, wait=True, timeout=60)
    if not stopped:
        raise HTTPException(
            status_code=409,
            detail="O processamento ainda está a terminar. Tenta cancelar novamente.",
        )
    return {"ok": True}


@app.post("/api/albums/{album_id}/reanalyze", response_model=AlbumSummary)
def reanalyze_album(album_id: int) -> AlbumSummary:
    album = database.get_album(album_id)
    if not album:
        raise HTTPException(status_code=404, detail="Álbum não encontrado")
    if pipeline.is_album_pipeline_active(album_id):
        raise HTTPException(status_code=409, detail="A análise deste álbum ainda está em curso.")
    try:
        pipeline.start_album_reanalysis_background(album_id, album.settings)
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    updated = database.get_album(album_id)
    assert updated is not None
    return updated


@app.get("/api/albums/{album_id}/photos", response_model=List[PhotoOut])
def get_album_photos(album_id: int) -> List[PhotoOut]:
    album = database.get_album(album_id)
    if not album:
        raise HTTPException(status_code=404, detail="Álbum não encontrado")
    return database.get_album_photos(album_id)


@app.delete("/api/albums/{album_id}/photos")
def remove_album_photos(
    album_id: int,
    req: RemoveAlbumPhotosRequest,
) -> Dict[str, Any]:
    if not database.get_album(album_id):
        raise HTTPException(status_code=404, detail="Álbum não encontrado")
    if pipeline.is_album_pipeline_active(album_id):
        raise HTTPException(
            status_code=409,
            detail="Não é possível remover fotografias enquanto o álbum está a ser analisado.",
        )
    try:
        removed_count, trashed_files, warnings = database.remove_album_photos(
            album_id,
            req.photo_ids,
            send_to_trash=req.send_to_trash,
        )
    except database.SharedPhotoFileError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "ok": True,
        "removed_count": removed_count,
        "trashed_files": trashed_files,
        "warnings": warnings,
    }


@app.patch(
    "/api/albums/{album_id}/photos/{photo_id}/corrections",
    response_model=PhotoOut,
)
def correct_photo_analysis(
    album_id: int,
    photo_id: int,
    req: PhotoCorrectionRequest,
) -> PhotoOut:
    album = database.get_album(album_id)
    if not album:
        raise HTTPException(status_code=404, detail="Álbum não encontrado")
    if pipeline.is_album_pipeline_active(album_id):
        raise HTTPException(status_code=409, detail="A análise deste álbum ainda está em curso.")
    if not req.model_fields_set:
        raise HTTPException(status_code=400, detail="Indica pelo menos uma correção.")
    try:
        updated = database.update_photo_corrections(
            album_id,
            photo_id,
            category_correction=req.category_correction,
            update_category="category_correction" in req.model_fields_set,
            person_correction=req.person_correction,
            update_person="person_correction" in req.model_fields_set,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not updated:
        raise HTTPException(status_code=404, detail="Fotografia não encontrada neste álbum")
    pipeline.recompute_album_cull(album_id, album.settings)
    corrected_photos = database.get_album_photos(album_id, photo_id=photo_id)
    if not corrected_photos:
        raise HTTPException(status_code=404, detail="Fotografia não encontrada neste álbum")
    return corrected_photos[0]


@app.post("/api/albums/{album_id}/recull", response_model=AlbumSummary)
def recull_album(album_id: int, settings: CullingSettings) -> AlbumSummary:
    album = database.get_album(album_id)
    if not album:
        raise HTTPException(status_code=404, detail="Álbum não encontrado")
    if pipeline.is_album_pipeline_active(album_id):
        raise HTTPException(status_code=409, detail="A análise deste álbum ainda está em curso.")
    pipeline.recompute_album_cull(album_id, settings)
    updated = database.get_album(album_id)
    assert updated is not None
    return updated


@app.patch("/api/albums/{album_id}/photos/batch")
def batch_update_album_photos(album_id: int, req: BatchUpdatePhotosRequest) -> Dict[str, Any]:
    album = database.get_album(album_id)
    if not album:
        raise HTTPException(status_code=404, detail="Álbum não encontrado")
    try:
        updated = database.batch_update_photos(
            album_id=album_id,
            photo_ids=req.photo_ids,
            rating=req.rating,
            color_label=req.color_label,
            user_flag=req.user_flag,
            ai_status=req.ai_status,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "updated": updated}


@app.post("/api/albums/{album_id}/export")
def export_album(album_id: int, req: ExportRequest) -> Dict[str, Any]:
    album = database.get_album(album_id)
    if not album:
        raise HTTPException(status_code=404, detail="Álbum não encontrado")
    if pipeline.is_album_pipeline_active(album_id):
        raise HTTPException(
            status_code=409,
            detail="A análise deste álbum ainda está em curso. Aguarda que termine antes de exportar.",
        )
    photos = database.get_album_photos(album_id)

    def persist_moved_photo_paths(path_updates: Dict[int, tuple[str, Optional[str]]]) -> None:
        database.update_photo_file_paths(album_id, path_updates)

    try:
        return export_photos(
            photos,
            req,
            on_move=persist_moved_photo_paths if req.mode == "move_selected" else None,
            source_folder=album.folder_path,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileExistsError as exc:
        raise HTTPException(
            status_code=409,
            detail=f"O ficheiro já existe no destino: {exc.filename or exc}",
        ) from exc
    except OSError as exc:
        # Unwritable destination, disk full, case-insensitive name
        # collision, etc.: report the real reason instead of a bare
        # 500 the UI can only show as "Erro 500".
        reason = exc.strerror or str(exc)
        where = f" ({exc.filename})" if exc.filename else ""
        raise HTTPException(
            status_code=400,
            detail=f"Não foi possível exportar: {reason}{where}",
        ) from exc


@app.websocket("/ws/albums/{album_id}")
async def album_websocket(websocket: WebSocket, album_id: int) -> None:
    provided = websocket.headers.get("x-cullstudio-token") or websocket.query_params.get("token")
    if not _token_matches(provided):
        await websocket.close(code=4401)
        return
    await ws_manager.connect(album_id, websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(album_id, websocket)
