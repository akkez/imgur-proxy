const statusLine = document.querySelector("p");
const progress = document.querySelector("progress");
const button = document.querySelector("button");
const save = document.querySelector("a");
const path = galleryPath(location.hash.slice(1));
window.addEventListener("hashchange", () => location.reload());

function offer(label, action) {
  button.hidden = false;
  button.textContent = label;
  button.onclick = action;
}

async function start() {
  button.hidden = true;
  progress.hidden = true;
  statusLine.textContent = "Preparing gallery…";
  if (!path) {
    statusLine.textContent =
      "Invalid gallery link. Open the gallery on imgur and try again.";
    return;
  }
  try {
    await prepare();
  } catch (error) {
    warn(error);
    statusLine.textContent = "Could not load the gallery.";
    offer("Try again", start);
  }
}

async function prepare() {
  const routing = await readRouting();
  if (!routing.useRelay) {
    statusLine.textContent = "Enable the relay to download this gallery.";
    return;
  }
  const gallery = await fetchGallery(path, routing.relayUrl);
  if (!gallery) {
    statusLine.textContent = "No downloadable gallery found.";
    return;
  }
  const files = gallery.items.map((item) => item.file);
  progress.max = files.length;
  save.download = "imgur-gallery-" + path.split("/").pop() + ".zip";
  const entries = files.map((file, index) => {
    const media = /\.(mp4|webm|gif)$/.test(file);
    const url = media
      ? routing.relayUrl + "/" + file
      : imageTarget("https://i.imgur.com/" + file, routing.redirectTemplate);
    const name =
      String(index + 1).padStart(String(files.length).length, "0") + "-" + file;
    return { name, url, media };
  });
  const photo = entries.find((entry) => !entry.media);
  if (photo) {
    const proxy = new URL(photo.url);
    const access = { origins: [proxy.protocol + "//" + proxy.hostname + "/*"] };
    if (!(await browserAPI.permissions.contains(access))) {
      statusLine.textContent =
        "Allow access to " +
        proxy.hostname +
        " to read the full-size images. The ZIP is created on this device.";
      offer("Allow and download", async () => {
        if (await browserAPI.permissions.request(access))
          download(entries, gallery);
      });
      return;
    }
  }
  download(entries, gallery);
}

function download(entries, gallery) {
  button.hidden = true;
  const worker = new Worker("archive-worker.js");
  progress.hidden = false;
  progress.value = 0;
  function fail() {
    worker.terminate();
    statusLine.textContent =
      "Could not archive " +
      entries[progress.value]?.name +
      ". No partial ZIP was saved.";
    offer("Try again", start);
  }
  worker.onerror = fail;
  worker.onmessage = ({ data }) => {
    if (data.tooLarge) {
      worker.terminate();
      progress.hidden = true;
      statusLine.textContent =
        "This gallery is too large for a standard ZIP. Download the files individually.";
      return;
    }
    if (data.error) return fail();
    if (data.blob) {
      worker.terminate();
      progress.hidden = true;
      statusLine.textContent =
        entries.length + " files ready. Check your downloads.";
      save.href = URL.createObjectURL(data.blob);
      save.hidden = false;
      save.click();
      return;
    }
    progress.value = data.index;
    statusLine.textContent =
      "Adding " +
      (data.index + 1) +
      " of " +
      entries.length +
      " / " +
      entries[data.index].name;
  };
  worker.postMessage({ entries, gallery });
}
start();
