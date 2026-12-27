// build.mjs — assemble dist/firefox and dist/chrome from src/ and the manifests.
// Usage: node build.mjs [firefox|chrome] [--zip]
//   --zip  also writes dist/imgur-fixer-<target>.zip (manifest at the archive
//          root, ready to upload to the Firefox / Chrome store).
import {
  readFileSync,
  readdirSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  copyFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, "src");

const relay = new URL(
  process.env.RELAY_URL || "https://api.imgur-relay.workers.dev",
);
if (
  relay.href !== relay.origin + "/" ||
  !(relay.protocol === "https:" || relay.origin === "http://127.0.0.1:8787")
)
  throw Error("Expected HTTPS relay origin");
console.log("Relay:", relay.origin);
const SHARED = [
  "common.js",
  "viewer.js",
  "archive.html",
  "archive.js",
  "archive-worker.js",
  "options.html",
  "options.css",
  "options.js",
  "routes.svg",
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
  firefox: {
    manifest: "manifest.firefox.json",
    background: "background.firefox.js",
  },
  chrome: {
    manifest: "manifest.chrome.json",
    background: "background.chrome.js",
  },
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
  const zipLib = join(root, "node_modules/@zip.js/zip.js");
  copyFileSync(join(zipLib, "dist/zip-native.js"), join(out, "zip.js"));
  copyFileSync(join(zipLib, "LICENSE"), join(out, "zip-LICENSE.txt"));
  const css = JSON.stringify(readFileSync(join(src, "viewer.css"), "utf8"));
  const nav = readFileSync(join(src, "gallery-nav.js"), "utf8");
  for (const name of ["viewer.js", "archive-worker.js"]) {
    const file = join(out, name);
    const script = readFileSync(file, "utf8")
      .replace("__VIEWER_CSS__", () => css)
      .replace("__GALLERY_NAV__;", () =>
        name === "viewer.js" ? nav : JSON.stringify(nav) + ";",
      );
    writeFileSync(file, script);
  }
  const engine = join(out, "common.js");
  writeFileSync(
    engine,
    readFileSync(engine, "utf8").replace("__RELAY__", relay.origin),
  );
  writeFileSync(
    join(out, "background.js"),
    readFileSync(join(src, background), "utf8") +
      "\n" +
      readFileSync(join(src, "activity.js"), "utf8"),
  );
  copyFileSync(join(root, manifest), join(out, "manifest.json"));

  console.log(`built dist/${name}`);
  if (zip) zipTarget(name, out);
}

function zipTarget(name, out) {
  const zipPath = join(root, "dist", `imgur-fixer-${name}.zip`);
  rmSync(zipPath, { force: true });
  if (process.platform === "win32")
    execFileSync("tar.exe", ["-a", "-cf", zipPath, ...readdirSync(out)], {
      cwd: out,
    });
  else execFileSync("zip", ["-X", "-q", "-r", zipPath, "."], { cwd: out });
  if (name === "firefox") copyFileSync(zipPath, zipPath.replace(/zip$/, "xpi"));
  console.log(`zipped dist/imgur-fixer-${name}.zip`);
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

if (zip) {
  const files = targets
    .flatMap((name) =>
      name === "firefox"
        ? ["imgur-fixer-firefox.zip", "imgur-fixer-firefox.xpi"]
        : ["imgur-fixer-chrome.zip"],
    )
    .sort();
  const lines = files.map((file) => {
    const hash = createHash("sha256")
      .update(readFileSync(join(root, "dist", file)))
      .digest("hex");
    return `${hash}  ${file}`;
  });
  writeFileSync(join(root, "dist", "SHA256SUMS.txt"), lines.join("\n") + "\n");
}
