// background.chrome.js — Chrome (MV3) service worker.
// Redirects are declarative (declarativeNetRequest). Observe-only webRequest
// badges interceptable Imgur images per tab; onRuleMatchedDebug (dev builds)
// counts successful replaces.
importScripts("common.js");

const RULE_ID = 1;
const RESOURCE_TYPES = ["image", "media", "main_frame", "sub_frame", "xmlhttprequest", "other"];
const imgurUrls = PROXIED_HOSTS.map((h) => `*://${h}/*`);

const tabCounts = {};

function setBadge(tabId) {
  const n = tabCounts[tabId] || 0;
  browserAPI.action.setBadgeText({ tabId, text: n ? String(n) : "" });
}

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

async function applyRule() {
  const template = await getRedirectTemplate();
  const compiled = compileTemplateToDnr(template);

  await browserAPI.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [RULE_ID] });

  if (!compiled) {
    warn(
      "template not expressible via Chrome declarativeNetRequest (it uses a filter, " +
        "e.g. .urlencode). No redirect rule installed — use the Firefox build for this " +
        "template. template =",
      template
    );
    return;
  }

  await browserAPI.declarativeNetRequest.updateDynamicRules({
    addRules: [
      {
        id: RULE_ID,
        priority: 1,
        action: { type: "redirect", redirect: { regexSubstitution: compiled.regexSubstitution } },
        condition: {
          requestDomains: PROXIED_HOSTS,
          regexFilter: compiled.regexFilter,
          resourceTypes: RESOURCE_TYPES,
        },
      },
    ],
  });
  log("DNR redirect rule applied. template =", template, "->", compiled.regexSubstitution);
}

function registerObserver() {
  if (!browserAPI.webRequest) return;
  browserAPI.webRequest.onBeforeRequest.addListener((details) => {
    log(`request [${details.type}] ${details.url}`);
    if (details.tabId < 0) return;
    tabCounts[details.tabId] = (tabCounts[details.tabId] || 0) + 1;
    setBadge(details.tabId);
  }, { urls: imgurUrls });
}

// Available only for unpacked/dev extensions — fires per applied rule match,
// so it doubles as our successful-replace counter on Chrome.
function registerRuleDebug() {
  const dnr = browserAPI.declarativeNetRequest;
  if (dnr && dnr.onRuleMatchedDebug) {
    dnr.onRuleMatchedDebug.addListener((info) => {
      log("rule matched:", info.request.url, "(rule", info.rule.ruleId + ")");
      recordReplace();
    });
  }
}

browserAPI.action.setBadgeBackgroundColor({ color: "#1b8a5a" });
browserAPI.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading") {
    tabCounts[tabId] = 0;
    setBadge(tabId);
  }
});
browserAPI.tabs.onRemoved.addListener((tabId) => {
  delete tabCounts[tabId];
});

browserAPI.runtime.onInstalled.addListener((details) => {
  log("onInstalled:", details.reason);
  if (details.reason === "install") {
    const url = browserAPI.runtime.getURL("thank-you-for-installation.html");
    browserAPI.tabs.create({ url });
    log("onboarding opened:", url);
  }
});

log("background started (Chrome/MV3).");
registerObserver();
registerRuleDebug();
applyRule();

browserAPI.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[STORAGE_KEY]) {
    log("template changed ->", changes[STORAGE_KEY].newValue);
    applyRule();
  }
});

if (browserAPI.permissions) {
  browserAPI.permissions.onAdded.addListener((p) => {
    log("permissions added ->", JSON.stringify(p.origins || []));
    applyRule();
  });
  browserAPI.permissions.onRemoved.addListener((p) => {
    log("permissions removed ->", JSON.stringify(p.origins || []));
    applyRule();
  });
}
