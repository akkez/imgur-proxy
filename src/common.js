// common.js — shared constants and the URL parse/replace engine.
// Loaded first in every context: background (Firefox array / Chrome importScripts),
// content scripts, and the options page. Classic script — no import/export.

const browserAPI = globalThis.browser || globalThis.chrome;

const STORAGE_KEY = "redirectTemplate";

// Default: route every Imgur image through the DuckDuckGo image proxy gate,
// with the original Imgur URL percent-encoded into the `u` parameter.
const DEFAULT_REDIRECT_TEMPLATE =
  "https://external-content.duckduckgo.com/iu/?u={fullUrl.urlencode}";

// Hosts whose requests we proxy. i.imgur.com is Imgur's image/media CDN — the
// host that serves geoblocked content. Add more here to widen the scope.
const PROXIED_HOSTS = ["i.imgur.com"];

const LOG_PREFIX = "[imgur-proxy]";
function log(...args) {
  console.log(LOG_PREFIX, ...args);
}
function warn(...args) {
  console.warn(LOG_PREFIX, ...args);
}

// ---------------------------------------------------------------------------
// Parse engine: decompose a URL into the variables a template can reference.
//   https://i.imgur.com:443/a/b.jpg?w=600
//     fullUrl  = "https://i.imgur.com:443/a/b.jpg?w=600" (exact input)
//     scheme   = "https"
//     hostname = "i.imgur.com"
//     port     = "443"
//     host     = "i.imgur.com:443"  (hostname[:port])
//     urlPath  = "a/b.jpg"          (no leading slash)
//     urlQuery = "w=600"            (no leading "?"; "" when absent)
// ---------------------------------------------------------------------------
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
    if (!(name in vars)) {
      warn(`unknown template variable "{${expr}}" -> ""`);
      return "";
    }
    let value = String(vars[name] ?? "");
    for (const filterName of parts.slice(1)) {
      const filter = TEMPLATE_FILTERS[filterName];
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

// Fill an element with "fromUrl → toUrl", both as clickable links.
// Only used from pages with a DOM (options, onboarding), never the worker.
function setLinkedPreview(el, fromUrl, toUrl) {
  const link = (href) => {
    const a = document.createElement("a");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = href;
    return a;
  };
  el.textContent = "";
  el.append(link(fromUrl), document.createTextNode("  →  "), link(toUrl));
}

// ---------------------------------------------------------------------------
// Chrome MV3 helper: compile a template into a declarativeNetRequest
// regexSubstitution. DNR cannot run filters (no percent-encoding etc.), so a
// template that uses any filter — including the urlencode default — returns
// null and must fall back to the Firefox build. Filterless templates that only
// reference capturable parts compile to a redirect rule.
// ---------------------------------------------------------------------------
const DNR_CAPTURE_MAP = {
  fullUrl: "\\0",
  scheme: "\\1",
  host: "\\2",
  hostname: "\\2",
  urlPath: "\\3",
  urlQuery: "\\4",
};
const DNR_REGEX_FILTER = "^(\\w+):\\/\\/([^/]+)/([^?]*)(?:\\?(.*))?$";

function compileTemplateToDnr(template) {
  for (const [, expr] of template.matchAll(TEMPLATE_TOKEN_RE)) {
    const name = expr.trim();
    if (name.includes(".") || !(name in DNR_CAPTURE_MAP)) return null;
  }
  const regexSubstitution = template
    .replace(/\\/g, "\\\\")
    .replace(TEMPLATE_TOKEN_RE, (_, expr) => DNR_CAPTURE_MAP[expr.trim()]);
  return { regexFilter: DNR_REGEX_FILTER, regexSubstitution };
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------
async function getRedirectTemplate() {
  try {
    const result = await browserAPI.storage.local.get(STORAGE_KEY);
    const value = result && result[STORAGE_KEY];
    return typeof value === "string" && value.trim() ? value : DEFAULT_REDIRECT_TEMPLATE;
  } catch (e) {
    warn("failed to read template from storage, using default", e);
    return DEFAULT_REDIRECT_TEMPLATE;
  }
}

async function setRedirectTemplate(template) {
  await browserAPI.storage.local.set({ [STORAGE_KEY]: template });
}

// ---------------------------------------------------------------------------
// Stats: count of successful Imgur image replaces (redirects we actually did).
//   total    — all time
//   today    — current local day
//   day      — local YYYY-MM-DD the `today` counter belongs to
//   firstDay — local YYYY-MM-DD of the very first replace
// On the first calendar day total === today, so the UI shows a single number.
// ---------------------------------------------------------------------------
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
  const s = stats && typeof stats.total === "number" ? { ...stats } : emptyStats();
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
