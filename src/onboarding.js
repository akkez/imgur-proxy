// onboarding.js — post-install page: pin hint, all-sites opt-in, template config.

const ALL_SITES = { origins: ["<all_urls>"] };
const SAMPLE_URL = "https://i.imgur.com/YBY0H9Y.jpeg";

// --- all-sites permission toggle -------------------------------------------
const allowBtn = document.getElementById("allow-all");
const permStatus = document.getElementById("perm-status");
let globalGranted = false;

function renderPerm() {
  if (globalGranted) {
    permStatus.textContent =
      "Currently enabled on all sites — imgur embeds on every website are unblocked.";
    allowBtn.textContent = "Disable on all sites";
    allowBtn.className = "danger";
  } else {
    permStatus.textContent =
      "Not enabled yet — for now only images opened directly on imgur.com work.";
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
    log("onboarding: revoked <all_urls>");
  } else {
    const ok = await browserAPI.permissions.request(ALL_SITES);
    log("onboarding: request <all_urls> ->", ok);
  }
  await refreshPerm();
});

// --- template configurator -------------------------------------------------
const textarea = document.getElementById("template");
const statusEl = document.getElementById("status");
const previewEl = document.getElementById("preview");

function updatePreview() {
  try {
    setLinkedPreview(previewEl, SAMPLE_URL, renderRedirect(SAMPLE_URL, textarea.value));
  } catch (e) {
    previewEl.textContent = `invalid template: ${e.message}`;
  }
}

textarea.addEventListener("input", updatePreview);

document.getElementById("save").addEventListener("click", async () => {
  const value = textarea.value.trim();
  if (!value) {
    statusEl.textContent = "Please enter a template.";
    return;
  }
  await setRedirectTemplate(value);
  statusEl.textContent = "Saved.";
  log("onboarding: template saved ->", value);
});

document.getElementById("reset").addEventListener("click", async () => {
  await setRedirectTemplate(DEFAULT_REDIRECT_TEMPLATE);
  textarea.value = DEFAULT_REDIRECT_TEMPLATE;
  updatePreview();
  statusEl.textContent = "Reset to default.";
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
  textarea.value = await getRedirectTemplate();
  updatePreview();
  hidePinHintIfPinned();
}

init();
