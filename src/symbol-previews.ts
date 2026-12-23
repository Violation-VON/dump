import { LINK_DECORATION } from "./reference-style.ts";
import { KINDS, type SearchIndex } from "./types.ts";

export interface PreviewParameter {
  name: string;
  type: string;
  arrayDim?: number;
}

export type SymbolPreview =
  & { name: string; summary?: string }
  & (
    | { kind: "class" | "struct" | "enum"; parent?: string }
    | { kind: "field"; type: string; arrayDim?: number }
    | { kind: "method"; returnType?: string; params?: PreviewParameter[] }
    | { kind: "value"; value: string }
  );

export type SymbolPreviews = Record<string, SymbolPreview>;

type Details<T = SymbolPreview> = T extends SymbolPreview
  ? Omit<T, "kind" | "name">
  : never;

export interface SearchPreviewIndex extends SearchIndex {
  wikiVersions: readonly string[];
  typePreviews: (Details | null)[];
  memberPreviews: (Details | null)[];
}

// Search already has names and declaration kinds; do not serialise them twice.
export function previewDetails(
  preview: SymbolPreview | undefined,
): Details | null {
  if (!preview) return null;
  const { kind: _kind, name: _name, ...details } = preview;
  return details;
}

export function searchPreview(
  index: SearchPreviewIndex,
  i: number,
  member = false,
): SymbolPreview | null {
  const details = (member ? index.memberPreviews : index.typePreviews)[i];
  if (!details) return null;
  const name = member
    ? index.n[i]
    : index.t[i].slice(index.t[i].lastIndexOf(".") + 1);
  const kind = member
    ? ({ f: "field", m: "method", v: "value" } as const)[
      index.k[i] as "f" | "m" | "v"
    ]
    : KINDS.find((kind) => kind.letter === index.s[i])?.name;
  // The parallel details array is generated from these same search entries.
  return kind ? { ...details, name, kind } as SymbolPreview : null;
}

// Each rendered region owns its indices. Identical hrefs share one entry.
export class SymbolPreviewTable {
  private readonly indices = new Map<string, number>();
  private readonly previews: SymbolPreview[] = [];

  attribute(href: string, preview: SymbolPreview | null | undefined): string {
    if (!preview) return "";
    let index = this.indices.get(href);
    if (index === undefined) {
      index = this.previews.length;
      this.indices.set(href, index);
      this.previews.push(preview);
    }
    return ` data-symbol-preview="${index}"`;
  }

  append(html: string): string {
    if (!this.previews.length) return html;
    // Escape the opening delimiter of any possible HTML script end tag.
    const json = JSON.stringify(this.previews).replaceAll("<", "\\u003c");
    return html +
      `<script type="application/json" data-symbol-previews>${json}</script>`;
  }
}

// Resolve the markers emitted by the reference renderer and the sanitised wiki
// HTML only after all documentation is available. Preserve other attributes.
export function embedSymbolPreviews(
  html: string,
  resolve: (href: string) => SymbolPreview | undefined,
  nofollow?: (href: string) => boolean,
): string {
  const table = new SymbolPreviewTable();
  const anchors = html.replace(
    /<a(?=\s|>)(?:[^"'<>]|"[^"]*"|'[^']*')*>/g,
    (tag) => {
      const attrs = [
        ...tag.matchAll(
          /\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g,
        ),
      ];
      const marker = attrs.find((attr) => attr[1] === "data-symbol-preview");
      const hrefAttr = attrs.find((attr) => attr[1] === "href");
      // typeUrl percent-encodes HTML delimiters; ampersands are HTML-escaped.
      const href = (hrefAttr?.[2] ?? hrefAttr?.[3] ?? hrefAttr?.[4] ?? "")
        .replace(
          /&(?:amp|apos|#39|#x27);/g,
          (entity) => entity === "&amp;" ? "&" : "'",
        );
      let result = marker
        ? tag.slice(0, marker.index) + table.attribute(href, resolve(href)) +
          tag.slice(marker.index + marker[0].length)
        : tag;
      if (hrefAttr && nofollow?.(href)) {
        const rel = attrs.find((attr) => attr[1] === "rel");
        const value = rel?.[2] ?? rel?.[3] ?? rel?.[4] ?? "";
        if (!value.toLowerCase().split(/\s+/).includes("nofollow")) {
          result = rel
            ? result.replace(rel[0], () => ' rel="' + value.replaceAll('"', "&quot;") + ' nofollow"')
            : result.slice(0, -1) + ' rel="nofollow">';
        }
      }
      return result;
    },
  );
  return table.append(anchors);
}

// Nightfall editor colours by Brandon Coetzee (MIT), with light-mode adaptations.
// https://github.com/coeiico/jetbrains-nightfall-theme/blob/412e18f856f47c98cabc7dd9733486559ec26270/src/main/resources/nightfall.xml
const SYNTAX = {
  keyword: "text-[#8440a0] dark:text-[#b877db] italic",
  container: "text-[#18764f] dark:text-[#64d1a9] italic",
  type: "text-[#86601c] dark:text-[#dbbe7f]",
  method: "text-[#a64e29] dark:text-[#fab795]",
  field: "text-[#096f8c] dark:text-[#34d3fb]",
  parameter: "text-[#9846a5] dark:text-[#f3c1ff]",
  constant: "text-[#86601c] dark:text-[#dbbe7f]",
  value: "text-[#a54b18] dark:text-[#ff9668]",
} satisfies Record<string, string>;

type Role = keyof typeof SYNTAX;
type Signature = [text: string, role?: Role][];

const primitives = new Set([
  "void",
  "bool",
  "float",
  "double",
  "int8",
  "int16",
  "int32",
  "int64",
  "uint8",
  "uint16",
  "uint32",
  "uint64",
  "enum",
  "struct",
]);
const containers = new Set([
  "TArray",
  "TSet",
  "TMap",
  "TOptional",
  "TSubclassOf",
]);

function typeSignature(text: string): Signature {
  return (text.match(/[^<>,*\s]+|[<>,*]|\s+/g) ?? []).map((part) =>
    /^[<>,*\s]+$/.test(part) ? [part] : [
      part,
      primitives.has(part)
        ? "keyword"
        : containers.has(part)
        ? "container"
        : "type",
    ]
  );
}

function propertySignature(
  property: PreviewParameter,
  role: "field" | "parameter",
): Signature {
  const result: Signature = [...typeSignature(property.type), [" "], [
    property.name,
    role,
  ]];
  if (property.arrayDim && property.arrayDim > 1) {
    result.push(["["], [String(property.arrayDim), "value"], ["]"]);
  }
  return result;
}

// Use exactly the same colours and tokenisation for documentation editor labels
// as for symbol previews. A string is a return type; a record is a parameter.
export function documentationSignature(
  value: string | PreviewParameter,
): DocumentFragment {
  const tokens = typeof value === "string"
    ? typeSignature(value)
    : propertySignature(value, "parameter");
  const fragment = document.createDocumentFragment();
  for (const [part, role] of tokens) {
    const span = document.createElement("span");
    if (role) span.className = SYNTAX[role];
    span.textContent = part;
    fragment.append(span);
  }
  return fragment;
}

// Highlighting tokens and layout are derived at display time, not shipped as data.
export function symbolSignature(preview: SymbolPreview): Signature {
  switch (preview.kind) {
    case "class":
    case "struct":
    case "enum": {
      const result: Signature = [[preview.kind, "keyword"], [" "], [
        preview.name,
        "type",
      ]];
      if (preview.parent) result.push([" : "], [preview.parent, "type"]);
      return result;
    }
    case "field":
      return [...propertySignature(preview, "field"), [";"]];
    case "method": {
      const result: Signature = [
        ...typeSignature(preview.returnType ?? "void"),
        [" "],
        [preview.name, "method"],
        ["("],
      ];
      const params = (preview.params ?? []).map((param) =>
        propertySignature(param, "parameter")
      );
      const length = (tokens: Signature) =>
        tokens.reduce((sum, [text]) => sum + text.length, 0);
      const multiline = params.length > 0 && length(result) +
              params.reduce((sum, param) => sum + length(param), 0) +
              2 * (params.length - 1) + 2 > 80;
      for (const [i, param] of params.entries()) {
        if (multiline) result.push(["\n  "]);
        else if (i) result.push([", "]);
        result.push(...param);
        if (multiline) result.push([","]);
      }
      result.push([multiline ? "\n);" : ");"]);
      return result;
    }
    case "value":
      return [[preview.name, "constant"], [" = "], [preview.value, "value"]];
  }
}

const SHOW_DELAY = 450;
const HIDE_DELAY = 180;

// A replaced region has a new script node; old tables can be collected.
const tables = new WeakMap<HTMLScriptElement, SymbolPreview[]>();
export function symbolPreviewOf(
  link: HTMLAnchorElement,
): SymbolPreview | undefined {
  const index = link.dataset.symbolPreview;
  if (index === undefined || !/^\d+$/.test(index)) return;
  const script = link.closest("[data-symbol-preview-scope]")
    ?.querySelector<HTMLScriptElement>(":scope > script[data-symbol-previews]");
  if (!script) return;
  let previews = tables.get(script);
  if (!previews) {
    previews = JSON.parse(script.textContent ?? "[]") as SymbolPreview[];
    tables.set(script, previews);
  }
  return previews[Number(index)];
}

export function initSymbolPreviews(root: HTMLElement): () => void {
  const card = document.createElement("div");
  card.id = "symbol-preview";
  card.className =
    "fixed z-50 w-max max-w-[min(--spacing(176),calc(100dvw_-_--spacing(4)))] max-h-[calc(100dvh_-_--spacing(4))] overflow-auto wrap-anywhere rounded-xl px-3 py-2.5 space-y-2 bg-steel-50 dark:bg-[#1c1e26] text-sm text-ink-700 dark:text-steel-100 " +
    "inset-ring inset-ring-black/10 dark:inset-ring-white/5 shadow-lg shadow-ink-950/20 dark:shadow-black/50 " +
    "transition-[opacity,translate,display] transition-discrete duration-[160ms] ease-out motion-reduce:transition-none " +
    "starting:opacity-0 starting:translate-y-1 not-data-open:hidden not-data-open:opacity-0 not-data-open:translate-y-1 not-data-open:pointer-events-none";
  card.setAttribute("role", "tooltip");
  document.body.append(card);

  let trigger: HTMLAnchorElement | undefined;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  function close() {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    if (trigger?.getAttribute("aria-describedby") === card.id) {
      trigger.removeAttribute("aria-describedby");
    }
    trigger = undefined;
    card.removeAttribute("data-open");
    if (card.parentElement !== document.body) document.body.append(card);
  }

  function position(link: HTMLAnchorElement) {
    const rect = link.getBoundingClientRect();
    const margin = 8;
    const gap = 6;
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    if (link.closest("#sidebar-pins")) {
      const range = document.createRange();
      range.selectNodeContents(link);
      // Anchor to the end of the visible text, not the sidebar or row.
      const right = Math.min(range.getBoundingClientRect().right, rect.right) +
        gap;
      if (right + width <= innerWidth - margin) {
        card.style.left = `${right}px`;
        card.style.top = `${
          Math.max(margin, Math.min(rect.top, innerHeight - height - margin))
        }px`;
        return;
      }
    }
    const below = rect.bottom + gap;
    const above = rect.top - gap - height;
    card.style.left = `${
      Math.max(margin, Math.min(rect.left, innerWidth - width - margin))
    }px`;
    card.style.top = `${
      Math.max(
        margin,
        Math.min(
          below + height <= innerHeight - margin ? below : above,
          innerHeight - height - margin,
        ),
      )
    }px`;
  }

  function schedule(link: HTMLAnchorElement) {
    clearTimeout(hideTimer);
    if (trigger === link) return;
    close();
    trigger = link;
    showTimer = setTimeout(() => {
      try {
        if (
          trigger !== link || !link.isConnected ||
          !link.matches(":hover, :focus") ||
          root.querySelector("[data-pin-dragging]")
        ) return;
        const preview = symbolPreviewOf(link);
        if (!preview) return;
        const drawer = link.closest<HTMLElement>("#side:popover-open");
        (drawer ?? document.body).append(card);
        card.replaceChildren();
        if (preview.summary) {
          const summary = document.createElement("p");
          summary.className = "max-w-2xl font-sans leading-relaxed";
          summary.textContent = preview.summary;
          card.append(summary);
        }
        // Relationship filters index types, not individual members.
        const href = link.getAttribute("href");
        const path = href && /^\/?([^?#]+)\/([^/?#]+)$/.exec(href);
        const type = path &&
          `/${decodeURIComponent(path[1])}.${decodeURIComponent(path[2])}`;
        if (
          (preview.kind === "class" || preview.kind === "struct" ||
            preview.kind === "enum") &&
          type && /^[\w./-]+$/.test(type)
        ) {
          const action = document.createElement("button");
          action.type = "button";
          action.className =
            `block cursor-pointer text-azure-700 dark:text-azure-300 ${LINK_DECORATION}`;
          action.textContent = "Show references";
          action.addEventListener("click", () => {
            close();
            document.dispatchEvent(
              new CustomEvent("reference-search", {
                detail: `ref:${type}`,
              }),
            );
          });
          card.setAttribute("role", "dialog");
          card.setAttribute("aria-label", `Preview of ${preview.name}`);
          card.append(action);
        } else {
          card.setAttribute("role", "tooltip");
          card.removeAttribute("aria-label");
        }
        const pre = document.createElement("pre");
        pre.className =
          "overflow-hidden font-mono text-sm leading-relaxed dark:text-[#b6c4f2]";
        const code = document.createElement("code");
        const newLine = () => {
          const line = document.createElement("span");
          line.className = "block overflow-hidden text-ellipsis whitespace-pre";
          code.append(line);
          return line;
        };
        let line = newLine();
        for (const [text, role] of symbolSignature(preview)) {
          for (const [i, part] of text.split("\n").entries()) {
            if (i) line = newLine();
            if (!part) continue;
            const span = document.createElement("span");
            if (role) span.className = SYNTAX[role];
            span.textContent = part;
            line.append(span);
          }
        }
        pre.append(code);
        card.append(pre);
        card.setAttribute("data-open", "");
        position(link);
        if (
          card.getAttribute("role") === "tooltip" &&
          !link.hasAttribute("aria-describedby")
        ) {
          link.setAttribute("aria-describedby", card.id);
        }
      } catch {
        // Preview failures must never interfere with ordinary navigation.
      }
    }, SHOW_DELAY);
  }

  function find(event: Event): HTMLAnchorElement | undefined {
    const link = event.target instanceof Element
      ? event.target.closest<HTMLAnchorElement>("a[data-symbol-preview]")
      : null;
    return link && root.contains(link) &&
        !root.querySelector("[data-pin-dragging]")
      ? link
      : undefined;
  }

  function leave() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (
        !trigger?.matches(":hover, :focus") &&
        !card.matches(":hover, :focus-within")
      ) close();
    }, HIDE_DELAY);
  }

  root.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    const link = find(event);
    if (link) schedule(link);
  });
  root.addEventListener("focusin", (event) => {
    const link = find(event);
    if (link) schedule(link);
  });
  root.addEventListener("pointerout", (event) => {
    const link = find(event);
    if (
      link && link === trigger &&
      !(event.relatedTarget instanceof Node &&
        link.contains(event.relatedTarget))
    ) leave();
  });
  root.addEventListener("focusout", (event) => {
    if (find(event) === trigger) leave();
  });
  card.addEventListener("pointerenter", () => clearTimeout(hideTimer));
  card.addEventListener("pointerleave", leave);
  card.addEventListener("focusout", leave);
  root.addEventListener("scroll", (event) => {
    if (!(event.target instanceof Node) || !card.contains(event.target)) {
      close();
    }
  }, { capture: true, passive: true });
  globalThis.addEventListener("resize", close);
  document.addEventListener("click", close);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Tab" && card.hasAttribute("data-open")) {
      const action = card.querySelector("button");
      if (!event.shiftKey && action && event.target === trigger) {
        event.preventDefault();
        action.focus();
      } else if (action && event.target === action) {
        trigger?.focus();
        if (event.shiftKey) event.preventDefault();
      }
    }
    if (event.key === "Escape") {
      if (card.contains(document.activeElement)) trigger?.focus();
      close();
    }
  });
  return close;
}
