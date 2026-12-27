import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
import * as zip from "@zip.js/zip.js";

const script = fs.readFileSync(
  new URL("../../src/archive-worker.js", import.meta.url),
  "utf8",
);
const entries = ["01-A1234.jpeg", "02-A1234.jpeg", "03-B5678.mp4"].map(
  (name) => ({ name, url: "https://example.org/" + name }),
);
async function run(fetch) {
  const messages = [];
  const self = {};
  vm.runInNewContext(script, {
    __VIEWER_CSS__: "body{}",
    __GALLERY_NAV__: "function galleryNav(){}",
    self,
    fetch,
    zip,
    AbortSignal,
    importScripts() {},
    postMessage(message) {
      messages.push(message);
    },
  });
  const gallery = {
    title: "A < B",
    author: "a/b",
    path: "/gallery/AbCdE",
    items: entries.map(() => ({
      title: '"cat"',
      description: "</script><script>alert(1)</script>",
    })),
  };
  await self.onmessage({ data: { entries, gallery } });
  return messages;
}
test("archive preserves order, duplicate images and original bytes without compression", async () => {
  const messages = await run((url, options) => {
    assert.equal(options.credentials, "omit");
    const video = url.endsWith(".mp4");
    return new Response(new Uint8Array([0, 255, video ? 2 : 1]), {
      headers: { "content-type": video ? "video/mp4" : "image/jpeg" },
    });
  });
  const reader = new zip.ZipReader(new zip.BlobReader(messages.at(-1).blob));
  const files = await reader.getEntries();
  const page = files.pop();
  assert.equal(page.filename, "index.html");
  const html = await page.getData(new zip.TextWriter());
  assert.match(html, /A &lt; B/);
  assert.match(html, /user\/a%2Fb/);
  assert.match(html, /&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>alert|example\.org/);
  assert.match(html, /<video [^>]*src="03-B5678.mp4"/);
  assert.match(html, /<img [^>]*src="01-A1234.jpeg"/);
  assert.deepEqual(
    files.map((f) => f.filename),
    entries.map((e) => e.name),
  );
  for (const [index, file] of files.entries()) {
    assert.equal(file.compressionMethod, 0);
    assert.deepEqual(
      await file.getData(new zip.Uint8ArrayWriter(), { checkSignature: true }),
      new Uint8Array([0, 255, index === 2 ? 2 : 1]),
    );
  }
  await reader.close();
});
test("a partial response or HTML error cannot produce a gallery ZIP", async () => {
  for (const response of [
    new Response("error", { headers: { "content-type": "text/html" } }),
    new Response("partial", {
      status: 206,
      headers: { "content-type": "video/mp4" },
    }),
  ]) {
    const messages = await run(() => response);
    assert.equal(messages.at(-1).error, true);
    assert.ok(!messages.some((m) => m.blob));
  }
});
