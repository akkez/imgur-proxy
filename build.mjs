// build.mjs — assemble dist/firefox and dist/chrome from src/ and the manifests.
// No deps. Usage: node build.mjs [firefox|chrome] [--zip]
//   --zip  also writes dist/imgur-proxy-<target>.zip (manifest at the archive
//          root, ready to upload to the Firefox / Chrome store).
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  copyFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { deflateRawSync } from "node:zlib";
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
  const diagram = readFileSync(join(src, "routes.svg"), "utf8");
  writeFileSync(
    join(out, "images.svg"),
    diagram
      .replace(/<g id="relay"[\s\S]*?<\/g>/, "")
      .replace("320 124", "320 98"),
  );
  const viewer = join(out, "viewer.js");
  writeFileSync(
    viewer,
    readFileSync(viewer, "utf8").replace("__VIEWER_CSS__", () =>
      JSON.stringify(readFileSync(join(src, "viewer.css"), "utf8")),
    ),
  );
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

// ---------------------------------------------------------------------------
// Minimal ZIP writer (deflate or store). Avoids depending on the system `zip`
// CLI, which is missing on some Windows and minimal Linux setups.
// ---------------------------------------------------------------------------
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time:
      (date.getHours() << 11) |
      (date.getMinutes() << 5) |
      (date.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function listFiles(dir, prefix = "") {
  const files = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    const stat = statSync(full);
    if (stat.isDirectory()) files.push(...listFiles(full, rel));
    else if (stat.isFile()) files.push({ full, rel, mtime: stat.mtime });
  }
  return files;
}

function zipBuffer(dir) {
  const files = listFiles(dir).sort((a, b) => a.rel.localeCompare(b.rel));
  if (files.length > 0xffff) throw Error("too many files for a zip archive");
  const local = [];
  const central = [];
  let offset = 0;

  for (const { full, rel, mtime } of files) {
    const data = readFileSync(full);
    const name = Buffer.from(rel, "utf8");
    const deflated = deflateRawSync(data, { level: 9 });
    const stored = deflated.length >= data.length;
    const body = stored ? data : deflated;
    const method = stored ? 0 : 8;
    const sum = crc32(data);
    const { time, date } = dosDateTime(mtime);

    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0); // local file header
    header.writeUInt16LE(20, 4); // version needed
    header.writeUInt16LE(0x0800, 6); // UTF-8 names
    header.writeUInt16LE(method, 8);
    header.writeUInt16LE(time, 10);
    header.writeUInt16LE(date, 12);
    header.writeUInt32LE(sum, 14);
    header.writeUInt32LE(body.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    header.writeUInt16LE(0, 28); // extra field length
    local.push(header, name, body);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); // central directory header
    entry.writeUInt16LE(0x031e, 4); // made by Unix, version 3.0
    entry.writeUInt16LE(20, 6); // version needed
    entry.writeUInt16LE(0x0800, 8); // UTF-8 names
    entry.writeUInt16LE(method, 10);
    entry.writeUInt16LE(time, 12);
    entry.writeUInt16LE(date, 14);
    entry.writeUInt32LE(sum, 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt16LE(0, 30); // extra field length
    entry.writeUInt16LE(0, 32); // comment length
    entry.writeUInt16LE(0, 34); // disk number
    entry.writeUInt16LE(0, 36); // internal attributes
    entry.writeUInt32LE((0o100644 << 16) >>> 0, 38); // -rw-r--r--
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);

    offset += header.length + name.length + body.length;
  }

  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); // end of central directory
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...local, ...central, end]);
}

function zipTarget(name, out) {
  const zipPath = join(root, "dist", `imgur-proxy-${name}.zip`);
  rmSync(zipPath, { force: true });
  try {
    writeFileSync(zipPath, zipBuffer(out));
  } catch (e) {
    console.error("zip failed:", e.message);
    process.exit(1);
  }
  if (name === "firefox") copyFileSync(zipPath, zipPath.replace(/zip$/, "xpi"));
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

if (zip) {
  const files = targets
    .flatMap((name) =>
      name === "firefox"
        ? ["imgur-proxy-firefox.zip", "imgur-proxy-firefox.xpi"]
        : ["imgur-proxy-chrome.zip"],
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
