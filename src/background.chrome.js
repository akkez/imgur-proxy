importScripts("common.js");
async function refreshRules() {
  const { relayUrl, useRelay } = await readRouting();
  await installChromeRules(relayUrl, useRelay);
}
chrome.runtime.onInstalled.addListener(refreshRules);
chrome.runtime.onStartup.addListener(refreshRules);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.relayUrl || changes.useRelay))
    refreshRules().catch(() => {});
});
chrome.webRequest.onBeforeRedirect.addListener(
  async (details) => {
    const config = await readRouting();
    const { relayUrl } = config;
    if (
      !details.redirectUrl.startsWith(DDG) &&
      !details.redirectUrl.startsWith(relayUrl + "/")
    )
      return;
    if (!redirectFor(details, config)) return;
    recordRoute(details.tabId);
    noteRelay(details, details.redirectUrl, relayUrl);
  },
  { urls: ["*://imgur.com/*", "*://*.imgur.com/*"] },
);
