"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const api = {
    isElectron: true,
    getBackendUrl: () => electron_1.ipcRenderer.invoke("cull:get-backend-url"),
    getBackendToken: () => electron_1.ipcRenderer.invoke("cull:get-backend-token"),
    getAppInfo: () => electron_1.ipcRenderer.invoke("cull:get-app-info"),
    setStartAtLogin: (enabled) => electron_1.ipcRenderer.invoke("cull:set-start-at-login", enabled),
    clearCache: () => electron_1.ipcRenderer.invoke("cull:clear-cache"),
    openDataFolder: () => electron_1.ipcRenderer.invoke("cull:open-data-folder"),
    onOpenPreferences: (callback) => {
        const listener = () => callback();
        electron_1.ipcRenderer.on("cull:open-preferences", listener);
        return () => electron_1.ipcRenderer.removeListener("cull:open-preferences", listener);
    },
    selectFolder: (title) => electron_1.ipcRenderer.invoke("cull:select-folder", title),
    selectPhotos: (title) => electron_1.ipcRenderer.invoke("cull:select-photos", title),
    resolvePaths: (paths) => electron_1.ipcRenderer.invoke("cull:resolve-paths", paths),
    getPathForFile: (file) => {
        try {
            return electron_1.webUtils.getPathForFile(file) || "";
        }
        catch {
            return "";
        }
    },
    revealInFinder: (targetPath) => electron_1.ipcRenderer.invoke("cull:reveal-in-finder", targetPath),
    openInExternalApp: (appName, paths) => electron_1.ipcRenderer.invoke("cull:open-in-external-app", appName, paths),
};
electron_1.contextBridge.exposeInMainWorld("cullAPI", api);
