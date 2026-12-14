import "./search-completions.css";
import { documentationSignature } from "./symbol-previews.ts";

const kinds = [
  "class",
  "struct",
  "enum",
  "method",
  "field",
  "value",
  "package",
  "property",
  "function",
];
const facets: Readonly<Record<string, string>> = {
  ref: "referencedTypes",
  returns: "returnTypes",
  returntypes: "returnTypes",
  accepts: "parameterTypes",
  parametertypes: "parameterTypes",
  field: "fieldTypes",
  fieldtypes: "fieldTypes",
  extends: "ancestors",
  ancestors: "ancestors",
};

interface Options {
  appId: string;
  apiKey: string;
  index: string;
  types: () => Promise<readonly string[]>;
  parse: (query: string) => Promise<{ query: string; filters: string } | null>;
}

export function completionAt(query: string, cursor: number) {
  const match = /(?:^|\s)([a-z]+):([\w./-]*)$/i.exec(query.slice(0, cursor));
  if (!match) return null;
  const operator = match[1].toLowerCase();
  if (
    !["is", "in", "pkg", "package"].includes(operator) &&
    !Object.hasOwn(facets, operator)
  ) return null;
  const end = cursor +
    (query.slice(cursor).match(/^[\w./-]*/)?.[0].length ?? 0);
  if (end < query.length && !/\s/.test(query[end])) return null;
  const start = cursor - match[2].length;
  return {
    operator,
    prefix: match[2],
    start,
    end,
    context: `${query.slice(0, start - match[1].length - 1)} ${
      query.slice(end)
    }`.trim(),
  };
}

type Completion = NonNullable<ReturnType<typeof completionAt>>;
const limit = 12;

export async function suggestions(
  token: Completion,
  options: Options,
  signal: AbortSignal,
) {
  const prefix = token.prefix.toLowerCase();
  if (token.operator === "is") {
    return kinds.filter((kind) => kind.startsWith(prefix));
  }
  if (["in", "pkg", "package"].includes(token.operator)) {
    const types = await options.types();
    const packages = types.filter((path) => path.includes(".")).map((path) =>
      path.slice(0, path.lastIndexOf("."))
    );
    const values = [
      ...new Set(token.operator === "in" ? [...types, ...packages] : packages),
    ];
    return values.filter((path) => {
      const lower = path.toLowerCase();
      const short = lower.slice(
        Math.max(lower.lastIndexOf("."), lower.lastIndexOf("/")) + 1,
      );
      return short.startsWith(prefix) || lower.startsWith(prefix);
    }).sort((a, b) => a.localeCompare(b)).slice(0, limit);
  }
  const parsed = await options.parse(token.context);
  const params = new URLSearchParams({ query: parsed?.query ?? token.context });
  if (parsed) params.set("filters", parsed.filters);
  const url = `https://${options.appId}-dsn.algolia.net/1/indexes/${
    encodeURIComponent(options.index)
  }/facets/${facets[token.operator]}/query`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Algolia-Application-Id": options.appId,
      "X-Algolia-API-Key": options.apiKey,
    },
    body: JSON.stringify({
      facetQuery: token.prefix,
      maxFacetHits: limit,
      params: params.toString(),
    }),
    signal,
  });
  if (!response.ok) throw new Error(`Facet search: ${response.status}`);
  const { facetHits } = await response.json() as {
    facetHits: { value: string }[];
  };
  return facetHits.map(({ value }) => value).filter((value) =>
    /^[\w./-]+$/.test(value)
  );
}

// Check the complete catalogue, not just the current (limited) facet hits.
// Keep the full value for insertion even when its display label is shorter.
export function completionLabels(
  operator: string,
  values: readonly string[],
  types?: readonly string[],
) {
  const packageOnly = operator === "pkg" || operator === "package";
  const packages = new Set(
    (types ?? []).filter((path) => path.includes("."))
      .map((path) => path.slice(0, path.lastIndexOf("."))),
  );
  const isPackage = (value: string) =>
    packageOnly || operator === "in" &&
      (packages.has(value) || value.startsWith("/") &&
          value.lastIndexOf(".") < value.lastIndexOf("/"));
  const shortName = (value: string) =>
    value.slice(
      (isPackage(value)
        ? value.lastIndexOf("/")
        : Math.max(value.lastIndexOf("."), value.lastIndexOf("/"))) + 1,
    );
  const names = new Map<string, Set<string>>();
  const candidates = [
    ...values,
    ...(packageOnly || operator === "is" ? [] : types ?? []),
    ...(packageOnly || operator === "in" ? packages : []),
  ];
  for (const value of candidates) {
    const name = shortName(value).toLowerCase();
    let matches = names.get(name);
    if (!matches) names.set(name, matches = new Set());
    matches.add(value.toLowerCase());
  }
  return values.map((value) => {
    const name = shortName(value);
    const qualified = !types || (names.get(name.toLowerCase())?.size ?? 0) > 1;
    const type = operator !== "is" && !isPackage(value);
    return {
      value,
      name,
      path: qualified ? value.slice(0, value.length - name.length) : "",
      type,
    };
  });
}

// A mirror gives the native input's caret position, including horizontal
// scrolling and wrapped lines when DocSearch uses a textarea.
function caretRect(
  input: HTMLInputElement | HTMLTextAreaElement,
  cursor: number,
) {
  const rect = input.getBoundingClientRect();
  const style = getComputedStyle(input);
  const mirror = document.createElement("div");
  for (
    const key of [
      "font",
      "letter-spacing",
      "word-spacing",
      "line-height",
      "text-indent",
      "text-transform",
      "text-align",
      "direction",
      "tab-size",
      "padding",
      "border",
      "box-sizing",
      "overflow-wrap",
      "word-break",
      "white-space",
    ]
  ) {
    mirror.style.setProperty(key, style.getPropertyValue(key));
  }
  Object.assign(mirror.style, {
    position: "fixed",
    visibility: "hidden",
    pointerEvents: "none",
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    overflow: "hidden",
  });
  const multiline = input instanceof HTMLTextAreaElement;
  if (!multiline) mirror.style.whiteSpace = "pre";
  const text = document.createTextNode(input.value + "\u200b");
  mirror.append(text);
  document.body.append(mirror);
  const range = document.createRange();
  range.setStart(text, cursor);
  range.collapse(true);
  const caret = range.getBoundingClientRect();
  const left = Math.max(
    rect.left,
    Math.min(rect.right, caret.left - input.scrollLeft),
  );
  const top = multiline
    ? Math.max(rect.top, caret.top - input.scrollTop)
    : rect.top;
  const bottom = multiline
    ? Math.min(rect.bottom, caret.bottom - input.scrollTop)
    : rect.bottom;
  mirror.remove();
  return { left, top, bottom };
}

export function installSearchCompletions(options: Options) {
  const header = document.querySelector<HTMLElement>(
    ".DocSearch-Modal > .DocSearch-SearchBar",
  );
  const input = header?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    ".DocSearch-Input",
  );
  if (!header || !input || header.querySelector("[data-search-completions]")) {
    return;
  }

  const panel = document.createElement("div");
  panel.dataset.searchCompletions = "";
  panel.className = "ReferenceCompletions";
  panel.id = "reference-search-completions";
  panel.setAttribute("role", "listbox");
  panel.setAttribute("aria-label", "Search completions");
  const topLayer = typeof panel.showPopover === "function";
  if (topLayer) panel.popover = "manual";
  panel.hidden = true;
  header.append(panel);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;
  let token: Completion | null = null;
  let values: string[] = [];
  let selected = 0;
  let snapshot = "";
  let cursor = 0;
  let previousActive: string | null = null;

  function hide() {
    clearTimeout(timer);
    controller?.abort();
    controller = undefined;
    if (!panel.hidden) {
      if (topLayer && panel.matches(":popover-open")) panel.hidePopover();
      panel.hidden = true;
      if (
        input!.getAttribute("aria-activedescendant")?.startsWith(`${panel.id}-`)
      ) {
        if (previousActive) {
          input!.setAttribute("aria-activedescendant", previousActive);
        } else input!.removeAttribute("aria-activedescendant");
      }
      const controls = (input!.getAttribute("aria-controls") ?? "").split(/\s+/)
        .filter((id) => id && id !== panel.id);
      if (controls.length) {
        input!.setAttribute("aria-controls", controls.join(" "));
      } else input!.removeAttribute("aria-controls");
    }
    values = [];
    panel.replaceChildren();
  }

  function position() {
    const caret = caretRect(input!, cursor);
    const margin = 8, gap = 4;
    panel.style.maxHeight = "";
    const below = globalThis.innerHeight - caret.bottom - gap - margin;
    const above = caret.top - gap - margin;
    const height = panel.getBoundingClientRect().height;
    const upwards = below < height && above > below;
    panel.style.maxHeight = `${
      Math.max(0, Math.min(256, upwards ? above : below))
    }px`;
    const bounds = panel.getBoundingClientRect();
    panel.style.left = `${
      Math.max(
        margin,
        Math.min(caret.left, globalThis.innerWidth - bounds.width - margin),
      )
    }px`;
    panel.style.top = `${
      Math.max(
        margin,
        upwards ? caret.top - gap - bounds.height : caret.bottom + gap,
      )
    }px`;
  }

  function select(index: number) {
    selected = index;
    Array.from(panel.children).forEach((child, i) => {
      child.setAttribute("aria-selected", i === selected ? "true" : "false");
    });
    const option = panel.children[selected];
    if (!option) return;
    input!.setAttribute("aria-activedescendant", option.id);
    // Scroll only the completion popup, never the underlying search results.
    const rect = option.getBoundingClientRect();
    const bounds = panel.getBoundingClientRect();
    if (rect.top < bounds.top) panel.scrollTop -= bounds.top - rect.top;
    else if (rect.bottom > bounds.bottom) {
      panel.scrollTop += rect.bottom - bounds.bottom;
    }
  }

  function accept(index: number) {
    if (!token || !values[index] || input!.value !== snapshot) return;
    const value = values[index];
    const before = input!.value.slice(0, token.start);
    const after = input!.value.slice(token.end);
    const separator = /^\s/.test(after) ? "" : " ";
    input!.value = before + value + separator + after;
    const position = before.length + value.length + 1;
    hide();
    input!.focus();
    input!.setSelectionRange(position, position);
    input!.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function show(
    results: string[],
    operator: string,
    types?: readonly string[],
  ) {
    if (!results.length) return;
    values = results;
    previousActive = input!.getAttribute("aria-activedescendant");
    const controls = input!.getAttribute("aria-controls");
    input!.setAttribute(
      "aria-controls",
      controls ? `${controls} ${panel.id}` : panel.id,
    );
    for (
      const [i, { value, name, path, type }] of completionLabels(
        operator,
        values,
        types,
      ).entries()
    ) {
      const button = document.createElement("button");
      button.type = "button";
      button.tabIndex = -1;
      button.id = `${panel.id}-${i}`;
      button.setAttribute("role", "option");
      button.setAttribute("aria-label", value);
      if (path) {
        const prefix = document.createElement("span");
        prefix.className = "ReferenceCompletions-path";
        prefix.textContent = path;
        button.append(prefix);
      }
      if (type) button.append(documentationSignature(name));
      else button.append(name);
      button.addEventListener("pointerdown", (event) => event.preventDefault());
      button.addEventListener("click", () => accept(i));
      panel.append(button);
    }
    panel.hidden = false;
    if (topLayer) panel.showPopover();
    position();
    select(0);
  }

  function refresh() {
    hide();
    snapshot = input!.value;
    cursor = input!.selectionStart ?? snapshot.length;
    token = completionAt(snapshot, cursor);
    if (
      !token || !input!.isConnected || document.activeElement !== input ||
      input!.selectionEnd !== cursor
    ) return;
    const active = token;
    const request = new AbortController();
    controller = request;
    const current = () =>
      !request.signal.aborted && input!.isConnected &&
      document.activeElement === input && input!.value === snapshot &&
      input!.selectionStart === cursor && input!.selectionEnd === cursor;
    timer = setTimeout(async () => {
      try {
        const results = await suggestions(active, options, request.signal);
        if (!current() || !results.length) return;
        // If the catalogue is unavailable, keep qualified labels rather than
        // assuming the short names are unambiguous.
        const types = active.operator === "is"
          ? undefined
          : await options.types().catch(() => undefined);
        if (current()) show(results, active.operator, types);
      } catch (error) {
        if (current()) console.warn("Advanced search completions", error);
      }
    }, active.operator === "is" ? 0 : 150);
  }

  input.addEventListener("input", (event) => {
    if (!(event as InputEvent).isComposing) refresh();
  });
  input.addEventListener("compositionstart", hide);
  input.addEventListener("compositionend", refresh);
  input.addEventListener("click", refresh);
  input.addEventListener("keyup", (event) => {
    if (
      ["ArrowLeft", "ArrowRight", "Home", "End"].includes(
        (event as KeyboardEvent).key,
      )
    ) refresh();
  });
  input.addEventListener("blur", hide);
  // Capture on the search bar before DocSearch's own input handlers. When
  // no popup is visible, all navigation belongs to DocSearch as before.
  header.addEventListener("keydown", (event) => {
    if (
      event.target !== input || panel.hidden || event.isComposing ||
      event.ctrlKey || event.metaKey || event.altKey
    ) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      hide();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopImmediatePropagation();
      select(
        (selected + (event.key === "ArrowDown" ? 1 : -1) + values.length) %
          values.length,
      );
    } else if (
      event.key === "Enter" || (event.key === "Tab" && !event.shiftKey)
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
      accept(selected);
    }
  }, true);
  // Closing on viewport changes avoids stale caret coordinates and requires
  // no persistent window listeners when DocSearch unmounts the modal.
  const lifetime = new AbortController();
  globalThis.addEventListener("resize", hide, { signal: lifetime.signal });
  const observer = new MutationObserver(() => {
    if (header.isConnected) return;
    hide();
    lifetime.abort();
    observer.disconnect();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  refresh();
}
