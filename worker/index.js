// Based on the ImgurPass Cloudflare Worker by kemuriXD,
// substantially reworked for Imgur Fixer by akkez
// https://github.com/kemuriXD/ImgurPass/tree/main/worker (MIT, see LICENSE-ImgurPass).
import config from "./config.js";

function page(info, items, status = 200, tags = []) {
  const { title, single = false, n = 0 } = info;
  return Response.json(
    { title, single, items, tags, page: n, post: info.post },
    {
      status,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control":
          status === 200
            ? "public, max-age=" + (single ? 600 : 300)
            : "no-store",
      },
    },
  );
}
const IMAGE_EXTS = ["jpg", "jpeg", "png", "gif", "webp", "avif"];
const VIDEO_EXTS = ["mp4", "webm", "gifv"];
function capped(body, max) {
  let seen = 0;
  return body.pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        seen += chunk.byteLength;
        if (seen > max) controller.error(new Error("too large"));
        else controller.enqueue(chunk);
      },
    }),
  );
}

function str(value) {
  return typeof value === "string" ? value : undefined;
}

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** Imgur descriptions can hold HTML; keep the text, one line per paragraph or <br>. */
export function plainText(html) {
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === "#") {
        const code =
          e[1] === "x" || e[1] === "X"
            ? parseInt(e.slice(2), 16)
            : parseInt(e.slice(1), 10);
        return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[<>]/g, "")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function mediaItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const m = raw;
  const id = str(m.id);
  if (!id || !/^[A-Za-z0-9]{5,10}$/.test(id)) return null;

  const mime = (str(m.mime_type) ?? "").toLowerCase();
  const fromUrl = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(str(m.url) ?? "")?.[1];
  const ext = (str(m.ext) ?? fromUrl ?? mime.split("/")[1] ?? "")
    .replace(/^\./, "")
    .toLowerCase();
  const video =
    m.type === "video" || mime.startsWith("video/") || VIDEO_EXTS.includes(ext);
  if (!video && !IMAGE_EXTS.includes(ext)) return null;

  const item = {
    id,
    ext: video ? "mp4" : ext,
    kind: video ? "video" : "image",
  };
  const meta = m.metadata && typeof m.metadata === "object" ? m.metadata : {};
  const title = str(meta.title)?.replace(/\s+/g, " ").trim();
  if (title) item.title = title;
  const description = plainText(str(meta.description) ?? "");
  if (description) item.description = description;
  return item;
}

/** Maps Imgur's post/v1 album, post or media response to the extension's Album. Never throws. */
export function toAlbum(data) {
  const d = data && typeof data === "object" ? data : {};
  const media = Array.isArray(d.media)
    ? d.media.map(mediaItem).filter((m) => m !== null)
    : [];
  return { title: (str(d.title) ?? "").replace(/\s+/g, " ").trim(), media };
}

const idPattern = /^[a-zA-Z0-9]{5,10}$/;
const failure = (status) =>
  new Response("Unavailable (" + status + ")", {
    status,
    headers: { "Cache-Control": "no-store" },
  });
async function gifBody(body) {
  if (!body) return null;
  const reader = body.getReader();
  const prefix = [];
  let signature = "";
  while (signature.length < 6) {
    const { value, done } = await reader.read();
    if (done) return null;
    prefix.push(value);
    signature += String.fromCharCode(
      ...value.subarray(0, 6 - signature.length),
    );
  }
  if (signature !== "GIF87a" && signature !== "GIF89a") {
    await reader.cancel();
    return null;
  }
  return new ReadableStream({
    start(controller) {
      for (const chunk of prefix) controller.enqueue(chunk);
    },
    async pull(controller) {
      const { value, done } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

async function mediaFile(request, id, ext) {
  const gif = ext === "gif";
  const range = gif ? null : request.headers.get("Range");
  if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return failure(416);
  const upstream = await fetch(
    "https://i.imgur.com/" + id + "." + (ext === "gifv" ? "mp4" : ext),
    {
      method: request.method,
      redirect: "manual",
      headers: range ? { Range: range } : {},
    },
  );
  if (![200, 206].includes(upstream.status))
    return failure(
      [404, 410, 416, 429].includes(upstream.status) ? upstream.status : 502,
    );
  const mime = upstream.headers.get("Content-Type") || "";
  if (gif) {
    if (upstream.status !== 200 || !/^image\/gif(?:;|$)/i.test(mime))
      return failure(404);
  } else if (!/^video\/(mp4|webm)\b/i.test(mime)) return failure(502);
  const headers = new Headers({
    "Content-Type": mime,
    "Accept-Ranges": gif ? "none" : "bytes",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "public, max-age=86400",
    "X-Content-Type-Options": "nosniff",
  });
  const size = upstream.headers.get("Content-Length");
  const cap = 50 * 1024 * 1024;
  if (Number(size) > cap) return failure(413);
  if (size) headers.set("Content-Length", size);
  if (upstream.status === 206) {
    const contentRange = upstream.headers.get("Content-Range");
    if (!contentRange) return failure(502);
    headers.set("Content-Range", contentRange);
  }
  let body = upstream.body;
  if (gif && request.method === "GET") {
    body = await gifBody(body);
    if (!body) return failure(404);
  }
  return new Response(body && !size ? capped(body, cap) : body, {
    headers,
    status: upstream.status,
  });
}

export function lookup(url) {
  const path = url.pathname
    .replace(/^\/v1(?=\/)/, "")
    .replace(/\/$/, "")
    .replace(/\/embed$/, "");
  const q = (url.searchParams.get("q") || "").trim().slice(0, 120);
  const n = Math.max(
    0,
    Math.min(100, parseInt(url.searchParams.get("page")) || 0),
  );
  const match = /^\/(a|gallery|t|r|user)\/([\w-]{1,120})$/i.exec(path);
  const kind = match?.[1].toLowerCase(),
    name = match?.[2];
  const id = (name || path.slice(1)).split("-").pop();
  if (
    (kind === "gallery" ||
      kind === "a" ||
      (/^\/(?:[\w-]{1,120}-)?[a-zA-Z0-9]+$/.test(path) &&
        !/^\/(search|upload|account|login|signin|logout|register|settings|oauth2|authorize)$/i.test(
          path,
        ))) &&
    idPattern.test(id)
  ) {
    const endpoint =
      kind === "gallery" ? "posts" : kind === "a" ? "albums" : "media";
    return {
      api:
        "post/v1/" +
        endpoint +
        "/" +
        id +
        "?include=media,account" +
        (kind === "gallery" ? ",tags" : ""),
      single: true,
      title: id,
    };
  }
  const sort = url.searchParams.get("sort");
  const section = sort === "new" || sort === "top" ? sort : "hot";
  const order =
    section === "new" ? "-time" : section === "top" ? "-top" : "-viral";
  const window = section === "top" ? "day" : "week";
  const feed =
    "include=cover&sort=" + order + "&filter[window]=" + window + "&page=" + n;
  const list = { path: path || "/", n, q: "" };
  if (!path)
    return {
      ...list,
      title:
        section === "new"
          ? "Newest posts"
          : section === "top"
            ? "Top today"
            : "Popular now",
      api: "post/v1/posts?filter[section]=eq:" + section + "&" + feed,
    };
  if (/^\/search$/i.test(path))
    return {
      ...list,
      title: q ? "Search: " + q : "Search",
      q,
      api: q
        ? "3/gallery/search/top/all/" + n + "?q=" + encodeURIComponent(q)
        : null,
    };
  if (kind === "t")
    return {
      ...list,
      title: "#" + name,
      api: "post/v1/posts/t/" + name + "?" + feed,
    };
  if (kind === "r")
    return {
      ...list,
      title: "r/" + name,
      api: "3/gallery/r/" + name + "/time/" + n,
    };
  if (kind === "user")
    return {
      ...list,
      title: "@" + name,
      api:
        "3/account/" + name + "/submissions/" + n + "/newest?album_previews=1",
    };
}
async function popularTags(client, origin, ctx) {
  const cache = globalThis.caches?.default;
  const key = new Request(origin + "/_cache/popular-tags");
  if (cache) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) return hit.json();
  }
  const tags = await fetchTags(client);
  if (cache && tags.length) {
    const value = Response.json(tags, {
      headers: { "Cache-Control": "public, max-age=21600" },
    });
    ctx.waitUntil(cache.put(key, value).catch(() => {}));
  }
  return tags;
}
async function fetchTags(client) {
  try {
    const response = await fetch(
      "https://api.imgur.com/3/tags?client_id=" + encodeURIComponent(client),
      {
        headers: { Authorization: "Client-ID " + client },
        redirect: "manual",
        signal: AbortSignal.timeout(4000),
      },
    );
    if (!response.ok) return [];
    const data = await new Response(capped(response.body, 1024 * 1024)).json();
    return (data.data?.tags || [])
      .map((tag) => tag.name)
      .filter(
        (name) =>
          typeof name === "string" && /^[a-zA-Z0-9_-]{1,32}$/.test(name),
      )
      .slice(0, 6);
  } catch {
    return [];
  }
}
function cards(data) {
  const items = data?.posts ?? data?.data?.items ?? data?.data ?? data;
  if (!Array.isArray(items)) throw Error("Invalid listing");
  return items.flatMap((item) => {
    const id = item?.id,
      cover = item?.cover?.id || item?.cover_id || item?.cover || id;
    if (!id || !idPattern.test(id) || !idPattern.test(cover) || item.nsfw)
      return [];
    const count =
      item.media_count ??
      item.images_count ??
      item.image_count ??
      item.media?.length;
    return [
      {
        count: Number.isSafeInteger(count) && count > 1 ? count : undefined,
        id,
        cover,
        title: str(item.title) || id,
        link: (item.is_album === false ? "/" : "/gallery/") + id,
      },
    ];
  });
}
function postInfo(data) {
  const author = data.account?.username;
  const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : undefined);
  return {
    author:
      typeof author === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(author)
        ? author
        : undefined,
    views: count(data.view_count),
    upvotes: count(data.upvote_count),
    points: Number.isSafeInteger(data.point_count)
      ? data.point_count
      : undefined,
    createdAt:
      typeof data.created_at === "string" &&
      Number.isFinite(Date.parse(data.created_at))
        ? data.created_at
        : undefined,
  };
}
async function render(url, env, ctx) {
  const info = lookup(url);
  if (!info) return failure(404);
  if (!info.api) return page(info, []);
  const upstream = new URL("https://api.imgur.com/" + info.api);
  const client = env.IMGUR_CLIENT_ID || config.imgurClientId;
  upstream.searchParams.set("client_id", client);
  const headers = { Accept: "application/json" };
  if (info.api.startsWith("3/")) headers.Authorization = "Client-ID " + client;
  const tags = info.path === "/" ? popularTags(client, url.origin, ctx) : [];
  const res = await fetch(upstream, {
    redirect: "manual",
    headers,
    signal: AbortSignal.timeout(12000),
  });
  if (res.status !== 200)
    return page(
      info,
      [],
      [403, 404, 429].includes(res.status) ? res.status : 502,
    );
  const data = await new Response(capped(res.body, 2 * 1024 * 1024)).json();
  if (!info.single) return page(info, cards(data), 200, await tags);
  const album = toAlbum(data);
  if (!album.media.length) {
    const item = mediaItem(data);
    if (item) album.media.push(item);
  }
  return page(
    { ...info, title: album.title || info.title, post: postInfo(data) },
    album.media,
    album.media.length ? 200 : 404,
    Array.isArray(data.tags)
      ? data.tags
          .map((t) => t?.tag || t?.name)
          .filter(
            (t) => typeof t === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(t),
          )
      : [],
  );
}
export default {
  async fetch(request, env, ctx) {
    if (!["GET", "HEAD"].includes(request.method))
      return new Response(null, {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
    const url = new URL(request.url);
    const m = /^\/([a-z0-9]{5,11})\.(mp4|webm|gifv|gif)$/i.exec(url.pathname);
    try {
      const cache = globalThis.caches?.default;
      const cacheURL = new URL(url);
      if (!m) cacheURL.searchParams.set("schema", "post3");
      const key = new Request(cacheURL, {
        headers:
          m && m[2].toLowerCase() !== "gif"
            ? request.headers.has("Range")
              ? { Range: request.headers.get("Range") }
              : {}
            : {},
      });
      let response = await cache?.match(key);
      if (!response) {
        response = m
          ? await mediaFile(request, m[1], m[2].toLowerCase())
          : await render(url, env, ctx);
        if (
          cache &&
          request.method === "GET" &&
          response.status === 200 &&
          !request.headers.has("Range")
        )
          ctx.waitUntil(cache.put(key, response.clone()).catch(() => {}));
      }
      return request.method === "HEAD"
        ? new Response(null, response)
        : response;
    } catch {
      return m
        ? failure(502)
        : page(lookup(url) || { title: "Imgur" }, [], 502);
    }
  },
};
