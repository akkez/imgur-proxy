// popup.js — toolbar popup: value-prop stats + per-site / all-sites access toggles.

const primaryNum = document.getElementById("stat-primary-num");
const primaryLabel = document.getElementById("stat-primary-label");
const secondary = document.getElementById("stat-secondary");
const secondaryNum = document.getElementById("stat-secondary-num");

const hostEl = document.getElementById("site-host");
const stateEl = document.getElementById("site-state");
const siteBtn = document.getElementById("toggle-site");
const allBtn = document.getElementById("toggle-all");
const allHint = document.getElementById("all-hint");

const ALL_SITES = { origins: ["<all_urls>"] };
const IMGUR_RE = /(^|\.)imgur\.com$/i;

let currentTab = null;
let currentOrigin = null; // "*://host/*" or null when N/A (imgur / non-web)
let currentHost = "";
let isWeb = false;
let isImgur = false;
let globalGranted = false;
let siteGranted = false; // specifically granted for this origin (not via <all_urls>)

function renderStats(stats) {
  if (isFirstDay(stats)) {
    // First calendar day: today === total, so show a single number.
    primaryNum.textContent = stats.total;
    primaryLabel.textContent = "requests today";
    secondary.hidden = true;
  } else {
    primaryNum.textContent = stats.today;
    primaryLabel.textContent = "requests today";
    secondaryNum.textContent = stats.total;
    secondary.hidden = false;
  }
}

function setBtn(el, label, { disabled = false, variant = "primary" } = {}) {
  el.textContent = label;
  el.disabled = disabled;
  el.className = variant;
}

async function reloadAndClose() {
  if (currentTab) await browserAPI.tabs.reload(currentTab.id);
  window.close();
}

function renderButtons() {
  // --- per-site button ---
  if (!isWeb) {
    setBtn(siteBtn, "Unavailable", { disabled: true });
  } else if (isImgur) {
    stateEl.textContent = "Direct Imgur links are enabled.";
    setBtn(siteBtn, "Always on", { disabled: true });
  } else if (globalGranted) {
    stateEl.textContent = "Active via all-sites access.";
    setBtn(siteBtn, "On (all sites)", { disabled: true });
  } else if (siteGranted) {
    stateEl.textContent = "Enabled for Imgur content on this site.";
    setBtn(siteBtn, "Stop on this website", { variant: "danger" });
  } else {
    stateEl.textContent = "Allow access to redirect embedded Imgur content.";
    setBtn(siteBtn, `Unblock media on ${currentHost}`);
  }

  // --- all-sites button + its explainer ---
  if (globalGranted) {
    setBtn(allBtn, "Stop on all sites", { variant: "danger" });
  } else {
    setBtn(allBtn, "Allow on all sites", { variant: "alt" });
  }
  // Explainer before granting, status line once granted — always above the button.
  allHint.textContent = globalGranted
    ? "Imgur content is unblocked on all websites."
    : "Enable embeds across all sites.";
}

async function refreshState() {
  globalGranted = await browserAPI.permissions.contains(ALL_SITES);
  if (currentOrigin) {
    const all = await browserAPI.permissions.getAll();
    siteGranted = (all.origins || []).includes(currentOrigin);
  } else {
    siteGranted = false;
  }
  renderButtons();
}

siteBtn.addEventListener("click", async () => {
  if (!currentOrigin || globalGranted) return; // disabled states
  if (siteGranted) {
    // Soft revoke: drop the grant, refresh the button, keep the popup open.
    await browserAPI.permissions.remove({ origins: [currentOrigin] });
    log("revoked", currentOrigin);
    await refreshState();
  } else {
    // First await must be request() to stay inside the click gesture.
    const ok = await browserAPI.permissions.request({
      origins: [currentOrigin],
    });
    log("request", currentOrigin, "->", ok);
    if (ok) await reloadAndClose();
    else await refreshState();
  }
});

allBtn.addEventListener("click", async () => {
  if (globalGranted) {
    await browserAPI.permissions.remove(ALL_SITES);
    log("revoked <all_urls>");
    await refreshState();
  } else {
    const ok = await browserAPI.permissions.request(ALL_SITES);
    log("request <all_urls> ->", ok);
    if (ok) await reloadAndClose();
    else await refreshState();
  }
});

async function init() {
  renderStats(await getStats());

  const tabs = await browserAPI.tabs.query({
    active: true,
    currentWindow: true,
  });
  currentTab = tabs[0] || null;

  if (
    currentTab &&
    (await browserAPI.runtime.sendMessage({
      type: "relay-used",
      tabId: currentTab.id,
    }))
  ) {
    const diagram = document.querySelector(".routes");
    diagram.src = "routes.svg";
    diagram.height = 124;
    diagram.alt =
      "Images via DuckDuckGo. Videos, posts and galleries via Cloudflare.";
  }
  const url = currentTab && currentTab.url ? new URL(currentTab.url) : null;
  isWeb = !!url && /^https?:$/.test(url.protocol);
  isImgur = isWeb && (IMGUR_RE.test(url.hostname) || url.origin === RELAY);
  currentHost = isWeb ? url.hostname : "";
  currentOrigin = isWeb && !isImgur ? `*://${url.hostname}/*` : null;

  if (isWeb) {
    hostEl.textContent = url.hostname;
    hostEl.hidden = false;
  } else {
    hostEl.hidden = true;
    stateEl.textContent = "Nothing to unblock here.";
  }

  await refreshState();
}

init();
