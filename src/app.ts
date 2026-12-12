import { collator, esc, isNative, typeUrl } from "./shared.ts";
import { initChangelog } from "./changelog.ts";
import { ICON_GHOST_BUTTON, LINK_DECORATION } from "./reference-style.ts";
import type { WikiEditorController } from "./wiki-editor.ts";
import type { WikiEditData } from "./wiki-edit-source.ts";
import { fetchWikiPage, wikiSpinner } from "./wiki-live.ts";
import { initSymbolPreviews, type SearchPreviewIndex, type SymbolPreview, searchPreview, SymbolPreviewTable } from "./symbol-previews.ts";

interface Search {
  idx: SearchPreviewIndex;
  names: string[];
  lower: string[];
  memberLower: string[];
  order: number[];
}

const base = import.meta.env.BASE_URL;

const input = document.querySelector<HTMLInputElement>("#q")!;
const nativeOnly = document.querySelector<HTMLInputElement>("#nat")!;
const list = document.querySelector<HTMLElement>("#list")!;
const side = document.querySelector<HTMLElement>("#side")!;
const menu = document.querySelector<HTMLButtonElement>("#menu")!;
const main = document.querySelector<HTMLElement>("main")!;
const navigationProgress = document.querySelector<HTMLElement>(
  "#navigation-progress",
)!;
const closeSymbolPreview = initSymbolPreviews(document.body);

function staleTooltip(event: Event): HTMLElement | null {
  const trigger = event.target instanceof Element
    ? event.target.closest<HTMLElement>("[data-stale-trigger]")
    : null;
  if (!trigger) return null;
  const tooltip = trigger.querySelector<HTMLElement>("[data-stale-tooltip]");
  if (!tooltip || typeof tooltip.showPopover !== "function") return null;
  return tooltip;
}

function showStaleTooltip(event: Event) {
  const tooltip = staleTooltip(event);
  if (tooltip && !tooltip.matches(":popover-open")) tooltip.showPopover();
}

function hideStaleTooltip(event: PointerEvent | FocusEvent) {
  const tooltip = staleTooltip(event);
  const trigger = tooltip?.parentElement;
  if (!tooltip || !trigger || !tooltip.matches(":popover-open")) return;
  if (event.relatedTarget instanceof Node && trigger.contains(event.relatedTarget)) return;
  if (event.type === "pointerout" ? trigger.matches(":focus") : trigger.matches(":hover")) return;
  tooltip.hidePopover();
}

main.addEventListener("pointerover", showStaleTooltip);
main.addEventListener("focusin", showStaleTooltip);
main.addEventListener("pointerout", hideStaleTooltip);
main.addEventListener("focusout", hideStaleTooltip);

const ITEM =
  `group block truncate ${LINK_DECORATION} focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-azure-700 dark:focus-visible:outline-azure-300 px-3 py-px max-md:py-1.5 max-md:text-base hover:bg-steel-300 aria-[current]:bg-steel-300 aria-[current]:font-bold dark:hover:bg-ink-600 dark:aria-[current]:bg-ink-600`;
const BADGE =
  "mr-1.5 inline-block w-4 rounded-xs bg-steel-300 text-center text-xs max-md:w-5 max-md:text-sm group-aria-[current]:bg-white dark:bg-ink-600 dark:group-aria-[current]:bg-ink-950 text-steel-700 dark:text-steel-600";
const SIDEBAR_HEADING =
  "mx-3 mt-2.5 mb-1 text-xs font-bold text-steel-700 dark:text-steel-600";

let listToken = 0;
let searchIndex: Promise<Search> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

function readPref(area: () => Storage, key: string): string | null {
  try {
    return area().getItem(key);
  } catch {
    return null;
  }
}

function writePref(area: () => Storage, key: string, value: string) {
  try {
    area().setItem(key, value);
  } catch {
    return;
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

function getSearch(): Promise<Search> {
  searchIndex ??= fetchJson<SearchPreviewIndex>(new URL(list.dataset.searchUrl!, document.baseURI).href)
    .then((idx) => {
      const names = idx.t.map((p) => p.slice(p.lastIndexOf(".") + 1));
      const lower = names.map((n) => n.toLowerCase());
      const order = names
        .map((_, i) => i)
        .sort((a, b) => collator.compare(names[a], names[b]));
      const memberLower = idx.n.map((n) => n.toLowerCase());
      return { idx, names, lower, memberLower, order };
    })
    .catch((e) => {
      searchIndex = null;
      throw e;
    });
  return searchIndex;
}

function item(table: SymbolPreviewTable, preview: SymbolPreview | null, path: string, id: string, badge: string, label: string) {
  const href = typeUrl(path) + id;
  return `<a${table.attribute(href, preview)} class="${ITEM}" href="${esc(href)}"><span class="${BADGE}">${badge}</span>${esc(label)}</a>`;
}

function markCurrent() {
  for (const a of list.querySelectorAll("a")) {
    if (!a.hash && a.pathname === location.pathname) {
      a.setAttribute("aria-current", "page");
    } else {
      a.removeAttribute("aria-current");
    }
  }
}

async function renderList() {
  const token = ++listToken;
  const q = input.value.trim().toLowerCase();
  const nat = nativeOnly.checked;
  if (!searchIndex) {
    list.innerHTML = `<p class="${SIDEBAR_HEADING}">Searching…</p>`;
  }
  let s: Search;
  try {
    s = await getSearch();
  } catch (e) {
    if (token === listToken) {
      list.innerHTML = `<p class="${SIDEBAR_HEADING}">Failed to load: ${
        esc((e as Error).message)
      }</p>`;
    }
    return;
  }
  if (token !== listToken) return;

  const { idx, names, lower, memberLower, order } = s;
  const table = new SymbolPreviewTable();
  const shown = (i: number) => !nat || isNative(idx.t[i]);
  let th = "";
  let ts = 0;
  let total = 0;
  for (const i of order) {
    if (!shown(i) || !lower[i].includes(q)) continue;
    total++;
    if (ts < 400) {
      ts++;
      th += item(table, searchPreview(idx, i), idx.t[i], "", idx.s[i], names[i]);
    }
  }
  let h = `<h3 class="${SIDEBAR_HEADING}">Types (${total.toLocaleString()}${
    total > ts ? `, showing ${ts}` : ""
  })</h3>${th}`;

  if (q.length >= 3) {
    let mh = "";
    let n = 0;
    for (let i = 0; i < idx.n.length; i++) {
      if (!memberLower[i].includes(q) || !shown(idx.o[i])) continue;
      if (++n > 200) break;
      const m = idx.k[i] === "m";
      mh += item(
        table,
        searchPreview(idx, i, true),
        idx.t[idx.o[i]],
        `#${encodeURIComponent(m ? `${idx.n[i]}()` : idx.n[i])}`,
        idx.k[i],
        `${names[idx.o[i]]}.${idx.n[i]}`,
      );
    }
    h += `<h3 class="${SIDEBAR_HEADING}">${
      n > 200 ? "Members (first 200)" : "Members"
    }</h3>${mh || `<p class="${SIDEBAR_HEADING}">No matches</p>`}`;
  }
  closeSymbolPreview();
  list.innerHTML = table.append(h);
  markCurrent();
}

function syncQuery() {
  const u = new URL(location.href);
  const q = input.value.trim();
  if (q) u.searchParams.set("q", q);
  else u.searchParams.delete("q");
  history.replaceState(history.state, "", u);
  if (pageKey(u) === displayedPage) rememberDisplayedLocation();
  writePref(() => sessionStorage, "q", q);
}

function setMenu(open: boolean) {
  closeSymbolPreview();
  const inside = side.contains(document.activeElement);
  menu.setAttribute("aria-expanded", String(open));
  menu.setAttribute("aria-label", open ? "Close search" : "Search");
  side.toggleAttribute("data-open", open);
  if (open) input.focus();
  else if (inside) menu.focus();
}

document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented) return;
  const active = document.activeElement;
  const editable = active instanceof HTMLElement && active.isContentEditable;
  if (e.key === "/" && !editable && !active?.matches("input, textarea, select")) {
    e.preventDefault();
    input.focus();
  } else if (e.key === "Escape") {
    if (side.hasAttribute("data-open")) setMenu(false);
    else if (document.activeElement === input) input.blur();
  }
});

menu.addEventListener("click", () => {
  setMenu(menu.getAttribute("aria-expanded") !== "true");
});

side.addEventListener("click", (e) => {
  if ((e.target as Element).closest("a")) setMenu(false);
});

input.addEventListener("input", () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    syncQuery();
    renderList();
  }, 150);
});

nativeOnly.addEventListener("change", () => {
  writePref(() => localStorage, "native", nativeOnly.checked ? "1" : "0");
  renderList();
});

input.value = new URLSearchParams(location.search).get("q") ||
  readPref(() => sessionStorage, "q") || "";
nativeOnly.checked = readPref(() => localStorage, "native") !== "0";
renderList();

let progressShowTimer: ReturnType<typeof setTimeout> | undefined;
let progressStepTimer: ReturnType<typeof setInterval> | undefined;
let progressFinishTimer: ReturnType<typeof setTimeout> | undefined;
let progressValue = 0;
let progressVisible = false;

function showProgress() {
  if (progressVisible) return;
  progressVisible = true;
  progressValue = 0.08;
  navigationProgress.hidden = false;
  navigationProgress.classList.remove("opacity-0");
  navigationProgress.style.scale = `${progressValue} 1`;

  progressStepTimer = setInterval(() => {
    progressValue += (0.9 - progressValue) * 0.16;
    navigationProgress.style.scale = `${progressValue} 1`;
  }, 180);
}

function startProgress() {
  clearTimeout(progressFinishTimer);
  clearTimeout(progressShowTimer);

  if (progressVisible) {
    if (progressValue >= 1) {
      progressValue = 0.9;
      navigationProgress.style.scale = `${progressValue} 1`;
    }
    return;
  }

  progressShowTimer = setTimeout(showProgress, 120);
}

function finishProgress() {
  clearTimeout(progressShowTimer);
  clearInterval(progressStepTimer);

  if (!progressVisible) return;

  progressValue = 1;
  navigationProgress.style.scale = "1 1";
  navigationProgress.classList.add("opacity-0");

  progressFinishTimer = setTimeout(() => {
    navigationProgress.hidden = true;
    navigationProgress.classList.remove("opacity-0");
    navigationProgress.style.scale = "0 1";
    progressValue = 0;
    progressVisible = false;
  }, 320);
}

let scrollTimer: ReturnType<typeof setTimeout> | undefined;

function saveScroll() {
  clearTimeout(scrollTimer);
  history.replaceState(
    { ...history.state, scrollTop: main.scrollTop },
    "",
    location.href,
  );
}

main.addEventListener("scroll", () => {
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(saveScroll, 150);
}, { passive: true });

// The sidebar query is UI state, not part of the rendered page identity.
function pageKey(url: URL): string {
  const params = new URLSearchParams(url.search);
  params.delete("q");
  const query = params.toString();
  return url.pathname.replace(/\.html$/, "") + (query ? `?${query}` : "");
}

// The Navigation API supplies the actual history index where supported.
// Keep the URL/state too, for browsers without that API.
function historyIndex(): number | undefined {
  return (window as Window & { navigation?: { currentEntry?: { index: number } } })
    .navigation?.currentEntry?.index;
}
function currentLocation() {
  return { url: location.href, state: history.state, index: historyIndex() };
}
let displayedLocation = currentLocation();
let displayedPage = pageKey(new URL(displayedLocation.url));
let navigation: AbortController | undefined;

function rememberDisplayedLocation() {
  displayedLocation = currentLocation();
  displayedPage = pageKey(new URL(displayedLocation.url));
}

function restoreDisplayedLocation() {
  const index = historyIndex();
  if (index !== undefined && displayedLocation.index !== undefined &&
    index >= 0 && displayedLocation.index >= 0 && index !== displayedLocation.index) {
    // Undo a cancelled Back/Forward traversal without dropping history entries.
    history.go(displayedLocation.index - index);
  } else {
    history.pushState({ ...displayedLocation.state, scrollTop: main.scrollTop }, "", displayedLocation.url);
    rememberDisplayedLocation();
  }
}

function mountChangelog() {
  initChangelog(main, rememberDisplayedLocation);
}
mountChangelog();

let wikiEditor: WikiEditorController | undefined;
let loadingWiki: AbortController | undefined;
function mountWikiActions() {
  loadingWiki?.abort();
  loadingWiki = undefined;
  const pageEdit = main.querySelector<HTMLButtonElement>("button[data-wiki-edit]");
  const heading = main.querySelector("h1");
  if (!pageEdit || !heading) return;
  heading.classList.add("flex", "items-baseline", "flex-wrap", "gap-2");
  heading.append(pageEdit);
  // Keep the icon's slot in the flex row at all times. Revealing it on
  // hover/focus cannot change the signature or the offset position.
  for (const section of main.querySelectorAll<HTMLElement>("section[data-wiki-member]")) {
    const signature = section.querySelector("header h3");
    if (!signature) continue;
    const edit = pageEdit.cloneNode(true) as HTMLButtonElement;
    delete edit.dataset.wikiEdit;
    edit.dataset.wikiMemberEdit = "";
    edit.querySelector("span")?.remove();
    edit.className = `${ICON_GHOST_BUTTON} opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100 [[data-wiki-editing]_&]:invisible`;
    const label = `Edit ${section.id} documentation`;
    edit.title = label;
    edit.setAttribute("aria-label", label);
    // Centre the full-size button on the first text-sm signature line without
    // increasing the height of the row or changing its offset alignment.
    const slot = document.createElement("span");
    slot.className = "inline-flex h-5 shrink-0 items-center";
    slot.append(edit);
    signature.after(slot);
  }
}
mountWikiActions();
main.addEventListener("click", async (event) => {
  const action = event.target instanceof Element
    ? event.target.closest<HTMLButtonElement>("button[data-wiki-edit], button[data-wiki-member-edit]")
    : null;
  if (!action || action.disabled || loadingWiki || main.hasAttribute("data-wiki-editing")) return;
  const member = action.closest<HTMLElement>("section[data-wiki-member]") ?? undefined;
  const trigger = main.querySelector<HTMLButtonElement>("button[data-wiki-edit]");
  if (!trigger || trigger.disabled) return;
  main.querySelector("[data-wiki-edit-error]")?.remove();
  const controller = new AbortController();
  loadingWiki = controller;
  trigger.disabled = true;
  action.disabled = true;
  action.setAttribute("aria-busy", "true");
  const icon = action.querySelector("svg")!;
  const spinner = wikiSpinner();
  const label = action.getAttribute("aria-label") ?? "Edit documentation";
  action.setAttribute("aria-label", "Loading documentation");
  const visibility = "opacity-100!";
  action.classList.add(visibility);
  icon.replaceWith(spinner);
  try {
    const snapshot = JSON.parse(main.querySelector<HTMLScriptElement>("script[data-wiki-edit-data]")!.textContent!) as WikiEditData;
    const [data, { openWikiEditor }, search] = await Promise.all([
      fetchWikiPage(snapshot, controller.signal),
      import("./wiki-editor.ts"),
      getSearch(),
    ]);
    if (controller.signal.aborted || !trigger.isConnected || !action.isConnected) return;
    wikiEditor?.destroy();
    wikiEditor = openWikiEditor(main, trigger, snapshot, data, search.idx, member);
    closeSymbolPreview();
  } catch (error) {
    if (controller.signal.aborted) return;
    if (trigger.isConnected) {
      const message = document.createElement("p");
      message.dataset.wikiEditError = "";
      message.setAttribute("role", "status");
      message.className = "my-2 text-sm text-steel-700 dark:text-steel-600";
      message.textContent = error instanceof Error ? error.message : "Could not open the editor. Try again.";
      const host = member ?? main.querySelector("[data-wiki-description]");
      host?.append(message);
    }
    console.error(error);
  } finally {
    controller.abort();
    spinner.replaceWith(icon);
    action.removeAttribute("aria-busy");
    action.setAttribute("aria-label", label);
    action.classList.remove(visibility);
    action.disabled = false;
    trigger.disabled = false;
    if (loadingWiki === controller) loadingWiki = undefined;
  }
});

function confirmNavigation(): boolean {
  if (!wikiEditor?.hasUnsavedChanges()) return true;
  if (!window.confirm("You have unsaved documentation changes. Leave this page?")) return false;
  wikiEditor.destroy();
  wikiEditor = undefined;
  return true;
}

async function navigate(url: URL, push: boolean, scrollTop?: number) {
  closeSymbolPreview();
  navigation?.abort();
  if (!confirmNavigation()) {
    if (!push) restoreDisplayedLocation();
    return;
  }

  const controller = new AbortController();
  navigation = controller;
  startProgress();

  if (push) saveScroll();
  else clearTimeout(scrollTimer);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "text/html" },
    });

    if (
      !response.ok ||
      !response.headers.get("content-type")?.includes("text/html")
    ) {
      throw new Error(`Unexpected response: ${response.status}`);
    }

    const doc = new DOMParser().parseFromString(
      await response.text(),
      "text/html",
    );
    const nextMain = doc.querySelector("main");

    if (!nextMain || !doc.title) throw new Error("Invalid page response");
    if (controller.signal.aborted) return;
    // An editor may have been opened or modified while the request was pending.
    if (!confirmNavigation()) {
      if (!push) restoreDisplayedLocation();
      return;
    }

    wikiEditor?.destroy();
    wikiEditor = undefined;
    main.replaceChildren(...nextMain.childNodes);
    mountWikiActions();
    document.title = doc.title;

    const metadata = [
      'meta[name="description"]',
      'meta[name="robots"]',
      'meta[property^="og:"]',
      'link[rel="canonical"]',
      'script[type="application/ld+json"]',
      'link[rel="icon"]',
    ].join(",");

    document.head.querySelectorAll(metadata).forEach((node) => node.remove());
    document.head.append(
      ...Array.from(
        doc.head.querySelectorAll(metadata),
        (node) => document.importNode(node, true),
      ),
    );

    if (push) history.pushState({ scrollTop: 0 }, "", url.href);
    rememberDisplayedLocation();
    if (url.hash) location.replace(url.href);
    mountChangelog();

    markCurrent();

    requestAnimationFrame(() => {
      if (controller.signal.aborted) return;

      if (typeof scrollTop === "number") {
        main.scrollTop = scrollTop;
      } else if (url.hash) {
        let target: HTMLElement | null = null;
        try {
          target = document.getElementById(
            decodeURIComponent(url.hash.slice(1)),
          );
        } catch {
          target = null;
        }
        if (target) target.scrollIntoView();
        else main.scrollTop = 0;
      } else {
        main.scrollTop = 0;
      }

      if (!url.hash) main.focus({ preventScroll: true });
    });
  } catch {
    if (controller.signal.aborted) return;
    if (push) location.assign(url.href);
    else location.reload();
  } finally {
    if (navigation === controller) {
      navigation = undefined;
      finishProgress();
    }
  }
}

document.addEventListener("click", (event) => {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) return;

  if (!(event.target instanceof Element)) return;

  const link = event.target.closest<HTMLAnchorElement>("a[href]");

  if (
    !link ||
    (link.target && link.target !== "_self") ||
    link.hasAttribute("download") ||
    link.relList.contains("external")
  ) return;

  const href = link.getAttribute("href");
  // Fragment-only links must resolve against this page, not the site <base>.
  const url = href?.startsWith("#") ? new URL(href, location.href) : new URL(link.href);

  if (url.origin !== location.origin || !url.pathname.startsWith(base)) return;

  if (url.hash && pageKey(url) === displayedPage) {
    event.preventDefault();
    closeSymbolPreview();
    // Preserve the sidebar query and the current editor on fragment navigation.
    if (location.hash !== url.hash) location.hash = url.hash;
    else {
      try {
        document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView();
      } catch {
        // Ignore malformed fragments.
      }
    }
    return;
  }
  if (url.pathname === location.pathname && url.search === location.search) return;

  event.preventDefault();
  void navigate(url, true);
});

self.addEventListener("popstate", (event) => {
  if (pageKey(new URL(location.href)) === displayedPage) {
    rememberDisplayedLocation();
    return;
  }
  void navigate(new URL(location.href), false, event.state?.scrollTop);
});
self.addEventListener("hashchange", () => {
  if (pageKey(new URL(location.href)) === displayedPage) rememberDisplayedLocation();
});
