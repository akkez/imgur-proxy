// background.firefox.js — Firefox (MV2) request interception via blocking webRequest.
// Two listeners on i.imgur.com:
//   - observe-only: fires on ANY site (needs only the request-URL permission),
//     used to badge how many Imgur images are interceptable on each tab.
//   - blocking: fires only where we also have the initiator's permission, does
//     the redirect and counts a successful replace.

let currentTemplate = DEFAULT_REDIRECT_TEMPLATE;

const imgurUrls = PROXIED_HOSTS.map((h) => `*://${h}/*`);
const filter = { urls: imgurUrls };

// --- per-tab interceptable count -> toolbar badge --------------------------
const tabCounts = {};

function setBadge(tabId) {
  const n = tabCounts[tabId] || 0;
  browserAPI.browserAction.setBadgeText({ tabId, text: n ? String(n) : "" });
}

function onObserved(details) {
  if (details.tabId < 0) return;
  tabCounts[details.tabId] = (tabCounts[details.tabId] || 0) + 1;
  setBadge(details.tabId);
}

// --- successful replaces -> persistent stats (batched) ---------------------
let pendingReplaces = 0;
let flushTimer = null;

function recordReplace() {
  pendingReplaces += 1;
  if (!flushTimer) flushTimer = setTimeout(flushReplaces, 1500);
}

async function flushReplaces() {
  flushTimer = null;
  const n = pendingReplaces;
  pendingReplaces = 0;
  if (n > 0) {
    const s = await addReplaces(n);
    log(`stats: +${n} replace(s) -> today ${s.today}, total ${s.total}`);
  }
}

// --- redirect --------------------------------------------------------------
function onBeforeRequest(details) {
  try {
    const target = renderRedirect(details.url, currentTemplate);
    if (!target || target === details.url) {
      log(`skip [${details.type}] ${details.url} (no change)`);
      return {};
    }
    log(`redirect [${details.type}] ${details.url} -> ${target}`);
    recordReplace();
    return { redirectUrl: target };
  } catch (e) {
    warn("failed to build redirect for", details.url, e);
    return {};
  }
}

function registerWebRequest() {
  const wr = browserAPI.webRequest.onBeforeRequest;
  if (wr.hasListener(onBeforeRequest)) wr.removeListener(onBeforeRequest);
  wr.addListener(onBeforeRequest, filter, ["blocking"]);
  log("webRequest redirect listener (re)registered for", imgurUrls.join(", "));
}

async function init() {
  currentTemplate = await getRedirectTemplate();
  log("background started (Firefox/MV2). template =", currentTemplate);

  browserAPI.browserAction.setBadgeBackgroundColor({ color: "#1b8a5a" });

  // Count interceptable Imgur images per tab (works on every site).
  browserAPI.webRequest.onBeforeRequest.addListener(onObserved, filter);

  registerWebRequest();

  // Reset the badge when a tab starts navigating; drop state when it closes.
  browserAPI.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === "loading") {
      tabCounts[tabId] = 0;
      setBadge(tabId);
    }
  });
  browserAPI.tabs.onRemoved.addListener((tabId) => {
    delete tabCounts[tabId];
  });

  browserAPI.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[STORAGE_KEY]) {
      currentTemplate = changes[STORAGE_KEY].newValue || DEFAULT_REDIRECT_TEMPLATE;
      log("template updated ->", currentTemplate);
    }
  });

  // Re-register when the user grants/revokes access to a site, so the blocking
  // listener can act on requests initiated by newly-permitted pages.
  if (browserAPI.permissions) {
    browserAPI.permissions.onAdded.addListener((p) => {
      log("permissions added ->", JSON.stringify(p.origins || []));
      registerWebRequest();
    });
    browserAPI.permissions.onRemoved.addListener((p) => {
      log("permissions removed ->", JSON.stringify(p.origins || []));
      registerWebRequest();
    });
  }
}

browserAPI.runtime.onInstalled.addListener((details) => {
  log("onInstalled:", details.reason);
  if (details.reason === "install") {
    const url = browserAPI.runtime.getURL("thank-you-for-installation.html");
    browserAPI.tabs.create({ url });
    log("onboarding opened:", url);
  }
});

init();
