import {
  AIHealth,
  AIStatus,
  AlbumSummary,
  ColorLabel,
  CullingSettings,
  FolderBrowseResult,
  FolderInspection,
  Photo,
  SceneCategory,
  UserFlag,
} from "../types/cull";

const DEFAULT_API_BASE = "http://127.0.0.1:8765";

let cachedBaseUrl: string | null = null;
let cachedToken: string | null | undefined = undefined;

export async function getApiToken(): Promise<string | null> {
  if (cachedToken !== undefined) return cachedToken;
  try {
    cachedToken = (await window.cullAPI?.getBackendToken?.()) ?? null;
  } catch {
    cachedToken = null;
  }
  return cachedToken;
}

export async function getApiBase(): Promise<string> {
  if (cachedBaseUrl) return cachedBaseUrl;
  if (window.cullAPI?.getBackendUrl) {
    cachedBaseUrl = await window.cullAPI.getBackendUrl();
    return cachedBaseUrl;
  }
  // When running via Vite dev server in browser, proxy handles /api cleanly
  if (window.location.port === "5173") {
    cachedBaseUrl = "";
    return "";
  }
  cachedBaseUrl = DEFAULT_API_BASE;
  return cachedBaseUrl;
}

export function resolveMediaUrl(path: string | null | undefined, apiBase: string): string {
  if (!path) return "";
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  const url = `${apiBase}${path}`;
  // <img> tags cannot send headers, so cached thumbnails carry the
  // per-launch token as a query parameter (accepted by the backend
  // only for GET /api/cache/*).
  if (cachedToken && path.startsWith("/api/cache/")) {
    return `${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(cachedToken)}`;
  }
  return url;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const base = await getApiBase();
  const token = await getApiToken();
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { "X-CullStudio-Token": token } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let msg = `Erro ${res.status}`;
    try {
      const data = await res.json();
      msg = data.detail || msg;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export async function downloadCullLog(runId: string, format: "report" | "txt" | "json" | "csv"): Promise<void> {
  const base = await getApiBase();
  const token = await getApiToken();
  const res = await fetch(`${base}/api/cull-logs/${encodeURIComponent(runId)}/export?format=${format}`, {
    headers: token ? { "X-CullStudio-Token": token } : {},
  });
  if (!res.ok) throw new Error(`Erro ${res.status}`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = format === "report" ? `cull-report-${runId}.txt` : `cull-log-${runId}.${format}`;
  a.click();
  URL.revokeObjectURL(url);
}

export const api = {
  health: () => req<AIHealth>("/api/health"),
  listCullLogs: () => req<any[]>("/api/cull-logs"),
  getCullLog: (runId: string) => req<any>(`/api/cull-logs/${encodeURIComponent(runId)}`),
  warmupModels: () => req<{ ok: boolean; ai: AIHealth["ai"] }>("/api/models/warmup", { method: "POST" }),
  listAlbums: () => req<AlbumSummary[]>("/api/albums"),
  getAlbum: (albumId: number) => req<AlbumSummary>(`/api/albums/${albumId}`),
  createAlbum: (payload: {
    name?: string;
    folder_path: string;
    include_subfolders: boolean;
    selected_files?: string[];
    settings: CullingSettings;
  }) =>
    req<AlbumSummary>("/api/albums", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  inspectFolder: (payload: {
    folder_path: string;
    include_subfolders: boolean;
    selected_files?: string[];
  }) =>
    req<FolderInspection>("/api/folders/inspect", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  browseFolders: (folderPath = "") =>
    req<FolderBrowseResult>(`/api/folders/browse?path=${encodeURIComponent(folderPath)}`),
  deleteAlbum: (albumId: number) =>
    req<{ ok: boolean }>(`/api/albums/${albumId}`, { method: "DELETE" }),
  cancelAlbum: (albumId: number) =>
    req<{ ok: boolean }>(`/api/albums/${albumId}/cancel`, { method: "POST" }),
  reanalyzeAlbum: (albumId: number) =>
    req<AlbumSummary>(`/api/albums/${albumId}/reanalyze`, { method: "POST" }),
  getPhotos: (albumId: number) => req<Photo[]>(`/api/albums/${albumId}/photos`),
  correctPhotoAnalysis: (
    albumId: number,
    photoId: number,
    payload: {
      category_correction?: SceneCategory | null;
      person_correction?: boolean | null;
    }
  ) =>
    req<Photo>(`/api/albums/${albumId}/photos/${photoId}/corrections`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  recullAlbum: (albumId: number, settings: CullingSettings) =>
    req<AlbumSummary>(`/api/albums/${albumId}/recull`, {
      method: "POST",
      body: JSON.stringify(settings),
    }),
  batchUpdatePhotos: (
    albumId: number,
    payload: {
      photo_ids: number[];
      rating?: number;
      color_label?: ColorLabel;
      user_flag?: UserFlag;
      ai_status?: AIStatus;
    }
  ) =>
    req<{ ok: boolean; updated: number }>(`/api/albums/${albumId}/photos/batch`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  removeAlbumPhotos: (albumId: number, photoIds: number[], sendToTrash: boolean = false) =>
    req<{ ok: boolean; removed_count: number; trashed_files: number; warnings: string[] }>(
      `/api/albums/${albumId}/photos`,
      {
        method: "DELETE",
        body: JSON.stringify({ photo_ids: photoIds, send_to_trash: sendToTrash }),
      }
    ),
  exportAlbum: (
    albumId: number,
    payload: {
      mode: "xmp_sidecar" | "copy_selected" | "move_selected";
      destination_folder?: string;
      preserve_folder_structure: boolean;
      include_paired_raw: boolean;
      filter_scope: "selected_or_picked" | "rating_gte_1" | "custom_ids" | "all";
      photo_ids?: number[];
      write_xmp_for_all: boolean;
    }
  ) =>
    req<{
      ok: boolean;
      mode: string;
      selected_count: number;
      xmp_written: number;
      files_transferred: number;
      exported_paths: string[];
      warnings: string[];
    }>(`/api/albums/${albumId}/export`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
