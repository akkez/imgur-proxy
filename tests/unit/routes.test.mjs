import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import worker, { lookup } from "../../worker/index.js";
const engine = vm.runInNewContext(
  fs
    .readFileSync(new URL("../../src/common.js", import.meta.url), "utf8")
    .replace("__RELAY__", "https://api.example") +
    ";({pageAPI,redirectFor,chromeRules,DDG,RELAY,relayOrigin,imageTarget})",
  { URL, console },
);
const rules = engine.chromeRules();
const { DDG, RELAY } = engine;
function chrome(url, type, list = rules) {
  for (const { condition, action } of list) {
    const regex = new RegExp(condition.regexFilter, "i");
    if (condition.resourceTypes.includes(type) && regex.test(url)) {
      return action.type === "allow"
        ? undefined
        : url.replace(
            regex,
            action.redirect.regexSubstitution.replaceAll("\\", "$"),
          );
    }
  }
}
for (const [path, target, type = "main_frame"] of [
  ...[
    "K0qfrNT.png",
    "z4d4kWk.jpg",
    "CzXTtJV.jpeg",
    "GlHuw.gif",
    "CzXTtJV.webp",
    "J5LVHEL.jpg",
    "aEFogmG.jpg",
  ].map((file) => [
    "i.imgur.com/" + file,
    DDG + encodeURIComponent("https://i.imgur.com/" + file),
    "image",
  ]),
  ...["p.", "img.", "", "i."].map((prefix) => [
    prefix + "imgur.com/CzXTtJV.jpg",
    DDG + encodeURIComponent("https://i.imgur.com/CzXTtJV.jpg"),
    "image",
  ]),
  [
    "i.imgur.com/CzXTtJV",
    DDG + encodeURIComponent("https://i.imgur.com/CzXTtJV.jpg"),
  ],
  [
    "i.stack.imgur.com/KnO3v.jpg",
    DDG + encodeURIComponent("https://i.stack.imgur.com/KnO3v.jpg"),
    "image",
  ],
  ...[
    "i.imgur.com/CzXTtJV.jpg?w=300&h=225",
    "i.stack.imgur.com/KnO3v.jpg?s=64&g=1",
  ].map((path) => [path, DDG + encodeURIComponent("https://" + path), "image"]),
  ["i.imgur.com/1VkpwcL.mp4", RELAY + "/1VkpwcL.mp4", "media"],
  ["i.imgur.com/1VkpwcL.gifv", RELAY + "/1VkpwcL.gifv"],
  ["m.imgur.com/a/0gqRnTf", RELAY + "/a/0gqRnTf"],
  ["imgur.com/a/0gqRnTf/embed?pub=true", RELAY + "/a/0gqRnTf/embed"],
  ...[
    "",
    "CzXTtJV",
    "a/0gqRnTf",
    "gallery/1LklDUr",
    "gallery/title-1LklDUr",
    "search?q=cat",
    "r/aww",
    "t/aww",
    "user/imgur",
  ].map((p) => ["imgur.com/" + p, RELAY + "/" + p]),
  ["imgur.com/upload"],
  ["imgur.com/login"],
  ["api.imgur.com/3/gallery"],
  ["imgur.com.example.com/foo.jpg"],
]) {
  test(path + " " + type, () => {
    const url = "https://" + path;
    const view = target?.startsWith(RELAY) && !target.match(/\.(gifv|mp4)$/);
    assert.equal(
      engine.redirectFor({ type, url, method: "GET" }),
      view ? undefined : target,
    );
    assert.equal(chrome(url, type), view ? undefined : target);
    const api = engine.pageAPI(url);
    assert.equal(
      api,
      view
        ? target.replace(RELAY, RELAY + "/v1") +
            (lookup(new URL(target)).single ? "?meta=1" : "")
        : undefined,
    );
    if (api) assert.ok(lookup(new URL(api)));
  });
}
test("FF preserves query; Chrome omits unknown image options", () => {
  const url = "https://i.imgur.com/abcde.png?custom=200";
  assert.equal(
    engine.redirectFor({ url, type: "image", method: "GET" }),
    DDG + encodeURIComponent(url),
  );
  assert.equal(
    chrome(url, "image"),
    DDG + encodeURIComponent(url.split("?")[0]),
  );
  assert.equal(
    engine.redirectFor({ url, type: "image", method: "POST" }),
    undefined,
  );
});
const call = (path, init) =>
  worker.fetch(new Request("https://example.org" + path, init), {}, {});
test("no arbitrary upstream, image or write requests", async () => {
  for (const path of [
    "/a/abcde%2Fetc",
    "/foo.jpg",
    "/abcde.png",
    "/https://example.com",
    "/upload",
  ])
    assert.equal((await call(path)).status, 404);
  assert.equal((await call("/", { method: "POST" })).status, 405);
});
test("range request and gifv normalization", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://i.imgur.com/1VkpwcL.mp4");
    assert.equal(init.headers.Range, "bytes=0-4");
    return new Response("video", {
      status: 206,
      headers: {
        "Content-Type": "video/mp4",
        "Content-Range": "bytes 0-4/100",
      },
    });
  });
  const res = await call("/1VkpwcL.gifv", { headers: { Range: "bytes=0-4" } });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("content-range"), "bytes 0-4/100");
  assert.equal(await res.text(), "video");
});
test("album returns typed metadata, no executable HTML", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      title: "<script>alert(1)</script>",
      media: [
        { id: "abcde", ext: "jpg" },
        { id: "vwxyz", ext: "mp4" },
      ],
    }),
  );
  const res = await call("/a/abcde");
  assert.match(res.headers.get("content-type"), /application\/json/);
  const data = await res.json();
  assert.deepEqual(
    data.items.map((m) => m.kind),
    ["image", "video"],
  );
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=600");
});
test("tag feed uses post covers", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      posts: [{ id: "12345", cover_id: "abcde", title: "Kitten" }],
    }),
  );
  const res = await call("/t/aww");
  assert.equal((await res.json()).items[0].cover, "abcde");
});
test("feed batches public tags and posts", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) =>
    String(url).includes("/3/tags")
      ? Response.json({
          data: { tags: [{ name: "news" }, { name: "bad/tag" }] },
        })
      : Response.json([
          { id: "ABCDE", title: "Hi", upvote_count: 376, point_count: 370 },
        ]),
  );
  const res = await call("/v1/");
  const data = await res.json();
  assert.equal(data.items[0].title, "Hi");
  assert.deepEqual(Object.keys(data.items[0]).sort(), [
    "cover",
    "id",
    "link",
    "title",
  ]);
  assert.ok(!("post" in data));
  assert.deepEqual(data.tags, ["news"]);
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=300");
});
test("skip unrelated query data", () => {
  assert.equal(
    engine.pageAPI("https://imgur.com/search?ref=site&q=cat&page=3#result"),
    RELAY + "/v1/search?q=cat&page=3",
  );
});
test("single post exposes actual upvotes and optional public metadata", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      account: { username: "author" },
      view_count: 0,
      created_at: "2026-12-25T16:25:22Z",
      upvote_count: 376,
      point_count: 370,
      comment_count: 44,
      media: [{ id: "abcde", ext: "jpeg" }],
    }),
  );
  const data = await (await call("/v1/gallery/abcde")).json();
  assert.deepEqual(data.post, {
    author: "author",
    views: 0,
    createdAt: "2026-12-25T16:25:22Z",
    upvotes: 376,
    points: 370,
  });
});
test("video URLs never go to the image proxy", () => {
  for (const ext of ["mp4", "webm", "gifv"]) {
    for (const type of ["media", "main_frame", "xmlhttprequest", "image"]) {
      const url = "https://i.imgur.com/1VkpwcL." + ext + "?preview=.webp";
      const target = type === "image" ? undefined : RELAY + "/1VkpwcL." + ext;
      assert.equal(engine.redirectFor({ method: "GET", type, url }), target);
      assert.equal(chrome(url, type), target);
    }
  }
});
test("relay switch keeps images and sends direct video frames to the post page", () => {
  const off = { relayUrl: RELAY, useRelay: false };
  assert.equal(
    engine.redirectFor(
      {
        url: "https://i.imgur.com/CzXTtJV.jpg",
        type: "image",
        method: "GET",
      },
      off,
    ),
    DDG + encodeURIComponent("https://i.imgur.com/CzXTtJV.jpg"),
  );
  assert.equal(
    engine.redirectFor(
      {
        url: "https://i.imgur.com/1VkpwcL.mp4?x=1",
        type: "main_frame",
        method: "GET",
      },
      off,
    ),
    "https://imgur.com/1VkpwcL",
  );
  assert.equal(
    engine.redirectFor(
      {
        url: "https://i.imgur.com/1VkpwcL.gifv",
        type: "sub_frame",
        method: "GET",
      },
      off,
    ),
    "https://imgur.com/1VkpwcL",
  );
  for (const type of ["media", "xmlhttprequest", "image"]) {
    assert.equal(
      engine.redirectFor(
        { url: "https://i.imgur.com/1VkpwcL.mp4", type, method: "GET" },
        off,
      ),
      undefined,
    );
  }
});
test("Chrome rules drop relay targets and leave images on DuckDuckGo", () => {
  const off = engine.chromeRules(RELAY, false);
  assert.ok(!off.some((rule) => JSON.stringify(rule).includes(RELAY + "/")));
  assert.equal(
    chrome("https://i.imgur.com/CzXTtJV.jpg", "image", off),
    DDG + encodeURIComponent("https://i.imgur.com/CzXTtJV.jpg"),
  );
  assert.equal(
    chrome("https://i.imgur.com/1VkpwcL.mp4", "main_frame", off),
    "https://imgur.com/1VkpwcL",
  );
  assert.equal(
    chrome("https://i.imgur.com/1VkpwcL.gifv", "sub_frame", off),
    "https://imgur.com/1VkpwcL",
  );
  assert.equal(
    chrome("https://i.imgur.com/1VkpwcL.mp4", "media", off),
    undefined,
  );
});
test("feed pages reuse tags without a second tags API call", async (t) => {
  const entries = new Map(),
    pending = [];
  const old = globalThis.caches;
  globalThis.caches = {
    default: {
      async match(req) {
        return entries.get(req.url)?.clone();
      },
      async put(req, res) {
        entries.set(req.url, res);
      },
    },
  };
  t.after(() => {
    if (old === undefined) delete globalThis.caches;
    else globalThis.caches = old;
  });
  let tags = 0,
    feeds = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (String(url).includes("/3/tags")) {
      tags++;
      return Response.json({ data: { tags: [{ name: "aww" }] } });
    }
    feeds++;
    return Response.json([{ id: "ABCDE" }]);
  });
  for (const n of [0, 1, 1]) {
    const res = await worker.fetch(
      new Request("https://example.org/v1/?page=" + n),
      {},
      { waitUntil: (p) => pending.push(p) },
    );
    await Promise.all(pending);
    assert.deepEqual((await res.json()).tags, ["aww"]);
  }
  assert.equal(tags, 1);
  assert.equal(feeds, 2);
  assert.equal(
    entries
      .get("https://example.org/_cache/popular-tags")
      .headers.get("cache-control"),
    "public, max-age=21600",
  );
});
test("image templates and relay origins are independent", () => {
  const routing = {
    redirectTemplate:
      "https://pictures.example/{hostname.upper}/{urlPath.lower}?q={urlQuery.urlencode}",
    relayUrl: "https://relay.example",
  };
  assert.equal(
    engine.redirectFor(
      {
        url: "https://p.imgur.com/AbCdE.jpg?x=5",
        method: "GET",
        type: "image",
      },
      routing,
    ),
    "https://pictures.example/P.IMGUR.COM/abcde.jpg?q=x%3D5",
  );
  assert.equal(
    engine.redirectFor(
      { url: "https://i.imgur.com/AbCdE.mp4", method: "GET", type: "media" },
      routing,
    ),
    "https://relay.example/AbCdE.mp4",
  );
  assert.equal(
    engine.pageAPI("https://imgur.com/search?q=dogs", routing.relayUrl),
    "https://relay.example/v1/search?q=dogs",
  );
});
test("reject non-web targets, credentials and redirect loops", () => {
  for (const raw of [
    "javascript:alert(0)",
    "https://imgur.com/",
    "https://user:pass@proxy.example/",
    "data:text/html,hi",
  ])
    assert.throws(() => engine.imageTarget("https://i.imgur.com/abc.jpg", raw));
  assert.equal(
    engine.relayOrigin("https://relay.example/"),
    "https://relay.example",
  );
  assert.throws(() => engine.relayOrigin("https://relay.example/foo"));
});
test("feed sorting and pagination preserve the selected order", () => {
  for (const sort of ["hot", "new", "top"]) {
    const url = engine.pageAPI("https://imgur.com/?sort=" + sort + "&page=2");
    const info = lookup(new URL(url));
    assert.equal(info.n, 2);
    assert.ok(info.api.includes("eq:" + sort));
  }
});
test("album counts and post tags use the original response", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async (url) => {
    if (String(url).includes("posts/abcde")) {
      assert.equal(url.searchParams.get("include"), "media,account,tags");
      return Response.json({
        tags: [{ tag: "cats" }, { tag: "bad/path" }],
        media: [{ id: "abcde", ext: "jpg" }],
      });
    }
    return Response.json({
      posts: [{ id: "abcde", media_count: 5 }, { id: "xyzab" }],
    });
  });
  const feed = await (await call("/v1/t/aww")).json();
  assert.equal(feed.items[0].count, 5);
  assert.equal("count" in feed.items[1], false);
  assert.deepEqual((await (await call("/v1/gallery/abcde")).json()).tags, [
    "cats",
  ]);
  assert.equal(mock.mock.calls.length, 2);
});

test("GIF media requests use MP4 only when the relay is enabled", () => {
  for (const useRelay of [true, false]) {
    const relayUrl = "https://relay.example";
    const list = engine.chromeRules(relayUrl, useRelay);
    for (const type of ["media", "image", "main_frame", "sub_frame"]) {
      const url = "https://i.imgur.com/GlHuw.GIF";
      const target =
        type === "media"
          ? useRelay
            ? relayUrl + "/GlHuw.mp4"
            : undefined
          : DDG + encodeURIComponent(url);
      assert.equal(
        engine.redirectFor(
          { type, url, method: "GET" },
          { relayUrl, useRelay },
        ),
        target,
      );
      assert.equal(chrome(url, type, list), target);
    }
  }
  const url = "https://i.imgur.com/VgB8Q16.gif?x=1";
  assert.equal(chrome(url, "media"), RELAY + "/VgB8Q16.mp4");
  assert.equal(
    engine.redirectFor({ type: "media", url, method: "HEAD" }),
    RELAY + "/VgB8Q16.mp4",
  );
});

test("post slugs resolve to the original case-sensitive media ID", () => {
  const slug = "relaxing-music-cats-VgB8Q16";
  for (const tail of ["", "/", "?x=1", "/embed?pub=true"]) {
    const path = "/" + slug + tail;
    const api = engine.pageAPI("https://imgur.com" + path);
    assert.equal(api, engine.pageAPI("https://imgur.com/VgB8Q16" + tail));
    assert.equal(
      lookup(new URL(RELAY + "/v1" + path)).api,
      "post/v1/media/VgB8Q16?include=media,account",
    );
  }
  assert.equal(
    engine.pageAPI("https://imgur.com/upload/foo-VgB8Q16"),
    undefined,
  );
});
