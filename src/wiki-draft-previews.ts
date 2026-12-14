import { typeUrl } from "./shared.ts";
import {
  searchPreview,
  type SearchPreviewIndex,
  type SymbolPreview,
} from "./symbol-previews.ts";

// Keep one table for the whole page, including its original static links.
// Existing indices never move, and all newly resolved targets share entries.
export function draftPreviews(main: HTMLElement, search: SearchPreviewIndex) {
  const original = main.querySelector<HTMLScriptElement>(
    ":scope > script[data-symbol-previews]",
  );
  let script = original;
  const previews: SymbolPreview[] = original
    ? JSON.parse(original.textContent ?? "[]")
    : [];
  const indices = new Map<string, number>();
  for (
    const link of main.querySelectorAll<HTMLAnchorElement>(
      "a[data-symbol-preview]",
    )
  ) {
    if (link.closest("[data-symbol-preview-scope]") !== main) continue;
    const index = Number(link.dataset.symbolPreview);
    const href = link.getAttribute("href");
    if (
      href && /^\d+$/.test(link.dataset.symbolPreview ?? "") && previews[index]
    ) indices.set(href, index);
  }
  let lookup: Map<string, [index: number, member: boolean]> | undefined;
  function fromSearch(href: string) {
    if (!lookup) {
      lookup = new Map();
      for (const [i, path] of search.t.entries()) {
        lookup.set(typeUrl(path), [i, false]);
      }
      for (const [i, name] of search.n.entries()) {
        const id = name + (search.k[i] === "m" ? "()" : "");
        lookup.set(typeUrl(search.t[search.o[i]], id), [i, true]);
      }
    }
    const entry = lookup.get(href);
    return entry ? searchPreview(search, ...entry) : null;
  }
  let changed = false;
  function attribute(href: string): string {
    let index = indices.get(href);
    if (index === undefined) {
      const preview = fromSearch(href);
      if (!preview) return "";
      index = previews.length;
      indices.set(href, index);
      previews.push(preview);
      changed = true;
    }
    return ` data-symbol-preview="${index}"`;
  }
  function flush() {
    if (!changed) return;
    const next = document.createElement("script");
    next.type = "application/json";
    next.dataset.symbolPreviews = "";
    next.textContent = JSON.stringify(previews).replaceAll("<", "\\u003c");
    // The hover renderer caches parsed previews by script node identity.
    if (script) script.replaceWith(next);
    else main.append(next);
    script = next;
    changed = false;
  }
  function restore() {
    if (script === original) return;
    if (original) script?.replaceWith(original);
    else script?.remove();
  }
  return { attribute, flush, restore };
}
