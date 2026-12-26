<p align="center">
  <img src="src/icon/icon-128.png" width="80" height="80" alt="Imgur Proxy">
</p>

# Imgur Proxy

View Imgur images, videos and galleries in regions where Imgur is blocked.

- [Add to Firefox](https://addons.mozilla.org/firefox/addon/imgur-proxy/)
- [Add to Chrome](https://chromewebstore.google.com/detail/imgur-proxy/hmamlkfkaeadmjggdnihibjbegefeaga)

![Embedded Imgur images on Cats blog](docs/images/02-embeds.png)

![Imgur search results for cats](docs/images/03-search.png)

- Proxies images through DuckDuckGo.
- Proxies videos and Imgur’s social features (galleries, posts and search) through a [Cloudflare Worker](worker/README.md).
- Only requests access to `imgur.com` by default.
- Unblocks Imgur embeds on other websites.
  - Choose **Unblock media** in the toolbar popup to allow just the current site.
  - Choose **Allow on all sites** to skip granting access site by site.
- Configurable Cloudflare relay URL and Imgur image redirect template (Firefox only).

[Privacy policy](PRIVACY.md)

## Build

Node.js 22+. No `npm install` needed.

```sh
npm test
npm run zip
```

- Firefox — load `dist/firefox/manifest.json` from `about:debugging#/runtime/this-firefox`.
- Chrome — enable Developer mode at `chrome://extensions` and load `dist/chrome` unpacked.

## Loicense

MIT
