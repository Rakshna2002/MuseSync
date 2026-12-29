// Collects build outputs into release/ and builds the portable zip.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync, renameSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// MUSESYNC_TARGET_DIR lets the release build use a separate Cargo target folder
// (for example while the previously built executable is still running).
const targetDir = process.env.MUSESYNC_TARGET_DIR ? resolve(process.env.MUSESYNC_TARGET_DIR) : join(root, "src-tauri", "target");
const releaseDir = join(targetDir, "release");
const bundleDir = join(releaseDir, "bundle", "nsis");
const exePath = join(releaseDir, "musesync.exe");
const outDir = join(root, "release");

if (!existsSync(bundleDir)) {
  console.error("Bundle directory not found:", bundleDir);
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

const files = readdirSync(bundleDir);
// Pick the installer for this product only (older renamed builds can still sit in the folder).
const setup = files.find((f) => f.startsWith("MuseSync") && f.toLowerCase().endsWith("-setup.exe"));
if (setup) {
  cpSync(join(bundleDir, setup), join(outDir, "MuseSync-Setup-x64.exe"));
  console.log("installer ->", join(outDir, "MuseSync-Setup-x64.exe"));
} else {
  console.log("No NSIS setup executable found in", bundleDir);
}

// Portable distribution: exe + README + resources, zipped with tar/zip if available.
const portableDir = join(outDir, "MuseSync-Portable");
rmSync(portableDir, { recursive: true, force: true });
mkdirSync(join(portableDir, "resources"), { recursive: true });
if (existsSync(exePath)) {
  cpSync(exePath, join(portableDir, "MuseSync.exe"));
}
writeFileSync(
  join(portableDir, "README.txt"),
  [
    "MuseSync 0.1.0 - portable distribution",
    "",
    "1. Keep all files in this folder together.",
    "2. Run MuseSync.exe.",
    "3. MuseSync needs the Microsoft Edge WebView2 Runtime.",
    "   Windows 11 includes it. On Windows 10, install it from:",
    "   https://developer.microsoft.com/microsoft-edge/webview2/",
    "",
    "MuseSync captures the audio your computer plays (WASAPI loopback).",
    "It does not use the microphone. Settings are stored in %APPDATA%\\com.musesync.app.",
    "",
  ].join("\r\n"),
);
writeFileSync(
  join(portableDir, "resources", "version.txt"),
  "MuseSync 0.1.0\n",
);

const zipPath = join(outDir, "MuseSync-Portable-x64.zip");
rmSync(zipPath, { force: true });
try {
  // Windows 10+ ships bsdtar at System32 which can write zip archives.
  // Use the full path so Git Bash's GNU tar is not picked up.
  const tarExe = join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
  execFileSync(tarExe, ["-a", "-c", "-f", zipPath, "-C", outDir, "MuseSync-Portable"], { stdio: "inherit" });
  console.log("portable zip ->", zipPath);
} catch (e) {
  console.error("Could not create zip automatically:", e.message);
}
// Keep the renamed portable folder? It is inside the zip, remove the loose copy.
rmSync(portableDir, { recursive: true, force: true });
void renameSync;
