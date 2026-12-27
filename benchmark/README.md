# imgur benchmark

Run from this folder with Python (`mise install` in this folder) and Firefox installed. The sample uses Chrome for Testing and Firefox. Selenium Manager can fetch Chrome for Testing and matching drivers on first use. The reference run used Python 3.13, Chrome for Testing 156.0.8078.4 and Firefox 162.0.1 on macOS arm64.

## Quick start

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python run.py
```

On Windows use `.venv\Scripts\python.exe` instead of `.venv/bin/python`. Only macOS arm64 has been tested. To use local tools, set absolute paths in CHROME_BINARY (Chrome for Testing), CHROMEDRIVER, FIREFOX_BINARY and GECKODRIVER. Set both paths for a browser when using a local driver.

The default sample compares a clean profile with Imgur Fixer 1.4 granted access only to the benchmark site in each browser. Use `--browser chrome` or `--browser firefox` to run one. Open the printed report.html path to inspect scores, screenshots and page destinations.

## Full comparison

```sh
.venv/bin/python run.py --suite full --prepare-only
.venv/bin/python run.py --suite full --cached-only --require-uk
```

The first command fetches and verifies 28 packages without running them. The second plans 39 profiles including two controls and alternate permission grants. Remove `--require-uk` to measure your own region. With this flag the runner checks the Cloudflare trace for GB and Cloudflare WARP off. Browser automation uses direct connections and bypasses browser proxy settings.

The full suite executes third-party extensions with their declared permissions in temporary profiles. Use a disposable test machine or VM. Firefox automation uses privileged browser context for temporary permission grants. Chrome loads unpacked packages and temporarily adds the test origin to a copy of the manifest, then restores the original and reloads it. These checks do not test native consent dialogs.

## Inputs

The sample pins the Chrome Web Store CRX and Firefox Add-ons XPI for Imgur Fixer 1.4 by file URL and SHA-256. The published scores used GitHub release archives. Their code and assets match the store builds byte for byte. The archives differ in store metadata, manifest formatting and Chrome’s update URL.

Keep a copy of `cache/c25.crx` and `cache/f25.xpi` after running `--prepare-only` in case a store removes its file. If you cached the GitHub builds, use a fresh directory with `--cache cache/store` for both preparation and replay.

packages.json identifies the original download URLs, versions and SHA-256 hashes. No extensions, drivers or browsers are included. Packages must match the recorded hash before extraction. A store can replace or remove a package. Missing or mismatched builds are skipped, listed in the report and cause a nonzero exit. To use an archived original, put it in cache/ under the key in packages.json, for example c1.crx or f10.xpi. ZIP files are accepted too. Use `--cache PATH` for another directory. The cached-only flag applies to extensions. The live page, media, proxies and browser provisioning still require network access.

The runner checks the SHA-256 of https://akkez.github.io/imgur-fixer/media-tests/ before starting browsers. Each profile loads 39 items, scrolls the page, refreshes, then opens 15 links. The score uses the refreshed board. Videos are a subset of media. A page counts when it contains a qualifying image or video element and lacks a known error title. A mirror or single image can count. Check the album and search PNGs for context.

Runs are stored under runs/ in UTC. Inspect plan.json for profile keys and skipped builds. Each pairs/ subfolder contains the two loads of one profile, network logs, browser version, screenshots and navigation results. The HTML is a local score report. Static feature classifications from the comparison page are not recomputed. Hosts, caches, availability, timing and location can change results. Review logs before sharing them.
