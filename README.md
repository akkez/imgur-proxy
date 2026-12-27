# Imgur Fixer

Unblocks imgur.com media in regions where Imgur is blocked. Privacy-focused, with minimal permissions.

- [Add to Firefox](https://addons.mozilla.org/en-US/firefox/addon/imgur-fixer/)
- [Add to Chrome](https://chromewebstore.google.com/detail/hmamlkfkaeadmjggdnihibjbegefeaga)

![Embedded Imgur images on Cats blog](docs/images/02-embeds.png)

![Imgur search results for cats](docs/images/03-search.png)

- Proxies images through DuckDuckGo.
- Proxies videos and Imgur’s social features (galleries, posts and search) through a [Cloudflare Worker](worker/README.md).
- Only requests access to `imgur.com` by default.
- Unblocks Imgur embeds on other websites.
  - Choose **Allow on this site** in the toolbar popup to allow just the current site.
  - Choose **Allow on all sites** to skip granting access site by site.
- Configurable Cloudflare relay URL and Imgur image redirect template (Firefox only).

[Privacy policy](PRIVACY.md)

## Build

Run `mise install` with mise activated, or install the Node.js version in [mise.toml](mise.toml) manually.

```sh
npm ci
npm test
npm run build
```

- Firefox — load `dist/firefox/manifest.json` from `about:debugging#/runtime/this-firefox`.
- Chrome — enable Developer mode at `chrome://extensions` and load `dist/chrome` unpacked.

## Popup snapshots

With Chrome and `pngquant` installed, run `npm run popup-states` after editing the popup or the examples in `scripts/popup-states.html`. Commit both generated files in `docs/popup-states/` and any updated example count in `docs/index.html`. Set `CHROME` to use another Chromium executable.

`npm run popup-states -- --check` verifies the committed pair and renders the examples to check for clipping. The checksum covers the source HTML and the committed PNG together so system font differences across platforms do not invalidate a snapshot.

## Loicense

MIT
