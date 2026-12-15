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
const fs = __importStar(require("fs"));
const http = __importStar(require("http"));
const path = __importStar(require("path"));
const BACKEND_HOST = "127.0.0.1";
const BACKEND_PORT = 8765;
const BACKEND_URL = `http://${BACKEND_HOST}:${BACKEND_PORT}`;
let mainWindow = null;
let backendProcess = null;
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
        const req = http.get(url, (res) => {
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
    if (alreadyUp)
        return;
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
    const launch = { error: null };
    backendProcess = (0, child_process_1.spawn)(command, args, {
        cwd,
        stdio: "pipe",
        windowsHide: true,
        env: { ...process.env, PYTHONUNBUFFERED: "1" },
    });
    backendProcess.stdout?.on("data", (d) => process.stdout.write(`[backend] ${d}`));
    backendProcess.stderr?.on("data", (d) => process.stderr.write(`[backend] ${d}`));
    backendProcess.once("error", (error) => {
        launch.error = error;
    });
    for (let i = 0; i < 60; i++) {
        if (await checkUrlReady(`${BACKEND_URL}/api/health`))
            return;
        if (launch.error) {
            throw new Error(`Could not start the backend: ${launch.error.message}`);
        }
        await new Promise((r) => setTimeout(r, 300));
    }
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
        },
    });
    updateAppIcon();
    const devUrl = "http://127.0.0.1:5173";
    if (await checkUrlReady(devUrl)) {
        await mainWindow.loadURL(devUrl);
    }
    else {
        const prodHtml = path.resolve(__dirname, "..", "frontend", "dist", "index.html");
        await mainWindow.loadFile(prodHtml);
    }
    mainWindow.on("closed", () => {
        mainWindow = null;
    });
}
electron_1.ipcMain.handle("cull:get-backend-url", () => BACKEND_URL);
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
electron_1.ipcMain.handle("cull:select-folder", async (_event, title) => {
    const win = mainWindow ?? electron_1.BrowserWindow.getFocusedWindow();
    const res = await electron_1.dialog.showOpenDialog(win, {
        title: title || "Selecionar Pasta de Fotografias",
        properties: ["openDirectory", "createDirectory"],
    });
    if (res.canceled || res.filePaths.length === 0)
        return null;
    return res.filePaths[0];
});
electron_1.ipcMain.handle("cull:select-photos", async (_event, title) => {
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
electron_1.ipcMain.handle("cull:resolve-paths", async (_event, rawPaths) => {
    const valid = (rawPaths || []).filter((p) => typeof p === "string" && p.length > 0 && fs.existsSync(p));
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
electron_1.ipcMain.handle("cull:reveal-in-finder", async (_event, targetPath) => {
    if (fs.existsSync(targetPath)) {
        const stat = fs.statSync(targetPath);
        if (stat.isDirectory()) {
            await electron_1.shell.openPath(targetPath);
        }
        else {
            electron_1.shell.showItemInFolder(targetPath);
        }
    }
});
electron_1.ipcMain.handle("cull:open-in-external-app", async (_event, appName, paths) => {
    if (!paths || paths.length === 0) {
        return { ok: false, error: "Nenhum ficheiro selecionado." };
    }
    const safePaths = paths.filter((p) => fs.existsSync(p)).slice(0, 200);
    return new Promise((resolve) => {
        (0, child_process_1.execFile)("open", ["-a", appName, ...safePaths], (err) => {
            if (err) {
                resolve({ ok: false, error: err.message });
            }
            else {
                resolve({ ok: true });
            }
        });
    });
});
electron_1.app.whenReady().then(createWindow).catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    electron_1.dialog.showErrorBox("CullStudio could not start", message);
    electron_1.app.quit();
});
electron_1.nativeTheme.on("updated", updateAppIcon);
electron_1.app.on("window-all-closed", () => {
    if (process.platform !== "darwin")
        electron_1.app.quit();
});
electron_1.app.on("activate", () => {
    if (mainWindow === null)
        createWindow();
});
electron_1.app.on("before-quit", () => {
    if (backendProcess) {
        backendProcess.kill("SIGTERM");
        backendProcess = null;
    }
});
