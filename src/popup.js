const $ = (selector) => document.querySelector(selector);
const allSites = { origins: ["*://*/*"] };
const siteButton = $("#toggle-site");
const allButton = $("#toggle-all");
const diagram = $(".routes");
let tab, siteAccess, videoEnabled;
let globalGranted = false,
  siteGranted = false;

function renderStats(stats) {
  const n = stats.today;
  $("#stats").textContent =
    n +
    " " +
    (n === 1 ? "request" : "requests") +
    " today" +
    (isFirstDay(stats) ? "" : " (" + stats.total + " total)");
}

function hint(message, settings = false) {
  $("#hint").hidden = !message;
  $("#hint span").textContent = message;
  $("#settings").hidden = !settings;
}

function statusLabel(text, style = "") {
  $("#site-state").textContent = text;
  $("#site-state").className = style;
}

async function refreshState() {
  if (siteAccess) {
    globalGranted = await browserAPI.permissions.contains(allSites);
    siteGranted = await browserAPI.permissions.contains(siteAccess);
  }
  const enabled = !siteAccess || siteGranted || globalGranted;
  $("#images").classList.toggle("on", enabled);
  const showRelay =
    !siteAccess ||
    !videoEnabled ||
    (enabled &&
      (await browserAPI.runtime
        .sendMessage({ type: "relay-used", tabId: tab.id })
        .catch(() => false)));
  $("#videos").style.display = showRelay ? "" : "none";
  diagram.setAttribute("viewBox", showRelay ? "0 0 320 138" : "0 0 320 109");
  $("#videos").classList.toggle("on", enabled && videoEnabled);
  statusLabel(
    !enabled
      ? "Embeds off"
      : !videoEnabled
        ? "Images only"
        : siteAccess
          ? "Embeds on"
          : "Direct links on",
    enabled && videoEnabled ? "on" : "off",
  );
  if (!videoEnabled) hint("Video & gallery relay is off", true);
  else hint(siteAccess ? "" : "No extra permissions needed to browse imgur");
  $("footer").hidden = !siteAccess;
  siteButton.textContent = globalGranted
    ? "Revoke all-sites access"
    : siteGranted
      ? "Revoke site access"
      : "Allow on this site";
  siteButton.classList.toggle("allow", !enabled);
  allButton.hidden = globalGranted;
}

async function changeAccess(access, revoke) {
  siteButton.disabled = allButton.disabled = true;
  try {
    const ok = revoke
      ? await browserAPI.permissions.remove(access)
      : await browserAPI.permissions.request(access);
    if (!ok) return;
    diagram.classList.add("animate");
    await refreshState();
    if (!revoke) {
      const animations = diagram.getAnimations({ subtree: true });
      await Promise.all([
        browserAPI.tabs.reload(tab.id),
        Promise.allSettled(animations.map((a) => a.finished)),
      ]);
      window.close();
    }
  } catch (error) {
    warn(error);
    hint("Couldn’t update site access");
  } finally {
    siteButton.disabled = allButton.disabled = false;
  }
}

siteButton.onclick = () =>
  changeAccess(
    globalGranted ? allSites : siteAccess,
    globalGranted || siteGranted,
  );
allButton.onclick = () => changeAccess(allSites, false);
$("#settings").onclick = () => browserAPI.runtime.openOptionsPage();

async function showGallery(url, config) {
  if (
    !config.useRelay ||
    url.hostname !== "imgur.com" ||
    !/^\/(gallery|a)\/[\w-]+\/?$/i.test(url.pathname)
  )
    return;
  const api = pageAPI(url.href, config.relayUrl);
  if (!api) return;
  const response = await fetch(api, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(18000),
  });
  if (!response.ok) return;
  const data = await response.json();
  if (!data.single || !Array.isArray(data.items) || data.items.length < 2)
    return;
  const archive = archiveUrl(url.href, {
    title: data.title,
    author: data.post?.author,
    items: data.items.map(({ id, ext, title, description }) => ({
      file: id + "." + ext,
      title,
      description,
    })),
  });
  if (!archive) return;
  hint(data.items.length + " items in this gallery");
  const download = $("#download");
  download.hidden = false;
  download.onclick = () => browserAPI.tabs.create({ url: archive });
}

async function init() {
  const [tabs, stats, config] = await Promise.all([
    browserAPI.tabs.query({ active: true, currentWindow: true }),
    getStats(),
    readRouting(),
  ]);
  renderStats(stats);
  tab = tabs[0];
  const url = tab?.url ? new URL(tab.url) : null;
  if (!url || !["http:", "https:"].includes(url.protocol)) {
    diagram.style.display = "none";
    $("#system").hidden = false;
    $("#site-host").textContent = "System browser page";
    $("#site-state").hidden = true;
    hint("Open a regular website to manage imgur embeds");
  } else {
    diagram.style.display = "";
    $("#system").hidden = true;
    const direct =
      /(^|\.)imgur\.com$/i.test(url.hostname) ||
      url.origin === new URL(config.relayUrl).origin;
    siteAccess = direct ? null : { origins: [`*://${url.hostname}/*`] };
    videoEnabled = config.useRelay;
    const host = $("#site-host");
    host.classList.toggle("long", url.host.length > 32);
    host.replaceChildren();
    for (const part of url.host.split(/(?<=[.:])/)) {
      host.append(part, document.createElement("wbr"));
    }
    const kind = direct ? "Direct" : "Embedded";
    $("#images text").textContent =
      kind +
      " images" +
      (config.redirectTemplate === DEFAULT_REDIRECT_TEMPLATE
        ? " (DuckDuckGo)"
        : "");
    $("#videos text").textContent =
      "Videos & galleries" + (config.relayUrl === RELAY ? " (Cloudflare)" : "");
    try {
      await refreshState();
      showGallery(url, config).catch(warn);
    } catch (error) {
      warn(error);
      diagram.style.display = "none";
      statusLabel("Unavailable");
      hint("Couldn’t check site access");
    }
  }
  $("main").hidden = false;
}
init();
