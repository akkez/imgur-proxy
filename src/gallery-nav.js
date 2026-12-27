function el(tag, text, props = {}) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  return Object.assign(element, props);
}
function galleryNav(list, thumbnail) {
  const body = list.ownerDocument.body;
  const figures = Array.from(list.children);
  const nav = el("nav", null, { className: "gallery-nav" });
  nav.setAttribute("aria-label", "Gallery");
  const count = el("span");
  const strip = el("div");
  nav.append(count, strip);
  body.classList.add("has-gallery");
  body.append(nav);
  let current = -1;
  let pinned = null;
  let alignedY;
  let settling;

  const buttons = figures.map((fig, index) => {
    const number = String(index + 1);
    const video = fig.querySelector("video");
    const label = (video ? "Video " : "Image ") + number;
    const button = el("button", null, {
      title: fig.querySelector("figcaption").textContent.trim() || label,
    });
    button.setAttribute("aria-label", label);
    const thumb = thumbnail(fig);
    button.append(thumb, el("span", number));
    if (video) button.append(el("i", "▶"));
    button.addEventListener("click", () => {
      pinned = fig;
      select(index, true);
      clearTimeout(settling);
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        settling = null;
        align();
      } else {
        settling = setTimeout(finish, 180);
        fig.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
    strip.append(button);
    return button;
  });

  function select(index, reveal = false) {
    if (current === index && !reveal) return;
    buttons[current]?.removeAttribute("aria-current");
    current = index;
    count.textContent = index + 1 + " / " + figures.length;
    const button = buttons[index];
    button.setAttribute("aria-current", "true");
    const top = button.offsetTop;
    if (
      top < strip.scrollTop ||
      top + button.offsetHeight > strip.scrollTop + strip.clientHeight
    )
      strip.scrollTop = top - (strip.clientHeight - button.offsetHeight) / 2;
  }

  function align() {
    if (!pinned) return;
    pinned.scrollIntoView({ block: "start" });
    alignedY = scrollY;
  }
  function finish() {
    settling = null;
    align();
  }
  function sync() {
    if (settling) return;
    if (pinned && scrollY === alignedY) return;
    pinned = null;
    const bottom =
      window.scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
    let first = 0,
      end = figures.length;
    while (first + 1 < end) {
      const mid = (first + end) >> 1;
      if (figures[mid].getBoundingClientRect().top <= innerHeight * 0.35)
        first = mid;
      else end = mid;
    }
    select(bottom && scrollY > 0 ? figures.length - 1 : first);
  }
  for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) {
    window.addEventListener(
      type,
      (event) => {
        if (!settling || nav.contains(event.target)) return;
        clearTimeout(settling);
        pinned = settling = null;
        sync();
      },
      { passive: true },
    );
  }
  window.addEventListener(
    "scroll",
    () => {
      if (!settling) return sync();
      clearTimeout(settling);
      settling = setTimeout(finish, 120);
    },
    { passive: true },
  );
  const observer = new ResizeObserver(() => {
    if (!settling) align();
    sync();
  });
  observer.observe(list);
  sync();
}
