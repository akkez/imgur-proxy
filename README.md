# Imgur Proxy

Unblocks Imgur videos, photos and galleries. Privacy-focused, with minimal
permissions.

- Videos, photos, posts, galleries, feeds, tags, profiles and search load
  through DuckDuckGo and Cloudflare.
- When Imgur serves the regional block on a page, the extension replaces it
  with its own viewer.
- On other websites, embedded Imgur content is unblocked per site, or on all
  sites, from the toolbar popup.
- Only `imgur.com` access is requested by default; other sites are opt-in.
- Advanced settings let you change the relay URL (both browsers) and the image
  URL template (Firefox only).

## Install

- **Firefox:** [Add to Firefox](https://addons.mozilla.org/firefox/addon/imgur-proxy/)
  or load `dist/firefox/manifest.json` from
  `about:debugging#/runtime/this-firefox`.
- **Chrome:** [Add to Chrome](https://chromewebstore.google.com/detail/imgur-proxy/hmamlkfkaeadmjggdnihibjbegefeaga)
  or load `dist/chrome` unpacked from `chrome://extensions` (enable Developer
  mode first).

`node build.mjs --zip` writes the store archives to `dist/`:
`imgur-proxy-firefox.xpi`, `imgur-proxy-firefox.zip` and
`imgur-proxy-chrome.zip`.

## Build

Node.js 22+ is needed. Building and testing the extension have no npm
dependencies, so `npm install` is not required for these:

```sh
npm test             # unit tests from tests/unit
npm run build        # dist/firefox + dist/chrome
npm run zip          # both store archives + dist/SHA256SUMS.txt
npm run zip:firefox
npm run zip:chrome
```

The build uses `https://api.imgur-relay.workers.dev` by default. For another
relay:

```sh
RELAY_URL=https://relay.example node build.mjs --zip
```

Only an HTTPS origin is accepted (`http://127.0.0.1:8787` is allowed for local
development).

### Tests

Unit tests live in `tests/unit` and run with `npm test`. They do not need a
browser or network access.

The Chrome smoke test lives in `tests/smoke`. It loads the built extension into
Chromium and checks the real popup, options, image redirect and video relay:

```sh
npm install
npx playwright install chromium
npm run build:chrome
npm run test:smoke:chrome
```

Set `CHROME=/path/to/chrome` to use an installed Chrome instead.

### Relay Worker

`worker/` is the Cloudflare Worker behind `https://api.imgur-relay.workers.dev`.
It serves page data under `/v1/...` and videos at `/<id>.mp4`, `/<id>.webm`
and `/<id>.gifv`. The Worker root returns the placeholder page
`worker/public/index.html`; its image lives next to it in `worker/public/`.

```sh
npm install
npx wrangler login
npm run dev          # local relay on http://127.0.0.1:8787
npm run deploy       # deploy worker/wrangler.toml
```

The default Imgur client ID is in `worker/config.js`. Set `IMGUR_CLIENT_ID` in
the Worker environment to override it.

### Releases

`.github/workflows/build.yml` runs the unit tests and builds the packages.
Pushing a `v*` tag creates a GitHub Release with
`imgur-proxy-firefox.xpi`, `imgur-proxy-firefox.zip`,
`imgur-proxy-chrome.zip` and `SHA256SUMS.txt`. The Chrome package is the zip
the Chrome Web Store expects; no `.crx` is built.

## Privacy

The extension has no analytics, ads, accounts or telemetry. Requests for Imgur
content go through DuckDuckGo or Cloudflare, which see the URL being loaded and
your IP address, like any proxy. Settings and the image counter stay in your
browser.

The extension only requests access to `imgur.com` by default. Access to other
sites is opt-in, per site or all sites, and is used to redirect embedded Imgur
content.

## Store copy

The manifest description and the store listing text live in
`store-listing.json`.

## Loicense

MIT
