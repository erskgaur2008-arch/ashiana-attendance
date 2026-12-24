// PrintSetu - desktop app shell.
// Shows the counter portal in its own window, lives in the system tray, and gives quick access to
// the print agent tools (customer QR, change printer, log). The print agent itself keeps running
// in the background (started by Setup / Windows startup), so closing this window never stops printing.
const { app, BrowserWindow, Tray, Menu, shell, nativeImage, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");
const https = require("https");
const crypto = require("crypto");
const { spawn } = require("child_process");

const ALLOWED_UPDATE_HOSTS = new Set([
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
]);
let updateInFlight = false;

function readAppMeta() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8"));
    return {
      name: String(pkg.productName || pkg.name || "PrintSetu"),
      version: String(pkg.version || app.getVersion() || "1.0.0"),
      build: Number.parseInt(String(pkg.buildNumber || "0"), 10) || 0,
      platform: process.platform,
      arch: process.arch,
    };
  } catch (_) {
    return {
      name: "PrintSetu",
      version: String(app.getVersion() || "1.0.0"),
      build: 0,
      platform: process.platform,
      arch: process.arch,
    };
  }
}

function assertAllowedHttpsUrl(rawUrl) {
  let parsed;
  try { parsed = new URL(String(rawUrl || "")); } catch (_) { throw new Error("Invalid update URL."); }
  if (parsed.protocol !== "https:") throw new Error("Only HTTPS update downloads are allowed.");
  if (!ALLOWED_UPDATE_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error("Update host is not allowed: " + parsed.hostname);
  }
  return parsed;
}

function hashFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve("sha256:" + hash.digest("hex").toLowerCase()));
  });
}

function downloadAttempt(url, partPath, startOffset, expectedSize, onProgress, redirectsLeft = 6) {
  return new Promise((resolve, reject) => {
    let parsed;
    try { parsed = assertAllowedHttpsUrl(url); } catch (err) { reject(err); return; }
    const headers = {
      "User-Agent": "PrintSetu-Desktop-Updater",
      "Accept": "application/octet-stream",
      "Connection": "close",
    };
    if (startOffset > 0) headers["Range"] = "bytes=" + startOffset + "-";

    let settled = false;
    let out = null;
    let idleTimer = null;
    const clearIdle = () => { if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; } };
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearIdle();
      if (err) reject(err);
      else resolve(val);
    };

    const req = https.get(parsed, { headers }, (res) => {
      const code = Number(res.statusCode || 0);
      if ([301, 302, 303, 307, 308].includes(code) && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) { finish(new Error("Too many redirects while downloading update.")); return; }
        let nextUrl;
        try { nextUrl = new URL(res.headers.location, parsed).toString(); } catch (err) { finish(err); return; }
        downloadAttempt(nextUrl, partPath, startOffset, expectedSize, onProgress, redirectsLeft - 1).then(
          (val) => finish(null, val),
          (err) => finish(err)
        );
        return;
      }

      if (code === 416 && startOffset >= expectedSize) {
        res.resume();
        finish(null, { bytes: startOffset });
        return;
      }

      let offset = startOffset;
      if (code === 200) {
        // Server ignored Range or this is a fresh attempt; restart cleanly from 0.
        offset = 0;
      } else if (code !== 206) {
        res.resume();
        finish(new Error("Download failed (HTTP " + code + ")."));
        return;
      }

      const contentLen = Number(res.headers["content-length"] || 0);
      const total = expectedSize > 0 ? expectedSize : (contentLen > 0 ? offset + contentLen : 0);
      let bytes = offset;
      let lastReport = 0;

      const resetIdle = () => {
        clearIdle();
        idleTimer = setTimeout(() => {
          req.destroy(new Error("Download stalled. Retrying…"));
        }, 30000);
      };
      resetIdle();

      out = fs.createWriteStream(partPath, { flags: offset > 0 ? "a" : "w" });
      const failAndClose = (err) => {
        clearIdle();
        try { if (out) out.end(() => finish(err)); else finish(err); } catch (_) { finish(err); }
      };

      res.on("data", (chunk) => {
        resetIdle();
        bytes += chunk.length;
        const now = Date.now();
        if (typeof onProgress === "function" && (now - lastReport > 120 || (total > 0 && bytes >= total))) {
          lastReport = now;
          onProgress({ bytes, total });
        }
      });
      res.on("aborted", () => failAndClose(new Error("Connection dropped mid-download.")));
      res.on("error", failAndClose);
      out.on("error", failAndClose);
      out.on("finish", () => {
        out.close(() => {
          if (expectedSize > 0 && bytes < expectedSize) {
            finish(new Error("Incomplete download (" + bytes + " / " + expectedSize + " bytes)."));
          } else {
            finish(null, { bytes });
          }
        });
      });
      res.pipe(out);
    });

    req.setTimeout(30000, () => req.destroy(new Error("Connection timed out.")));
    req.on("error", (err) => {
      if (out) {
        try { out.end(() => finish(err)); } catch (_) { finish(err); }
      } else {
        finish(err);
      }
    });
  });
}

async function downloadFileWithHash(url, destPath, expectedSize, onProgress) {
  const partPath = destPath + ".part";
  // Reset any stale partial file from a different size target.
  try {
    if (fs.existsSync(partPath)) {
      const sz = fs.statSync(partPath).size;
      if (sz > expectedSize) fs.unlinkSync(partPath);
    }
  } catch (_) {}

  const maxAttempts = 8;
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let startOffset = 0;
    try {
      if (fs.existsSync(partPath)) startOffset = fs.statSync(partPath).size;
    } catch (_) { startOffset = 0; }
    if (expectedSize > 0 && startOffset === expectedSize) break;
    try {
      await downloadAttempt(url, partPath, startOffset, expectedSize, onProgress);
      break;
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        let curBytes = startOffset;
        try { if (fs.existsSync(partPath)) curBytes = fs.statSync(partPath).size; } catch (_) {}
        if (typeof onProgress === "function") {
          onProgress({ bytes: curBytes, total: expectedSize, retrying: true, attempt: attempt + 1, maxAttempts });
        }
        await new Promise((r) => setTimeout(r, Math.min(4000, 700 * attempt)));
      }
    }
  }

  let finalBytes = 0;
  try { finalBytes = fs.statSync(partPath).size; } catch (_) {}
  if (finalBytes !== expectedSize) {
    throw new Error(
      (lastErr && lastErr.message ? lastErr.message + " " : "") +
      "Could not finish downloading the installer (" + (finalBytes / (1024 * 1024)).toFixed(1) +
      " / " + (expectedSize / (1024 * 1024)).toFixed(1) + " MB). Click Retry or use the manual download button."
    );
  }

  const sha256 = await hashFileSha256(partPath);
  try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch (_) {}
  fs.renameSync(partPath, destPath);
  return { bytes: finalBytes, sha256 };
}

function registerUpdateIpc() {
  ipcMain.handle("printsetu:get-app-info", () => readAppMeta());
  ipcMain.handle("printsetu:open-external", (_e, rawUrl) => {
    const parsed = assertAllowedHttpsUrl(rawUrl);
    return shell.openExternal(parsed.toString());
  });
  ipcMain.handle("printsetu:download-and-install-update", async (event, payload = {}) => {
    if (process.platform !== "win32") throw new Error("Automatic desktop updates are supported on Windows.");
    if (updateInFlight) throw new Error("An update download is already in progress.");
    const url = String(payload.url || "");
    const expectedSize = Number(payload.expectedSize || 0);
    const expectedSha256 = String(payload.expectedSha256 || "").toLowerCase();
    assertAllowedHttpsUrl(url);
    if (!Number.isSafeInteger(expectedSize) || expectedSize < 1024 * 1024) {
      throw new Error("Release metadata is missing a valid installer file size.");
    }
    if (!/^sha256:[a-f0-9]{64}$/.test(expectedSha256)) {
      throw new Error("Release metadata is missing a valid SHA-256 checksum.");
    }
    updateInFlight = true;
    const tempInstaller = path.join(app.getPath("temp"), "PrintSetu-Setup-update.exe");
    try {
      const result = await downloadFileWithHash(url, tempInstaller, expectedSize, (progress) => {
        try { event.sender.send("printsetu:update-progress", progress); } catch (_) {}
      });
      if (result.bytes !== expectedSize) {
        try { if (fs.existsSync(tempInstaller)) fs.unlinkSync(tempInstaller); } catch (_) {}
        throw new Error("Downloaded installer size mismatch. Please try again.");
      }
      if (result.sha256 !== expectedSha256) {
        try { if (fs.existsSync(tempInstaller)) fs.unlinkSync(tempInstaller); } catch (_) {}
        throw new Error("Downloaded installer checksum verification failed.");
      }
      const child = spawn(tempInstaller, ["/SILENT", "/NORESTART", "/UPDATE=1"], {
        detached: true,
        stdio: "ignore",
      });
      child.unref();
      setTimeout(() => { quitting = true; app.quit(); }, 600);
      return { started: true };
    } finally {
      updateInFlight = false;
    }
  });
}

const PORTAL = "https://erskgaur2008-arch.github.io/ashiana-attendance/qr-print-counter.html";
const ORIGIN = "https://erskgaur2008-arch.github.io/";
// Installed layout: <install dir>\app\PrintSetu.exe  and the agent files in <install dir>
const agentDir = path.resolve(path.dirname(process.execPath), "..");
const iconPath = path.join(agentDir, "printer.ico");

if (!app.requestSingleInstanceLock()) { app.quit(); return; }
app.setAppUserModelId("com.printsetu.counter");

let win = null, tray = null, quitting = false, retryTimer = null;

function runPs(script) {
  const f = path.join(agentDir, script);
  if (!fs.existsSync(f)) return;
  spawn(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", f],
    { cwd: agentDir, detached: true, stdio: "ignore", windowsHide: true }).unref();
}
function openLog() {
  const f = path.join(agentDir, "agent.log");
  if (fs.existsSync(f)) shell.openPath(f);
}
function offlinePage() {
  const html = "<meta charset=utf-8><body style=\"font-family:Segoe UI,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#f1f5f9;color:#1f2937\"><div style=\"text-align:center\"><h2>PrintSetu</h2><p>Internet connect nahi hai. Connection aate hi portal apne aap khul jayega.</p></div>";
  win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
}
function load() { win.loadURL(PORTAL); }
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 380, minHeight: 560, show: true, title: "PrintSetu",
    icon: iconPath, autoHideMenuBar: true, backgroundColor: "#f1f5f9",
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.js"),
      partition: "persist:qrseprint",
    },
  });
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("blob:") || url.startsWith(ORIGIN)) return { action: "allow" };
    shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (url.startsWith(ORIGIN) || url.startsWith("data:") || url.startsWith("blob:")) return;
    e.preventDefault(); shell.openExternal(url);
  });
  win.webContents.on("did-fail-load", (_e, code, _d, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || String(url).startsWith("data:")) return;
    offlinePage();
    clearTimeout(retryTimer); retryTimer = setTimeout(load, 8000);
  });
  win.webContents.on("page-title-updated", (e) => e.preventDefault()); // keep the title "PrintSetu"
  win.on("close", (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  load();
}
function showWindow() {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
function createTray() {
  const img = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(img);
  tray.setToolTip("PrintSetu");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Counter portal kholein", click: showWindow },
    { label: "Customer QR", click: () => runPs("show-qr.ps1") },
    { label: "Printer badlein", click: () => runPs("choose-printer.ps1") },
    { label: "Agent log kholein", click: openLog },
    { type: "separator" },
    { label: "App band karein (printing background me chalti rahegi)", click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on("click", showWindow);
}

app.on("second-instance", showWindow);
app.on("window-all-closed", () => { /* stay in the tray */ });
app.whenReady().then(() => { registerUpdateIpc(); createWindow(); createTray(); });
