// Assembles the "QR se Print" Windows app folder (Electron runtime + app code, renamed exe, printer icon).
// Run from a folder where `npm i electron rcedit` was done:  node build-app.js <out dir> <repo print-agent dir>
const fs = require("fs"), path = require("path");
const [out, agentRoot] = process.argv.slice(2);
if (!out || !agentRoot) { console.error("usage: node build-app.js <out> <print-agent dir>"); process.exit(1); }
const dist = path.join(process.cwd(), "node_modules", "electron", "dist");
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(dist, out, { recursive: true });
const exe = path.join(out, "QR se Print.exe");
fs.renameSync(path.join(out, "electron.exe"), exe);
const appDir = path.join(out, "resources", "app");
fs.mkdirSync(appDir, { recursive: true });
for (const f of ["main.js", "package.json"]) fs.copyFileSync(path.join(agentRoot, "app", f), path.join(appDir, f));
fs.rmSync(path.join(out, "resources", "default_app.asar"), { force: true });
require(path.join(process.cwd(), "node_modules", "rcedit"))(exe, {
  icon: path.join(agentRoot, "installer", "printer.ico"),
  "version-string": { ProductName: "QR se Print", FileDescription: "QR se Print", CompanyName: "Ashiana Public School", OriginalFilename: "QR se Print.exe", InternalName: "QR se Print" },
  "file-version": "1.0.0.0", "product-version": "1.0.0.0",
}).then(() => console.log("built", exe)).catch((e) => { console.error(e); process.exit(1); });
