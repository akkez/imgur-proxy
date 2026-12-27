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

const common = fs.readFileSync(
  new URL("../../src/common.js", import.meta.url),
  "utf8",
);
test("archive links keep only the gallery or album path and case-sensitive ID", () => {
  const path = vm.runInNewContext(common + ";galleryPath");
  assert.equal(path("/gallery/a-long-title-1LklDUr/"), "/gallery/1LklDUr");
  assert.equal(path("/a/0gqRnTf"), "/a/0gqRnTf");
  assert.equal(path("/gallery/1LklDUr/embed"), "/gallery/1LklDUr");
  for (const invalid of [
    "",
    "/gallery/",
    "/gallery/../abcde",
    "/a/abcde?x",
    "//example.org/a/abcde",
    "/t/abcde",
    "%7B%7D",
  ]) {
    assert.equal(path(invalid), undefined);
  }
});

test("archive refetches metadata from the configured relay and validates all files", async () => {
  const data = {
    single: true,
    title: "Title",
    post: { author: "Alice" },
    items: [
      { id: "abcde", ext: "jpg", description: "description" },
      { id: "fghij", ext: "mp4" },
    ],
  };
  const load = vm.runInNewContext(common + ";fetchGallery", {
    URL,
    AbortSignal,
    fetch: async (url, options) => {
      assert.equal(url, "https://relay.example/v1/a/AbCdE?meta=1");
      assert.equal(options.credentials, "omit");
      return Response.json(data);
    },
  });
  const get = () => load("/a/AbCdE", "https://relay.example");
  const gallery = await get();
  assert.equal(gallery.author, "Alice");
  assert.equal(gallery.items[0].description, "description");
  assert.equal(gallery.items[1].file, "fghij.mp4");
  data.items[1].id = "../file";
  assert.equal(await get(), undefined);
  data.items.pop();
  assert.equal(await get(), undefined);
});
