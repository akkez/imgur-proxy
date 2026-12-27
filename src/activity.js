const action = browserAPI.action || browserAPI.browserAction;
action.setBadgeBackgroundColor({ color: "#666666" });

function updateBadge(tabId, count) {
  const text = count ? String(count) : "";
  const title = count
    ? `Imgur Fixer (${count} ${count === 1 ? "request" : "requests"} proxied)`
    : "Imgur Fixer";
  action.setBadgeText({ tabId, text }).catch(() => {});
  action.setTitle({ tabId, title }).catch(() => {});
}

const totals = new Map();
const relayed = new Set();
const feedKey = (id) => "feed:" + id;
const feeds = new Map();
const postPath = /^\/(gallery\/)?[a-z0-9]{5,10}$/i;
async function nextPost(sender, data) {
  if (sender.frameId !== 0 || !data) return;
  const id = sender.tab.id,
    key = feedKey(id);
  if (!data.single) {
    const paths = data.items
      .map((item) => item.link)
      .filter((path) => postPath.test(path));
    if (session) await session.set({ [key]: paths });
    else feeds.set(id, paths);
    return;
  }
  const links = session ? (await session.get(key))[key] : feeds.get(id);
  if (!links) return;
  const index = links.indexOf(new URL(sender.url).pathname);
  if (index >= 0) return links[index + 1];
}
const navigating = new Set();
const session = browserAPI.storage.session;
const relayKey = (id) => "relay:" + id;
function noteRelay({ tabId, type }, url, relayUrl = RELAY) {
  if (tabId < 0 || !url.startsWith(relayUrl + "/")) return;
  if (type === "main_frame") navigating.add(tabId);
  relayed.add(tabId);
  session?.set({ [relayKey(tabId)]: true });
}
function forgetRelay(id) {
  relayed.delete(id);
  session?.remove(relayKey(id));
}
browserAPI.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.type !== "relay-used") return;
  const key = relayKey(message.tabId);
  if (relayed.has(message.tabId) || !session) {
    respond(relayed.has(message.tabId));
    return;
  }
  session.get(key).then(
    (values) => respond(!!values[key]),
    () => respond(false),
  );
  return true;
});
let pending = 0;
function recordRoute(tabId) {
  if (tabId < 0) return;
  const count = (totals.get(tabId) || 0) + 1;
  totals.set(tabId, count);
  updateBadge(tabId, count);
  if (!pending++)
    setTimeout(() => {
      const n = pending;
      pending = 0;
      void addReplaces(n);
    }, 500);
}
browserAPI.tabs.onUpdated.addListener((id, info) => {
  if (info.url && !info.status && !navigating.has(id)) forgetRelay(id);
  if (info.status === "complete") navigating.delete(id);
  if (info.status === "loading") {
    if (!navigating.delete(id)) forgetRelay(id);
    totals.delete(id);
    updateBadge(id, 0);
  }
});
browserAPI.tabs.onRemoved.addListener((id) => {
  totals.delete(id);
  feeds.delete(id);
  session?.remove(feedKey(id));
  navigating.delete(id);
  forgetRelay(id);
});
browserAPI.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install")
    browserAPI.tabs.create({
      url: browserAPI.runtime.getURL("thank-you-for-installation.html"),
    });
});

browserAPI.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.type === "open-options") {
    browserAPI.runtime.openOptionsPage();
    respond(true);
    return;
  }
  if (message.type !== "view" || !sender.tab || !sender.url) return;
  if (!pageAPI(sender.url)) return;
  loadPage(sender).then(respond, () => respond({ status: 502 }));
  return true;
});

async function loadPage(sender) {
  const routing = await readRouting();
  if (!routing.useRelay) return { relayDisabled: true, routing };
  const api = pageAPI(sender.url, routing.relayUrl);
  const response = await fetch(api, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(18000),
  });
  const tabId = sender.tab.id;
  noteRelay({ tabId, type: "fetch" }, api, routing.relayUrl);
  recordRoute(tabId);
  const data = response.ok ? await response.json() : null;
  const next = await nextPost(sender, data).catch(() => undefined);
  return {
    status: response.status,
    data,
    next,
    routing,
  };
}

browserAPI.runtime.onMessage.addListener((message, sender) => {
  if (
    message.type !== "archive" ||
    !sender.tab ||
    sender.frameId !== 0 ||
    !sender.url ||
    !pageAPI(sender.url)
  )
    return;
  const { items, title, author } = message;
  if (
    !Array.isArray(items) ||
    items.length < 2 ||
    !items.every(({ file }) =>
      /^[a-z0-9]{5,10}\.(mp4|webm|gif|png|jpe?g|webp|avif)$/i.test(file),
    )
  )
    return;
  const id = new URL(sender.url).pathname
    .split("/")
    .filter(Boolean)
    .pop()
    .split("-")
    .pop();
  browserAPI.tabs.create({
    url:
      browserAPI.runtime.getURL("archive.html") +
      "#" +
      encodeURIComponent(
        JSON.stringify({
          id,
          items,
          title,
          author,
          path: new URL(sender.url).pathname,
        }),
      ),
  });
});
