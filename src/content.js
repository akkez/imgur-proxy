// content.js — runs on imgur.com and its subdomains (logging only for the page
// itself). On imgur.com pages we don't proxy as a site yet (home, albums) it
// covers the page with a friendly notice.

const ISSUE_URL = "https://github.com/akkez/imgur-proxy/issues/1";

(async () => {
  const template = await getRedirectTemplate();
  log(`content script active on ${location.host} (template = ${template})`);
})();

const HOME_NOTICE = {
  title: "Hi! 👋",
  paragraphs: [
    "The Imgur Proxy extension is running — imgur images should load fine.",
    "But imgur.com itself isn't available yet: I don't support browsing the imgur site as such. You can still view embedded imgur images on other websites freely.",
    "Want this feature sooner? Add a reaction on this issue — it motivates me to ship the update faster.",
  ],
};

const ALBUM_NOTICE = {
  title: "Albums aren't supported yet 🚧",
  paragraphs: [
    "I don't open imgur albums (imgur.com/a/…) yet.",
    "Single imgur images and embeds on other websites still work fine.",
    "Want albums sooner? Add a reaction on this issue — it motivates me to ship it faster.",
  ],
};

// imgur serves this on region-restricted pages:
//   <h1>Content Not Available</h1>
//   <p>Content not available in your region.</p>
const GEOBLOCK_RE = /content not available/i;

function isImgurSite() {
  return /^(www\.)?imgur\.com$/i.test(location.hostname);
}

function pageIsGeoblocked() {
  const root = document.body || document.documentElement;
  return !!root && GEOBLOCK_RE.test(root.textContent || "");
}

function noticeForPath() {
  return /^\/a\//i.test(location.pathname) ? ALBUM_NOTICE : HOME_NOTICE;
}

// Build the notice via DOM APIs (no innerHTML) to stay clear of strict CSP /
// Trusted Types on the page.
function buildNotice(notice) {
  const overlay = document.createElement("div");
  overlay.id = "imgur-proxy-notice";
  overlay.className = "imgur-proxy-overlay";

  const card = document.createElement("div");
  card.className = "imgur-proxy-card";

  const badge = document.createElement("div");
  badge.className = "imgur-proxy-badge";
  badge.textContent = "Imgur Proxy";

  const h1 = document.createElement("h1");
  h1.textContent = notice.title;

  card.append(badge, h1);

  for (const text of notice.paragraphs) {
    const p = document.createElement("p");
    p.textContent = text;
    card.append(p);
  }

  const cta = document.createElement("a");
  cta.className = "imgur-proxy-cta";
  cta.href = ISSUE_URL;
  cta.target = "_blank";
  cta.rel = "noopener noreferrer";
  cta.textContent = "React on GitHub →";

  const thanks = document.createElement("p");
  thanks.className = "imgur-proxy-thanks";
  thanks.textContent = "Thanks for using the extension!";

  card.append(cta, thanks);
  overlay.append(card);
  return overlay;
}

// Only cover the page if imgur actually served a geoblock — leave working
// imgur.com pages untouched. Needs the body parsed, so check at DOMContentLoaded.
function maybeRenderNotice() {
  if (document.getElementById("imgur-proxy-notice")) return;
  if (!isImgurSite() || !pageIsGeoblocked()) return;
  const root = document.body || document.documentElement;
  if (!root) return;
  root.appendChild(buildNotice(noticeForPath()));
  log("geoblock detected — rendered imgur notice");
}

if (isImgurSite()) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", maybeRenderNotice);
  } else {
    maybeRenderNotice();
  }
}
