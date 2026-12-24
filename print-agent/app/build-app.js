// Assembles the "PrintSetu" Windows app folder (Electron runtime + app code, renamed exe, branded icon).
// Run from a folder where electron and rcedit are installed:
// node build-app.js <out dir> <repo print-agent dir>
const fs = require("fs"), path = require("path");
const [out, agentRoot] = process.argv.slice(2);
if (!out || !agentRoot) { console.error("usage: node build-app.js <out> <print-agent dir>"); process.exit(1); }

async function build() {
  const modulesDir = path.join(process.cwd(), "node_modules");
  const dist = path.join(modulesDir, "electron", "dist");
  const sourceIcon = path.resolve(agentRoot, "..", "printsetu-favicon-192.png");
  const installerIcon = path.join(agentRoot, "installer", "printer.ico");
  if (!fs.existsSync(sourceIcon)) throw new Error("PrintSetu source icon missing: " + sourceIcon);

  // Windows ICO supports PNG-compressed image payloads. Wrap the original PNG
  // directly instead of re-encoding it with png-to-ico (which rejects this asset).
  const png = fs.readFileSync(sourceIcon);
  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (png.length < 33 || !png.subarray(0, 8).equals(pngSignature) || png.toString("ascii", 12, 16) !== "IHDR") {
    throw new Error("PrintSetu source icon is not a valid PNG: " + sourceIcon);
  }
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  if (!width || !height || width > 256 || height > 256) {
    throw new Error("PrintSetu PNG dimensions are not supported for a Windows icon: " + width + "x" + height);
  }
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0);       // reserved
  header.writeUInt16LE(1, 2);       // ICO resource type
  header.writeUInt16LE(1, 4);       // one image
  header.writeUInt8(width === 256 ? 0 : width, 6);
  header.writeUInt8(height === 256 ? 0 : height, 7);
  header.writeUInt8(0, 8);          // palette
  header.writeUInt8(0, 9);          // reserved
  header.writeUInt16LE(1, 10);      // color planes
  header.writeUInt16LE(32, 12);     // bits per pixel
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(22, 18);     // image data offset
  fs.writeFileSync(installerIcon, Buffer.concat([header, png]));
  if (fs.statSync(installerIcon).size !== png.length + 22) throw new Error("Generated PrintSetu ICO failed size verification");

  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(dist, out, { recursive: true });
  const exe = path.join(out, "PrintSetu.exe");
  fs.renameSync(path.join(out, "electron.exe"), exe);
  const appDir = path.join(out, "resources", "app");
  fs.mkdirSync(appDir, { recursive: true });
  for (const f of ["main.js", "preload.js", "package.json"]) fs.copyFileSync(path.join(agentRoot, "app", f), path.join(appDir, f));
  fs.rmSync(path.join(out, "resources", "default_app.asar"), { force: true });

  await require(path.join(modulesDir, "rcedit"))(exe, {
    icon: installerIcon,
    "version-string": { ProductName: "PrintSetu", FileDescription: "PrintSetu", CompanyName: "Ashiana Public School", OriginalFilename: "PrintSetu.exe", InternalName: "PrintSetu" },
    "file-version": "1.0.0.0", "product-version": "1.0.0.0",
  });
  console.log("built", exe, "with PrintSetu branded icon");
}

build().catch((e) => { console.error(e); process.exit(1); });
