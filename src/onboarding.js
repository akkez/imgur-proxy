const ALL_SITES = { origins: ["*://*/*"] };

// --- all-sites permission toggle -------------------------------------------
const allowBtn = document.getElementById("allow-all");
const permStatus = document.getElementById("perm-status");
let globalGranted = false;

function renderPerm() {
  allowBtn.disabled = false;
  if (globalGranted) {
    permStatus.textContent =
      "Embedded Imgur content is enabled on all sites.";
    allowBtn.textContent = "Disable on all sites";
    allowBtn.className = "danger";
  } else {
    permStatus.replaceChildren(
      "Allow access below to enable embedded Imgur content on all sites right away.",
      document.createElement("br"),
      "To allow just one site, open Imgur Fixer there and choose “Allow on this site”.",
    );
    allowBtn.textContent = "Allow on all sites";
    allowBtn.className = "";
  }
}

async function refreshPerm() {
  globalGranted = await browserAPI.permissions.contains(ALL_SITES);
  renderPerm();
}

allowBtn.addEventListener("click", async () => {
  if (globalGranted) {
    await browserAPI.permissions.remove(ALL_SITES);
    log("onboarding: revoked *://*/*");
  } else {
    const ok = await browserAPI.permissions.request(ALL_SITES);
    log("onboarding: request *://*/* ->", ok);
  }
  await refreshPerm();
});

// Hide the "pin me" arrow if the toolbar button is already pinned.
// Only Chrome exposes this (action.getUserSettings); Firefox has no such API,
// so the hint simply stays.
async function hidePinHintIfPinned() {
  const action = browserAPI.action || browserAPI.browserAction;
  if (!action || !action.getUserSettings) return;
  try {
    const { isOnToolbar } = await action.getUserSettings();
    log("toolbar pinned?", isOnToolbar);
    if (isOnToolbar) {
      const callout = document.getElementById("pin-callout");
      if (callout) callout.remove();
    }
  } catch (e) {
    log("getUserSettings unavailable", e);
  }
}

async function init() {
  await refreshPerm();
  hidePinHintIfPinned();
}

init();
