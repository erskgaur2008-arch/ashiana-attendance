// Assembles the "PrintSetu" Windows app folder (Electron runtime + app code, renamed exe, branded icon).
// Run from a folder where electron, rcedit and png-to-ico are installed:
// node build-app.js <out dir> <repo print-agent dir>
const fs = require("fs"), path = require("path");
const [out, agentRoot] = process.argv.slice(2);
if (!out || !agentRoot) { console.error("usage: node build-app.js <out> <print-agent dir>"); process.exit(1); }

async function build() {
  const dist = path.join(process.cwd(), "node_modules", "electron", "dist");
  const sourceIcon = path.resolve(agentRoot, "..", "printsetu-favicon-192.png");
  const installerIcon = path.join(agentRoot, "installer", "printer.ico");
  if (!fs.existsSync(sourceIcon)) throw new Error("PrintSetu source icon missing: " + sourceIcon);

  // Generate one shared multi-size Windows ICO from the approved PrintSetu favicon.
  // The same file is used for the EXE resource, desktop/Start shortcuts, window and tray.
  const pngToIco = require("png-to-ico");
  const ico = await pngToIco([sourceIcon]);
  fs.writeFileSync(installerIcon, ico);
  if (fs.statSync(installerIcon).size < 1024) throw new Error("Generated PrintSetu Windows icon is unexpectedly small");

  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(dist, out, { recursive: true });
  const exe = path.join(out, "PrintSetu.exe");
  fs.renameSync(path.join(out, "electron.exe"), exe);
  const appDir = path.join(out, "resources", "app");
  fs.mkdirSync(appDir, { recursive: true });
  for (const f of ["main.js", "package.json"]) fs.copyFileSync(path.join(agentRoot, "app", f), path.join(appDir, f));
  fs.rmSync(path.join(out, "resources", "default_app.asar"), { force: true });

  await require(path.join(process.cwd(), "node_modules", "rcedit"))(exe, {
    icon: installerIcon,
    "version-string": { ProductName: "PrintSetu", FileDescription: "PrintSetu", CompanyName: "Ashiana Public School", OriginalFilename: "PrintSetu.exe", InternalName: "PrintSetu" },
    "file-version": "1.0.0.0", "product-version": "1.0.0.0",
  });
  console.log("built", exe, "with PrintSetu branded icon");
}

build().catch((e) => { console.error(e); process.exit(1); });
