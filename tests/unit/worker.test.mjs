import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../../worker/index.js";
import config from "../../worker/config.js";

test("worker uses the config client ID and allows an env override", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url: new URL(url), headers: init.headers });
    return Response.json({ data: [] });
  });

  const run = (url, env = {}) =>
    worker.fetch(new Request(url), env, { waitUntil() {} });

  const first = await run("https://relay.example/v1/search?q=cat");
  assert.equal(first.status, 200);
  assert.equal(
    calls[0].url.searchParams.get("client_id"),
    config.imgurClientId,
  );
  assert.equal(calls[0].headers.Authorization, "Client-ID " + config.imgurClientId);

  const second = await run("https://relay.example/v1/search?q=cat&page=1", {
    IMGUR_CLIENT_ID: "env-client",
  });
  assert.equal(second.status, 200);
  assert.equal(calls[1].url.searchParams.get("client_id"), "env-client");
  assert.equal(calls[1].headers.Authorization, "Client-ID env-client");
});
