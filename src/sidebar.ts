import { pkgUrl, typeUrl } from "./shared.ts";
import {
  searchPreview,
  type SearchPreviewIndex,
  type SymbolPreview,
  symbolPreviewOf,
} from "./symbol-previews.ts";
import {
  FOCUS,
  GHOST_ICON_BUTTON,
  LINK_DECORATION,
} from "./reference-style.ts";

const STORAGE = "reference-pins-v1";
const LINK = `text-azure-700 dark:text-azure-300 ${LINK_DECORATION} ${FOCUS}`;
const ACTION =
  `inline-flex shrink-0 items-center justify-center rounded-sm text-steel-700 hover:bg-steel-300 hover:text-ink-700 dark:text-steel-600 dark:hover:bg-ink-600 dark:hover:text-steel-400 ${FOCUS}`;
const ROW_ACTION = `${ACTION} size-6`;
const GRIP_ACTION =
  `inline-flex shrink-0 items-center justify-end cursor-grab active:cursor-grabbing touch-none select-none [-webkit-touch-callout:none] self-stretch text-steel-600 opacity-60 group-hover:opacity-100 focus-visible:opacity-100 ${FOCUS}`;
const REMOVE_ACTION =
  `${ROW_ACTION} cursor-pointer pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:opacity-100`;
const CONTENT_LINK =
  `block rounded-r-sm border-l-2 border-transparent py-1 pl-2 pr-1 text-sm wrap-anywhere hover:bg-steel-200 dark:hover:bg-ink-600 aria-[current]:border-steel-600 aria-[current]:font-semibold ${LINK_DECORATION} ${FOCUS}`;
// Lucide SVG geometry (see LICENSE-lucide in the repository root).
const ICONS = {
  copy:
    '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  grip:
    '<circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/>',
} as const;
// Phosphor regular push-pin and push-pin-slash (see LICENSE-phosphor).
const PIN_ICONS = {
  pin:
    '<path d="M235.32,81.37,174.63,20.69a16,16,0,0,0-22.63,0L98.37,74.49c-10.66-3.34-35-7.37-60.4,13.14a16,16,0,0,0-1.29,23.78L85,159.71,42.34,202.34a8,8,0,0,0,11.32,11.32L96.29,171l48.29,48.29A16,16,0,0,0,155.9,224c.38,0,.75,0,1.13,0a15.93,15.93,0,0,0,11.64-6.33c19.64-26.1,17.75-47.32,13.19-60L235.33,104A16,16,0,0,0,235.32,81.37ZM224,92.69h0l-57.27,57.46a8,8,0,0,0-1.49,9.22c9.46,18.93-1.8,38.59-9.34,48.62L48,100.08c12.08-9.74,23.64-12.31,32.48-12.31A40.13,40.13,0,0,1,96.81,91a8,8,0,0,0,9.25-1.51L163.32,32,224,92.68Z"/>',
  unpin:
    '<path d="M53.92,34.62A8,8,0,1,0,42.08,45.38L67.37,73.2A69.82,69.82,0,0,0,38,87.63a16,16,0,0,0-1.29,23.78L85,159.71,42.34,202.34a8,8,0,0,0,11.32,11.32L96.29,171l48.29,48.29A16,16,0,0,0,155.9,224c.38,0,.75,0,1.13,0a15.93,15.93,0,0,0,11.64-6.33,89.75,89.75,0,0,0,11.58-20.27l21.84,24a8,8,0,1,0,11.84-10.76ZM155.9,208,48,100.08C58.23,91.83,69.2,87.72,80.66,87.81l87.16,95.88C165.59,193.56,160.24,202.23,155.9,208Zm79.42-104-44.64,44.79a8,8,0,1,1-11.33-11.3L224,92.7,163.32,32,122.1,73.35a8,8,0,0,1-11.33-11.29L152,20.7a16,16,0,0,1,22.63,0l60.69,60.68A16,16,0,0,1,235.32,104Z"/>',
} as const;
type IconName = keyof typeof ICONS | keyof typeof PIN_ICONS;
const HEADING = "mb-1.5 text-sm font-bold";
const BADGE =
  "inline-flex size-5 shrink-0 items-center justify-center rounded-sm bg-steel-300 font-mono text-xs font-medium text-steel-700 dark:bg-ink-600 dark:text-steel-400";
const KINDS = { P: "Package", C: "Class", S: "Struct", E: "Enum" } as const;
type Kind = keyof typeof KINDS;
interface Pin {
  path: string;
  kind: Kind;
}
const key = (pin: Pin) => JSON.stringify([pin.path, pin.kind]);
const url = (pin: Pin) =>
  pin.kind === "P" ? pkgUrl(pin.path) : typeUrl(pin.path);

function validPin(value: unknown): value is Pin {
  if (!value || typeof value !== "object") return false;
  const p = value as Partial<Pin> & { member?: unknown };
  return typeof p.path === "string" && !!p.path && /^[\w./-]+$/.test(p.path) &&
    !p.path.includes("//") &&
    !p.path.split("/").some((part) => part === "." || part === "..") &&
    typeof p.kind === "string" && Object.hasOwn(KINDS, p.kind) &&
    p.member === undefined;
}

function readPins(): Pin[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(STORAGE) ?? "[]");
    if (Array.isArray(data)) {
      return [
        ...new Map(data.filter(validPin).map((pin) => [key(pin), pin]))
          .values(),
      ];
    }
  } catch { /* Storage may be disabled or contain invalid data. */ }
  return [];
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  classes = "",
  text = "",
) {
  const node = document.createElement(tag);
  node.className = classes;
  node.textContent = text;
  return node;
}

function button(
  label: string,
  handler: () => void,
  classes = `${ACTION} size-7 cursor-pointer`,
) {
  const node = element("button", classes, label);
  node.type = "button";
  node.addEventListener("click", handler);
  return node;
}

function setIcon(node: HTMLElement, name: IconName) {
  // All SVG markup comes from the fixed icon table, never declaration data.
  if (name === "pin" || name === "unpin") {
    node.innerHTML =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" class="size-4 shrink-0">${
        PIN_ICONS[name]
      }</svg>`;
    return;
  }
  node.innerHTML =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" class="size-4 shrink-0">${
      ICONS[name]
    }</svg>`;
}

function iconButton(
  name: IconName,
  label: string,
  handler: () => void,
  classes = `${ACTION} size-7 cursor-pointer`,
) {
  const node = button("", handler, classes);
  setIcon(node, name);
  node.title = label;
  node.setAttribute("aria-label", label);
  return node;
}

function section(title: string) {
  const node = element(
    "section",
    "not-first:border-t not-first:pt-3 border-steel-500 dark:border-ink-500",
  );
  node.append(element("h2", HEADING, title));
  return node;
}

export function initSidebar(
  main: HTMLElement,
  closePreview: () => void,
  getSearch: () => Promise<SearchPreviewIndex>,
) {
  const side = document.querySelector<HTMLElement>("#side")!;
  const menu = document.querySelector<HTMLButtonElement>("#menu")!;
  const closeMenu = document.querySelector<HTMLButtonElement>("#menu-close")!;
  const workspace = document.querySelector<HTMLElement>("#workspace")!;
  const serverMeta = document.querySelector<HTMLElement>("#server-meta")!;
  const sidebarVersion = document.querySelector<HTMLElement>(
    "#sidebar-version",
  )!;
  const headerVersion = document.querySelector<HTMLElement>("#header-version")!;
  const context = document.querySelector<HTMLElement>("#sidebar-context")!;
  const pinned = document.querySelector<HTMLElement>("#sidebar-pins")!;
  const mobile = matchMedia("(width < 48rem)");
  let pins = readPins();
  let sections: { target: HTMLElement; link: HTMLAnchorElement }[] = [];
  let scrollFrame = 0;
  let pagePin: { control: HTMLButtonElement; pin: Pin } | undefined;
  const previewCache = new Map<string, SymbolPreview | null>();
  let catalogue: Promise<SearchPreviewIndex> | undefined;
  let previewScript: HTMLScriptElement | undefined;
  let previewUpdatePending = false;
  let drag: {
    pin: Pin;
    row: HTMLElement;
    pointer: number;
    touch: boolean;
    startX: number;
    startY: number;
    x: number;
    y: number;
    centreOffset: number;
    active: boolean;
    target: number;
    ghost?: HTMLElement;
  } | undefined;
  let dragFrame = 0;
  let suppressClick = false;
  const announcement = element("p", "sr-only");
  announcement.setAttribute("role", "status");
  pinned.after(announcement);

  // An exit needs both discrete display and top-layer retention. In browsers
  // without overlay support, keep the same aside visible in normal stacking
  // order after the native popover closes, and animate a temporary backdrop.
  function supportsDiscreteExit() {
    if (
      !CSS.supports("overlay", "auto") ||
      !CSS.supports("transition-behavior", "allow-discrete")
    ) return false;
    // Parsing allow-discrete does not guarantee that display can transition.
    const probe = element(
      "div",
      "fixed invisible pointer-events-none block transition-[display] transition-discrete duration-1000",
    );
    document.body.append(probe);
    getComputedStyle(probe).display;
    probe.classList.replace("block", "hidden");
    const supported = getComputedStyle(probe).display === "block";
    probe.remove();
    return supported;
  }
  const discreteExit = supportsDiscreteExit();
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let changingPopoverMode = false;
  let exit:
    | { panel: Animation; backdrop: HTMLElement; fade: Animation }
    | undefined;
  function clearExit() {
    if (!exit) return;
    const { panel, backdrop, fade } = exit;
    exit = undefined;
    side.removeAttribute("data-exiting");
    side.inert = false;
    panel.cancel();
    fade.cancel();
    backdrop.remove();
  }
  function startExit() {
    if (
      discreteExit || !mobile.matches || reducedMotion.matches ||
      changingPopoverMode
    ) return;
    clearExit();
    const rect = side.getBoundingClientRect();
    if (!rect.width || rect.right <= 0) return;
    const opacity = Math.max(0, Math.min(1, 1 + rect.left / rect.width));
    const duration = parseFloat(
      side.style.getPropertyValue("--drawer-duration") || "280",
    );
    const easing = side.style.getPropertyValue("--drawer-ease") ||
      "cubic-bezier(0.32,0.72,0,1)";
    const backdrop = element(
      "div",
      "fixed inset-0 z-40 pointer-events-none bg-ink-950/35 backdrop-blur-sm",
    );
    backdrop.setAttribute("aria-hidden", "true");
    side.before(backdrop);
    // beforetoggle cannot cancel a native close. Retain the rendered aside,
    // not the popover, so light dismissal and platform back still work.
    side.setAttribute("data-exiting", "");
    const timing = { duration, easing, fill: "both" as const };
    const panel = side.animate([
      { translate: `${rect.left}px 0` },
      { translate: `${-rect.width}px 0` },
    ], timing);
    const fade = backdrop.animate([{ opacity }, { opacity: 0 }], timing);
    const current = exit = { panel, backdrop, fade };
    // Let native focus restoration run before making the exiting aside inert.
    queueMicrotask(() => {
      if (exit === current && !side.matches(":popover-open")) side.inert = true;
    });
    void Promise.allSettled([panel.finished, fade.finished]).then(() => {
      if (exit === current) clearExit();
    });
  }

  // Keep the desktop aside in normal flow; on mobile it is an auto popover
  // so light dismiss, Escape, and the platform close request are native.
  function setMenu(open: boolean) {
    if (!open && drag) finishDrag(false);
    if (!mobile.matches) return;
    if (open && !side.matches(":popover-open")) side.showPopover();
    else if (!open && side.matches(":popover-open")) side.hidePopover();
    if (!open && side.getAttribute("popover") === "manual") {
      side.setAttribute("popover", "auto");
    }
  }
  // Tailwind's four spacing units (w-4) are one rem with the default scale.
  // Track only a touch starting at that edge when closed. An open drawer can
  // be swiped left from its surface, except when reordering a pin.
  const clamp = (value: number, min: number, max: number) =>
    Math.min(max, Math.max(min, value));
  type SwipeSample = { x: number; time: number };
  type Swipe = {
    id: number;
    wasOpen: boolean;
    x: number;
    y: number;
    width: number;
    startProgress: number;
    progress: number;
    samples: SwipeSample[];
    active: boolean;
  };
  let swipe: Swipe | undefined;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  function clearSettle() {
    clearTimeout(settleTimer);
    settleTimer = undefined;
    side.style.removeProperty("--drawer-duration");
    side.style.removeProperty("--drawer-ease");
  }
  function clearSwipe() {
    swipe = undefined;
    side.removeAttribute("data-swiping");
    side.style.removeProperty("--drawer-x");
    side.style.removeProperty("--drawer-progress");
  }
  function releaseVelocity(state: Swipe, time: number) {
    const last = state.samples.at(-1)!;
    // Ignore a trailing stationary event, but not a deliberate pause.
    if (time - last.time > 80) return 0;
    const first =
      state.samples.find((sample) => last.time - sample.time <= 90) ?? last;
    const elapsed = last.time - first.time;
    return elapsed > 0 ? clamp((last.x - first.x) / elapsed, -2.5, 2.5) : 0;
  }
  function finishSwipe(open: boolean, velocity = 0) {
    const state = swipe;
    if (!state?.active) {
      clearSwipe();
      return;
    }
    // Commit the dragged position before enabling transitions again.
    side.getBoundingClientRect();
    swipe = undefined;
    if (open && side.getAttribute("popover") === "manual") {
      // The gesture starts outside the drawer. Keep the existing manual-to-auto
      // handoff to avoid light dismissal on the same touch's release.
      changingPopoverMode = true;
      try {
        side.hidePopover();
        side.setAttribute("popover", "auto");
        side.showPopover();
        side.getBoundingClientRect();
      } finally {
        changingPopoverMode = false;
      }
    }
    // A flick should carry through the release; a short snap should not take
    // as long as a full-width slide. Match the easing's initial slope to speed.
    const remaining = Math.abs((open ? 1 : 0) - state.progress) * state.width;
    const toward = velocity * (open ? 1 : -1);
    const duration = Math.round(
      clamp(
        120 + 220 * remaining / state.width - 45 * Math.max(0, toward),
        120,
        340,
      ),
    );
    const slope = toward > 0 && remaining > 0
      ? clamp(0.2 * toward * duration / remaining, 0, 1)
      : toward < 0
      ? 0
      : 0.45;
    clearSettle();
    side.style.setProperty("--drawer-duration", `${duration}ms`);
    side.style.setProperty(
      "--drawer-ease",
      `cubic-bezier(0.2, ${slope}, 0.2, 1)`,
    );
    if (!open && !discreteExit) {
      // Capture the dragged position before removing its inline variables.
      setMenu(false);
      clearSwipe();
    } else {
      clearSwipe();
      setMenu(open);
    }
    settleTimer = setTimeout(clearSettle, duration + 50);
  }
  function updateSwipe(state: Swipe, x: number, time: number) {
    if (x !== state.samples.at(-1)?.x) {
      state.samples.push({ x, time });
      // Keep a short movement history, rather than a single noisy event delta.
      while (state.samples.length > 2 && state.samples[1].time < time - 100) {
        state.samples.shift();
      }
    }
    state.progress = clamp(
      state.startProgress + (x - state.x) / state.width,
      0,
      1,
    );
    side.style.setProperty("--drawer-x", `${(state.progress - 1) * 100}%`);
    // Only the backdrop fades. The drawer itself stays opaque.
    side.style.setProperty("--drawer-progress", String(state.progress));
  }
  document.addEventListener("touchstart", (event) => {
    if (swipe) {
      if (event.touches.length !== 1) finishSwipe(swipe.wasOpen);
      return;
    }
    if (
      !mobile.matches || drag || event.touches.length !== 1 ||
      document.querySelector(".DocSearch-Modal, dialog[open]")
    ) return;
    const target = event.target;
    if (
      !(target instanceof Element) ||
      target.closest(
        "[data-pin-grip], [data-pin-drag-ghost], input, textarea, select, [contenteditable=true]",
      )
    ) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const wasOpen = side.matches(":popover-open");
    const edge = parseFloat(
      getComputedStyle(document.documentElement).fontSize,
    );
    if (wasOpen ? !side.contains(target) : touch.clientX > edge) return;
    swipe = {
      id: touch.identifier,
      wasOpen,
      x: touch.clientX,
      y: touch.clientY,
      width: wasOpen ? side.getBoundingClientRect().width : innerWidth * 0.75,
      samples: [{ x: touch.clientX, time: event.timeStamp }],
      startProgress: wasOpen ? 1 : 0,
      progress: wasOpen ? 1 : 0,
      active: false,
    };
  }, { passive: true, capture: true });
  document.addEventListener("touchmove", (event) => {
    const state = swipe;
    if (!state) return;
    const touch = [...event.touches].find((item) =>
      item.identifier === state.id
    );
    if (!touch || event.touches.length !== 1 || drag) {
      finishSwipe(state.wasOpen);
      return;
    }
    if (!state.active) {
      const dx = touch.clientX - state.x, dy = touch.clientY - state.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
      // Do not steal vertical scrolling or a gesture in the wrong direction.
      if (
        Math.abs(dx) <= Math.abs(dy) || (state.wasOpen ? dx >= 0 : dx <= 0) ||
        !event.cancelable
      ) {
        clearSwipe();
        return;
      }
      // Re-grabbing a settling drawer starts from its rendered position,
      // not from the fully open/closed state.
      const rect = side.getBoundingClientRect();
      if (rect.width > 0) {
        state.width = rect.width;
        state.startProgress = clamp(1 + rect.left / rect.width, 0, 1);
      }
      state.active = true;
      clearSettle();
      side.setAttribute("data-swiping", "");
      updateSwipe(state, touch.clientX, event.timeStamp);
      if (!state.wasOpen) {
        side.setAttribute("popover", "manual");
        setMenu(true);
        state.width = side.getBoundingClientRect().width || state.width;
      }
    }
    if (event.cancelable) event.preventDefault();
    updateSwipe(state, touch.clientX, event.timeStamp);
  }, { passive: false, capture: true });
  document.addEventListener("touchend", (event) => {
    const state = swipe;
    if (!state) return;
    const touch = [...event.changedTouches].find((item) =>
      item.identifier === state.id
    );
    if (!touch) return;
    if (!state.active) {
      clearSwipe();
      return;
    }
    if (event.cancelable) event.preventDefault();
    updateSwipe(state, touch.clientX, event.timeStamp);
    const velocity = releaseVelocity(state, event.timeStamp);
    // Project the release position 150ms forward. Allow a deliberate flick
    // to complete the gesture without traversing most of the drawer.
    const displacement = touch.clientX - state.x;
    const projected = state.progress +
      (Math.abs(displacement) >= 12 ? velocity * 150 / state.width : 0);
    const open = projected >= (state.wasOpen ? 0.65 : 0.35);
    finishSwipe(open, velocity);
  }, { passive: false, capture: true });
  document.addEventListener("touchcancel", () => {
    if (swipe) finishSwipe(swipe.wasOpen);
  }, { passive: true, capture: true });
  globalThis.addEventListener("blur", () => {
    if (swipe) finishSwipe(swipe.wasOpen);
  });

  side.addEventListener("beforetoggle", (event) => {
    const open = (event as ToggleEvent).newState === "open";
    if (!open && drag) finishDrag(false);
    if (open) clearExit();
    else startExit();
    if (!open && swipe) clearSwipe();
    closePreview();
    menu.setAttribute("aria-expanded", String(open));
    if (!open) workspace.inert = false;
  });
  side.addEventListener("toggle", () => {
    const open = side.matches(":popover-open");
    if (open) closeMenu.focus({ preventScroll: true });
    workspace.inert = open;
  });
  function syncLayout() {
    clearExit();
    clearSettle();
    if (swipe) clearSwipe();
    if (drag) finishDrag(false);
    if (side.matches(":popover-open")) side.hidePopover();
    workspace.inert = false;
    menu.setAttribute("aria-expanded", "false");
    if (mobile.matches) {
      side.setAttribute("popover", "auto");
      sidebarVersion.append(serverMeta);
    } else {
      side.removeAttribute("popover");
      headerVersion.append(serverMeta);
    }
  }
  mobile.addEventListener("change", syncLayout);
  syncLayout();
  side.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("a[href]")) {
      setMenu(false);
    }
  });
  document.addEventListener("reference-search", () => setMenu(false));

  function isPinned(pin: Pin) {
    return pins.some((item) => key(item) === key(pin));
  }
  function updateControls() {
    if (!pagePin) return;
    const { control, pin } = pagePin;
    const active = isPinned(pin);
    setIcon(control, active ? "unpin" : "pin");
    control.setAttribute("aria-pressed", String(active));
    control.title = active ? "Unpin declaration" : "Pin declaration";
  }
  function markPins() {
    const path = location.pathname.replace(/\.html$/, "");
    for (const link of pinned.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      const same = link.pathname.replace(/\.html$/, "") === path;
      if (same) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  }
  // Prefer metadata already embedded in this page. The catalogue is only
  // needed for missing pins, and shares the wiki editor's cached request.
  function collectPagePreviews() {
    const wanted = new Map(
      pins.filter((pin) => pin.kind !== "P" && !previewCache.has(key(pin)))
        .map((pin) => [new URL(url(pin), document.baseURI).href, pin]),
    );
    if (!wanted.size) return;
    const heading = main.querySelector<HTMLElement>(
      "h1[data-declaration-preview]",
    );
    if (heading) {
      const current = pins.find((pin) =>
        pin.kind !== "P" && pin.path === heading.dataset.declarationPath &&
        pin.kind === heading.dataset.declarationKind
      );
      if (current && !previewCache.has(key(current))) {
        try {
          const preview = JSON.parse(
            heading.dataset.declarationPreview!,
          ) as SymbolPreview;
          previewCache.set(key(current), preview);
          wanted.delete(new URL(url(current), document.baseURI).href);
        } catch { /* Fall back to the catalogue. */ }
      }
    }
    if (!wanted.size) return;
    for (
      const link of main.querySelectorAll<HTMLAnchorElement>(
        "a[data-symbol-preview]",
      )
    ) {
      const pin = wanted.get(link.href);
      if (!pin) continue;
      try {
        const preview = symbolPreviewOf(link);
        if (preview) {
          previewCache.set(key(pin), preview);
          wanted.delete(link.href);
        }
      } catch { /* Fall back to the catalogue. */ }
      if (!wanted.size) break;
    }
  }
  function attachPreviews() {
    // Do not replace rows (or disturb focus) when metadata arrives. The preview
    // renderer caches script nodes, so use a new table when the data changes.
    if (drag?.active) {
      previewUpdatePending = true;
      return;
    }
    previewUpdatePending = false;
    closePreview();
    const previews: SymbolPreview[] = [];
    const links = pinned.querySelectorAll<HTMLAnchorElement>("[data-pin-link]");
    for (const [index, pin] of pins.entries()) {
      const link = links[index];
      if (!link) continue;
      const preview = pin.kind === "P" ? null : previewCache.get(key(pin));
      if (!preview) {
        delete link.dataset.symbolPreview;
        continue;
      }
      link.dataset.symbolPreview = String(previews.length);
      previews.push(preview);
    }
    previewScript?.remove();
    previewScript = document.createElement("script");
    previewScript.type = "application/json";
    previewScript.dataset.symbolPreviews = "";
    previewScript.textContent = JSON.stringify(previews);
    pinned.append(previewScript);
  }
  async function loadMissingPreviews() {
    collectPagePreviews();
    attachPreviews();
    const missing = pins.filter((pin) =>
      pin.kind !== "P" && !previewCache.has(key(pin))
    );
    if (!missing.length) return;
    try {
      catalogue ??= getSearch().catch((error) => {
        catalogue = undefined;
        throw error;
      });
      const index = await catalogue;
      for (const pin of missing) {
        if (previewCache.has(key(pin)) || !isPinned(pin)) continue;
        const i = index.t.indexOf(pin.path);
        previewCache.set(
          key(pin),
          i < 0 || index.s[i] !== pin.kind ? null : searchPreview(index, i),
        );
      }
      attachPreviews();
    } catch {
      /* Pins remain ordinary links if the catalogue is unavailable. */
    }
  }
  function savePins() {
    try {
      localStorage.setItem(STORAGE, JSON.stringify(pins));
    } catch { /* Keep in-memory pins. */ }
  }
  function move(pin: Pin, index: number, restoreFocus = false) {
    const from = pins.findIndex((item) => key(item) === key(pin));
    if (from < 0 || index < 0 || index >= pins.length || from === index) return;
    pins.splice(from, 1);
    pins.splice(index, 0, pin);
    savePins();
    renderPins();
    if (restoreFocus) {
      pinned.querySelectorAll<HTMLElement>("[data-pin-grip]")[index]?.focus();
    }
    announcement.textContent = `Moved ${pin.path} to position ${
      index + 1
    } of ${pins.length}.`;
  }
  function placeDragRow(state: NonNullable<typeof drag>, index: number) {
    const from = state.target;
    if (index === from) return;
    const rows = [...pinned.querySelectorAll<HTMLElement>("[data-pin-row]")];
    // Move the intervening rows instead of the grabbed row itself. Moving the
    // grabbed node would release pointer capture and could disturb focus.
    if (index > from) {
      for (const row of rows.slice(from + 1, index + 1)) {
        pinned.insertBefore(row, state.row);
      }
    } else {
      const next = state.row.nextSibling;
      for (const row of rows.slice(index, from)) pinned.insertBefore(row, next);
    }
    state.target = index;
  }
  function updateDrop() {
    if (!drag?.active) return;
    const rows = [...pinned.querySelectorAll<HTMLElement>("[data-pin-row]")]
      .filter((row) => row !== drag!.row);
    const centre = drag.y + drag.centreOffset;
    const index = rows.findIndex((row) => {
      const rect = row.getBoundingClientRect();
      return centre < rect.top + rect.height / 2;
    });
    placeDragRow(drag, index < 0 ? rows.length : index);
  }
  function scrollDrag() {
    dragFrame = 0;
    if (!drag?.active) return;
    const rect = pinned.getBoundingClientRect();
    const edge = Math.min(24, rect.height / 3);
    const delta = drag.y < rect.top + edge
      ? -6
      : drag.y > rect.bottom - edge
      ? 6
      : 0;
    if (drag.x >= rect.left && drag.x <= rect.right) {
      if (delta) pinned.scrollTop += delta;
      updateDrop();
    }
    dragFrame = requestAnimationFrame(scrollDrag);
  }
  function positionGhost() {
    if (!drag?.ghost) return;
    drag.ghost.style.transform = `translate(${drag.x - drag.startX}px, ${
      drag.y - drag.startY
    }px)`;
  }
  function startDrag() {
    if (!drag || drag.active) return;
    drag.active = true;
    closePreview();
    document.getSelection()?.removeAllRanges();
    const rect = drag.row.getBoundingClientRect();
    drag.centreOffset = rect.top + rect.height / 2 - drag.startY;
    const ghost = drag.row.cloneNode(true) as HTMLElement;
    ghost.removeAttribute("data-pin-row");
    ghost.dataset.pinDragGhost = "";
    ghost.classList.add(
      "fixed",
      "z-60",
      "pointer-events-none",
      "bg-steel-100",
      "dark:bg-ink-800",
      "shadow-lg",
    );
    ghost.setAttribute("aria-hidden", "true");
    ghost.inert = true;
    ghost.style.cssText =
      `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;z-index:60;pointer-events:none`;
    // A body-level ghost would be behind a mobile drawer in the top layer.
    (side.matches(":popover-open") ? side : document.body).append(ghost);
    drag.ghost = ghost;
    drag.row.classList.add("opacity-30");
    pinned.dataset.pinDragging = "";
    positionGhost();
    updateDrop();
    dragFrame = requestAnimationFrame(scrollDrag);
  }
  function finishDrag(commit: boolean) {
    const state = drag;
    drag = undefined;
    cancelAnimationFrame(dragFrame);
    dragFrame = 0;
    state?.ghost?.remove();
    state?.row.classList.remove("opacity-30");
    const grip = state?.row.querySelector<HTMLElement>("[data-pin-grip]");
    if (state && grip?.hasPointerCapture(state.pointer)) {
      grip.releasePointerCapture(state.pointer);
    }
    delete pinned.dataset.pinDragging;
    if (state?.active) {
      suppressClick = true;
      setTimeout(() => {
        suppressClick = false;
      }, 0);
      const from = pins.findIndex((pin) => key(pin) === key(state.pin));
      if (from >= 0) {
        if (commit) move(state.pin, state.target, !state.touch);
        else placeDragRow(state, from);
      }
    }
    if (previewUpdatePending) attachPreviews();
  }
  function beginDrag(
    pin: Pin,
    row: HTMLElement,
    pointer: number,
    x: number,
    y: number,
    touch: boolean,
    index: number,
  ) {
    if (drag || pins.length < 2) return false;
    drag = {
      pin,
      row,
      pointer,
      touch,
      startX: x,
      startY: y,
      x,
      y,
      centreOffset: 0,
      active: false,
      target: index,
    };
    return true;
  }
  function moveDrag(x: number, y: number) {
    if (!drag) return;
    drag.x = x;
    drag.y = y;
    if (!drag.active && Math.hypot(x - drag.startX, y - drag.startY) >= 4) {
      startDrag();
    }
    if (drag?.active) {
      positionGhost();
      updateDrop();
    }
  }
  // Use the same pointer-driven floating row for mouse, touch and pen.
  // Native HTML dragging snapshots the row and can invalidate its drop
  // target when the live placeholder moves.
  pinned.addEventListener("dragstart", (event) => event.preventDefault());
  document.addEventListener("selectstart", (event) => {
    if (drag) event.preventDefault();
  });
  pinned.addEventListener("click", (event) => {
    if (suppressClick || drag?.active) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, { capture: true });
  pinned.addEventListener("contextmenu", (event) => {
    if (
      drag ||
      (event.target instanceof Element &&
        event.target.closest("[data-pin-grip]"))
    ) event.preventDefault();
  });
  globalThis.addEventListener("pointermove", (event) => {
    if (!drag || drag.pointer !== event.pointerId) return;
    moveDrag(event.clientX, event.clientY);
    if (drag?.active) event.preventDefault();
  }, { passive: false });
  globalThis.addEventListener("pointerup", (event) => {
    if (!drag || drag.pointer !== event.pointerId) return;
    moveDrag(event.clientX, event.clientY);
    const rect = pinned.getBoundingClientRect();
    finishDrag(
      event.clientX >= rect.left && event.clientX <= rect.right &&
        event.clientY >= rect.top && event.clientY <= rect.bottom,
    );
  });
  globalThis.addEventListener("pointercancel", (event) => {
    if (drag && drag.pointer === event.pointerId) finishDrag(false);
  });
  globalThis.addEventListener("blur", () => finishDrag(false));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && drag) {
      finishDrag(false);
      event.preventDefault();
    }
  });
  function renderPins() {
    const scrollTop = pinned.scrollTop;
    closePreview();
    pinned.replaceChildren();
    previewScript = undefined;
    if (!pins.length) {
      pinned.append(
        element(
          "p",
          "text-sm text-steel-700 dark:text-steel-600",
          "Pin declarations to keep them here.",
        ),
      );
    }
    for (const [index, pin] of pins.entries()) {
      const row = element(
        "div",
        "group relative flex min-w-0 items-center gap-1.5 py-0.5 select-none",
      );
      row.dataset.pinRow = "";
      const badge = element("span", BADGE, pin.kind);
      badge.setAttribute("aria-hidden", "true");
      const name = pin.path.slice(
        pin.path.lastIndexOf(pin.kind === "P" ? "/" : ".") + 1,
      ) || pin.path;
      const label = element(
        "div",
        "min-w-0 flex-1 font-mono text-sm/5 wrap-anywhere",
      );
      const link = element(
        "a",
        `cursor-pointer aria-[current]:font-bold ${LINK_DECORATION} ${FOCUS}`,
        name,
      );
      label.append(link);
      link.href = url(pin);
      link.draggable = false;
      link.dataset.pinLink = "";
      link.setAttribute("aria-label", `${KINDS[pin.kind]} ${pin.path}`);
      const remove = iconButton("unpin", `Unpin ${name}`, () => {
        toggle(pin);
        const next = pinned.querySelectorAll<HTMLButtonElement>(
          '[data-pin-action="remove"]',
        )[Math.min(index, pins.length - 1)];
        (next ?? pinned).focus();
      }, REMOVE_ACTION);
      remove.dataset.pinAction = "remove";
      const grip = element("span", GRIP_ACTION);
      setIcon(grip, "grip");
      grip.dataset.pinGrip = "";
      grip.tabIndex = 0;
      grip.setAttribute("role", "group");
      grip.setAttribute("aria-label", `Reorder ${name}`);
      grip.setAttribute(
        "aria-keyshortcuts",
        "ArrowUp ArrowDown Alt+ArrowUp Alt+ArrowDown",
      );
      grip.setAttribute(
        "aria-description",
        "Drag to reorder, or press Up or Down arrow.",
      );
      grip.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        move(pin, index + (event.key === "ArrowUp" ? -1 : 1), true);
      });
      grip.addEventListener("pointerdown", (event) => {
        if (
          event.button !== 0 || !event.isPrimary || event.altKey ||
          event.ctrlKey || event.metaKey || event.shiftKey
        ) return;
        if (pins.length < 2 || drag) return;
        // Start from the grip immediately, without a platform long press.
        event.preventDefault();
        if (
          beginDrag(
            pin,
            row,
            event.pointerId,
            event.clientX,
            event.clientY,
            event.pointerType !== "mouse",
            index,
          )
        ) {
          grip.setPointerCapture(event.pointerId);
        }
      });
      grip.addEventListener("lostpointercapture", (event) => {
        if (drag?.pointer === event.pointerId) finishDrag(false);
      });
      row.append(badge, label, remove, grip);
      pinned.append(row);
    }
    pinned.scrollTop = scrollTop;
    markPins();
    updateControls();
    attachPreviews();
  }
  function toggle(pin: Pin) {
    const active = isPinned(pin);
    pins = active
      ? pins.filter((item) => key(item) !== key(pin))
      : [...pins, pin];
    savePins();
    renderPins();
    if (!active) void loadMissingPreviews();
    announcement.textContent = `${active ? "Unpinned" : "Pinned"} ${pin.path}.`;
  }
  globalThis.addEventListener("storage", (event) => {
    if (event.key === STORAGE || event.key === null) {
      finishDrag(false);
      pins = readPins();
      renderPins();
      void loadMissingPreviews();
    }
  });
  globalThis.addEventListener("hashchange", markPins);

  function trackSection() {
    scrollFrame = 0;
    if (!sections.length) return;
    const top = main.getBoundingClientRect().top + 24;
    let active = sections[0];
    for (const entry of sections) {
      if (entry.target.getBoundingClientRect().top <= top) active = entry;
      else break;
    }
    // The final section may be too short to reach the top of the viewport.
    if (
      main.scrollTop > 0 &&
      main.scrollTop + main.clientHeight >= main.scrollHeight - 2
    ) active = sections[sections.length - 1];
    for (const entry of sections) {
      if (entry === active) entry.link.setAttribute("aria-current", "location");
      else entry.link.removeAttribute("aria-current");
    }
  }
  function scheduleTrack() {
    if (!scrollFrame) scrollFrame = requestAnimationFrame(trackSection);
  }
  main.addEventListener("scroll", scheduleTrack, { passive: true });
  globalThis.addEventListener("resize", scheduleTrack);

  function mountContents() {
    sections = [];
    context.querySelector("[data-sidebar-contents]")?.remove();
    const headings = [...main.querySelectorAll<HTMLElement>("h1, h2")].filter((
      heading,
    ) =>
      !heading.closest("[data-wiki-description], [data-wiki-member], [hidden]")
    );
    if (!headings.length) return;
    const contents = section("On this page");
    contents.dataset.sidebarContents = "";
    const nav = element("nav", "flex flex-col gap-1");
    nav.setAttribute("aria-label", "On this page");
    for (const heading of headings) {
      const label = heading.tagName === "H1"
        ? (heading === headings[0] ? "Overview" : "Details")
        : heading.textContent?.trim() || "Section";
      if (!heading.id) {
        const stem = `sidebar-section-${
          label.toLowerCase().replace(/\s*\([\d,]+\)$/, "").replace(
            /[^a-z0-9]+/g,
            "-",
          ).replace(/-$/, "")
        }`;
        let id = stem, suffix = 2;
        while (document.getElementById(id)) id = `${stem}-${suffix++}`;
        heading.id = id;
      }
      const link = element("a", CONTENT_LINK, label);
      link.href = `#${encodeURIComponent(heading.id)}`;
      // Fragment links resolve against the current page rather than the site base.
      nav.append(link);
      sections.push({ target: heading, link });
    }
    contents.append(nav);
    const relations = context.querySelector("[data-sidebar-relations]");
    context.insertBefore(contents, relations);
    scheduleTrack();
  }

  const observer = new MutationObserver(() => mountContents());
  function refresh(initial = false) {
    observer.disconnect();
    pagePin = undefined;
    context.replaceChildren();
    const heading = main.querySelector<HTMLElement>(
      "h1[data-declaration-path]",
    );
    const candidate = heading &&
      {
        path: heading.dataset.declarationPath,
        kind: heading.dataset.declarationKind,
      };
    const current = validPin(candidate) ? candidate : undefined;
    if (current) {
      const pin = current;
      const header = element("section", "space-y-1");
      const nameRow = element("div", "flex items-start gap-2");
      nameRow.append(
        element(
          "p",
          "min-w-0 flex-1 pt-1 font-mono text-sm font-semibold wrap-anywhere select-all",
          pin.path,
        ),
      );
      let copyTimer: ReturnType<typeof setTimeout> | undefined;
      const copy = iconButton("copy", "Copy qualified name", () => {
        if (!navigator.clipboard) {
          copy.title = "Clipboard unavailable; select and copy the name";
          announcement.textContent =
            "Clipboard unavailable. Select and copy the qualified name.";
          return;
        }
        void navigator.clipboard.writeText(pin.path).then(() => {
          setIcon(copy, "check");
          copy.title = "Copied";
          announcement.textContent = `Copied ${pin.path}.`;
          clearTimeout(copyTimer);
          copyTimer = setTimeout(() => {
            setIcon(copy, "copy");
            copy.title = "Copy qualified name";
          }, 1200);
        }).catch(() => {
          copy.title = "Copy failed; select and copy the name";
          announcement.textContent =
            "Copy failed. Select and copy the qualified name.";
        });
      });
      nameRow.append(copy);
      header.append(nameRow);
      context.append(header);
      if (heading) {
        heading.classList.add("flex", "items-baseline", "flex-wrap", "gap-2");
        heading.querySelector("[data-page-pin]")?.remove();
        const edit = heading.querySelector<HTMLElement>("[data-wiki-edit]");
        edit?.classList.remove("ms-auto");
        const control = iconButton(
          "pin",
          `Pin ${pin.path}`,
          () => toggle(pin),
          `${GHOST_ICON_BUTTON} ms-auto`,
        );
        control.dataset.pagePin = "";
        pagePin = { control, pin };
        heading.insertBefore(control, edit);
      }
      if (pin.kind !== "P") {
        const relations = section("Relationships");
        relations.dataset.sidebarRelations = "";
        const links = element("div", "flex flex-col items-start gap-1.5");
        for (
          const [facet, label] of [
            ["ref", "All references"],
            ["field", "Fields of this type"],
            ["accepts", "Methods taking this type"],
            ["returns", "Methods returning this type"],
          ]
        ) {
          links.append(button(label, () => {
            if (mobile.matches) setMenu(false);
            document.dispatchEvent(
              new CustomEvent("reference-search", {
                detail: `${facet}:${pin.path}`,
              }),
            );
          }, `cursor-pointer text-left text-sm ${LINK}`));
        }
        relations.append(links);
        context.append(relations);
      }
    }
    mountContents();
    if (main.querySelector("#changelog")) {
      observer.observe(main, { childList: true, subtree: true });
    }
    markPins();
    updateControls();
    if (initial) void loadMissingPreviews();
    if (initial && location.hash.startsWith("#sidebar-section-")) {
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
    }
  }
  renderPins();
  return { refresh, close: () => setMenu(false) };
}
