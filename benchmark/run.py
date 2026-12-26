"""Reproduce the Imgur media and navigation tests in temporary profiles."""

import argparse
import hashlib
import html
import io
import json
import os
import ssl
import subprocess
import sys
import urllib.request
import zipfile
from datetime import UTC, datetime
from pathlib import Path

import certifi

ROOT = Path(__file__).resolve().parent
PACKAGES = json.loads((ROOT / "packages.json").read_text(encoding="utf-8"))
BOARD = "https://akkez.github.io/imgur-proxy/media-tests/"
BOARD_SHA = "2534f99f4c3f358334a4c597a121151e1fcb38280de645a8be63e5cff6124910"
LIMIT = 64 * 1024 * 1024


def download(url):
    with urllib.request.urlopen(
        url, timeout=45, context=ssl.create_default_context(cafile=certifi.where())
    ) as response:
        if not response.url.startswith("https://"):
            raise ValueError("Expected HTTPS")
        data = response.read(LIMIT + 1)
        if len(data) > LIMIT:
            raise ValueError("Download exceeds 64 MiB")
        return data


def prepare(key, dest, cache, offline):
    item = PACKAGES[key]
    local = next(
        (
            cache / (key + ext)
            for ext in (".xpi", ".crx", ".zip")
            if (cache / (key + ext)).is_file()
        ),
        None,
    )
    if offline and not local:
        raise FileNotFoundError("No cached package")
    data = local.read_bytes() if local else download(item["url"])
    if hashlib.sha256(data).hexdigest() != item["sha256"]:
        raise ValueError("SHA-256 mismatch, expected version " + item["version"])
    with zipfile.ZipFile(io.BytesIO(data)) as package:
        if sum(entry.file_size for entry in package.infolist()) > 128 * 1024 * 1024:
            raise ValueError("Expanded package exceeds 128 MiB")
        folder = dest / key
        folder.mkdir()
        for entry in package.infolist():
            path = folder / entry.filename
            if not path.resolve().is_relative_to(folder.resolve()):
                raise ValueError("Invalid archive path")
            if not entry.is_dir():
                path.parent.mkdir(exist_ok=True, parents=True)
                path.write_bytes(package.read(entry))
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8-sig"))
    if manifest["version"] != item["version"]:
        raise ValueError("Version mismatch")
    if key.startswith("f"):
        (dest / (key + ".xpi")).write_bytes(data)
    if not local:
        cache.mkdir(exist_ok=True, parents=True)
        (cache / (key + (".crx" if key.startswith("c") else ".xpi"))).write_bytes(data)


def report(dest, jobs, skipped, region):
    rows = []
    for job in jobs:
        path = dest / "pairs" / job
        key = job.split("-")[0]
        item = PACKAGES.get(key, {"name": "No extension", "version": ""})
        mode = {"site": "Test site only", "all": "All sites", "": "As installed"}[
            job.partition("-")[2]
        ]
        browser = "Chrome" if key.startswith("c") else "Firefox"
        try:

            def read(name):
                return json.loads((path / (name + ".json")).read_text(encoding="utf-8"))

            media = read("refresh/media")
            links = read("pages")
            version = read("info")[0]
            if len(media) != 39 or len(links) != 15:
                raise ValueError("Incomplete results")
            scores = [x[0] == "loaded" for x in media]
            videos = sum(scores[10:22]) + scores[33]
            errors = {
                "Content Not Available",
                "Oh noes!",
                "502 Bad Gateway",
                "502",
                "Bad Gateway",
            }
            pages = sum(
                (x[4] > 0 or x[5] > 0) and x[2].strip() not in errors for x in links
            )
            label = html.escape(item["name"] + " " + item["version"])
            rows.append(
                f"<tr><td>{label}<td>{browser} {html.escape(version)}<td>{mode}"
                f'<td><a href="pairs/{job}/refresh/board.png">{sum(scores)}/39</a>'
                f'<td>{videos}/13<td><a href="pairs/{job}/pages.json">{pages}/15</a>'
            )
        except (OSError, ValueError, IndexError) as exc:
            skipped[job] = str(exc)
    notes = "".join(
        f"<li>{html.escape(k)} · {html.escape(v)}" for k, v in skipped.items()
    )
    output = f"""<!doctype html><meta charset="utf-8"><title>imgur benchmark</title>
<style>body{{font:16px system-ui;margin:4%}}table{{border-collapse:collapse}}td,th{{text-align:left;padding:12px;border-bottom:1px solid #ddd}}th{{background:#edf0f3}}</style>
<h1>imgur benchmark</h1><p>{dest.name} UTC · {html.escape(region)} · After refresh</p>
<table><tr><th>Extension<th>Browser<th>Access<th>Media<th>Video<th>Pages
{"".join(rows)}</table><p>Pages include mirrors and viewers. Click a score for the media screenshot or navigation log.</p>
{"<h2>Skipped or incomplete</h2><ul>" + notes + "</ul>" if notes else ""}"""
    (dest / "report.html").write_text(output, encoding="utf-8")
    print(dest / "report.html")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--suite", choices=["sample", "full"], default="sample")
    parser.add_argument(
        "--browser", choices=["chrome", "firefox", "both"], default="both"
    )
    parser.add_argument("--cache", type=Path, default=ROOT / "cache")
    parser.add_argument(
        "--cached-only", action="store_true", help="Never download extension packages"
    )
    parser.add_argument(
        "--prepare-only",
        action="store_true",
        help="Check packages without starting browsers",
    )
    parser.add_argument("--require-uk", action="store_true")
    args = parser.parse_args()
    full = args.suite == "full"
    browsers = "cf" if args.browser == "both" else args.browser[0]
    dest = ROOT / "runs" / datetime.now(UTC).strftime("%Y%m%d-%H%M%S-%f")
    dest.mkdir(parents=True)
    jobs = [b + "0" for b in browsers]
    skipped = {}
    region = "Region not checked"
    if not args.prepare_only:
        board = download(BOARD)
        if hashlib.sha256(board).hexdigest() != BOARD_SHA:
            raise SystemExit(
                "Live test page differs from the benchmark snapshot. No browsers started."
            )
        (dest / "source.html").write_bytes(board)
        if args.require_uk:
            trace = (
                download("https://www.cloudflare.com/cdn-cgi/trace")
                .decode()
                .splitlines()
            )
            if "loc=GB" not in trace or "warp=off" not in trace:
                raise SystemExit("Expected a UK connection with Cloudflare WARP off")
            region = "UK, Cloudflare WARP off"
    for key, item in PACKAGES.items():
        if key[0] not in browsers or (not full and key[1:] != "25"):
            continue
        print(key, item["name"], item["version"], flush=True)
        try:
            prepare(key, dest, args.cache, args.cached_only)
        except Exception as exc:
            skipped[key] = item["name"] + " · " + str(exc)
            print("Skipped", skipped[key])
            continue
        if full:
            jobs.append(key)
            if key in ("c25", "f25", "c26", "f26", "f12"):
                jobs.append(key + "-all")
        if key[1:] in ("25", "26"):
            jobs.append(key + "-site")
    (dest / "plan.json").write_text(
        json.dumps(dict(jobs=jobs, skipped=skipped, region=region), indent=2)
    )
    print(len(jobs), "profiles planned in", dest, flush=True)
    if not args.prepare_only:
        env = dict(os.environ, PYTHONUTF8="1")
        result = subprocess.run(
            [sys.executable, str(ROOT / "browser.py"), *jobs], cwd=dest, env=env
        )
        report(dest, jobs, skipped, region)
        if result.returncode:
            return result.returncode
    return int(bool(skipped))


if __name__ == "__main__":
    sys.exit(main())
