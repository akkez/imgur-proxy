// options.js — edit the redirect template, with a live preview.
const textarea = document.getElementById("template");
const statusEl = document.getElementById("status");
const previewEl = document.getElementById("preview");

const SAMPLE_URL = "https://i.imgur.com/YBY0H9Y.jpeg";

function showStatus(msg) {
  statusEl.textContent = msg;
  log(msg);
}

function updatePreview() {
  try {
    const target = renderRedirect(SAMPLE_URL, textarea.value);
    setLinkedPreview(previewEl, SAMPLE_URL, target);
  } catch (e) {
    previewEl.textContent = `invalid template: ${e.message}`;
  }
}

async function load() {
  const template = await getRedirectTemplate();
  textarea.value = template;
  updatePreview();
  log("options page loaded. current template =", template);
}

textarea.addEventListener("input", updatePreview);

document.getElementById("save").addEventListener("click", async () => {
  const value = textarea.value.trim();
  if (!value) {
    showStatus("Please enter a template.");
    return;
  }
  await setRedirectTemplate(value);
  showStatus("Saved. imgur images now route through this template.");
});

document.getElementById("reset").addEventListener("click", async () => {
  await setRedirectTemplate(DEFAULT_REDIRECT_TEMPLATE);
  textarea.value = DEFAULT_REDIRECT_TEMPLATE;
  updatePreview();
  showStatus("Reset to default.");
});

// --- Optional access to embeds on third-party sites -----------------------
const ALL_SITES = { origins: ["<all_urls>"] };
const permStatusEl = document.getElementById("perm-status");
const grantBtn = document.getElementById("perm-grant");
const revokeBtn = document.getElementById("perm-revoke");

async function refreshPermState() {
  const granted = await browserAPI.permissions.contains(ALL_SITES);
  permStatusEl.textContent = granted
    ? "Currently enabled on all sites — imgur embeds on every website are unblocked."
    : "Default: only images opened directly on imgur.com work.";
  grantBtn.disabled = granted;
  revokeBtn.disabled = !granted;
  log("all-sites access:", granted);
}

grantBtn.addEventListener("click", async () => {
  // permissions.request must run inside the click gesture.
  const granted = await browserAPI.permissions.request(ALL_SITES);
  log("permissions.request(<all_urls>) ->", granted);
  await refreshPermState();
});

revokeBtn.addEventListener("click", async () => {
  await browserAPI.permissions.remove(ALL_SITES);
  log("permissions.remove(<all_urls>)");
  await refreshPermState();
});

load();
refreshPermState();
