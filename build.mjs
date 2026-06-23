// build.mjs — assemble dist/firefox and dist/chrome from src/ and the manifests.
// No deps. Usage: node build.mjs [firefox|chrome] [--zip]
//   --zip  also writes dist/imgur-proxy-<target>.zip (manifest at the archive
//          root, ready to upload to the Firefox / Chrome store).
import { mkdirSync, rmSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, "src");

const SHARED = [
  "common.js",
  "content.js",
  "content.css",
  "options.html",
  "options.js",
  "options.css",
  "popup.html",
  "popup.js",
  "popup.css",
  "thank-you-for-installation.html",
  "onboarding.js",
  "onboarding.css",
  "icon/puzzle-piece-light.png",
  "icon/puzzle-piece-dark.png",
  "icon/icon-16.png",
  "icon/icon-32.png",
  "icon/icon-48.png",
  "icon/icon-128.png",
];

const TARGETS = {
  firefox: { manifest: "manifest.firefox.json", background: "background.firefox.js" },
  chrome: { manifest: "manifest.chrome.json", background: "background.chrome.js" },
};

function build(name, { zip } = {}) {
  const { manifest, background } = TARGETS[name];
  const out = join(root, "dist", name);

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  for (const file of SHARED) {
    const dest = join(out, file);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(src, file), dest);
  }
  copyFileSync(join(src, background), join(out, "background.js"));
  copyFileSync(join(root, manifest), join(out, "manifest.json"));

  console.log(`built dist/${name}`);
  if (zip) zipTarget(name, out);
}

// Zip the contents of the build dir (so manifest.json sits at the archive root,
// as the stores require). Uses the system `zip`.
function zipTarget(name, out) {
  const zipPath = join(root, "dist", `imgur-proxy-${name}.zip`);
  rmSync(zipPath, { force: true });
  try {
    execFileSync("zip", ["-r", "-X", "-q", zipPath, "."], { cwd: out });
  } catch (e) {
    console.error("zip failed (is the `zip` CLI installed?):", e.message);
    process.exit(1);
  }
  console.log(`zipped dist/imgur-proxy-${name}.zip`);
}

const args = process.argv.slice(2);
const zip = args.includes("--zip");
const targetArgs = args.filter((a) => !a.startsWith("--"));
const targets = targetArgs.length ? targetArgs : Object.keys(TARGETS);
for (const t of targets) {
  if (!TARGETS[t]) {
    console.error(`unknown target: ${t} (expected firefox or chrome)`);
    process.exit(1);
  }
  build(t, { zip });
}
