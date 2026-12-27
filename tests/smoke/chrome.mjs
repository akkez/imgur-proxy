import { chromium } from "playwright";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const ext = resolve("dist/chrome");
const browser = await chromium.launchPersistentContext("", {
  channel: "chromium",
  executablePath: process.env.CHROME,
  headless: true,
  args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
});
try {
  const sw =
    browser.serviceWorkers()[0] ||
    (await browser.waitForEvent("serviceworker"));
  const page = await browser.newPage();
  const deadline = Date.now() + 5000;
  while (
    (await sw.evaluate(
      async () =>
        !(await chrome.declarativeNetRequest.getDynamicRules()).length,
    )) &&
    Date.now() < deadline
  )
    await page.waitForTimeout(100);
  const { supported, rules, expected, relay } = await sw.evaluate(async () => {
    const dnr = chrome.declarativeNetRequest;
    const expected = chromeRules();
    return {
      supported: await Promise.all(
        expected.map((r) =>
          dnr.isRegexSupported({
            regex: r.condition.regexFilter,
            requireCapturing: true,
            isCaseSensitive: false,
          }),
        ),
      ),
      rules: (await dnr.getDynamicRules()).length,
      expected: expected.length,
      relay: RELAY,
    };
  });
  assert.ok(
    supported.every((r) => r.isSupported),
    JSON.stringify(supported),
  );
  assert.equal(rules, expected);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(
    sw.url().replace("background.js", "thank-you-for-installation.html"),
  );
  await page.waitForSelector("#allow-all:enabled");
  const testsLink = page.locator(
    'a[href="https://akkez.github.io/imgur-fixer/media-tests/"]',
  );
  assert.equal(await testsLink.getAttribute("target"), "_blank");
  assert.equal(
    await page.locator("#allow-all ~ p").innerText(),
    "Run 20+ media tests in a new tab.",
  );
  assert.ok(
    await page
      .locator("#allow-all + h2")
      .evaluate((el) => parseFloat(getComputedStyle(el).paddingTop) >= 16),
  );
  assert.equal(
    await page.locator("#allow-all + h2").innerText(),
    "Check that imgur embeds load",
  );
  assert.equal(await page.locator("#allow-all ~ p a").count(), 1);
  assert.equal(
    await page.locator("header a").getAttribute("href"),
    "https://imgur.com/",
  );
  assert.equal(
    await page.locator("footer a").first().getAttribute("href"),
    "options.html",
  );
  assert.equal(
    await page
      .locator('footer a[href="https://github.com/akkez/imgur-fixer"]')
      .count(),
    1,
  );
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  assert.equal(
    await page.locator("header p").innerText(),
    "You can now browse imgur.com as usual",
  );
  for (const theme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: theme });
    const icon = page.locator(".puzzle-inline:visible");
    assert.equal(await icon.count(), 1);
    assert.ok(await icon.evaluate((i) => i.naturalWidth > 0));
  }
  const optionsURL = sw.url().replace("background.js", "options.html");
  await page.goto(optionsURL);
  await page.waitForSelector("#save:enabled");
  assert.equal(await page.locator("#images").isVisible(), false);
  assert.equal(await page.inputValue("#relay"), relay);
  assert.equal(await page.isChecked("#use-relay"), true);
  assert.equal(await page.locator("#relay").isDisabled(), false);
  const custom = "https://relay.example";
  await page.fill("#relay", custom + "/");
  await page.click("#save");
  await page.waitForSelector("#status:has-text('Saved')");
  await page.reload();
  await page.waitForSelector("#save:enabled");
  assert.equal(await page.inputValue("#relay"), custom);
  const activeRelay = () =>
    sw.evaluate(
      async () =>
        (await chrome.declarativeNetRequest.getDynamicRules()).find(
          (r) => r.id === 2,
        ).action.redirect.regexSubstitution,
    );
  assert.equal(await activeRelay(), custom + "/\\1");
  await page.click("#reset");
  await page.waitForSelector("#status:has-text('restored')");
  assert.equal(await activeRelay(), relay + "/\\1");
  await page.uncheck("#use-relay");
  assert.equal(await page.locator("#relay").isDisabled(), true);
  await page.click("#save");
  await page.waitForSelector("#status:has-text('Saved')");
  await page.reload();
  await page.waitForSelector("#save:enabled");
  assert.equal(await page.isChecked("#use-relay"), false);
  assert.equal(await page.locator("#relay").isDisabled(), true);
  const offRules = await sw.evaluate(async () =>
    chrome.declarativeNetRequest.getDynamicRules(),
  );
  assert.equal(
    offRules.some((rule) => JSON.stringify(rule).includes(relay + "/")),
    false,
  );
  assert.equal(
    offRules.find((rule) => rule.id === 2).action.redirect.regexSubstitution,
    "https://imgur.com/\\1",
  );
  await page.click("#reset");
  await page.waitForSelector("#status:has-text('restored')");
  assert.equal(await page.isChecked("#use-relay"), true);
  assert.equal(await activeRelay(), relay + "/\\1");
  await page.goto(sw.url().replace("background.js", "popup.html"));
  await page.waitForSelector("#system");
  assert.equal(await page.isVisible(".routes"), false);
  assert.equal(await page.isVisible("#toggle-site"), false);
  await page.evaluate(async () => {
    chrome.tabs.query = async () => [{ id: 1, url: "https://reddit.com/" }];
    await init();
  });
  assert.equal(await page.textContent("#site-state"), "Embeds off");
  assert.equal(await page.textContent("#toggle-site"), "Allow on this site");
  assert.equal(await page.isVisible("#videos"), false);
  await page.evaluate(async () => {
    chrome.permissions.contains = async () => true;
    await refreshState();
  });
  assert.equal(await page.isVisible("#videos"), false);
  await sw.evaluate(() =>
    noteRelay({ tabId: 1, type: "media" }, RELAY + "/abcde.mp4"),
  );
  await page.evaluate(() => refreshState());
  assert.equal(await page.isVisible("#videos.on"), true);
  await sw.evaluate(() => forgetRelay(1));
  await page.evaluate(async () => {
    videoEnabled = false;
    await refreshState();
  });
  assert.equal(await page.isVisible("#videos:not(.on)"), true);
  await page.evaluate(async () => {
    chrome.tabs.query = async () => [{ id: 1, url: "https://imgur.com/" }];
    await init();
  });
  assert.equal(await page.isVisible("#videos.on"), true);
  await page.evaluate(() =>
    renderStats({ today: 123456, total: 123456789, firstDay: "2000-01-01" }),
  );
  assert.equal(
    await page.textContent("#stats"),
    "123456 requests today (123456789 total)",
  );
  assert.equal(await page.isVisible("#download"), false);
  await page.route(relay + "/v1/gallery/abcde?meta=1", (route) =>
    route.fulfill({
      json: {
        single: true,
        items: [
          { id: "abcde", ext: "jpg" },
          { id: "fghij", ext: "png" },
        ],
      },
    }),
  );
  await page.evaluate(async () => {
    chrome.tabs.query = async () => [
      { id: 1, url: "https://imgur.com/gallery/abcde" },
    ];
    chrome.tabs.create = async ({ url }) => {
      window.archiveTarget = url;
    };
    await init();
  });
  await page.click("#download", { timeout: 5000 });
  assert.equal(await page.textContent("#hint span"), "2 items in this gallery");
  const archive = new URL(await page.evaluate(() => window.archiveTarget));
  assert.equal(archive.pathname, "/archive.html");
  assert.equal(archive.hash, "#/gallery/abcde");
  for (const host of ["imgur.com", "m.imgur.com", "www.imgur.com"]) {
    const result = await page.evaluate(async (host) => {
      const url = new URL("https://" + host + "/a/AbCdE/embed?pub=true");
      const button = document.querySelector("#download");
      button.hidden = true;
      chrome.tabs.sendMessage = async (id, message, options) =>
        id === 1 && message.type === "gallery-count" && options.frameId === 0
          ? 5
          : 0;
      await showGallery(url, { useRelay: true });
      button.click();
      return [
        button.hidden,
        document.querySelector("#hint span").textContent,
        new URL(window.archiveTarget).hash,
      ];
    }, host);
    assert.deepEqual(result, [false, "5 items in this gallery", "#/a/AbCdE"]);
  }
  const nativeURL = "https://imgur.com/gallery/abcde";
  await page.route(nativeURL, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<title>Original</title><h1>Album</h1><p>Content not available in your region.</p><button id="original">Original button</button>',
    }),
  );
  await page.goto(nativeURL);
  assert.equal(await page.title(), "Original");
  assert.equal(await page.locator("#original").count(), 1);
  assert.equal(await sw.evaluate(() => relayed.size), 0);
  const response = page.waitForResponse(
    (r) => r.url() === relay + "/1VkpwcL.mp4",
    { timeout: 10000 },
  );
  await page.evaluate(() => {
    const v = document.createElement("video");
    v.muted = true;
    v.controls = true;
    v.src = "https://i.imgur.com/1VkpwcL.gif";
    document.body.append(v);
    v.play();
  });
  assert.match((await response).headers()["content-type"], /^video\/mp4/);
  await page.waitForFunction(
    () => document.querySelector("video")?.currentTime > 0.1,
    null,
    { timeout: 7000 },
  );
  assert.equal(await page.title(), "Original");
  await page.unroute(nativeURL);
  await page.route("https://imgur.com/search?q=cat", (route) =>
    route.fulfill({
      status: 403,
      contentType: "text/html",
      body: "<title>Content Not Available</title><h1>Content Not Available</h1><p>Content not available in your region.</p>",
    }),
  );
  await page.goto("https://imgur.com/search?q=cat", {
    waitUntil: "domcontentloaded",
  });
  assert.equal(page.url(), "https://imgur.com/search?q=cat");
  await page.waitForSelector(".tile", { timeout: 6500 });
  assert.ok((await page.title()).endsWith(" / imgur"));
  await page.waitForTimeout(300);
  assert.equal(await sw.evaluate(() => relayed.size), 1);
  assert.equal(await page.locator("header > a").innerText(), "imgur");
  assert.equal(await page.locator("footer > a").innerText(), "source code");
  assert.equal(await page.locator(".post-meta").count(), 0);
  assert.equal(
    await page.locator("input").getAttribute("placeholder"),
    "search imgur.com",
  );
  for (const width of [320, 375, 430, 540, 541, 600, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const [left, right, overflow, offset] = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return [
        r("footer div").left - r(".grid").left,
        r("footer>a").top > r("footer div").top + 1
          ? r("footer>a").left - r(".grid").left
          : r("footer>a").right - r(".grid").right,
        document.documentElement.scrollWidth - innerWidth,
        r("footer>a").top - r("footer div").top,
      ];
    });
    assert.ok(Math.abs(left) < 1 && Math.abs(right) < 1 && overflow <= 0);
    if (width >= 600) assert.ok(Math.abs(offset) < 1);
  }
  const second = await page.locator(".tile").nth(1).getAttribute("href");
  await page.locator(".tile").first().click();
  await page.waitForSelector("figure", { timeout: 10000 });
  assert.equal(new URL(page.url()).hostname, "imgur.com");
  await page.waitForSelector(".post-meta time");
  assert.equal(await page.locator(".next-post").getAttribute("href"), second);
  assert.equal(await page.locator("nav").count(), 0);
  assert.equal(await page.locator(".post-meta .votes").count(), 1);
  await page.goBack();
  await page.waitForSelector(".tile");
  assert.equal(page.url(), "https://imgur.com/search?q=cat");
  await page.goto("https://i.imgur.com/CzXTtJV");
  assert.equal(new URL(page.url()).hostname, "external-content.duckduckgo.com");
  assert.equal(
    await page
      .locator("img")
      .first()
      .evaluate((el) => el.naturalWidth),
    603,
  );
  assert.equal(await sw.evaluate(() => relayed.size), 0);
  const videoPage = "https://imgur.com/1VkpwcL";
  await page.route(videoPage, (route) =>
    route.fulfill({
      status: 403,
      contentType: "text/html",
      body: "<h1>Content Not Available</h1><p>Content not available in your region.</p>",
    }),
  );
  const mediaRequests = [];
  page.on("request", (req) => {
    if (req.url() === relay + "/1VkpwcL.mp4") mediaRequests.push(req.url());
  });
  const poster = page.waitForResponse(
    (r) =>
      r.url().includes("duckduckgo.com/iu/") && r.url().includes("1VkpwcL.jpg"),
    { timeout: 8000 },
  );
  await page.goto(videoPage);
  assert.equal((await poster).status(), 200);
  await page.waitForTimeout(600);
  assert.equal(mediaRequests.length, 0);
  await page.locator("video").evaluate((v) => {
    v.muted = true;
    return v.play();
  });
  await page.waitForFunction(
    () => document.querySelector("video").currentTime > 0.1,
  );
  assert.ok(mediaRequests.length > 0);
  const slug = "https://imgur.com/relaxing-music-cats-VgB8Q16";
  await page.route(slug, (route) =>
    route.fulfill({
      status: 403,
      contentType: "text/html",
      body: "<h1>Content Not Available</h1><p>Content not available in your region.</p>",
    }),
  );
  await page.goto(slug);
  const animation = page.locator("figure video");
  await animation.waitFor();
  assert.equal(await animation.getAttribute("src"), relay + "/VgB8Q16.mp4");
  await page.waitForFunction(() => {
    const video = document.querySelector("figure video");
    return video?.muted && video.loop && video.currentTime > 0;
  });
  await page.route(relay + "/VgB8Q16.mp4", (route) => route.abort());
  await page.route(relay + "/VgB8Q16.gif", (route) =>
    route.fulfill({ status: 404 }),
  );
  await page.reload();
  await page.waitForSelector(
    'figure img[src*="duckduckgo.com"][src$="VgB8Q16.gif"]',
    { state: "attached" },
  );
  await page.route("https://i.imgur.com/**", (route) => route.abort());
  await page.route("https://i.stack.imgur.com/**", (route) => route.abort());
  await page.route("https://p.imgur.com/**", (route) => route.abort());
  await page.route("https://img.imgur.com/**", (route) => route.abort());
  await page.route("https://imgur.com/CzXTtJV.jpg", (route) => route.abort());
  await page.goto(
    new URL("../../docs/media-tests/index.html", import.meta.url).href,
  );
  assert.equal(await page.locator(".matrix article").count(), 20);
  const samples = ["aKM2cc1", "GlHuw", "83VTGG5", "VgB8Q16"];
  const mediaLinks = await page.locator(".matrix article a").allTextContents();
  for (const [row, suffix] of [
    ".gif",
    ".gif",
    ".gifv",
    ".mp4",
    "h.jpg",
  ].entries()) {
    assert.deepEqual(
      mediaLinks.slice(row * 4, row * 4 + 4),
      samples.map((id) => "https://i.imgur.com/" + id + suffix),
    );
  }
  const labels = await page.locator(".matrix small").allTextContents();
  assert.deepEqual(
    labels.slice(0, 4).map((text) => text.slice(text.indexOf("("))),
    ["(13.61 kB JPEG)", "(48.54 kB)", "(5.00 MB)", "(18.14 MB)"],
  );
  assert.ok(labels.slice(4).every((text) => !text.includes("MB")));
  assert.ok(
    await page
      .locator("main a")
      .evaluateAll((links) =>
        links.every((a) => a.textContent === a.href && a.target === "_blank"),
      ),
  );
  assert.equal(await page.locator('.links a[href="' + slug + '"]').count(), 1);
  assert.equal(await page.locator('.links a[href$="/upload"]').count(), 0);
  assert.equal(await page.title(), "imgur media tests");
  assert.equal(await page.locator("h1").innerText(), "imgur media tests");
  assert.equal(await page.locator(".matrix > strong").count(), 0);
  assert.equal(await page.locator(".links").count(), 1);
  assert.deepEqual(
    await page.locator('main a[href$=".webm"]').allTextContents(),
    ["https://i.imgur.com/GlHuw.webm"],
  );
  assert.equal(await page.locator('video[src$="aKM2cc1.mp4"]').count(), 1);
  assert.match(
    await page.locator("output").innerText(),
    /^\d+ of 39 success \/ \d+ failed \/ \d+ pending \/ \d+ geoblocked$/,
  );
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  assert.deepEqual(errors, []);
  console.log("Chrome: rules, popup, search, image and relay reset passed.");
} finally {
  await browser.close();
}
