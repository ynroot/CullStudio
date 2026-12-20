import { app, BrowserWindow, dialog, ipcMain, IpcMainInvokeEvent, Menu, MenuItemConstructorOptions, nativeTheme, shell } from "electron";
import { ChildProcess, execFile, spawn } from "child_process";
import { randomBytes } from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";

const BACKEND_HOST = "127.0.0.1";
const BACKEND_PORT = 8765;
const BACKEND_URL = `http://${BACKEND_HOST}:${BACKEND_PORT}`;

let mainWindow: BrowserWindow | null = null;
let backendProcess: ChildProcess | null = null;
// Per-launch secret shared only with the backend process we spawn and with
// our own renderer (via IPC). Null when reusing a dev backend we did not
// spawn, which runs without a token by design (developer workflow only).
let backendToken: string | null = null;
let isQuitting = false;
let backendStarting = false;
// True only after the backend WE spawned answered health this launch.
// Reuse on re-activate requires this, so a foreign process answering
// during our startup window is still refused as a squatter.
let backendReady = false;
// Single in-flight window creation shared by startup and macOS
// re-activate: a Dock click during startup must join the same
// creation instead of racing a second ensureBackendRunning/window.
let windowCreating: Promise<void> | null = null;

const DEV_URL = "http://127.0.0.1:5173";

function isTrustedUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol === "file:") {
      // Only our own packaged UI file is trusted with the preload
      // bridge, never an arbitrary local HTML file.
      const prodHtml = path.resolve(__dirname, "..", "frontend", "dist", "index.html");
      let filePath = decodeURIComponent(url.pathname);
      // Windows file URLs look like /C:/... — drop the leading slash.
      if (process.platform === "win32" && /^\/[a-zA-Z]:/.test(filePath)) {
        filePath = filePath.slice(1);
      }
      return path.resolve(filePath) === prodHtml;
    }
    // The Vite dev server is only trusted in unpackaged builds.
    return !app.isPackaged && url.origin === DEV_URL;
  } catch {
    return false;
  }
}

function assertTrustedSender(event: IpcMainInvokeEvent): void {
  const senderUrl = event.senderFrame?.url ?? "";
  if (!mainWindow || event.sender !== mainWindow.webContents || !isTrustedUrl(senderUrl)) {
    throw new Error("Blocked IPC call from an untrusted sender.");
  }
}

function updateAppIcon(): void {
  const fileName = nativeTheme.shouldUseDarkColors ? "darkMode.png" : "clairMode.png";
  const iconRoot = app.isPackaged
    ? path.join(process.resourcesPath, "icon")
    : path.resolve(__dirname, "..", "icon");
  const iconPath = path.join(iconRoot, fileName);
  if (mainWindow && process.platform !== "darwin") {
    mainWindow.setIcon(iconPath);
  }
  if (process.platform === "darwin") {
    app.dock?.setIcon(iconPath);
  }
}

// Lenient probe for the Vite dev server only. Never sends the
// backend token anywhere except our own backend health endpoint.
function checkDevUrlReady(url: string): Promise<boolean> {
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

type BackendHealth = "ok" | "foreign" | "down";

// Backend readiness is strict: only HTTP 200 from /api/health counts
// as ready. 401/403/404 means something else is on the port -- it
// must never mark our backend ready. No answer (or a transient 5xx
// from a busy backend) is "down": not ready yet, keep waiting.
function checkBackendHealth(): Promise<BackendHealth> {
  return new Promise((resolve) => {
    const req = http.get(
      `${BACKEND_URL}/api/health`,
      backendToken ? { headers: { "X-CullStudio-Token": backendToken } } : {},
      (res) => {
        res.resume();
        // 401/403/404: a process that is not our authenticated
        // backend. Other statuses (e.g. a transient 500 from our own
        // busy backend) are just "not ready yet".
        resolve(
          res.statusCode === 200
            ? "ok"
            : res.statusCode === 401 || res.statusCode === 403 || res.statusCode === 404
              ? "foreign"
              : "down"
        );
      }
    );
    req.on("error", () => resolve("down"));
    req.setTimeout(800, () => {
      req.destroy();
      resolve("down");
    });
  });
}

function ownBackendAlive(): boolean {
  return (
    backendProcess !== null &&
    // A failed spawn (ENOENT etc.) never gets a pid and may never
    // fire "exit": without this, the dead handle would look alive
    // forever and wedge every later ensureBackendRunning call.
    backendProcess.pid !== undefined &&
    backendProcess.exitCode === null &&
    backendProcess.signalCode === null &&
    !backendProcess.killed
  );
}

async function ensureBackendRunning(): Promise<void> {
  const health = await checkBackendHealth();
  if (health === "ok") {
    if (ownBackendAlive()) {
      // Our own backend from this launch is still running (e.g. macOS
      // close-window then Dock re-activate, or a slow first start that
      // timed out at 18s and only became healthy by this retry). The
      // health check above already presented this launch's token and
      // got 200 while our process is alive, so reuse it instead of
      // refusing our own process as a port squatter. A 200 after our
      // process exited is a foreign process and falls through to the
      // packaged refusal below -- it must never set backendReady.
      backendReady = true;
      return;
    }
    if (app.isPackaged) {
      // Something we did not start is answering on the backend port.
      // Refuse to trust it: it could be any local process.
      throw new Error(
        `Port ${BACKEND_PORT} is already in use by another process. ` +
          "Close it and reopen CullStudio."
      );
    }
    return; // Dev workflow: reuse the manually started backend.
  }
  if (health === "foreign" && !ownBackendAlive()) {
    // Something answers on the port but is not a healthy CullStudio
    // backend for this launch (401/404/...). Spawning ours would
    // just fail to bind; say so plainly instead of timing out.
    throw new Error(
      `Port ${BACKEND_PORT} is already in use by another process. ` +
        "Close it and reopen CullStudio."
    );
  }

  if (ownBackendAlive()) {
    // Our backend process exists but did not answer 200 yet (still
    // starting, or briefly busy). Wait for it rather than spawning a
    // second backend onto the same port. A foreign answer while our
    // process is alive means ours lost the bind race: refuse.
    for (let i = 0; i < 60; i++) {
      if (!ownBackendAlive()) break;
      const waited = await checkBackendHealth();
      // "ok" only counts while OUR process is still alive: if it
      // exited during the probe and something else now answers 200,
      // that is a foreign process, not our backend becoming ready.
      if (waited === "ok" && ownBackendAlive()) { backendReady = true; return; }
      if (waited === "ok" || (waited === "foreign" && !ownBackendAlive())) {
        throw new Error(
          `Port ${BACKEND_PORT} is already in use by another process. ` +
            "Close it and reopen CullStudio."
        );
      }
      if (waited === "foreign" && backendReady) {
        throw new Error(
          `Port ${BACKEND_PORT} is already in use by another process. ` +
            "Close it and reopen CullStudio."
        );
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    if (ownBackendAlive()) {
      throw new Error("The CullStudio backend did not become ready.");
    }
    // It exited while waiting; fall through and start a fresh one.
  }

  const projectRoot = path.resolve(__dirname, "..");
  let command: string;
  let args: string[];
  let cwd: string;

  if (app.isPackaged) {
    cwd = path.join(process.resourcesPath, "backend");
    command = path.join(
      cwd,
      process.platform === "win32" ? "cullstudio-backend.exe" : "cullstudio-backend"
    );
    args = [];
    if (!fs.existsSync(command)) {
      throw new Error(`Packaged backend was not found: ${command}`);
    }
  } else {
    const backendDir = path.join(projectRoot, "backend");
    const venvPython = path.join(
      backendDir,
      ".venv",
      process.platform === "win32" ? "Scripts/python.exe" : "bin/python"
    );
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

  backendToken = randomBytes(32).toString("hex");
  backendStarting = true;
  const launch = { error: null as Error | null };
  let proc: ChildProcess;
  try {
    proc = spawn(command, args, {
      cwd,
      stdio: "pipe",
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONUNBUFFERED: "1",
        CULLSTUDIO_API_TOKEN: backendToken,
      },
    });
  } catch (error) {
    // Synchronous spawn failure: no process, no events will fire.
    // Reset the starting flag/token so a retry is not wedged.
    backendStarting = false;
    backendToken = null;
    backendReady = false;
    throw new Error(
      `Could not start the backend: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  backendProcess = proc;
  proc.stdout?.on("data", (d) => process.stdout.write(`[backend] ${d}`));
  proc.stderr?.on("data", (d) => process.stderr.write(`[backend] ${d}`));
  // A spawn failure (ENOENT, permission) fires "error" and "close"
  // but NOT necessarily "exit". Handle all three through one
  // guarded cleanup so the globals never keep pointing at a dead
  // handle. Only the current backend may clear them: a stale
  // process ending after a replacement spawned must not wipe the
  // new backend's process/token/ready state. The identity guard
  // also makes error+close (or exit+close) show the dialog once.
  const onBackendGone = (code: number | null) => {
    if (backendProcess !== proc) return;
    backendProcess = null;
    backendToken = null;
    backendReady = false;
    if (!isQuitting && mainWindow && !backendStarting) {
      dialog.showErrorBox(
        "CullStudio backend stopped",
        `The local backend exited unexpectedly (code ${code ?? "unknown"}). ` +
          "Please restart CullStudio."
      );
    }
  };
  proc.once("error", (error) => {
    launch.error = error;
    onBackendGone(null);
  });
  proc.once("exit", (code) => onBackendGone(code));
  proc.once("close", (code) => onBackendGone(code));

  for (let i = 0; i < 60; i++) {
    const spawnedHealth = await checkBackendHealth();
    const spawnedAlive =
      backendProcess === proc &&
      proc.pid !== undefined &&
      proc.exitCode === null &&
      proc.signalCode === null &&
      !proc.killed;
    if (spawnedHealth === "ok" && spawnedAlive) {
      backendStarting = false;
      backendReady = true;
      return;
    }
    if (spawnedHealth === "ok" && !spawnedAlive) {
      // Our backend exited and something else now answers 200: a
      // foreign process took the port. Never mark it ready.
      backendStarting = false;
      throw new Error(
        `Port ${BACKEND_PORT} is already in use by another process. ` +
          "Close it and reopen CullStudio."
      );
    }
    if (spawnedHealth === "foreign" && !ownBackendAlive()) {
      backendStarting = false;
      throw new Error(
        `Port ${BACKEND_PORT} is already in use by another process. ` +
          "Close it and reopen CullStudio."
      );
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

function hasLiveWindow(): boolean {
  return mainWindow !== null && !mainWindow.isDestroyed();
}

function createWindow(retryIfWindowless = false): Promise<void> {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    return Promise.resolve();
  }
  if (windowCreating) {
    if (!retryIfWindowless) return windowCreating;
    // Explicit re-open (Dock activate / second instance) joining a
    // creation that may resolve windowless (window closed during
    // load): retry creation exactly once. The retry itself joins
    // without chaining further retries, so this cannot loop; extra
    // joiners share the single retry via windowCreating.
    return windowCreating.then(() =>
      hasLiveWindow() ? undefined : createWindow(false)
    );
  }
  windowCreating = (async () => {
    await ensureBackendRunning();
    if (mainWindow && !mainWindow.isDestroyed()) return;

    const win = new BrowserWindow({
      width: 1520,
      height: 940,
      minWidth: 1120,
      minHeight: 720,
      backgroundColor: "#0e1015",
      ...(process.platform === "darwin"
        ? {
            titleBarStyle: "hiddenInset" as const,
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
    mainWindow = win;
    // Register before any awaited load: a close during load must not
    // leave a stale destroyed window in mainWindow.
    win.on("closed", () => {
      if (mainWindow === win) mainWindow = null;
    });
    updateAppIcon();

    // The renderer must never navigate away or open new windows: it only
    // ever shows our own UI (packaged files, or the Vite dev server in dev).
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (event, url) => {
      if (!isTrustedUrl(url)) event.preventDefault();
    });

    try {
      if (!app.isPackaged && (await checkDevUrlReady(DEV_URL))) {
        if (!win.isDestroyed()) await win.loadURL(DEV_URL);
      } else {
        const prodHtml = path.resolve(__dirname, "..", "frontend", "dist", "index.html");
        if (!win.isDestroyed()) await win.loadFile(prodHtml);
      }
    } catch (error) {
      // Closed while loading is a normal macOS path, not a startup
      // failure; the next activate creates a fresh window.
      if (!win.isDestroyed()) throw error;
    }
  })().finally(() => {
    windowCreating = null;
  });
  return windowCreating;
}

function openPreferences(): void {
  mainWindow?.webContents.send("cull:open-preferences");
}

function createApplicationMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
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
            await shell.openExternal("https://github.com/ynroot/CullStudio/releases/latest");
          },
        },
        {
          label: "CullStudio on GitHub",
          click: async () => {
            await shell.openExternal("https://github.com/ynroot/CullStudio");
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.handle("cull:get-backend-url", (event) => {
  assertTrustedSender(event);
  return BACKEND_URL;
});

ipcMain.handle("cull:get-backend-token", (event) => {
  assertTrustedSender(event);
  return backendToken;
});

ipcMain.handle("cull:get-app-info", (event) => {
  assertTrustedSender(event);
  const dataDir = path.join(app.getPath("home"), ".cullstudio");
  return {
    name: app.name,
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    dataDir,
    cacheDir: path.join(dataDir, "cache"),
  };
});

ipcMain.handle("cull:set-start-at-login", (event, enabled: unknown) => {
  assertTrustedSender(event);
  app.setLoginItemSettings({
    openAtLogin: enabled === true,
  });
  return app.getLoginItemSettings().openAtLogin;
});

ipcMain.handle("cull:clear-cache", async (event) => {
  assertTrustedSender(event);
  const cacheDir = path.join(app.getPath("home"), ".cullstudio", "cache");
  await fs.promises.rm(cacheDir, { recursive: true, force: true });
  await fs.promises.mkdir(cacheDir, { recursive: true });
  return true;
});

ipcMain.handle("cull:open-data-folder", async (event) => {
  assertTrustedSender(event);
  const dataDir = path.join(app.getPath("home"), ".cullstudio");
  await fs.promises.mkdir(dataDir, { recursive: true });
  await shell.openPath(dataDir);
  return true;
});

const PHOTO_EXTENSIONS = [
  "cr2", "cr3", "nef", "nrw", "arw", "sr2", "srf",
  "raf", "orf", "rw2", "pef", "dng", "srw", "iiq",
  "3fr", "erf", "kdc", "dcr", "mef", "mos", "mrw",
  "jpg", "jpeg", "png", "heic", "heif", "webp", "tif", "tiff",
];

function commonParentDir(paths: string[]): string {
  if (paths.length === 0) return "";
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

ipcMain.handle("cull:select-folder", async (event, title?: string) => {
  assertTrustedSender(event);
  const win = mainWindow ?? BrowserWindow.getFocusedWindow();
  const res = await dialog.showOpenDialog(win!, {
    title: title || "Selecionar Pasta de Fotografias",
    properties: ["openDirectory", "createDirectory"],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  return res.filePaths[0];
});

ipcMain.handle("cull:select-photos", async (event, title?: string) => {
  assertTrustedSender(event);
  const win = mainWindow ?? BrowserWindow.getFocusedWindow();
  const res = await dialog.showOpenDialog(win!, {
    title: title || "Selecionar Fotografias",
    properties: ["openFile", "multiSelections"],
    filters: [
      { name: "Fotografias (RAW / JPEG / HEIC)", extensions: PHOTO_EXTENSIONS },
      { name: "Todos os Ficheiros", extensions: ["*"] },
    ],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  return res.filePaths;
});

ipcMain.handle("cull:resolve-paths", async (event, rawPaths: string[]) => {
  assertTrustedSender(event);
  const valid = (Array.isArray(rawPaths) ? rawPaths : [])
    .slice(0, 5000)
    .filter((p) => typeof p === "string" && p.length > 0 && fs.existsSync(p));
  if (valid.length === 0) return null;

  const dirs: string[] = [];
  const files: string[] = [];
  for (const p of valid) {
    try {
      const stat = fs.statSync(p);
      if (stat.isDirectory()) dirs.push(p);
      else if (stat.isFile()) files.push(p);
    } catch {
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

ipcMain.handle("cull:reveal-in-finder", async (event, targetPath: string) => {
  assertTrustedSender(event);
  if (typeof targetPath === "string" && fs.existsSync(targetPath)) {
    const stat = fs.statSync(targetPath);
    if (stat.isDirectory()) {
      await shell.openPath(targetPath);
    } else {
      shell.showItemInFolder(targetPath);
    }
  }
});

// Closed allowlist: the renderer names an app, it never supplies a
// command or an arbitrary application name.
const EXTERNAL_APPS: Record<string, string> = {
  "Adobe Lightroom Classic": "Adobe Lightroom Classic",
  "Capture One": "Capture One",
};

ipcMain.handle(
  "cull:open-in-external-app",
  async (event, appName: string, paths: string[]) => {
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
      execFile("open", ["-a", allowedApp, ...safePaths], (err) => {
        if (err) {
          resolve({ ok: false, error: err.message });
        } else {
          resolve({ ok: true });
        }
      });
    });
  }
);

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    } else {
      createWindow(true).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        dialog.showErrorBox("CullStudio could not start", message);
      });
    }
  });

  app
    .whenReady()
    .then(() => {
      app.setAboutPanelOptions({
        applicationName: "CullStudio",
        applicationVersion: app.getVersion(),
        copyright: "Copyright 2026 CullStudio",
        website: "https://github.com/ynroot/CullStudio",
      });
      createApplicationMenu();
      return createWindow();
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      dialog.showErrorBox("CullStudio could not start", message);
      app.quit();
    });
}

nativeTheme.on("updated", updateAppIcon);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (hasSingleInstanceLock && (mainWindow === null || mainWindow.isDestroyed() || windowCreating)) {
    createWindow(true).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      dialog.showErrorBox("CullStudio could not start", message);
    });
  }
});

app.on("before-quit", () => {
  isQuitting = true;
  if (backendProcess) {
    backendProcess.kill("SIGTERM");
    backendProcess = null;
  }
});
