export interface SymbolPreview {
  title: string;
  summary: string;
  signature: [text: string, role?: "type" | "name" | "value"][];
}

export type SymbolPreviews = Record<string, SymbolPreview>;

const SHOW_DELAY = 450;
const HIDE_DELAY = 180;

export function initSymbolPreviews(main: HTMLElement): () => void {
  const card = document.createElement("div");
  card.id = "symbol-preview";
  card.className = "symbol-preview";
  card.setAttribute("role", "tooltip");
  card.hidden = true;
  document.body.append(card);

  let previews: Promise<SymbolPreviews> | undefined;
  function load() {
    previews ??= fetch(new URL("assets/wiki-symbols.json", document.baseURI), { cache: "no-cache" })
      .then((response) => {
        if (!response.ok) throw new Error(`Symbol previews: ${response.status}`);
        return response.json() as Promise<SymbolPreviews>;
      }).catch((error) => {
        previews = undefined;
        throw error;
      });
    return previews;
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
    card.hidden = true;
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
        const data = await load();
        if (current !== generation || trigger !== link || !link.isConnected || !link.matches(":hover, :focus")) return;
        if (!Object.hasOwn(data, href)) return;
        const preview = data[href];
        const title = document.createElement("div");
        title.className = "symbol-preview-title";
        title.textContent = preview.title;
        card.replaceChildren(title);
        if (preview.summary) {
          const summary = document.createElement("p");
          summary.textContent = preview.summary;
          card.append(summary);
        }
        const pre = document.createElement("pre");
        const code = document.createElement("code");
        for (const [text, role] of preview.signature) {
          const span = document.createElement("span");
          if (role) span.className = `symbol-preview-${role}`;
          span.textContent = text;
          code.append(span);
        }
        pre.append(code);
        card.append(pre);
        card.hidden = false;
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
    return link && main.contains(link) ? link : undefined;
  }

  function leave() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!trigger?.matches(":hover, :focus") && !card.matches(":hover")) close();
    }, HIDE_DELAY);
  }

  main.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    const link = find(event);
    if (link) schedule(link);
  });
  main.addEventListener("focusin", (event) => {
    const link = find(event);
    if (link) schedule(link);
  });
  main.addEventListener("pointerout", (event) => {
    const link = find(event);
    if (link && link === trigger && !(event.relatedTarget instanceof Node && link.contains(event.relatedTarget))) leave();
  });
  main.addEventListener("focusout", (event) => {
    if (find(event) === trigger) leave();
  });
  card.addEventListener("pointerenter", () => clearTimeout(hideTimer));
  card.addEventListener("pointerleave", leave);
  main.addEventListener("scroll", close, { passive: true });
  window.addEventListener("resize", close);
  document.addEventListener("click", close);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });
  return close;
}
