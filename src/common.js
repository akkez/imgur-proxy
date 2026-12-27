const browserAPI = globalThis.browser || globalThis.chrome;
const log = (...args) => console.debug("[Imgur Fixer]", ...args);
const warn = console.warn;
const RELAY = "__RELAY__";
const DDG = "https://external-content.duckduckgo.com/iu/?u=";
const DEFAULT_REDIRECT_TEMPLATE = DDG + "{fullUrl.urlencode}";
const DEFAULT_ROUTING = {
  relayUrl: RELAY,
  redirectTemplate: DEFAULT_REDIRECT_TEMPLATE,
  useRelay: true,
};

function parseUrlVars(rawUrl) {
  const url = new URL(rawUrl);
  return {
    fullUrl: rawUrl,
    scheme: url.protocol.replace(/:$/, ""),
    hostname: url.hostname,
    port: url.port,
    host: url.host,
    urlPath: url.pathname.replace(/^\//, ""),
    urlQuery: url.search.replace(/^\?/, ""),
  };
}

// ---------------------------------------------------------------------------
// Replace engine: substitute {name} / {name.filter.filter} tokens in a template.
// Filters are applied left-to-right; an unknown variable or filter is logged and
// resolves to "" / passes the value through unchanged.
// ---------------------------------------------------------------------------
const TEMPLATE_FILTERS = {
  urlencode: (v) => encodeURIComponent(v),
  urldecode: (v) => decodeURIComponent(v),
  lower: (v) => v.toLowerCase(),
  upper: (v) => v.toUpperCase(),
};

const TEMPLATE_TOKEN_RE = /\{([^{}]+)\}/g;

function applyTemplate(template, vars) {
  return template.replace(TEMPLATE_TOKEN_RE, (match, expr) => {
    const parts = expr.split(".").map((p) => p.trim());
    const name = parts[0];
    if (!Object.hasOwn(vars, name)) {
      warn(`unknown template variable "{${expr}}" -> ""`);
      return "";
    }
    let value = String(vars[name] ?? "");
    for (const filterName of parts.slice(1)) {
      const filter =
        Object.hasOwn(TEMPLATE_FILTERS, filterName) &&
        TEMPLATE_FILTERS[filterName];
      if (!filter) {
        warn(`unknown filter ".${filterName}" in "{${expr}}" -> ignored`);
        continue;
      }
      value = filter(value);
    }
    return value;
  });
}

// Render a redirect target for a request URL using a template.
function renderRedirect(rawUrl, template) {
  return applyTemplate(template, parseUrlVars(rawUrl));
}

function proxyURL(raw) {
  const url = new URL(raw);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
    throw Error("Use HTTPS or a local development server.");
  if (url.username || url.password || /(^|\.)imgur\.com$/i.test(url.hostname))
    throw Error(
      "Choose a proxy outside imgur.com without embedded credentials.",
    );
  return url;
}

function relayOrigin(raw) {
  const url = proxyURL(raw);
  if (url.href !== url.origin + "/")
    throw Error(
      "Enter just the Worker origin, without a path, query or fragment.",
    );
  return url.origin;
}

function imageTarget(raw, template) {
  return proxyURL(renderRedirect(raw, template)).href;
}

async function readRouting() {
  const config = await browserAPI.storage.local.get(DEFAULT_ROUTING);
  if (browserAPI.runtime.getManifest().manifest_version === 3)
    config.redirectTemplate = DEFAULT_REDIRECT_TEMPLATE;
  return config;
}

const pages = String.raw`(?:(?:www|m)\.)?imgur\.com`;
const cdn = String.raw`(?:i|p|img)\.imgur\.com`;
const media = "(?:" + pages + "|" + cdn + ")";
const imageTypes = [
  "image",
  "main_frame",
  "sub_frame",
  "xmlhttprequest",
  "other",
];
const frameTypes = ["main_frame", "sub_frame"];
const imageExt = String.raw`\.(?:jpe?g|png|gif|webp|avif|bmp|apng)`;
const file = "[a-zA-Z0-9]+";
const tail = String.raw`(?:\?.*)?$`;
const gifMedia = "^https?://" + media + "/(" + file + ")\\.gif" + tail;
const gifMediaRE = new RegExp(gifMedia, "i");
const routes = [
  {
    host: media,
    path: "(" + file + "\\.(?:mp4|webm|gifv))",
    types: [...frameTypes, "media", "xmlhttprequest"],
  },
  {
    host: media,
    path: "(" + file + imageExt + ")",
    image: "i.imgur.com",
    types: imageTypes,
  },
  {
    host: cdn,
    path: "(" + file + ")",
    image: "i.imgur.com",
    suffix: ".jpg",
    types: imageTypes,
  },
  {
    host: String.raw`i\.stack\.imgur\.com`,
    path: "(" + file + imageExt + ")",
    image: "i.stack.imgur.com",
    types: imageTypes,
  },
].map((r) => ({ ...r, pattern: "^https?://" + r.host + "/" + r.path + tail }));
const excluded =
  "^https?://" +
  pages +
  "/(?:upload|signin|logout|register|account|settings|login|authorize|oauth2)/?" +
  tail;
const skip = new RegExp(excluded, "i");
const rules = routes.map((r) => ({ ...r, re: new RegExp(r.pattern, "i") }));

function pageAPI(raw, relayUrl = RELAY) {
  const u = new URL(raw);
  if (
    !/^https?:$/.test(u.protocol) ||
    !/^(?:(?:www|m)\.)?imgur\.com$/i.test(u.host) ||
    skip.test(raw)
  )
    return;
  const path = u.pathname.replace(
    /^\/[\w-]{1,120}-([a-zA-Z0-9]{5,10})(?=\/(?:embed\/?)?$|$)/i,
    "/$1",
  );
  if (
    !/^\/(?:(?:(?:gallery|a|t|r|user)\/[a-zA-Z0-9_-]+|[a-zA-Z0-9]{5,10})(?:\/embed)?\/?)?$/i.test(
      path,
    )
  )
    return;
  const api = new URL(relayUrl + "/v1" + path);
  if (/^\/search\/?$/i.test(path) && u.searchParams.has("q"))
    api.searchParams.set("q", u.searchParams.get("q").slice(0, 120));
  if (
    /^\/(?:a\/|gallery\/|[a-z0-9]{5,10}\/?$)/i.test(path) &&
    !/^\/search\/?$/i.test(path)
  )
    api.searchParams.set("meta", "1");
  const sort = u.searchParams.get("sort");
  if (
    (path === "/" || /^\/t\//i.test(path)) &&
    (sort === "new" || sort === "top")
  )
    api.searchParams.set("sort", sort);
  const n = u.searchParams.get("page");
  if (n && /^\d{1,3}$/.test(n)) api.searchParams.set("page", n);
  return api.href;
}

function redirectFor(
  { url, type, method },
  {
    relayUrl = RELAY,
    redirectTemplate = DEFAULT_REDIRECT_TEMPLATE,
    useRelay = true,
  } = DEFAULT_ROUTING,
) {
  if (!["GET", "HEAD"].includes(method) || skip.test(url)) return;
  if (type === "media" && useRelay) {
    const gif = gifMediaRE.exec(url);
    if (gif) return relayUrl + "/" + gif[1] + ".mp4";
  }
  for (const rule of rules) {
    if (!rule.types.includes(type)) continue;
    const m = rule.re.exec(url);
    if (!m) continue;
    if (!rule.image) {
      if (!useRelay) {
        // Without the relay, direct video links still make sense as a regular
        // imgur post page. Embedded media is left to the site itself.
        if (!frameTypes.includes(type)) return;
        return "https://imgur.com/" + m[1].replace(/\.(?:mp4|webm|gifv)$/i, "");
      }
      return relayUrl + "/" + m[1];
    }
    const canonical =
      "https://" +
      rule.image +
      "/" +
      m[1] +
      (rule.suffix || "") +
      new URL(url).search;
    try {
      return imageTarget(
        redirectTemplate === DEFAULT_REDIRECT_TEMPLATE ? canonical : url,
        redirectTemplate,
      );
    } catch {
      return;
    }
  }
}

function chromeRules(relayUrl = RELAY, useRelay = true) {
  const condition = {
    requestMethods: ["get", "head"],
    isUrlFilterCaseSensitive: false,
  };
  return [
    {
      id: 1,
      priority: 100,
      action: { type: "allow" },
      condition: {
        ...condition,
        regexFilter: excluded,
        resourceTypes: frameTypes,
      },
    },
    ...[
      ["i.imgur.com", "w", "h"],
      ["i.stack.imgur.com", "s", "g"],
    ].map(([host, first, second], i) => ({
      id: 100 + i,
      priority: 70,
      action: {
        type: "redirect",
        redirect: {
          regexSubstitution:
            DDG +
            encodeURIComponent("https://" + host + "/") +
            "\\1%3F" +
            first +
            "%3D\\2%26" +
            second +
            "%3D\\3",
        },
      },
      condition: {
        ...condition,
        resourceTypes: imageTypes,
        regexFilter:
          "^https?://" +
          host.replaceAll(".", "\\.") +
          "/(" +
          file +
          imageExt +
          ")\\?" +
          first +
          "=([0-9]+)&" +
          second +
          "=([0-9]+)$",
      },
    })),
    ...(useRelay
      ? [
          {
            id: 102,
            priority: 60,
            action: {
              type: "redirect",
              redirect: { regexSubstitution: relayUrl + "/\\1.mp4" },
            },
            condition: {
              ...condition,
              regexFilter: gifMedia,
              resourceTypes: ["media"],
            },
          },
        ]
      : []),
    ...routes.map((rule, i) => {
      const off = !rule.image && !useRelay;
      return {
        id: i + 2,
        priority: 50 - i,
        action: {
          type: "redirect",
          redirect: {
            regexSubstitution: off
              ? "https://imgur.com/\\1"
              : rule.image
                ? DDG +
                  encodeURIComponent("https://" + rule.image + "/") +
                  "\\1" +
                  (rule.suffix || "")
                : relayUrl + "/\\1",
          },
        },
        condition: {
          ...condition,
          regexFilter: off
            ? "^https?://" +
              rule.host +
              "/(" +
              file +
              ")\\.(?:mp4|webm|gifv)" +
              tail
            : rule.pattern,
          resourceTypes: off ? frameTypes : rule.types,
        },
      };
    }),
  ];
}
const STATS_KEY = "stats";

function localDayString() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function emptyStats() {
  const day = localDayString();
  return { total: 0, today: 0, day, firstDay: day };
}

// Apply day rollover for display/accounting without persisting.
function normalizeStats(stats) {
  const s =
    stats && typeof stats.total === "number" ? { ...stats } : emptyStats();
  const today = localDayString();
  if (s.day !== today) {
    s.day = today;
    s.today = 0;
  }
  if (!s.firstDay) s.firstDay = today;
  return s;
}

async function getStats() {
  try {
    const result = await browserAPI.storage.local.get(STATS_KEY);
    return normalizeStats(result && result[STATS_KEY]);
  } catch (e) {
    warn("failed to read stats", e);
    return emptyStats();
  }
}

async function addReplaces(n) {
  if (!n) return;
  const s = await getStats();
  s.total += n;
  s.today += n;
  await browserAPI.storage.local.set({ [STATS_KEY]: s });
  return s;
}

// Whether the all-time number is still equal to today's (only the first day).
function isFirstDay(stats) {
  return stats.firstDay === localDayString();
}

async function installChromeRules(relayUrl, useRelay = true) {
  const dnr = browserAPI.declarativeNetRequest;
  await dnr.updateDynamicRules({
    removeRuleIds: (await dnr.getDynamicRules()).map((r) => r.id),
    addRules: chromeRules(relayUrl, useRelay),
  });
}

function galleryPath(path) {
  const match =
    /^\/(gallery|a)\/(?:[\w-]+-)?([a-z0-9]{5,10})(?:\/embed)?\/?$/i.exec(path);
  if (match) return "/" + match[1].toLowerCase() + "/" + match[2];
}

function archiveUrl(path) {
  return browserAPI.runtime.getURL("archive.html") + "#" + path;
}

async function fetchGallery(path, relayUrl) {
  const api = pageAPI("https://imgur.com" + path, relayUrl);
  const response = await fetch(api, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(18000),
  });
  if (!response.ok)
    throw new Error("Gallery request failed: " + response.status);
  return archiveGallery(path, await response.json());
}

function archiveGallery(path, data) {
  if (
    !path ||
    !data.single ||
    !Array.isArray(data.items) ||
    data.items.length < 2
  )
    return;
  const items = data.items.map(({ id, ext, title, description }) => ({
    file: id + "." + ext,
    title,
    description,
  }));
  if (
    !items.every(({ file }) =>
      /^[a-z0-9]{5,10}\.(mp4|webm|gif|png|jpe?g|webp|avif)$/i.test(file),
    )
  )
    return;
  return { path, title: data.title, author: data.post?.author, items };
}
