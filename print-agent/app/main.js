// QR se Print - desktop app shell.
// Shows the counter portal in its own window, lives in the system tray, and gives quick access to
// the print agent tools (customer QR, change printer, log). The print agent itself keeps running
// in the background (started by Setup / Windows startup), so closing this window never stops printing.
const { app, BrowserWindow, Tray, Menu, shell, nativeImage } = require("electron");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");

const PORTAL = "https://erskgaur2008-arch.github.io/ashiana-attendance/qr-print-counter.html";
const ORIGIN = "https://erskgaur2008-arch.github.io/";
// Installed layout: <install dir>\app\QR se Print.exe  and the agent files in <install dir>
const agentDir = path.resolve(path.dirname(process.execPath), "..");
const iconPath = path.join(agentDir, "printer.ico");

if (!app.requestSingleInstanceLock()) { app.quit(); return; }
app.setAppUserModelId("com.ashiana.qrseprint");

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
  const html = "<meta charset=utf-8><body style=\"font-family:Segoe UI,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#f1f5f9;color:#1f2937\"><div style=\"text-align:center\"><h2>QR se Print</h2><p>Internet connect nahi hai. Connection aate hi portal apne aap khul jayega.</p></div>";
  win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
}
function load() { win.loadURL(PORTAL); }
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 380, minHeight: 560, show: true, title: "QR se Print",
    icon: iconPath, autoHideMenuBar: true, backgroundColor: "#f1f5f9",
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, partition: "persist:qrseprint" },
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
  win.webContents.on("page-title-updated", (e) => e.preventDefault()); // keep the title "QR se Print"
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
  tray.setToolTip("QR se Print");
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
app.whenReady().then(() => { createWindow(); createTray(); });
