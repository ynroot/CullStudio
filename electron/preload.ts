import { contextBridge, ipcRenderer, webUtils } from "electron";

export interface ResolvedPathsResult {
  folderPath: string;
  selectedFiles: string[];
  isFileSelection: boolean;
}

export interface CullElectronAPI {
  isElectron: boolean;
  getBackendUrl: () => Promise<string>;
  getBackendToken: () => Promise<string | null>;
  getAppInfo: () => Promise<{
    name: string;
    version: string;
    platform: string;
    arch: string;
    dataDir: string;
    cacheDir: string;
  }>;
  setStartAtLogin: (enabled: boolean) => Promise<boolean>;
  clearCache: () => Promise<boolean>;
  openDataFolder: () => Promise<boolean>;
  onOpenPreferences: (callback: () => void) => () => void;
  selectFolder: (title?: string) => Promise<string | null>;
  selectPhotos: (title?: string) => Promise<string[] | null>;
  resolvePaths: (paths: string[]) => Promise<ResolvedPathsResult | null>;
  getPathForFile: (file: File) => string;
  revealInFinder: (targetPath: string) => Promise<void>;
  openInExternalApp: (appName: string, paths: string[]) => Promise<{ ok: boolean; error?: string }>;
}

const api: CullElectronAPI = {
  isElectron: true,
  getBackendUrl: () => ipcRenderer.invoke("cull:get-backend-url"),
  getBackendToken: () => ipcRenderer.invoke("cull:get-backend-token"),
  getAppInfo: () => ipcRenderer.invoke("cull:get-app-info"),
  setStartAtLogin: (enabled) => ipcRenderer.invoke("cull:set-start-at-login", enabled),
  clearCache: () => ipcRenderer.invoke("cull:clear-cache"),
  openDataFolder: () => ipcRenderer.invoke("cull:open-data-folder"),
  onOpenPreferences: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("cull:open-preferences", listener);
    return () => ipcRenderer.removeListener("cull:open-preferences", listener);
  },
  selectFolder: (title?: string) => ipcRenderer.invoke("cull:select-folder", title),
  selectPhotos: (title?: string) => ipcRenderer.invoke("cull:select-photos", title),
  resolvePaths: (paths: string[]) => ipcRenderer.invoke("cull:resolve-paths", paths),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file) || "";
    } catch {
      return "";
    }
  },
  revealInFinder: (targetPath: string) => ipcRenderer.invoke("cull:reveal-in-finder", targetPath),
  openInExternalApp: (appName: string, paths: string[]) =>
    ipcRenderer.invoke("cull:open-in-external-app", appName, paths),
};

contextBridge.exposeInMainWorld("cullAPI", api);
