const statusLine = document.querySelector("p");
const progress = document.querySelector("progress");
const button = document.querySelector("button");
const save = document.querySelector("a");
const gallery = JSON.parse(decodeURIComponent(location.hash.slice(1)));
const { id, items } = gallery;
const files = items.map((item) => item.file);
progress.max = files.length;
save.download = "imgur-gallery-" + id + ".zip";

function offer(label, action) {
  button.hidden = false;
  button.textContent = label;
  button.onclick = action;
}

async function start() {
  button.hidden = true;
  progress.hidden = true;
  statusLine.textContent = "Preparing gallery…";
  const routing = await readRouting();
  if (!routing.useRelay) {
    statusLine.textContent = "Enable the relay to download this gallery.";
    return;
  }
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
        if (await browserAPI.permissions.request(access)) start();
      });
      return;
    }
  }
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
    if (data.error) return fail();
    if (data.blob) {
      worker.terminate();
      progress.hidden = true;
      statusLine.textContent =
        files.length + " files ready. Check your downloads.";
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
      files.length +
      " / " +
      entries[data.index].name;
  };
  worker.postMessage({ entries, gallery });
}
start();
