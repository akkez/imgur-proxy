const firefox = browserAPI.runtime.getManifest().manifest_version === 2;
const template = document.querySelector("#template");
const relay = document.querySelector("#relay");
const useRelay = document.querySelector("#use-relay");
const preview = document.querySelector("#preview");
const statusEl = document.querySelector("#status");
const save = document.querySelector("#save");
const reset = document.querySelector("#reset");
const sample = "https://i.imgur.com/YBY0H9Y.jpeg";

function previewLink(href) {
  const a = document.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = href;
  return a;
}

function imagePreview() {
  const value = template.value.trim();
  if (!value) throw Error("Enter an image URL template.");
  const target = imageTarget(sample, value);
  preview.replaceChildren(previewLink(sample), " → ", previewLink(target));
  return value;
}

function render(config) {
  relay.value = config.relayUrl;
  useRelay.checked = config.useRelay !== false;
  relay.disabled = !useRelay.checked;
  if (firefox) {
    document.querySelector("#images").hidden = false;
    template.value = config.redirectTemplate;
    updatePreview();
  }
}

function updatePreview() {
  statusEl.textContent = "";
  try {
    imagePreview();
  } catch (error) {
    preview.textContent = error.message;
  }
}

function busy(value) {
  save.disabled = reset.disabled = value;
}

async function persist(defaults) {
  busy(true);
  statusEl.className = "status";
  try {
    const config = {
      relayUrl: defaults ? RELAY : relayOrigin(relay.value.trim()),
      useRelay: defaults ? true : useRelay.checked,
    };
    if (firefox) {
      config.redirectTemplate = defaults
        ? DEFAULT_REDIRECT_TEMPLATE
        : imagePreview();
      await browserAPI.storage.local.set(config);
    } else {
      const previous = await readRouting();
      await installChromeRules(config.relayUrl, config.useRelay);
      try {
        await browserAPI.storage.local.set(config);
      } catch (error) {
        await installChromeRules(previous.relayUrl, previous.useRelay);
        throw error;
      }
    }
    render(config);
    statusEl.textContent = defaults
      ? "Defaults restored."
      : "Saved. Reload open pages to apply.";
  } catch (error) {
    statusEl.classList.add("error");
    statusEl.textContent = error.message;
  } finally {
    busy(false);
  }
}

template.addEventListener("input", updatePreview);
relay.addEventListener("input", () => {
  statusEl.textContent = "";
});
useRelay.addEventListener("change", () => {
  relay.disabled = !useRelay.checked;
  statusEl.textContent = "";
});
save.addEventListener("click", () => persist(false));
reset.addEventListener("click", () => persist(true));
readRouting().then((config) => {
  render(config);
  busy(false);
});
