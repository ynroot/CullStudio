"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const child_process_1 = require("child_process");
const crypto_1 = require("crypto");
const fs = __importStar(require("fs"));
const http = __importStar(require("http"));
const path = __importStar(require("path"));
const BACKEND_HOST = "127.0.0.1";
const BACKEND_PORT = 8765;
const BACKEND_URL = `http://${BACKEND_HOST}:${BACKEND_PORT}`;
let mainWindow = null;
let backendProcess = null;
// Per-launch secret shared only with the backend process we spawn and with
// our own renderer (via IPC). Null when reusing a dev backend we did not
// spawn, which runs without a token by design (developer workflow only).
let backendToken = null;
let isQuitting = false;
let backendStarting = false;
const DEV_URL = "http://127.0.0.1:5173";
function isTrustedUrl(rawUrl) {
    try {
        const url = new URL(rawUrl);
        if (url.protocol === "file:")
            return true;
        // The Vite dev server is only trusted in unpackaged builds.
        return !electron_1.app.isPackaged && url.origin === DEV_URL;
    }
    catch {
        return false;
    }
}
function assertTrustedSender(event) {
    const senderUrl = event.senderFrame?.url ?? "";
    if (!mainWindow || event.sender !== mainWindow.webContents || !isTrustedUrl(senderUrl)) {
        throw new Error("Blocked IPC call from an untrusted sender.");
    }
}
function updateAppIcon() {
    const fileName = electron_1.nativeTheme.shouldUseDarkColors ? "darkMode.png" : "clairMode.png";
    const iconRoot = electron_1.app.isPackaged
        ? path.join(process.resourcesPath, "icon")
        : path.resolve(__dirname, "..", "icon");
    const iconPath = path.join(iconRoot, fileName);
    if (mainWindow && process.platform !== "darwin") {
        mainWindow.setIcon(iconPath);
    }
    if (process.platform === "darwin") {
        electron_1.app.dock?.setIcon(iconPath);
    }
}
function checkUrlReady(url) {
    return new Promise((resolve) => {
        const req = http.get(url, backendToken ? { headers: { "X-CullStudio-Token": backendToken } } : {}, (res) => {
            res.resume();
            resolve((res.statusCode ?? 500) < 500);
        });
        req.on("error", () => resolve(false));
        req.setTimeout(800, () => {
            req.destroy();
            resolve(false);
        });
    });
}
async function ensureBackendRunning() {
    const alreadyUp = await checkUrlReady(`${BACKEND_URL}/api/health`);
    if (alreadyUp) {
        if (electron_1.app.isPackaged) {
            // Something we did not start is answering on the backend port.
            // Refuse to trust it: it could be any local process.
            throw new Error(`Port ${BACKEND_PORT} is already in use by another process. ` +
                "Close it and reopen CullStudio.");
        }
        return; // Dev workflow: reuse the manually started backend.
    }
    const projectRoot = path.resolve(__dirname, "..");
    let command;
    let args;
    let cwd;
    if (electron_1.app.isPackaged) {
        cwd = path.join(process.resourcesPath, "backend");
        command = path.join(cwd, process.platform === "win32" ? "cullstudio-backend.exe" : "cullstudio-backend");
        args = [];
        if (!fs.existsSync(command)) {
            throw new Error(`Packaged backend was not found: ${command}`);
        }
    }
    else {
        const backendDir = path.join(projectRoot, "backend");
        const venvPython = path.join(backendDir, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
        command = fs.existsSync(venvPython)
            ? venvPython
            : process.platform === "win32"
                ? "python"
                : "python3";
        args = [
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            BACKEND_HOST,
            "--port",
            String(BACKEND_PORT),
        ];
        cwd = backendDir;
    }
    backendToken = (0, crypto_1.randomBytes)(32).toString("hex");
    backendStarting = true;
    const launch = { error: null };
    backendProcess = (0, child_process_1.spawn)(command, args, {
        cwd,
        stdio: "pipe",
        windowsHide: true,
        env: {
            ...process.env,
            PYTHONUNBUFFERED: "1",
            CULLSTUDIO_API_TOKEN: backendToken,
        },
    });
    backendProcess.stdout?.on("data", (d) => process.stdout.write(`[backend] ${d}`));
    backendProcess.stderr?.on("data", (d) => process.stderr.write(`[backend] ${d}`));
    backendProcess.once("error", (error) => {
        launch.error = error;
    });
    backendProcess.once("exit", (code) => {
        const wasRunning = backendProcess !== null;
        backendProcess = null;
        backendToken = null;
        if (wasRunning && !isQuitting && mainWindow && !backendStarting) {
            electron_1.dialog.showErrorBox("CullStudio backend stopped", `The local backend exited unexpectedly (code ${code ?? "unknown"}). ` +
                "Please restart CullStudio.");
        }
    });
    for (let i = 0; i < 60; i++) {
        if (await checkUrlReady(`${BACKEND_URL}/api/health`)) {
            backendStarting = false;
            return;
        }
        if (launch.error) {
            backendStarting = false;
            throw new Error(`Could not start the backend: ${launch.error.message}`);
        }
        await new Promise((r) => setTimeout(r, 300));
    }
    backendStarting = false;
    throw new Error("The CullStudio backend did not become ready.");
}
async function createWindow() {
    await ensureBackendRunning();
    mainWindow = new electron_1.BrowserWindow({
        width: 1520,
        height: 940,
        minWidth: 1120,
        minHeight: 720,
        backgroundColor: "#0e1015",
        ...(process.platform === "darwin"
            ? {
                titleBarStyle: "hiddenInset",
                trafficLightPosition: { x: 16, y: 14 },
            }
            : {}),
        title: "CullStudio",
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            webSecurity: true,
            sandbox: true,
        },
    });
    updateAppIcon();
    // The renderer must never navigate away or open new windows: it only
    // ever shows our own UI (packaged files, or the Vite dev server in dev).
    mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    mainWindow.webContents.on("will-navigate", (event, url) => {
        if (!isTrustedUrl(url))
            event.preventDefault();
    });
    if (!electron_1.app.isPackaged && (await checkUrlReady(DEV_URL))) {
        await mainWindow.loadURL(DEV_URL);
    }
    else {
        const prodHtml = path.resolve(__dirname, "..", "frontend", "dist", "index.html");
        await mainWindow.loadFile(prodHtml);
    }
    mainWindow.on("closed", () => {
        mainWindow = null;
    });
}
function openPreferences() {
    mainWindow?.webContents.send("cull:open-preferences");
}
function createApplicationMenu() {
    const template = [
        {
            label: electron_1.app.name,
            submenu: [
                { role: "about", label: "About CullStudio" },
                {
                    label: "Preferences...",
                    accelerator: "CmdOrCtrl+,",
                    click: openPreferences,
                },
                { type: "separator" },
                { role: "services" },
                { type: "separator" },
                { role: "hide" },
                { role: "hideOthers" },
                { role: "unhide" },
                { type: "separator" },
                { role: "quit" },
            ],
        },
        {
            label: "File",
            submenu: [{ role: "close" }],
        },
        {
            label: "Edit",
            submenu: [
                { role: "undo" },
                { role: "redo" },
                { type: "separator" },
                { role: "cut" },
                { role: "copy" },
                { role: "paste" },
                { role: "selectAll" },
            ],
        },
        {
            label: "View",
            submenu: [
                { role: "reload" },
                { role: "forceReload" },
                { role: "toggleDevTools" },
                { type: "separator" },
                { role: "resetZoom" },
                { role: "zoomIn" },
                { role: "zoomOut" },
                { type: "separator" },
                { role: "togglefullscreen" },
            ],
        },
        {
            label: "Help",
            submenu: [
                {
                    label: "Check for Updates...",
                    click: async () => {
                        await electron_1.shell.openExternal("https://github.com/ynroot/CullStudio/releases/latest");
                    },
                },
                {
                    label: "CullStudio on GitHub",
                    click: async () => {
                        await electron_1.shell.openExternal("https://github.com/ynroot/CullStudio");
                    },
                },
            ],
        },
    ];
    electron_1.Menu.setApplicationMenu(electron_1.Menu.buildFromTemplate(template));
}
electron_1.ipcMain.handle("cull:get-backend-url", (event) => {
    assertTrustedSender(event);
    return BACKEND_URL;
});
electron_1.ipcMain.handle("cull:get-backend-token", (event) => {
    assertTrustedSender(event);
    return backendToken;
});
electron_1.ipcMain.handle("cull:get-app-info", (event) => {
    assertTrustedSender(event);
    const dataDir = path.join(electron_1.app.getPath("home"), ".cullstudio");
    return {
        name: electron_1.app.name,
        version: electron_1.app.getVersion(),
        platform: process.platform,
        arch: process.arch,
        dataDir,
        cacheDir: path.join(dataDir, "cache"),
    };
});
electron_1.ipcMain.handle("cull:set-start-at-login", (event, enabled) => {
    assertTrustedSender(event);
    electron_1.app.setLoginItemSettings({
        openAtLogin: enabled === true,
    });
    return electron_1.app.getLoginItemSettings().openAtLogin;
});
electron_1.ipcMain.handle("cull:clear-cache", async (event) => {
    assertTrustedSender(event);
    const cacheDir = path.join(electron_1.app.getPath("home"), ".cullstudio", "cache");
    await fs.promises.rm(cacheDir, { recursive: true, force: true });
    await fs.promises.mkdir(cacheDir, { recursive: true });
    return true;
});
electron_1.ipcMain.handle("cull:open-data-folder", async (event) => {
    assertTrustedSender(event);
    const dataDir = path.join(electron_1.app.getPath("home"), ".cullstudio");
    await fs.promises.mkdir(dataDir, { recursive: true });
    await electron_1.shell.openPath(dataDir);
    return true;
});
const PHOTO_EXTENSIONS = [
    "cr2", "cr3", "nef", "nrw", "arw", "sr2", "srf",
    "raf", "orf", "rw2", "pef", "dng", "srw", "iiq",
    "3fr", "erf", "kdc", "dcr", "mef", "mos", "mrw",
    "jpg", "jpeg", "png", "heic", "heif", "webp", "tif", "tiff",
];
function commonParentDir(paths) {
    if (paths.length === 0)
        return "";
    const dirs = paths.map((p) => path.dirname(path.resolve(p)));
    const splitParts = dirs.map((d) => d.split(path.sep));
    let common = splitParts[0];
    for (let i = 1; i < splitParts.length; i++) {
        const parts = splitParts[i];
        let j = 0;
        while (j < common.length && j < parts.length && common[j] === parts[j]) {
            j++;
        }
        common = common.slice(0, j);
    }
    const joined = common.join(path.sep);
    return joined || path.sep;
}
electron_1.ipcMain.handle("cull:select-folder", async (event, title) => {
    assertTrustedSender(event);
    const win = mainWindow ?? electron_1.BrowserWindow.getFocusedWindow();
    const res = await electron_1.dialog.showOpenDialog(win, {
        title: title || "Selecionar Pasta de Fotografias",
        properties: ["openDirectory", "createDirectory"],
    });
    if (res.canceled || res.filePaths.length === 0)
        return null;
    return res.filePaths[0];
});
electron_1.ipcMain.handle("cull:select-photos", async (event, title) => {
    assertTrustedSender(event);
    const win = mainWindow ?? electron_1.BrowserWindow.getFocusedWindow();
    const res = await electron_1.dialog.showOpenDialog(win, {
        title: title || "Selecionar Fotografias",
        properties: ["openFile", "multiSelections"],
        filters: [
            { name: "Fotografias (RAW / JPEG / HEIC)", extensions: PHOTO_EXTENSIONS },
            { name: "Todos os Ficheiros", extensions: ["*"] },
        ],
    });
    if (res.canceled || res.filePaths.length === 0)
        return null;
    return res.filePaths;
});
electron_1.ipcMain.handle("cull:resolve-paths", async (event, rawPaths) => {
    assertTrustedSender(event);
    const valid = (Array.isArray(rawPaths) ? rawPaths : [])
        .slice(0, 5000)
        .filter((p) => typeof p === "string" && p.length > 0 && fs.existsSync(p));
    if (valid.length === 0)
        return null;
    const dirs = [];
    const files = [];
    for (const p of valid) {
        try {
            const stat = fs.statSync(p);
            if (stat.isDirectory())
                dirs.push(p);
            else if (stat.isFile())
                files.push(p);
        }
        catch {
            // ignore inaccessible
        }
    }
    if (dirs.length > 0 && files.length === 0) {
        return {
            folderPath: dirs[0],
            selectedFiles: [],
            isFileSelection: false,
        };
    }
    if (files.length > 0) {
        return {
            folderPath: commonParentDir(files),
            selectedFiles: files,
            isFileSelection: true,
        };
    }
    return null;
});
electron_1.ipcMain.handle("cull:reveal-in-finder", async (event, targetPath) => {
    assertTrustedSender(event);
    if (typeof targetPath === "string" && fs.existsSync(targetPath)) {
        const stat = fs.statSync(targetPath);
        if (stat.isDirectory()) {
            await electron_1.shell.openPath(targetPath);
        }
        else {
            electron_1.shell.showItemInFolder(targetPath);
        }
    }
});
// Closed allowlist: the renderer names an app, it never supplies a
// command or an arbitrary application name.
const EXTERNAL_APPS = {
    "Adobe Lightroom Classic": "Adobe Lightroom Classic",
    "Capture One": "Capture One",
};
electron_1.ipcMain.handle("cull:open-in-external-app", async (event, appName, paths) => {
    assertTrustedSender(event);
    const allowedApp = EXTERNAL_APPS[appName];
    if (!allowedApp) {
        return { ok: false, error: "Aplicação não permitida." };
    }
    if (process.platform !== "darwin") {
        return {
            ok: false,
            error: "Abrir no Lightroom/Capture One ainda só está disponível no macOS.",
        };
    }
    if (!Array.isArray(paths) || paths.length === 0) {
        return { ok: false, error: "Nenhum ficheiro selecionado." };
    }
    const safePaths = paths
        .filter((p) => typeof p === "string" && fs.existsSync(p) && fs.statSync(p).isFile())
        .slice(0, 200);
    if (safePaths.length === 0) {
        return { ok: false, error: "Nenhum ficheiro válido selecionado." };
    }
    return new Promise((resolve) => {
        (0, child_process_1.execFile)("open", ["-a", allowedApp, ...safePaths], (err) => {
            if (err) {
                resolve({ ok: false, error: err.message });
            }
            else {
                resolve({ ok: true });
            }
        });
    });
});
const hasSingleInstanceLock = electron_1.app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
    electron_1.app.quit();
}
else {
    electron_1.app.on("second-instance", () => {
        if (mainWindow) {
            if (mainWindow.isMinimized())
                mainWindow.restore();
            mainWindow.focus();
        }
    });
    electron_1.app
        .whenReady()
        .then(() => {
        electron_1.app.setAboutPanelOptions({
            applicationName: "CullStudio",
            applicationVersion: electron_1.app.getVersion(),
            copyright: "Copyright 2026 CullStudio",
            website: "https://github.com/ynroot/CullStudio",
        });
        createApplicationMenu();
        return createWindow();
    })
        .catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        electron_1.dialog.showErrorBox("CullStudio could not start", message);
        electron_1.app.quit();
    });
}
electron_1.nativeTheme.on("updated", updateAppIcon);
electron_1.app.on("window-all-closed", () => {
    if (process.platform !== "darwin")
        electron_1.app.quit();
});
electron_1.app.on("activate", () => {
    if (hasSingleInstanceLock && mainWindow === null)
        createWindow();
});
electron_1.app.on("before-quit", () => {
    isQuitting = true;
    if (backendProcess) {
        backendProcess.kill("SIGTERM");
        backendProcess = null;
    }
});
