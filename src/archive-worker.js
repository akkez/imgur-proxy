importScripts("zip.js");
zip.configure({ useWebWorkers: false });
self.onmessage = async ({ data: { entries, gallery } }) => {
  try {
    const writer = new zip.ZipWriter(new zip.BlobWriter("application/zip"), {
      level: 0,
    });
    for (const [index, { name, url }] of entries.entries()) {
      postMessage({ index });
      const response = await fetch(url, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(180000),
      });
      if (
        response.status !== 200 ||
        !/^(image|video)\//i.test(response.headers.get("content-type"))
      )
        throw Error("Invalid media");
      const blob = await response.blob();
      if (!blob.size) throw Error("Empty media");
      await writer.add(name, new zip.BlobReader(blob));
    }
    await writer.add(
      "index.html",
      new zip.TextReader(offlinePage(gallery, entries)),
    );
    postMessage({ blob: await writer.close() });
  } catch (error) {
    postMessage({ error: true });
  }
};

function escapeHTML(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function offlinePage({ title, author, path, items }, entries) {
  const css = __VIEWER_CSS__;
  const navigation = __GALLERY_NAV__;
  const heading = escapeHTML(title || "Imgur gallery");
  const post = "https://imgur.com" + escapeHTML(path);
  const byline = author
    ? `<a href="https://imgur.com/user/${encodeURIComponent(author)}">${escapeHTML(author)}</a>`
    : "";
  const figures = entries
    .map(({ name }, index) => {
      const item = items[index];
      const label = escapeHTML(item.title);
      const file = encodeURIComponent(name);
      const media = /\.(mp4|webm)$/i.test(name)
        ? `<video controls playsinline preload="metadata" src="${file}"></video>`
        : `<img loading="lazy" src="${file}" alt="${label}">`;
      return `<figure>${media}<figcaption><b>${label}</b> ${escapeHTML(item.description)}</figcaption></figure>`;
    })
    .join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${heading} / imgur fixer</title>
<style>${css}</style>
</head>
<body>
<header><a href="${post}">imgur</a><a href="${post}">View original post ↗</a></header>
<main>
<div class="post-meta">${byline}</div>
<div class="gallery-heading"><h1>${heading}</h1></div>
<section class="post">${figures}</section>
<footer><span>Archived with <a href="https://github.com/akkez/imgur-fixer">Imgur Fixer</a></span></footer>
</main>
<script>
${navigation}
const previews = new IntersectionObserver(records => {
  for (const {target,isIntersecting} of records) {
    if (!isIntersecting) continue;
    target.src=target.dataset.src;
    previews.unobserve(target);
  }
});
galleryNav(document.querySelector(".post"), fig => {
  const media=fig.firstElementChild;
  if (media.tagName==="IMG") return el("img",null,{alt:"",loading:"lazy",src:media.src});
  const thumb=el("video",null,{muted:true,playsInline:true,preload:"metadata"});
  thumb.dataset.src=media.src+"#t=0.01";
  previews.observe(thumb);
  return thumb;
});
</script>
</body></html>`;
}
