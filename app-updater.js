/* Native Android APK updater for Ashiana Attendance and PrintSetu Counter. */
(function () {
  "use strict";
  const REPO = "erskgaur2008-arch/ashiana-attendance";
  const RELEASE_API = "https://api.github.com/repos/" + REPO + "/releases/tags/apk-latest";
  const ROLE_FILES = {
    admin: "Ashiana-Admin.apk",
    staff: "Ashiana-Staff.apk",
    student: "Ashiana-Student.apk",
    transport: "Ashiana-Transport.apk",
    counter: "PrintSetu-Counter.apk"
  };
  const native = window.AshianaNative;
  if (!native || typeof native.isAndroid !== "function" || !native.isAndroid()) return;

  function init() {
  const root = document.documentElement;
  const role = root.dataset.printsetuCounterApp === "true"
    ? "counter"
    : root.dataset.ashianaTransportApp === "true"
      ? "transport"
      : String(root.dataset.ashianaNativeRole || "").toLowerCase();
  const assetName = ROLE_FILES[role];
  if (!assetName) return;

  let modal, statusNode, actionButton, pendingFileName = "", latestAsset = null, latestBuild = 0, busy = false;

  const style = document.createElement("style");
  style.textContent = `
    html:not([data-printsetu-counter-app="true"]):not([data-ashiana-native-role="admin"]) #ashiana-app-update-launcher{position:fixed;right:12px;bottom:calc(env(safe-area-inset-bottom,0px) + 14px);z-index:9990;border:0;border-radius:999px;padding:10px 14px;background:#064e3b;color:#fff;font:700 13px system-ui,-apple-system,sans-serif;box-shadow:0 5px 18px #0003;min-height:42px}\n    html[data-ashiana-native-role="admin"] #admin-side-menu .admin-side-menu-footer #ashiana-app-update-launcher{display:flex;position:static;inset:auto;z-index:auto;width:100%;max-width:100%;margin:0 0 8px;padding:12px 16px;border:1px solid #a7f3d0;border-radius:14px;background:#ecfdf5;color:#047857;font:750 15px system-ui,-apple-system,sans-serif;box-shadow:none;min-height:54px;white-space:normal;justify-content:flex-start}
    html[data-ashiana-native-role="admin"] #admin-side-menu .admin-side-menu-footer #ashiana-app-update-launcher:hover{background:#d1fae5}
    html[data-printsetu-counter-app="true"] #ashiana-app-update-launcher{display:block;position:static;inset:auto;z-index:auto;width:100%;max-width:100%;margin:18px 0 0;padding:13px 16px;border:0;border-radius:12px;background:#0789b9;color:#fff;font:700 15px system-ui,-apple-system,sans-serif;box-shadow:none;min-height:48px;white-space:normal}
    #ashiana-app-update-modal{position:fixed;inset:0;z-index:9999;display:none;align-items:center;justify-content:center;padding:18px;background:#0f172acc;font-family:system-ui,-apple-system,sans-serif}
    #ashiana-app-update-modal.open{display:flex}
    #ashiana-app-update-card{width:min(100%,420px);max-height:85vh;overflow:auto;background:#fff;color:#0f172a;border-radius:20px;padding:20px;box-shadow:0 20px 60px #0005}
    #ashiana-app-update-card h2{font-size:20px;font-weight:800;margin:0 0 6px}
    #ashiana-app-update-card p{font-size:13px;line-height:1.5;color:#475569;margin:8px 0}
    #ashiana-app-update-status{margin:14px 0 8px;padding:12px;border-radius:12px;background:#f1f5f9;color:#334155;font-size:14px;line-height:1.45;white-space:normal}
    #ashiana-app-update-progress{height:8px;margin:10px 0 4px;overflow:hidden;border-radius:999px;background:#e2e8f0}
    #ashiana-app-update-progress[hidden]{display:none}
    #ashiana-app-update-progress-bar{height:100%;width:0;background:#0284c7;border-radius:999px;transition:width .2s ease}
    #ashiana-app-update-progress-label{font-size:12px;color:#475569;text-align:right;margin:0 0 8px}
    #ashiana-app-update-notes{display:none!important}
    #ashiana-app-update-actions{display:flex;gap:9px;margin-top:16px}
    #ashiana-app-update-actions button{flex:1;border:0;border-radius:11px;padding:12px 10px;font-weight:750;font-size:13px;min-height:44px}
    #ashiana-app-update-primary{background:#047857;color:#fff}
    #ashiana-app-update-close{background:#e2e8f0;color:#0f172a}
    #ashiana-app-update-primary:disabled{opacity:.55}
    @media(prefers-reduced-motion:reduce){#ashiana-app-update-modal{scroll-behavior:auto}}
  `;
  document.head.appendChild(style);

  const launcher = role === "counter"
    ? document.getElementById("app-updates-launcher")
    : document.createElement("button");
  if (!launcher) return;
  launcher.type = "button";
  launcher.id = "ashiana-app-update-launcher";
  launcher.textContent = "↻ Check for Updates";
  launcher.setAttribute("aria-label", "Check for application updates");
  if (role === "admin") {
    const adminMenuFooter = document.querySelector("#admin-side-menu .admin-side-menu-footer");
    if (adminMenuFooter) adminMenuFooter.insertBefore(launcher, adminMenuFooter.firstChild);
    else document.body.appendChild(launcher);
  } else if (role !== "counter") {
    document.body.appendChild(launcher);
  }

  modal = document.createElement("div");
  modal.id = "ashiana-app-update-modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-labelledby", "ashiana-app-update-title");
  modal.innerHTML = `
    <section id="ashiana-app-update-card">
      <h2 id="ashiana-app-update-title">Application Updates</h2>
      <p id="ashiana-app-update-current"></p>
      <div id="ashiana-app-update-status" role="status" aria-live="polite">Checking for updates…</div>
      <div id="ashiana-app-update-progress" hidden><div id="ashiana-app-update-progress-bar"></div></div>
      <p id="ashiana-app-update-progress-label" hidden></p>
      <div id="ashiana-app-update-notes" hidden></div>
      <div id="ashiana-app-update-actions">
        <button type="button" id="ashiana-app-update-close">Close</button>
        <button type="button" id="ashiana-app-update-primary">Check for Updates</button>
      </div>
    </section>`;
  document.body.appendChild(modal);
  statusNode = modal.querySelector("#ashiana-app-update-status");
  actionButton = modal.querySelector("#ashiana-app-update-primary");
  const currentNode = modal.querySelector("#ashiana-app-update-current");
  const notesNode = modal.querySelector("#ashiana-app-update-notes");
  const progressNode = modal.querySelector("#ashiana-app-update-progress");
  const progressBar = modal.querySelector("#ashiana-app-update-progress-bar");
  const progressLabel = modal.querySelector("#ashiana-app-update-progress-label");

  function setStatus(message) { statusNode.textContent = String(message || ""); }
  function setProgress(percent) {
    const value = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    progressNode.hidden = false;
    progressLabel.hidden = false;
    progressBar.style.width = value + "%";
    progressLabel.textContent = value + "%";
  }
  function hideProgress() {
    progressNode.hidden = true;
    progressLabel.hidden = true;
    progressBar.style.width = "0%";
    progressLabel.textContent = "";
  }
  function setBusy(value) { busy = Boolean(value); actionButton.disabled = busy; }
  function close() { if (!busy) modal.classList.remove("open"); }
  modal.querySelector("#ashiana-app-update-close").addEventListener("click", close);
  modal.addEventListener("click", event => { if (event.target === modal) close(); });
  launcher.addEventListener("click", async () => {
    modal.classList.add("open");
    notesNode.hidden = true;
    hideProgress();
    actionButton.textContent = "Check for Updates";
    actionButton.onclick = checkForUpdates;
    setStatus("Checking the latest published version…");
    await checkForUpdates();
  });

  async function checkForUpdates() {
    if (busy) return;
    setBusy(true);
    try {
      const info = await native.getAppInfo();
      const currentBuild = Number.parseInt(String(info.build || ""), 10);
      currentNode.textContent = "Installed: " + (info.version || "Unknown") + (Number.isFinite(currentBuild) ? " (build " + currentBuild + ")" : "");
      const response = await fetch(RELEASE_API, {
        method: "GET",
        cache: "no-store",
        headers: { "Accept": "application/vnd.github+json" }
      });
      if (!response.ok) throw new Error(response.status === 404 ? "No published APK release was found yet." : "Could not check GitHub Releases (HTTP " + response.status + ").");
      const release = await response.json();
      const match = String(release.body || "").match(/Build number:\s*(\d+)/i);
      latestBuild = match ? Number.parseInt(match[1], 10) : 0;
      const asset = Array.isArray(release.assets) ? release.assets.find(item => item.name === assetName) : null;
      if (!latestBuild || !asset || !asset.browser_download_url || !Number.isSafeInteger(Number(asset.size)) || Number(asset.size) < 1024 * 1024 || !/^sha256:[a-f0-9]{64}$/i.test(String(asset.digest || ""))) throw new Error("The latest release is missing a valid APK, file size, or SHA-256 checksum for " + assetName + ".");
      latestAsset = asset;
      const latestVersion = "1.0." + latestBuild;
      if (Number.isFinite(currentBuild) && latestBuild <= currentBuild) {
        setStatus("You're using the latest version (" + (info.version || latestVersion) + ").");
        actionButton.textContent = "Check Again";
        actionButton.onclick = checkForUpdates;
        return;
      }
      setStatus("New version available: " + latestVersion);
      notesNode.hidden = true;
      actionButton.textContent = "Download & Install";
      actionButton.onclick = downloadAndInstall;
    } catch (error) {
      console.error("[AppUpdater] Update check failed:", error);
      setStatus("Couldn't check for updates. Please try again.");
      actionButton.textContent = "Try Again";
      actionButton.onclick = checkForUpdates;
    } finally {
      setBusy(false);
    }
  }

  async function downloadAndInstall() {
    if (busy) return;
    if (pendingFileName) return continueInstall();
    if (!latestAsset || !latestBuild) return checkForUpdates();
    setBusy(true);
    const fileName = "app-update-" + role + "-" + latestBuild + ".apk";
    setStatus("Downloading update…");
    setProgress(0);
    const onProgress = event => {
      const detail = event?.detail || {};
      const total = Number(detail.total || 0);
      const loaded = Number(detail.bytes || 0);
      if (total > 0) setProgress((loaded / total) * 100);
    };
    window.addEventListener("ashiana:apk-download-progress", onProgress);
    try {
      const result = await native.downloadAndInstallApk(latestAsset.browser_download_url, fileName, { expectedSize: latestAsset.size, expectedSha256: latestAsset.digest });
      if (result?.permissionRequired) {
        pendingFileName = fileName;
        setStatus("Allow Ashiana Attendance to install unknown apps in Android Settings. Return here and tap Continue Installation.");
        actionButton.textContent = "Continue Installation";
        actionButton.onclick = continueInstall;
      } else {
        setProgress(100);
        setStatus("Download complete. Opening installer…");
        actionButton.textContent = "Done";
        actionButton.onclick = close;
      }
    } catch (error) {
      console.error("[AppUpdater] APK download/install failed:", error);
      hideProgress();
      const reason = String(error?.message || error || "").trim();
      const network = /network|timeout|timed out|unable to resolve host|failed to connect|ENOTFOUND|ECONNRESET|ERR_INTERNET_DISCONNECTED/i.test(reason);
      setStatus(
        (network
          ? "Download failed — internet connection drop ho gaya lagta hai. Wi-Fi ya stronger network try karke dobara download karein."
          : reason
            ? "Download failed: " + reason.slice(0, 220)
            : "Download failed. Please tap Retry Download.")
      );
      actionButton.textContent = "Retry Download";
      actionButton.onclick = downloadAndInstall;
    } finally {
      window.removeEventListener("ashiana:apk-download-progress", onProgress);
      setBusy(false);
    }
  }

  async function continueInstall() {
    if (busy || !pendingFileName) return;
    setBusy(true);
    try {
      const result = await native.installDownloadedApk(pendingFileName, { expectedSize: latestAsset?.size, expectedSha256: latestAsset?.digest });
      if (result?.permissionRequired) {
        setStatus("Please allow installation for this app in Android Settings, then return and tap Continue Installation.");
        actionButton.textContent = "Continue Installation";
        actionButton.onclick = continueInstall;
      } else {
        pendingFileName = "";
        setStatus("Opening installer…");
        actionButton.textContent = "Done";
        actionButton.onclick = close;
      }
    } catch (error) {
      console.error("[AppUpdater] APK installation failed:", error);
      const reason = String(error?.message || error || "Unknown Android installer error").trim();
      setStatus("Couldn't open the installer: " + reason.slice(0, 220));
      actionButton.textContent = "Retry Installation";
      actionButton.onclick = continueInstall;
    } finally {
      setBusy(false);
    }
  }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
