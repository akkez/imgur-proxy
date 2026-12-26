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
  assert.equal(
    calls[0].headers.Authorization,
    "Client-ID " + config.imgurClientId,
  );

  const second = await run("https://relay.example/v1/search?q=cat&page=1", {
    IMGUR_CLIENT_ID: "env-client",
  });
  assert.equal(second.status, 200);
  assert.equal(calls[1].url.searchParams.get("client_id"), "env-client");
  assert.equal(calls[1].headers.Authorization, "Client-ID env-client");
});

test("GIF relay streams only original GIFs, including split signatures", async (t) => {
  let mime = "image/gif";
  let data = "GIF89aDATA";
  let status = 200;
  let length;
  const mock = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://i.imgur.com/GlHuw.gif");
    assert.equal(init.redirect, "manual");
    assert.equal(init.headers.Range, undefined);
    const headers = new Headers({ "Content-Type": mime });
    if (length) headers.set("Content-Length", length);
    return new Response(
      init.method === "HEAD"
        ? null
        : new ReadableStream({
            start(controller) {
              for (const part of [
                data.slice(0, 2),
                data.slice(2, 7),
                data.slice(7),
              ])
                controller.enqueue(new TextEncoder().encode(part));
              controller.close();
            },
          }),
      { headers, status },
    );
  });
  const run = (init) =>
    worker.fetch(new Request("https://relay.example/GlHuw.gif", init), {}, {});
  for (data of ["GIF89aDATA", "GIF87aDATA"]) {
    const response = await run({ headers: { Range: "bytes=2-5" } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Content-Type"), "image/gif");
    assert.equal(await response.text(), data);
  }
  assert.equal((await run({ method: "HEAD" })).body, null);
  for (data of ["GIF", "not a gif"]) assert.equal((await run()).status, 404);
  for (mime of ["image/jpeg", "video/mp4", "text/html", "image/png"])
    assert.equal((await run()).status, 404);
  mime = "image/gif";
  status = 429;
  assert.equal((await run()).status, 429);
  status = 200;
  length = "52428801";
  assert.equal((await run()).status, 413);
  assert.equal(mock.mock.calls.length, 11);
});
