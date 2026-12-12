/* Ashiana Admin Runtime Diagnostics: local-only; no telemetry or data upload. */
(function () {
  "use strict";
  if (window.__ASHIANA_RUNTIME_DIAGNOSTICS__) return;
  window.__ASHIANA_RUNTIME_DIAGNOSTICS__ = true;
  var startedAt = new Date().toISOString(), errors = [], clicks = [], failures = [], launcher = null, panel = null;
  function short(v, n) { return String(v == null ? "" : v).replace(/[\r\n\t]+/g, " ").slice(0, n || 240); }
  function add(list, item, max) { list.push(item); while (list.length > (max || 20)) list.shift(); }
  function targetName(node) {
    if (!node || node.nodeType !== 1) return "unknown";
    var s = node.tagName.toLowerCase();
    if (node.id) s += "#" + node.id;
    if (typeof node.className === "string" && node.className.trim()) s += "." + node.className.trim().split(/\s+/).slice(0, 3).join(".");
    var label = node.getAttribute("aria-label") || node.getAttribute("title") || node.innerText || node.textContent;
    return s + (label ? ' "' + short(label, 70) + '"' : "");
  }
  function error(kind, message, source) {
    add(errors, {time:new Date().toISOString(), kind:kind, message:short(message), source:short(source,300)}, 20);
    render();
  }
  window.addEventListener("error", function (e) {
    if (e.target && e.target !== window) {
      var src = e.target.src || e.target.href || targetName(e.target);
      add(failures, {time:new Date().toISOString(), resource:short(src,300)}, 20);
      error("resource", "A page resource failed to load.", src);
    } else error("javascript", e.message || "Uncaught JavaScript error", (e.filename || "") + ":" + (e.lineno || ""));
  }, true);
  window.addEventListener("unhandledrejection", function (e) {
    var r = e.reason; error("promise", r && (r.stack || r.message) || r || "Unhandled promise rejection", "");
  });
  document.addEventListener("click", function (e) {
    add(clicks, {time:new Date().toISOString(), target:targetName(e.target), defaultPrevented:!!e.defaultPrevented}, 25);
    render();
  }, true);
  function adminVisible() {
    var el = document.getElementById("admin-portal-view");
    return !!(el && !el.classList.contains("hidden") && getComputedStyle(el).display !== "none");
  }
  function snapshot() {
    // Keep this report strictly bounded: never walk the entire dashboard DOM.
    // The app has a very large, dynamically generated page and a full-tree scan
    // here can block taps on slower mobile browsers.
    var busy = document.querySelectorAll('[aria-busy="true"], [data-loading="true"]');
    var busyTargets = [];
    for (var i = 0; i < Math.min(busy.length, 12); i++) busyTargets.push(targetName(busy[i]));
    return {
      startedAt:startedAt, capturedAt:new Date().toISOString(), page:location.pathname,
      readyState:document.readyState, adminVisible:adminVisible(),
      bodyClasses:short(document.body.className,300),
      serviceWorker:navigator.serviceWorker && navigator.serviceWorker.controller ? "controlled" : "not controlled",
      scripts:Array.prototype.slice.call(document.scripts, 0, 100).map(function(s){return s.src ? s.src.split("?")[0].split("/").pop() : (s.id ? "inline#" + s.id : "inline script");}),
      busyTargets:busyTargets, errors:errors.slice(), resourceFailures:failures.slice(), recentClicks:clicks.slice(-15)
    };
  }
  function render() {
    if (!panel) return;
    var pre = panel.querySelector("pre");
    if (pre) pre.textContent = JSON.stringify(snapshot(), null, 2);
  }
  function openPanel() {
    if (panel) { panel.remove(); panel = null; return; }
    panel = document.createElement("section");
    panel.setAttribute("role","dialog"); panel.setAttribute("aria-label","Application diagnostics");
    panel.style.cssText = "position:fixed;inset:12px 10px calc(58px + env(safe-area-inset-bottom));z-index:2147483001;display:flex;flex-direction:column;gap:8px;padding:14px;border:2px solid #b45309;border-radius:14px;background:#fff;color:#17202a;box-shadow:0 8px 32px #0005;font:13px system-ui;overflow:hidden";
    var head = document.createElement("div"); head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:800"; head.textContent = "Ashiana local diagnostics (nothing is uploaded)";
    var close = document.createElement("button"); close.type = "button"; close.textContent = "Close"; close.style.cssText = "padding:7px 12px;border:1px solid #94a3b8;border-radius:8px;background:#f8fafc;color:#111";
    close.addEventListener("click",function(){panel.remove();panel=null;}); head.appendChild(close);
    var help = document.createElement("p"); help.textContent = "Copy this report and share it with support. It excludes form values and attendance records."; help.style.cssText = "margin:0;color:#475569";
    var pre = document.createElement("pre"); pre.style.cssText = "flex:1;min-height:0;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;padding:10px;border-radius:8px;background:#f1f5f9;font:11px/1.4 monospace";
    var copy = document.createElement("button"); copy.type = "button"; copy.textContent = "Copy diagnostic report"; copy.style.cssText = "padding:11px;border:0;border-radius:9px;background:#065f46;color:white;font-weight:700";
    copy.addEventListener("click",function(){var value=JSON.stringify(snapshot(),null,2);if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(value).then(function(){copy.textContent="Copied";}).catch(function(){pre.textContent=value;});else pre.textContent=value;});
    panel.appendChild(head);panel.appendChild(help);panel.appendChild(pre);panel.appendChild(copy);document.body.appendChild(panel);render();
  }
  function ensureLauncher() {
    if (launcher || !adminVisible()) return;
    launcher = document.createElement("button"); launcher.type = "button"; launcher.id = "ashiana-runtime-diagnostics-launcher"; launcher.textContent = "Diagnostics";
    launcher.setAttribute("aria-label","Open local application diagnostics");
    launcher.style.cssText = "position:fixed;right:12px;bottom:calc(18px + env(safe-area-inset-bottom));z-index:2147483000;padding:9px 13px;border:1px solid #b45309;border-radius:999px;background:#fff7ed;color:#7c2d12;font:700 13px system-ui;box-shadow:0 2px 12px #0003";
    launcher.addEventListener("click",openPanel);document.body.appendChild(launcher);
  }
  function init(){ensureLauncher();new MutationObserver(ensureLauncher).observe(document.body,{attributes:true,attributeFilter:["class"],subtree:true});}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
  window.AshianaRuntimeDiagnostics={snapshot:snapshot};
})();