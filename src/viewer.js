(() => {
  if (!pageAPI(location.href) || document.contentType !== "text/html") return;
  const isBlockHeading = (text) =>
    /^content not available$/i.test(text?.trim());
  if (
    !isBlockHeading(document.title) &&
    !isBlockHeading(document.querySelector("h1")?.textContent)
  )
    return;
  if (
    !Array.from(document.querySelectorAll("p")).some((p) =>
      /^content not available in your region[.!]?$/i.test(
        p.textContent.trim().replace(/\s+/g, " "),
      ),
    )
  )
    return;
  __GALLERY_NAV__;
  const link = (href, label) => el("a", label, { href });
  const html = el("html", null, { lang: "en" });
  const head = el("head"),
    body = el("body");
  head.append(
    el("meta", null, {
      name: "viewport",
      content: "width=device-width,initial-scale=1",
    }),
    el("meta", null, { name: "referrer", content: "no-referrer" }),
    el("style", __VIEWER_CSS__),
  );
  html.append(head, body);
  document.documentElement.replaceWith(html);
  document.title = "imgur";
  const header = el("header"),
    form = el("form", null, { action: "/search" });
  const input = el("input", null, {
    type: "search",
    name: "q",
    placeholder: "search imgur.com",
    maxLength: 120,
    required: true,
    value: new URL(location.href).searchParams.get("q") || "",
  });
  input.setAttribute("aria-label", "search imgur.com");
  form.append(input, el("button", "Search"));
  header.append(link("/", "imgur"), form);
  const main = el("main"),
    heading = el("h1", "Loading…");
  main.append(heading);
  body.append(header, main);
  let routing;
  const image = (file) =>
    imageTarget("https://i.imgur.com/" + file, routing.redirectTemplate);
  function tile(item) {
    if (
      !/^[a-z0-9]{5,10}$/i.test(item.cover) ||
      !/^\/(gallery\/)?[a-z0-9]{5,10}$/i.test(item.link)
    )
      return;
    const entry = link(item.link);
    entry.className = "tile";
    entry.append(
      el("img", null, {
        src: image(item.cover + "m.jpg"),
        alt: "",
        loading: "lazy",
      }),
      el("strong", item.title),
    );
    if (Number.isSafeInteger(item.count) && item.count > 1)
      entry.append(
        el("span", String(item.count), {
          className: "album-count",
          title: item.count + " items",
        }),
      );
    return entry;
  }
  function figure(item) {
    if (
      !/^[a-z0-9]{5,10}$/i.test(item.id) ||
      !/^(mp4|webm|gif|png|jpe?g|webp|avif)$/.test(item.ext)
    )
      return;
    const file = item.id + "." + item.ext;
    const fig = el("figure");
    fig.dataset.id = item.id;
    const gif = item.ext === "gif";
    function picture() {
      const target = image(file);

      const img = el("img", null, {
        loading: "lazy",
        alt: item.title || "",
      });
      if (gif) {
        img.addEventListener(
          "error",
          () => {
            img.src = target;
          },
          { once: true },
        );
      }
      img.src = gif ? routing.relayUrl + "/" + file : target;
      return img;
    }
    if (gif || item.kind === "video") {
      const video = el("video", null, {
        controls: true,
        playsInline: true,
        preload: gif ? "metadata" : "none",
        poster: image(item.id + ".jpg"),
      });
      if (gif) {
        video.muted = true;
        video.loop = true;
        video.autoplay = !matchMedia("(prefers-reduced-motion: reduce)")
          .matches;
        video.addEventListener("error", () => video.replaceWith(picture()), {
          once: true,
        });
      }
      video.src = routing.relayUrl + "/" + (gif ? item.id + ".mp4" : file);
      fig.append(video);
    } else fig.append(picture());
    const caption = el("figcaption");
    caption.append(el("b", item.title), " ", item.description || "");
    fig.append(caption);
    return fig;
  }
  function thumbnail(fig) {
    const thumb = el("img", null, { alt: "", loading: "lazy" });
    const id = fig.dataset.id;
    const files = ["b.jpg", "b.webp", "h.jpg"];
    function loadThumb() {
      if (files.length) thumb.src = image(id + files.shift());
      else thumb.hidden = true;
    }
    thumb.addEventListener("error", loadThumb);
    loadThumb();
    return thumb;
  }
  function postMeta(post) {
    const row = el("div", null, { className: "post-meta" });
    if (post.author)
      row.append(link("/user/" + encodeURIComponent(post.author), post.author));
    if (Number.isSafeInteger(post.views))
      row.append(
        el(
          "span",
          post.views.toLocaleString() +
            " " +
            (post.views === 1 ? "view" : "views"),
        ),
      );
    if (post.createdAt) {
      const date = new Date(post.createdAt);
      const stamp = date.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
      row.append(
        el("time", stamp, {
          dateTime: post.createdAt,
          title: date.toISOString(),
        }),
      );
    }
    if (Number.isSafeInteger(post.upvotes))
      row.append(
        el("span", "↑ " + post.upvotes.toLocaleString(), {
          className: "votes",
          title: "Upvotes",
        }),
      );
    if (row.childElementCount) heading.before(row);
  }
  function tagLinks(tags) {
    const row = el("div", null, { className: "tags" });
    for (const tag of tags) {
      if (typeof tag === "string" && /^[a-z0-9_-]{1,64}$/i.test(tag))
        row.append(link("/t/" + encodeURIComponent(tag), "#" + tag));
    }
    return row;
  }
  function sortLinks() {
    const url = new URL(location.href);
    const selected = url.searchParams.get("sort") || "hot";
    const row = el("nav", null, { className: "sort" });
    row.setAttribute("aria-label", "Sort posts");
    url.searchParams.delete("page");
    for (const label of ["Hot", "New", "Top"]) {
      const key = label.toLowerCase();
      if (key === "hot") url.searchParams.delete("sort");
      else url.searchParams.set("sort", key);
      const a = link(url.href, label);
      if (selected === key) a.setAttribute("aria-current", "page");
      row.append(a);
    }
    return row;
  }
  function pagination(page, hasItems) {
    const row = el("div", null, { className: "pagination" });
    function button(n, label) {
      const url = new URL(location.href);
      if (n === 0) url.searchParams.delete("page");
      else url.searchParams.set("page", n);
      row.append(link(url.href, label));
    }
    if (page > 0) button(page - 1, "← Previous page");
    if (hasItems && page < 100) button(page + 1, "Next page →");
    if (row.childElementCount) main.append(row);
  }
  function footer() {
    const footer = el("footer");
    const store =
      browserAPI.runtime.getManifest().manifest_version === 2
        ? "https://addons.mozilla.org/en-US/firefox/addon/imgur-fixer/"
        : "https://chromewebstore.google.com/detail/hmamlkfkaeadmjggdnihibjbegefeaga";
    const credit = el("div");
    credit.append(
      "rendered by ",
      link(store, "Imgur Fixer"),
      " as imgur.com is unavailable in your region",
    );
    footer.append(
      credit,
      link("https://github.com/akkez/imgur-fixer", "source code"),
    );
    return footer;
  }
  function renderRelayDisabled() {
    header.remove();
    main.className = "relay-note";
    document.title = heading.textContent = "Imgur is blocked in your region";
    const note = el(
      "p",
      "Sorry, we can’t show this page because the Cloudflare relay is off in your settings.",
    );
    const settings = link("#", "Open settings");
    settings.addEventListener("click", (event) => {
      event.preventDefault();
      Promise.resolve(
        browserAPI.runtime.sendMessage({ type: "open-options" }),
      ).catch(() => {});
    });
    main.append(note, settings);
  }
  async function show() {
    const result = await browserAPI.runtime.sendMessage({
      type: "view",
    });
    if (result?.relayDisabled) {
      routing = result.routing;
      renderRelayDisabled();
      return;
    }
    const { status, data, routing: config, next } = result;
    if (!data)
      throw new Error(
        status === 404
          ? "Post not found"
          : status === 429
            ? "Imgur rate limit reached"
            : "Could not load Imgur",
      );
    routing = config;
    document.title = data.title + " / imgur";
    heading.textContent = data.title;
    if (data.single && data.post) postMeta(data.post);
    if (data.single) {
      if (
        typeof next === "string" &&
        /^\/(gallery\/)?[a-z0-9]{5,10}$/i.test(next)
      ) {
        const more = link(next, "Next post →");
        more.className = "next-post";
        const row = main.querySelector(".post-meta");
        if (row) row.append(more);
        else heading.before(more);
      }
    } else {
      if (data.tags.length) main.prepend(tagLinks(data.tags));
      if (location.pathname === "/" || /^\/t\//i.test(location.pathname)) {
        const bar = el("div", null, { className: "feed-heading" });
        heading.replaceWith(bar);
        bar.append(heading, sortLinks());
      }
    }
    const list = el("section", null, {
      className: data.single ? "post" : "grid",
    });
    for (const item of data.items) {
      const node = data.single ? figure(item) : tile(item);
      if (node) list.append(node);
    }
    main.append(list);
    if (!list.childElementCount)
      main.append(el("p", "No results. Try another search."));
    if (!data.single) pagination(data.page, list.childElementCount > 0);
    else if (data.tags.length) main.append(tagLinks(data.tags));
    main.append(footer());
    if (data.single && list.childElementCount > 1) {
      galleryNav(list, thumbnail);
      if (window !== window.top) return;
      const gallery = archiveGallery(galleryPath(location.pathname), data);
      if (!gallery || gallery.items.length !== list.childElementCount) return;
      const bar = el("div", null, { className: "gallery-heading" });
      const download = el("button", "↓ Download all (ZIP)");
      download.addEventListener("click", () => {
        browserAPI.runtime.sendMessage({ type: "archive" });
      });
      heading.before(bar);
      bar.append(heading, download);
      return gallery.items.length;
    }
  }
  const ready = show().catch((error) => {
    heading.textContent = error.message;
    main.append(link(location.href, "Try again"));
  });
  browserAPI.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type !== "gallery-count") return;
    ready.then((count) => respond(count || 0));
    return true;
  });
})();
