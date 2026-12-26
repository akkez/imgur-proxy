# Imgur Proxy relay

This Cloudflare Worker handles videos, posts, galleries and search.

Choose a name in [wrangler.toml](wrangler.toml). From the repository root, run

```sh
npm ci
npx wrangler login
npm run deploy
```

In advanced settings, paste the deployed HTTPS URL into **Cloudflare Worker URL** and click **Save**.

To use your own Imgur client ID, set the Worker variable `IMGUR_CLIENT_ID`.

## Local testing

Run `npm run dev`, then build the extension in another terminal.

```sh
RELAY_URL=http://127.0.0.1:8787 npm run build
```
