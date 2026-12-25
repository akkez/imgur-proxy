let routing = readRouting();
browser.storage.onChanged.addListener((changes, area) => {
  if (
    area === "local" &&
    (changes.redirectTemplate || changes.relayUrl || changes.useRelay)
  )
    routing = readRouting();
});
browser.webRequest.onBeforeRequest.addListener(
  async (details) => {
    const config = await routing;
    const redirectUrl = redirectFor(details, config);
    if (redirectUrl) {
      if (!redirectUrl.startsWith("https://imgur.com/")) {
        noteRelay(details, redirectUrl, config.relayUrl);
        recordRoute(details.tabId);
      }
      return { redirectUrl };
    }
  },
  { urls: ["*://imgur.com/*", "*://*.imgur.com/*"] },
  ["blocking"],
);
