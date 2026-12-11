export interface SymbolPreview {
  summary: string;
  signature: [text: string, role?: "keyword" | "container" | "type" | "method" | "field" | "parameter" | "constant" | "value"][];
}

export type SymbolPreviews = Record<string, SymbolPreview>;

// Keep declarations and their members in the same shard. Only fetch the shard
// required by a hovered link, rather than downloading the whole reflection index.
export function symbolPreviewAsset(href: string): string {
  const path = href.split("#", 1)[0];
  let hash = 0x811c9dc5;
  for (let i = 0; i < path.length; i++) hash = Math.imul(hash ^ path.charCodeAt(i), 0x01000193);
  return `assets/symbols/${(hash & 0xff).toString(16).padStart(2, "0")}.json`;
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
} satisfies Record<NonNullable<SymbolPreview["signature"][number][1]>, string>;

const SHOW_DELAY = 450;
const HIDE_DELAY = 180;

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

  const previews = new Map<string, Promise<SymbolPreviews>>();
  function load(href: string) {
    const asset = symbolPreviewAsset(href);
    let pending = previews.get(asset);
    if (!pending) {
      pending = fetch(new URL(asset, document.baseURI), { cache: "no-cache" })
        .then((response) => {
          if (!response.ok) throw new Error(`Symbol previews: ${response.status}`);
          return response.json() as Promise<SymbolPreviews>;
        }).catch((error) => {
          previews.delete(asset);
          throw error;
        });
      previews.set(asset, pending);
    }
    return pending;
  }

  let trigger: HTMLAnchorElement | undefined;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;

  function close() {
    generation++;
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    if (trigger?.getAttribute("aria-describedby") === card.id) trigger.removeAttribute("aria-describedby");
    trigger = undefined;
    card.removeAttribute("data-open");
  }

  function position(link: HTMLAnchorElement) {
    const rect = link.getBoundingClientRect();
    const margin = 8;
    const gap = 6;
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    const below = rect.bottom + gap;
    const above = rect.top - gap - height;
    card.style.left = `${Math.max(margin, Math.min(rect.left, innerWidth - width - margin))}px`;
    card.style.top = `${Math.max(margin, Math.min(below + height <= innerHeight - margin ? below : above, innerHeight - height - margin))}px`;
  }

  function schedule(link: HTMLAnchorElement) {
    clearTimeout(hideTimer);
    if (trigger === link) return;
    close();
    trigger = link;
    const current = generation;
    showTimer = setTimeout(async () => {
      try {
        const href = link.getAttribute("href");
        if (!href) return;
        const data = await load(href);
        if (current !== generation || trigger !== link || !link.isConnected || !link.matches(":hover, :focus")) return;
        if (!Object.hasOwn(data, href)) return;
        const preview = data[href];
        card.replaceChildren();
        if (preview.summary) {
          const summary = document.createElement("p");
          summary.className = "font-sans leading-relaxed";
          summary.textContent = preview.summary;
          card.append(summary);
        }
        const pre = document.createElement("pre");
        pre.className = "overflow-x-auto font-mono text-sm leading-relaxed whitespace-pre dark:text-[#b6c4f2]";
        const code = document.createElement("code");
        for (const [text, role] of preview.signature) {
          const span = document.createElement("span");
          if (role) span.className = SYNTAX[role];
          span.textContent = text;
          code.append(span);
        }
        pre.append(code);
        card.append(pre);
        card.setAttribute("data-open", "");
        position(link);
        if (!link.hasAttribute("aria-describedby")) link.setAttribute("aria-describedby", card.id);
      } catch {
        // Preview failures must never interfere with ordinary navigation.
      }
    }, SHOW_DELAY);
  }

  function find(event: Event): HTMLAnchorElement | undefined {
    const link = event.target instanceof Element
      ? event.target.closest<HTMLAnchorElement>("a[data-symbol-preview]")
      : null;
    return link && root.contains(link) ? link : undefined;
  }

  function leave() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!trigger?.matches(":hover, :focus") && !card.matches(":hover")) close();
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
    if (link && link === trigger && !(event.relatedTarget instanceof Node && link.contains(event.relatedTarget))) leave();
  });
  root.addEventListener("focusout", (event) => {
    if (find(event) === trigger) leave();
  });
  card.addEventListener("pointerenter", () => clearTimeout(hideTimer));
  card.addEventListener("pointerleave", leave);
  root.addEventListener("scroll", (event) => {
    if (!(event.target instanceof Node) || !card.contains(event.target)) close();
  }, { capture: true, passive: true });
  window.addEventListener("resize", close);
  document.addEventListener("click", close);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });
  return close;
}
