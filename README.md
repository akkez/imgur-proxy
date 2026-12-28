# Imgur Fixer

Unblocks imgur.com media in regions where Imgur is blocked. Privacy-focused, with minimal permissions.

- [Add to Firefox](https://addons.mozilla.org/en-US/firefox/addon/imgur-fixer/)
- [Add to Chrome](https://chromewebstore.google.com/detail/hmamlkfkaeadmjggdnihibjbegefeaga)

<table>
  <tr>
    <td width="50%"><img src="docs/images/geekhack.png" alt="Unblocking embedded Imgur photos on Geekhack in Chrome" /></td>
    <td width="50%"><img src="docs/images/gallery-zip.png" alt="Unblocking an Imgur gallery and downloading it as a ZIP archive in Chrome" /></td>
  </tr>
</table>

- Proxies images through DuckDuckGo.
- Proxies videos and Imgur’s social features (galleries, posts and search) through a [Cloudflare Worker](worker/README.md).
- Saves an entire Imgur gallery as a `.zip` archive.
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

## Loicense

MIT
