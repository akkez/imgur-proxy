import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
const activity = fs.readFileSync(
  new URL("../../src/activity.js", import.meta.url),
  "utf8"
);
const action = {
  async setBadgeBackgroundColor() {},
  async setBadgeText() {},
  async setTitle() {},
};

test("badge and tooltip track requests per tab and reset on navigation", () => {
  let update, color;
  const badges = new Map(), titles = new Map();
  const event = { addListener() {} };
  const record = vm.runInNewContext(activity + ";recordRoute", {
    setTimeout() {},
    browserAPI: {
      browserAction: {
        setBadgeBackgroundColor(options) { color = options.color; },
        async setBadgeText({ tabId, text }) { badges.set(tabId, text); },
        async setTitle({ tabId, title }) { titles.set(tabId, title); },
      },
      storage: {},
      tabs: { onUpdated: { addListener: (f) => (update = f) }, onRemoved: event },
      runtime: { onMessage: event, onInstalled: event },
    },
  });
  assert.equal(color, "#666666");
  record(1);
  record(2);
  record(1);
  assert.equal(badges.get(1), "2");
  assert.equal(titles.get(1), "Imgur Fixer (2 requests proxied)");
  update(1, { status: "loading" });
  assert.equal(badges.get(1), "");
  assert.equal(titles.get(1), "Imgur Fixer");
  assert.equal(titles.get(2), "Imgur Fixer (1 request proxied)");
});

test("relay activity is scoped to a tab and its current navigation", () => {
  let update, remove, message;
  const browserAPI = {
    action,
    storage: {},
    tabs: {
      onUpdated: { addListener: (f) => (update = f) },
      onRemoved: { addListener: (f) => (remove = f) },
    },
    runtime: {
      onMessage: { addListener: (f) => (message ??= f) },
      onInstalled: { addListener() {} },
    },
  };
  const relay = "https://relay.example";
  const note = vm.runInNewContext(activity + ";noteRelay", {
    browserAPI,
    RELAY: relay,
  });
  const shown = (id) => {
    let result;
    message({ type: "relay-used", tabId: id }, {}, (value) => (result = value));
    return result;
  };
  note(
    { tabId: 1, type: "image" },
    "https://external-content.duckduckgo.com/iu/",
  );
  assert.equal(shown(1), false);
  note({ tabId: 1, type: "media" }, relay + "/abcde.mp4");
  assert.equal(shown(1), true);
  assert.equal(shown(2), false);
  update(1, { url: "https://example.com/next" });
  assert.equal(shown(1), false);
  note({ tabId: 1, type: "media" }, relay + "/abcde.mp4");
  update(1, { status: "loading" });
  assert.equal(shown(1), false);
  note({ tabId: 2, type: "main_frame" }, relay + "/");
  update(2, { status: "loading" });
  update(2, { status: "complete" });
  assert.equal(shown(2), true);
  remove(2);
  assert.equal(shown(2), false);
});
test("next post follows the feed within its own tab only", async () => {
  const event = { addListener() {} };
  const browserAPI = {
    action,
    storage: {},
    tabs: { onUpdated: event, onRemoved: event },
    runtime: { onInstalled: event, onMessage: event },
  };
  const next = vm.runInNewContext(activity + ";nextPost", {
    browserAPI,
    URL,
  });
  const sender = {
    frameId: 0,
    tab: { id: 10 },
    url: "https://imgur.com/gallery/Abcde",
  };
  await next(sender, {
    items: [{ link: "/gallery/Abcde" }, { link: "/12345" }],
  });
  assert.equal(await next(sender, { single: true }), "/12345");
  assert.equal(
    await next({ ...sender, tab: { id: 11 } }, { single: true }),
    undefined,
  );
  assert.equal(
    await next({ ...sender, url: "https://imgur.com/12345" }, { single: true }),
    undefined,
  );
});
test("open-options message opens the extension settings", () => {
  const event = { addListener() {} };
  const listeners = [];
  let opened = 0;
  const browserAPI = {
    action,
    storage: {},
    tabs: { onUpdated: event, onRemoved: event },
    runtime: {
      onMessage: { addListener: (fn) => listeners.push(fn) },
      onInstalled: event,
      openOptionsPage: () => opened++,
    },
  };
  vm.runInNewContext(activity, { browserAPI, URL });
  let responded;
  for (const listener of listeners)
    listener({ type: "open-options" }, {}, (value) => (responded = value));
  assert.equal(opened, 1);
  assert.equal(responded, true);
});
test("loadPage returns a placeholder without fetching when the relay is off", async () => {
  const event = { addListener() {} };
  let fetched = 0;
  const browserAPI = {
    action,
    storage: {},
    tabs: { onUpdated: event, onRemoved: event },
    runtime: { onMessage: event, onInstalled: event },
  };
  const loadPage = vm.runInNewContext(activity + ";loadPage", {
    browserAPI,
    URL,
    fetch: async () => {
      fetched++;
      throw Error("should not fetch");
    },
    readRouting: async () => ({
      relayUrl: "https://relay.example",
      useRelay: false,
    }),
  });
  const result = await loadPage({
    tab: { id: 1 },
    url: "https://imgur.com/gallery/abcde",
  });
  assert.equal(result.relayDisabled, true);
  assert.equal(result.routing.useRelay, false);
  assert.equal(fetched, 0);
});
