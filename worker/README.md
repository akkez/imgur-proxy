# Imgur Proxy relay

This Cloudflare Worker handles videos, posts, galleries and search.

From the repository root, run `npm ci`, then `npx wrangler login`.
Choose a Worker name in `worker/wrangler.toml` and run `npm run deploy`.
To use your own Imgur client ID, set the Worker variable `IMGUR_CLIENT_ID`.

In the extension’s advanced settings, enable the relay, paste the deployed HTTPS URL into **Cloudflare Worker URL** and click **Save**.
