"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const api = {
    isElectron: true,
    getBackendUrl: () => electron_1.ipcRenderer.invoke("cull:get-backend-url"),
    getBackendToken: () => electron_1.ipcRenderer.invoke("cull:get-backend-token"),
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
