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
      .locator('footer a[href="https://github.com/akkez/imgur-proxy"]')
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
  await page.waitForSelector("#toggle-site:not(:has-text('…'))");
  assert.ok(
    (await page.locator(".routes").getAttribute("src")) === "images.svg",
  );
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
    v.src = "https://i.imgur.com/1VkpwcL.mp4";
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
  assert.deepEqual(errors, []);
  console.log("Chrome: rules, popup, search, image and relay reset passed.");
} finally {
  await browser.close();
}
