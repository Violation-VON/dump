import {
  type ChangelogData,
  type ChangeSet,
  composeChanges,
  requireCurrent,
  validVersion,
} from "./changes.ts";
import { embedSymbolPreviews } from "./symbol-previews.ts";
import {
  type ComparisonContext,
  comparisonContext,
  type ComparisonFilters,
  DEFAULT_FILTERS,
  filterComparison,
  renderComparison,
  resolveSelection,
  type Selection,
} from "./render-changes.ts";

// The archive is loaded only when a visitor interacts with the comparison.
const archives = new Map<string, Promise<ChangelogData>>();
function loadArchive(url: string): Promise<ChangelogData> {
  let pending = archives.get(url);
  if (!pending) {
    pending = fetch(url).then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data: ChangelogData = await response.json();
      requireCurrent(data.history, data.currentVersion);
      return data;
    }).catch((error) => {
      archives.delete(url);
      throw error;
    });
    archives.set(url, pending);
  }
  return pending;
}

const SEEN_VERSION = "seenVersion";
let storageListening = false;

function seenVersion(): string | null {
  try {
    return localStorage.getItem(SEEN_VERSION);
  } catch {
    return null;
  }
}

function rememberVersion(version: string) {
  try {
    localStorage.setItem(SEEN_VERSION, version);
  } catch {
    // The changelog remains usable when storage is disabled.
  }
}

let canonicalNofollow: boolean | undefined;

function refreshVersionLink() {
  const link = document.querySelector<HTMLAnchorElement>("#server-version");
  if (!link) return;
  const current = link.dataset.version!;
  if (!validVersion(current)) return;
  const stored = seenVersion();
  const seen = stored && validVersion(stored) ? stored : current;
  if (seen !== stored) rememberVersion(current);

  const unread = seen !== current;
  const url = new URL("changes", document.baseURI);
  if (unread) {
    url.searchParams.set("from", seen);
    url.searchParams.set("to", current);
  }
  link.href = url.href;
  canonicalNofollow ??= link.relList.contains("nofollow");
  if (unread || canonicalNofollow) link.relList.add("nofollow");
  else link.removeAttribute("rel");
  const indicator = link.querySelector<HTMLElement>("#changelog-unread");
  if (indicator) indicator.hidden = !unread;
  if (unread) {
    link.setAttribute(
      "aria-label",
      `Evrima Server ${current}, unread changes since ${seen}`,
    );
    link.title = `Unread changes since ${seen}`;
  } else {
    link.removeAttribute("aria-label");
    link.removeAttribute("title");
  }
}

function acknowledgeVersion(version: string) {
  const current = document.querySelector<HTMLElement>("#server-version")
    ?.dataset.version;
  // Viewing a historical comparison must not move the read marker backwards
  // or dismiss unread changes for the current release.
  if (!current || version !== current) return;
  if (seenVersion() !== current) rememberVersion(current);
  refreshVersionLink();
}

let fragmentListeners: AbortController | undefined;

export function initChangelog(main: HTMLElement, onUrlChange: () => void) {
  refreshVersionLink();
  if (!storageListening) {
    storageListening = true;
    globalThis.addEventListener("storage", (event) => {
      if (event.key === SEEN_VERSION || event.key === null) {
        refreshVersionLink();
      }
    });
  }
  fragmentListeners?.abort();
  fragmentListeners = undefined;
  const section = main.querySelector<HTMLElement>("#changelog");
  if (!section) return;
  const from = section.querySelector<HTMLSelectElement>("#change-from")!;
  const to = section.querySelector<HTMLSelectElement>("#change-to")!;
  const query = section.querySelector<HTMLInputElement>("#change-query")!;
  const group = section.querySelector<HTMLSelectElement>("#change-group")!;
  const native = section.querySelector<HTMLInputElement>("#change-native")!;
  const offsets = section.querySelector<HTMLInputElement>("#change-offsets")!;
  const result = section.querySelector<HTMLElement>("#change-results")!;
  const status = section.querySelector<HTMLElement>("#change-status")!;
  const announcement = section.querySelector<HTMLElement>(
    "#change-announcement",
  )!;
  const dataUrl = new URL(section.dataset.historyUrl!, document.baseURI).href;
  // The browser may restore live form values on reload. The pre-rendered
  // results correspond to the HTML defaults, not those restored values.
  const defaultValue = (select: HTMLSelectElement) =>
    [...select.options].find((option) => option.defaultSelected)?.value ??
      select.options[0]?.value ?? "";
  const defaults = [defaultValue(from), defaultValue(to)];
  const params = new URLSearchParams(location.search);
  const filters: ComparisonFilters = { ...DEFAULT_FILTERS };
  let selection: Selection = { pkg: null, path: null };
  // One URL parameter identifies either a package or a declaration. Keep
  // accepting older links with package/type until they are canonicalised.
  let pendingPath = params.get("path") ?? params.get("type") ??
    params.get("package");
  let searchNavigation = false;
  let token = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let archive: ChangelogData | undefined;
  let comparison: ChangeSet | undefined;
  let context: ComparisonContext | undefined;
  let current = new Set<string>();

  function selectVersion(select: HTMLSelectElement, value: string | null) {
    select.value = value !== null &&
        [...select.options].some((option) => option.value === value)
      ? value
      : defaultValue(select);
  }
  selectVersion(from, params.get("from"));
  selectVersion(to, params.get("to"));
  selectVersion(group, params.get("change-group"));
  query.value = params.get("change-q") ?? "";
  native.checked = params.get("change-native") !== "0";
  offsets.checked = params.get("change-offsets") === "1";

  function syncUrl(push = false, anchor?: string) {
    const url = new URL(location.href);
    url.searchParams.set("from", from.value);
    url.searchParams.set("to", to.value);
    const optional = (key: string, value: string | null) => {
      if (value !== null) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    };
    optional("change-q", query.value.trim() || null);
    url.searchParams.set("change-group", group.value);
    url.searchParams.set("change-native", native.checked ? "1" : "0");
    url.searchParams.set("change-offsets", offsets.checked ? "1" : "0");
    optional("path", pendingPath ?? selection.path ?? selection.pkg);
    url.searchParams.delete("package");
    url.searchParams.delete("type");
    if (anchor !== undefined) url.hash = encodeURIComponent(anchor);
    else if (push) url.hash = "";
    if (push && url.href !== location.href) {
      history.pushState({ scrollTop: 0 }, "", url);
    } else history.replaceState(history.state, "", url);
    onUrlChange();
  }

  // Publish the full comparison state immediately, including defaults, before
  // fetching history or resolving an incoming package/declaration path.
  syncUrl();
  if (from.disabled) {
    acknowledgeVersion(to.value);
    return;
  }

  function readFilters() {
    filters.query = query.value;
    filters.native = native.checked;
    filters.offsets = offsets.checked;
    filters.group = group.value as ComparisonFilters["group"];
  }

  function showStatus(message: string) {
    status.textContent = message;
    status.hidden = !message;
  }

  async function render(drillDown = false, anchor?: string) {
    clearTimeout(timer);
    readFilters();
    const request = ++token;
    try {
      if (!archive) {
        showStatus("Loading comparison…");
        result.setAttribute("aria-busy", "true");
        result.hidden = true;
        archive = await loadArchive(dataUrl);
        current = new Set(archive.currentPaths);
      }
      if (request !== token || !section!.isConnected) return;
      if (
        !comparison || comparison.from !== from.value ||
        comparison.to !== to.value
      ) {
        comparison = composeChanges(archive.history, from.value, to.value);
        context = comparisonContext(
          archive.history,
          current,
          archive.currentParents,
          from.value,
          to.value,
          archive.currentKinds,
        );
      }
      if (pendingPath !== null) {
        const path = pendingPath;
        pendingPath = null;
        selection = current.has(path) || context!.before.paths.has(path) ||
            context!.after.paths.has(path)
          ? { pkg: null, path }
          : { pkg: path, path: null };
      }
      selection = resolveSelection(
        filterComparison(comparison, { ...filters, query: "" }, context)
          .packages,
        selection,
        context,
        current,
      );
      const previews = archive.typePreviews;
      result.setAttribute("data-symbol-preview-scope", "");
      result.innerHTML = embedSymbolPreviews(
        renderComparison(comparison, current, filters, selection, context),
        (href) => Object.hasOwn(previews, href) ? previews[href] : undefined,
      );
      result.hidden = false;
      result.setAttribute("aria-busy", "false");
      showStatus("");
      announcement.textContent =
        result.querySelector("#change-range")?.textContent ?? "";
      syncUrl(drillDown || searchNavigation, anchor);
      acknowledgeVersion(comparison.to);
      searchNavigation = false;
      if (drillDown) {
        main.scrollTop = 0;
        main.focus({ preventScroll: true });
      }
      // History API updates and dynamically inserted rows do not reliably
      // update CSS :target. Synchronise the fragment after each render.
      syncMemberTarget();
      if (location.hash) {
        requestAnimationFrame(() => {
          if (request === token && section!.isConnected) scrollToMember();
        });
      }
    } catch (error) {
      if (request !== token || !section!.isConnected) return;
      result.setAttribute("aria-busy", "false");
      result.hidden = true;
      showStatus(
        `Could not load comparison: ${
          (error as Error).message
        }. Change a filter or version to retry.`,
      );
    }
  }

  function syncMemberTarget(): HTMLElement | null {
    let target: HTMLElement | null = null;
    try {
      if (location.hash) {
        const id = decodeURIComponent(location.hash.slice(1));
        const candidate = document.getElementById(id) ??
          result.querySelector<HTMLElement>(
            `tr[data-member-alias="${CSS.escape(id)}"]`,
          );
        if (candidate?.matches("tr[id]") && result.contains(candidate)) {
          target = candidate;
        }
      }
    } catch {
      // Ignore malformed fragments.
    }
    for (const previous of result.querySelectorAll("[data-member-target]")) {
      if (previous !== target) previous.removeAttribute("data-member-target");
    }
    target?.setAttribute("data-member-target", "");
    return target;
  }

  function scrollToMember() {
    syncMemberTarget()?.scrollIntoView({ block: "nearest" });
  }

  fragmentListeners = new AbortController();
  globalThis.addEventListener("hashchange", scrollToMember, {
    signal: fragmentListeners.signal,
  });
  globalThis.addEventListener("popstate", syncMemberTarget, {
    signal: fragmentListeners.signal,
  });

  function changed() {
    void render();
  }
  from.addEventListener("change", changed);
  to.addEventListener("change", changed);
  group.addEventListener("change", changed);
  native.addEventListener("change", changed);
  offsets.addEventListener("change", changed);
  query.addEventListener("input", () => {
    clearTimeout(timer);
    ++token;
    // Search globally, but show direct declaration/member matches instead
    // of forcing users to navigate through a package list. Keep the prior
    // detail in browser history when entering search from a drill-down.
    searchNavigation ||= selection.pkg !== null || selection.path !== null ||
      pendingPath !== null;
    pendingPath = null;
    selection = { pkg: null, path: null };
    timer = setTimeout(() => void render(), 120);
  });

  section.addEventListener("click", (event) => {
    if (
      event.defaultPrevented || event.button !== 0 || event.metaKey ||
      event.ctrlKey || event.shiftKey || event.altKey ||
      !(event.target instanceof Element)
    ) return;
    const link = event.target.closest<HTMLAnchorElement>(
      "a[data-change-action]",
    );
    if (!link) return;
    event.preventDefault();
    const value = link.dataset.value ?? "";
    if (link.dataset.changeAction !== "member") {
      query.value = "";
      searchNavigation = false;
    }
    switch (link.dataset.changeAction) {
      case "member": {
        if (location.hash !== `#${encodeURIComponent(value)}`) {
          location.hash = encodeURIComponent(value);
        }
        onUrlChange();
        scrollToMember();
        break;
      }
      case "package":
        pendingPath = null;
        selection = { pkg: value, path: null };
        void render(true);
        break;
      case "type":
        pendingPath = null;
        selection = { pkg: null, path: value };
        void render(true, link.dataset.anchor);
        break;
      case "overview":
        pendingPath = null;
        selection = { pkg: null, path: null };
        void render(true);
        break;
    }
  });
  if (
    from.value !== defaults[0] || to.value !== defaults[1] || query.value ||
    group.value !== "All" || !native.checked || offsets.checked ||
    pendingPath !== null || location.hash
  ) {
    void render();
  } else {
    // The default comparison was rendered at build time.
    acknowledgeVersion(to.value);
  }
}
