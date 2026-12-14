import type { EditorView } from "@milkdown/kit/prose/view";
import { wikiSpinner } from "./wiki-live.ts";
import {
  documentationSignature,
  searchPreview,
  type SearchPreviewIndex,
} from "./symbol-previews.ts";
import {
  DOCS_PROSE,
  FOCUS,
  GHOST_ICON_BUTTON,
  OUTLINE_BUTTON,
  PRIMARY_BUTTON,
} from "./reference-style.ts";
import { draftPreviews } from "./wiki-draft-previews.ts";
import {
  openWikiDialog,
  WIKI_DIALOG,
  type WikiDialogController,
} from "./wiki-dialog.ts";
import {
  type ResolveSymbol,
  searchSymbolResolver,
  symbolAutocomplete,
  type SymbolSuggestion,
} from "./wiki-symbol-links.ts";
import {
  fragmentOf,
  type MethodField,
  methodFields,
  renderDraft,
  renderDraftSummary,
  replaceFragment,
  replaceVersion,
  validateProse,
  versionOf,
  type WikiEditData,
  wikiSections,
} from "./wiki-edit-source.ts";

const WIKI = "https://github.com/Violation-VON/dump/wiki";
const MUTED = "text-steel-700 dark:text-steel-600";
const STATUS = `text-xs ${MUTED} empty:hidden`;
const EDIT_TARGET = [
  "scroll-mt-[var(--wiki-actions-height,5.5rem)] not-data-wiki-active:cursor-text rounded-sm",
  "not-data-wiki-active:not-focus-visible:hover:outline not-data-wiki-active:not-focus-visible:hover:outline-dashed not-data-wiki-active:not-focus-visible:hover:outline-steel-600 not-data-wiki-active:not-focus-visible:hover:outline-offset-2",
  FOCUS,
  "[&>[hidden]]:hidden!",
].join(" ");
const EMPTY_DESCRIPTION =
  "data-wiki-empty:not-data-wiki-active:before:block data-wiki-empty:not-data-wiki-active:before:py-2 data-wiki-empty:not-data-wiki-active:before:text-sm data-wiki-empty:not-data-wiki-active:before:text-steel-700 dark:data-wiki-empty:not-data-wiki-active:before:text-steel-600 data-wiki-empty:not-data-wiki-active:before:content-['Add_description…']";
// Override only the Crepe theme tokens and layout needed by an inline editor.
// Important utilities take precedence over Crepe's asynchronously loaded CSS.
const RICH_EDITOR = [
  "max-w-2xl",
  "[&_.milkdown]:[--crepe-color-background:transparent]! [&_.milkdown]:[--crepe-color-on-background:var(--color-ink-700)]!",
  "[&_.milkdown]:[--crepe-color-primary:var(--color-azure-700)]!",
  "[&_.milkdown]:[--crepe-font-title:ui-serif,Georgia,serif]! [&_.milkdown]:[--crepe-font-default:ui-sans-serif,system-ui,sans-serif]! [&_.milkdown]:[--crepe-font-code:ui-monospace,monospace]!",
  "dark:[&_.milkdown]:[--crepe-color-on-background:var(--color-steel-100)]! dark:[&_.milkdown]:[--crepe-color-surface:var(--color-ink-800)]! dark:[&_.milkdown]:[--crepe-color-surface-low:var(--color-ink-900)]!",
  "dark:[&_.milkdown]:[--crepe-color-on-surface:var(--color-steel-100)]! dark:[&_.milkdown]:[--crepe-color-on-surface-variant:var(--color-steel-600)]! dark:[&_.milkdown]:[--crepe-color-outline:var(--color-steel-600)]!",
  "dark:[&_.milkdown]:[--crepe-color-primary:var(--color-azure-300)]! dark:[&_.milkdown]:[--crepe-color-secondary:var(--color-ink-500)]! dark:[&_.milkdown]:[--crepe-color-on-secondary:var(--color-steel-100)]!",
  "dark:[&_.milkdown]:[--crepe-color-inverse:var(--color-steel-100)]! dark:[&_.milkdown]:[--crepe-color-on-inverse:var(--color-ink-700)]! dark:[&_.milkdown]:[--crepe-color-inline-code:var(--color-azure-300)]!",
  "dark:[&_.milkdown]:[--crepe-color-hover:var(--color-ink-600)]! dark:[&_.milkdown]:[--crepe-color-selected:var(--color-ink-500)]! dark:[&_.milkdown]:[--crepe-color-inline-area:var(--color-ink-800)]!",
  "dark:[&_.milkdown]:[--crepe-shadow-1:0_1px_5px_#0005]! dark:[&_.milkdown]:[--crepe-shadow-2:0_3px_12px_#0007]!",
  "[&_.milkdown_.ProseMirror]:min-h-16! [&_.milkdown_.ProseMirror]:py-1.5! [&_.milkdown_.ProseMirror]:pl-[46px]! [&_.milkdown_.ProseMirror]:pr-2! max-md:[&_.milkdown_.ProseMirror]:pr-1! [&_.milkdown_.ProseMirror]:font-serif! [&_.milkdown_.ProseMirror]:wrap-anywhere!",
  "[&_.milkdown_.milkdown-block-handle]:z-2! [&_.milkdown_.milkdown-block-handle_.operation-item]:grid! [&_.milkdown_.milkdown-block-handle_.operation-item]:h-6! [&_.milkdown_.milkdown-block-handle_.operation-item]:w-5! [&_.milkdown_.milkdown-block-handle_.operation-item]:place-items-center! [&_.milkdown_.milkdown-block-handle_.operation-item]:p-0.5! [&_.milkdown_.milkdown-block-handle_.operation-item_svg]:size-4!",
  "[&_.milkdown_.milkdown-toolbar]:max-w-full! [&_.milkdown_.milkdown-slash-menu]:max-w-full! [&_.milkdown_button:focus-visible]:outline-2! [&_.milkdown_button:focus-visible]:outline-offset-1! [&_.milkdown_button:focus-visible]:outline-azure-700! dark:[&_.milkdown_button:focus-visible]:outline-azure-300!",
  "[&_.milkdown_.ProseMirror_p]:my-1.5! [&_.milkdown_.ProseMirror:focus]:outline-none!",
].join(" ");
interface Match {
  from: number;
  to: number;
  query: string;
}
interface ClickCaret {
  text: string;
  offset: number;
}

const normaliseText = (text: string) => text.replace(/\s+/g, " ");

// Capture the text boundary before hiding the rendered prose. Coordinates
// cannot be reused after Crepe changes the line wrapping and block spacing.
function clickCaret(
  root: HTMLElement,
  event: MouseEvent,
): ClickCaret | undefined {
  if (!event.detail) return;
  const doc = root.ownerDocument as Document & {
    caretPositionFromPoint?(
      x: number,
      y: number,
    ): { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?(x: number, y: number): Range | null;
  };
  const point = doc.caretPositionFromPoint?.(event.clientX, event.clientY);
  const range = point
    ? doc.createRange()
    : doc.caretRangeFromPoint?.(event.clientX, event.clientY);
  if (!range) return;
  if (point) range.setStart(point.offsetNode, point.offset);
  if (!root.contains(range.startContainer)) return;
  const before = doc.createRange();
  before.selectNodeContents(root);
  before.setEnd(range.startContainer, range.startOffset);
  const text = normaliseText(root.textContent ?? "").trim();
  return {
    text,
    offset: Math.min(
      text.length,
      normaliseText(before.toString()).trimStart().length,
    ),
  };
}

// Translate a visible text boundary to a ProseMirror document position.
// Markdown formatting does not count towards the offset; paragraph breaks,
// soft line breaks and collapsed whitespace are normalised on both sides.
function editorCaret(
  view: EditorView,
  caret: ClickCaret,
  resolve: ResolveSymbol,
): number | undefined {
  let text = "";
  const positions: number[] = [];
  function append(value: string, position: (offset: number) => number) {
    for (let i = 0; i < value.length; i++) {
      const character = /\s/.test(value[i]) ? " " : value[i];
      if (character === " " && !text) continue;
      if (character === " " && text.endsWith(" ")) {
        positions[text.length] = position(i + 1);
        continue;
      }
      if (!text) positions[0] = position(i);
      text += character;
      positions[text.length] = position(i + 1);
    }
  }
  view.state.doc.descendants((node, pos) => {
    if (node.isTextblock && text) {
      append(" ", (i) => i ? pos + 1 : positions[text.length]);
    }
    if (node.type.name === "hardbreak" || node.type.name === "hard_break") {
      append(" ", (i) => pos + i);
    }
    if (!node.isText || !node.text) return;
    const source = node.text;
    const symbol = node.marks.some((mark) => mark.type.name === "inlineCode") &&
      !node.marks.some((mark) => mark.type.name === "link");
    const label = symbol ? resolve(source)?.label ?? source : source;
    // Auto-linked code can display a shorter or qualified symbol name.
    // Retain the matching suffix's character positions in the source.
    const shift = source.endsWith(label)
      ? source.length - label.length
      : label.endsWith(source)
      ? source.length - label.length
      : 0;
    append(label, (i) => pos + Math.max(0, Math.min(source.length, i + shift)));
  });
  // If the displayed and editable text differ unexpectedly, do not place a
  // misleading caret at an unrelated character.
  if (text.trimEnd() !== caret.text) return;
  return positions[caret.offset];
}
export interface WikiEditorController {
  hasUnsavedChanges(): boolean;
  destroy(): void;
}

function symbolMatch(view: EditorView): Match | undefined {
  const { selection, schema } = view.state;
  if (
    !selection.empty || selection.$from.parent.type.spec.code ||
    schema.marks.inlineCode?.isInSet(
      view.state.storedMarks ?? selection.$from.marks(),
    )
  ) return;
  const { $from, from } = selection;
  const before = $from.parent.textBetween(
    0,
    $from.parentOffset,
    "\n",
    "\ufffc",
  );
  const match = /(?:^|[^`\\])`([^`\s]*)$/u.exec(before);
  if (!match || match[1].length > 160) return;
  const start = from - match[1].length - 1;
  if (
    start < $from.start() ||
    view.state.doc.textBetween(start, from) !== "`" + match[1]
  ) return;
  return { from: start, to: from, query: match[1] };
}

// Only the autocomplete is custom: Crepe owns formatting and block editing.
function autocomplete(
  root: HTMLElement,
  lookup: () => ReturnType<typeof symbolAutocomplete> | undefined,
) {
  const menu = document.createElement("div");
  menu.className =
    "fixed z-100 max-h-56 max-w-[min(30rem,calc(100vw_-_1rem))] overflow-auto rounded-lg border border-steel-500 bg-white p-1 shadow-xl dark:border-ink-500 dark:bg-ink-800";
  menu.setAttribute("role", "listbox");
  menu.setAttribute("aria-label", "Symbol references");
  menu.hidden = true;
  root.append(menu);
  let view: EditorView | undefined;
  let match: Match | undefined;
  let items: SymbolSuggestion[] = [];
  let selected = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function hide() {
    menu.hidden = true;
    items = [];
    match = undefined;
  }
  function highlight() {
    [...menu.children].forEach((el, i) =>
      el.setAttribute("aria-selected", String(i === selected))
    );
    menu.children[selected]?.scrollIntoView({ block: "nearest" });
  }
  function insert(index: number) {
    if (!view || !match || !items[index]) return;
    const current = symbolMatch(view);
    if (
      !current || current.from !== match.from || current.to !== match.to ||
      current.query !== match.query
    ) {
      hide();
      return;
    }
    const mark = view.state.schema.marks.inlineCode;
    if (!mark) return;
    const text = items[index].text;
    const tr = view.state.tr.replaceWith(
      match.from,
      match.to,
      view.state.schema.text(text, [mark.create()]),
    );
    tr.setStoredMarks([]);
    hide();
    view.dispatch(tr.scrollIntoView());
    view.focus();
  }
  function refresh() {
    if (!view?.hasFocus() || !(match = symbolMatch(view))) {
      hide();
      return;
    }
    const resolve = lookup();
    if (!resolve) {
      hide();
      return;
    }
    items = resolve(match.query);
    if (!items.length) {
      hide();
      return;
    }
    selected = 0;
    menu.replaceChildren(...items.map((item, i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className =
        `block w-full cursor-pointer rounded-sm px-2 py-1.5 text-start font-mono text-xs wrap-anywhere hover:bg-steel-200 aria-selected:bg-steel-200 dark:hover:bg-ink-600 dark:aria-selected:bg-ink-600 ${FOCUS}`;
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(i === 0));
      const label = document.createElement("span");
      label.className = "block truncate";
      label.textContent = item.label;
      button.append(label);
      if (item.context) {
        const context = document.createElement("small");
        context.className = `block truncate text-[.7rem] ${MUTED}`;
        context.textContent = item.context;
        button.append(context);
      }
      button.addEventListener("pointerdown", (event) => event.preventDefault());
      button.addEventListener("click", () => insert(i));
      return button;
    }));
    const caret = view.coordsAtPos(match.to);
    menu.hidden = false;
    const bounds = root.closest("main")!.getBoundingClientRect();
    const left = Math.max(8, bounds.left + 8),
      right = Math.min(innerWidth - 8, bounds.right - 8);
    const bar = root.closest("main")!.querySelector("[data-wiki-actions]");
    const top = Math.max(
      8,
      bounds.top + 8,
      (bar?.getBoundingClientRect().bottom ?? 0) + 4,
    );
    const bottom = Math.min(innerHeight - 8, bounds.bottom - 8);
    if (bottom <= top || caret.bottom < top || caret.top > bottom) {
      hide();
      return;
    }
    menu.style.maxWidth = `${Math.max(0, right - left)}px`;
    menu.style.maxHeight = `${
      Math.max(
        0,
        Math.min(224, Math.max(bottom - caret.bottom - 5, caret.top - top - 5)),
      )
    }px`;
    const width = menu.offsetWidth, height = menu.offsetHeight;
    menu.style.left = `${
      Math.max(left, Math.min(caret.left, right - width))
    }px`;
    menu.style.top = `${
      Math.max(
        top,
        Math.min(
          bottom - height,
          caret.bottom + height + 5 <= bottom
            ? caret.bottom + 5
            : caret.top - height - 5,
        ),
      )
    }px`;
  }
  function schedule(next?: EditorView) {
    if (next) view = next;
    clearTimeout(timer);
    timer = setTimeout(refresh, 60);
  }
  function keydown(_view: EditorView, event: KeyboardEvent): boolean {
    if (!items.length) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      selected =
        (selected + (event.key === "ArrowDown" ? 1 : -1) + items.length) %
        items.length;
      highlight();
      return true;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      insert(selected);
      return true;
    }
    if (event.key === "Escape") {
      hide();
      return true;
    }
    return false;
  }
  const close = () => {
    clearTimeout(timer);
    hide();
  };
  root.addEventListener("focusout", (event) => {
    if (
      !(event.relatedTarget instanceof Node) ||
      !root.contains(event.relatedTarget)
    ) close();
  });
  const onScroll = (event: Event) => {
    if (!(event.target instanceof Node) || !menu.contains(event.target)) {
      close();
    }
  };
  globalThis.addEventListener("scroll", onScroll, true);
  globalThis.addEventListener("resize", close);
  return {
    schedule,
    keydown,
    close,
    destroy() {
      close();
      menu.remove();
      globalThis.removeEventListener("scroll", onScroll, true);
      globalThis.removeEventListener("resize", close);
    },
  };
}

// Retain only the edits that are currently rendered in this page's DOM.
// A different page or reload must never restore an old editing session.
interface LocalView {
  base: WikiEditData;
  source: string;
  sections: Map<string | null, string>;
  versions: Map<string | null, string>;
  restore(): void;
}
const localViews = new WeakMap<HTMLElement, LocalView>();

interface Target {
  name: string | null;
  host: HTMLElement;
  body: HTMLElement | null;
  preview?: HTMLElement;
  original: string;
  lastChange: string;
  stale: boolean;
  confirmation?: HTMLButtonElement;
  warning?: HTMLElement;
}

export function openWikiEditor(
  main: HTMLElement,
  trigger: HTMLButtonElement,
  data: WikiEditData,
  search: SearchPreviewIndex,
  initialHost?: HTMLElement,
): WikiEditorController {
  const declaration = main.querySelector<HTMLElement>(
    "[data-wiki-description]",
  )!;
  const isPackage = data.path === undefined;
  const initialTop = initialHost?.getBoundingClientRect().top;
  const drafts = new Map<string | null, string>();
  const versionDrafts = new Map<string | null, string>();
  const targets = new Map<HTMLElement, Target>();
  const nameOf = (element: HTMLElement) =>
    element.dataset.wikiMember === "method"
      ? element.id.slice(0, -2)
      : element.id;
  const members = [
    ...main.querySelectorAll<HTMLElement>("section[data-wiki-member]"),
  ];
  const counts = new Map<string, number>();
  for (const member of members) {
    counts.set(nameOf(member), (counts.get(nameOf(member)) ?? 0) + 1);
  }
  const structure = isPackage ? undefined : wikiSections(data.source);
  const versionOrder = new Map(
    search.wikiVersions.map((version, i) => [version, i]),
  );
  const declarationVersion = versionOf(data.source, null, structure);
  function add(
    host: HTMLElement,
    name: string | null,
    body: HTMLElement | null,
  ) {
    try {
      const warning =
        body?.querySelector<HTMLElement>("[data-stale-trigger]") ?? undefined;
      const original = fragmentOf(data.source, name, isPackage, structure);
      const lastChange = host.dataset.wikiLastChange ?? "";
      const explicit = versionOf(data.source, name, structure);
      // Match Renderer.staleIcon: member override, declaration default,
      // observed addition, then the oldest dump. Packages require a version.
      const verified = explicit || (name !== null ? declarationVersion : "") ||
        host.dataset.wikiAdded || search.wikiVersions[0];
      const verifiedAt = versionOrder.get(verified);
      const changedAt = versionOrder.get(lastChange);
      const stale = !!original && (!isPackage || !!explicit) &&
        verifiedAt !== undefined && changedAt !== undefined &&
        verifiedAt < changedAt;
      targets.set(host, {
        name,
        host,
        body,
        original,
        lastChange,
        stale,
        warning,
      });
    } catch { /* Duplicate wiki headings cannot be edited safely here. */ }
  }
  add(
    declaration,
    null,
    declaration.querySelector<HTMLElement>("[data-wiki-description-content]"),
  );
  for (const member of members) {
    const name = nameOf(member);
    if (counts.get(name) === 1) {
      add(
        member,
        name,
        member.querySelector<HTMLElement>(":scope > [data-wiki-member-body]"),
      );
    }
  }
  const visible = localViews.get(declaration);
  if (visible) {
    const sameBase = visible.base.source === data.source &&
      visible.base.exists === data.exists;
    if (sameBase) {
      // Done kept these exact edits on screen. Resume them, not a stored draft.
      for (const [name, content] of visible.sections) drafts.set(name, content);
      for (const [name, version] of visible.versions) {
        versionDrafts.set(name, version);
      }
    } else if (
      (visible.sections.size || visible.versions.size) &&
      visible.source.trim() !== data.source.trim()
    ) {
      // Never silently reapply edits to a different GitHub revision.
      if (
        !globalThis.confirm(
          "GitHub has newer documentation. Load it and discard the visible local changes?",
        )
      ) {
        throw new Error(
          "The local preview is unchanged. Editing requires the latest GitHub documentation.",
        );
      }
    }
    visible.restore();
    localViews.delete(declaration);
  }

  const previewTable = draftPreviews(main, search);
  let resolveSymbols: ResolveSymbol | undefined;
  const resolve: ResolveSymbol = (symbol) =>
    (resolveSymbols ??= searchSymbolResolver(search, data.package, data.path))(
      symbol,
    );
  function renderProse(source: string) {
    const html = renderDraft(source, {
      resolve,
      previewAttribute: previewTable.attribute,
    });
    previewTable.flush();
    return html;
  }

  // Keep the original cells so Cancel/reopening can restore the published view.
  // Summary tables may have no description column at all in the static page.
  const summaryTables = [
    ...main.querySelectorAll<HTMLTableElement>("table[data-wiki-summaries]"),
  ].map((table) => ({
    compactName: table.dataset.wikiSummaries !== "method",
    rows: [
      ...table.querySelectorAll<HTMLTableRowElement>(
        "tr[data-wiki-summary-member]",
      ),
    ].map((row) => {
      const nameCell = row.cells[1];
      const original = row.querySelector<HTMLTableCellElement>(
        "td[data-doc-summary]",
      );
      const member = main.ownerDocument.getElementById(
        row.dataset.wikiSummaryMember!,
      );
      return {
        nameCell,
        original,
        current: original,
        nameClass: nameCell.className,
        target: member ? targets.get(member) : undefined,
      };
    }),
  }));
  function restoreSummaries() {
    for (const { rows } of summaryTables) {
      for (const row of rows) {
        if (row.current !== row.original) row.current?.remove();
        if (row.original && !row.original.isConnected) {
          row.nameCell.after(row.original);
        }
        row.current = row.original;
        row.nameCell.className = row.nameClass;
      }
    }
  }
  function paintSummaries() {
    for (const { compactName, rows } of summaryTables) {
      const summaries = rows.map(({ target }) => {
        if (!target) return undefined;
        return renderDraftSummary(drafts.get(target.name) ?? target.original, {
          resolve,
          previewAttribute: previewTable.attribute,
        });
      });
      const showDocs = rows.some(({ original }, i) =>
        summaries[i] === undefined
          ? !!original?.firstElementChild
          : !!summaries[i]
      );
      for (const [i, row] of rows.entries()) {
        const summary = summaries[i];
        let cell: HTMLTableCellElement | null = null;
        if (showDocs) {
          if (summary === undefined && row.original) cell = row.original;
          else {
            cell = document.createElement("td");
            cell.dataset.docSummary = "";
            cell.className = "px-2.5 py-1.25 align-top w-full";
            if (summary) {
              const prose = document.createElement("div");
              prose.className = `${DOCS_PROSE} prose-sm leading-5 min-w-64`;
              prose.innerHTML = summary;
              cell.append(prose);
            }
          }
        }
        if (row.current !== cell) {
          row.current?.remove();
          if (cell) row.nameCell.after(cell);
          row.current = cell;
        }
        if (compactName) {
          row.nameCell.classList.toggle("w-px", showDocs);
          row.nameCell.classList.toggle("whitespace-nowrap", showDocs);
        }
      }
    }
    previewTable.flush();
  }

  const bar = document.createElement("div");
  bar.dataset.wikiActions = "";
  bar.className =
    "@container sticky top-0 z-20 mb-4 rounded-lg border border-steel-500 bg-white px-3 py-2.5 text-sm shadow-sm dark:border-ink-500 dark:bg-ink-950";
  bar.innerHTML =
    `<div class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 @min-[44rem]:grid-cols-[auto_minmax(0,1fr)_9rem_auto]">
    <span class="col-start-1 row-start-1 font-semibold">Editing documentation</span>
    <span data-wiki-count class="col-start-1 row-start-2 min-w-0 truncate text-xs/5 tabular-nums ${MUTED} @min-[44rem]:col-start-3 @min-[44rem]:row-start-1 @min-[44rem]:text-right" aria-live="polite">0 sections changed</span>
    <div class="col-start-2 row-span-2 row-start-1 flex items-center gap-2 @min-[44rem]:col-start-4 @min-[44rem]:row-span-1">
      <button type="button" data-wiki-cancel class="${OUTLINE_BUTTON}">Cancel</button>
      <button type="button" data-wiki-save class="${PRIMARY_BUTTON}" disabled>Save</button>
    </div>
    <span class="col-span-2 row-start-3 ${MUTED} @min-[44rem]:col-span-1 @min-[44rem]:col-start-2 @min-[44rem]:row-start-1">Select a description or member to edit.</span>
    </div><p data-wiki-status role="status" class="mt-2 ${STATUS}"></p>`;
  main.prepend(bar);
  const syncBarHeight = () =>
    main.style.setProperty(
      "--wiki-actions-height",
      `${bar.offsetHeight + 8}px`,
    );
  const barResize = new ResizeObserver(syncBarHeight);
  barResize.observe(bar);
  syncBarHeight();
  main.dataset.wikiEditing = "";
  trigger.hidden = true;
  const status = bar.querySelector<HTMLElement>("[data-wiki-status]")!;
  const save = bar.querySelector<HTMLButtonElement>("[data-wiki-save]")!;
  const count = bar.querySelector<HTMLElement>("[data-wiki-count]")!;
  let lookup: ReturnType<typeof symbolAutocomplete> | undefined;
  let disposed = false;
  let dialog: HTMLDialogElement | undefined;
  let dialogController: WikiDialogController | undefined;
  let active: {
    target: Target;
    close: () => void;
    sync: () => boolean;
    ready: () => boolean;
  } | undefined;
  function errorMessage(error: unknown) {
    status.textContent = error instanceof Error ? error.message : String(error);
  }
  const changedCount = () =>
    new Set([...drafts.keys(), ...versionDrafts.keys()]).size;
  function hasUnsavedChanges(): boolean {
    if (disposed) return false;
    // The rich editor's change listener may be debounced. Read the active
    // field before deciding whether navigation would lose any content.
    const valid = active?.sync() ?? true;
    return !valid || changedCount() > 0;
  }
  function beforeUnload(event: BeforeUnloadEvent) {
    if (!hasUnsavedChanges()) return;
    event.preventDefault();
    event.returnValue = true;
  }
  // Text edits always use the latest observed declaration/member transition,
  // never the current server version. An empty string explicitly removes a marker.
  function stagedVersion(target: Target): string | undefined {
    const content = drafts.get(target.name);
    if (content !== undefined) return content.trim() ? target.lastChange : "";
    return versionDrafts.get(target.name);
  }
  function updateConfirmation(target: Target) {
    const edited = drafts.has(target.name);
    const confirmed = versionDrafts.has(target.name);
    target.warning?.classList.toggle(
      "hidden!",
      !target.stale || edited || confirmed,
    );
    const button = target.confirmation;
    if (!button) return;
    button.hidden = edited;
    button.textContent = confirmed
      ? "Undo confirmation"
      : "Confirm still accurate";
    button.title = confirmed
      ? "Undo the pending version change"
      : `Confirm this documentation is still accurate after the change in ${target.lastChange}`;
  }
  function updateActions() {
    const changed = changedCount();
    count.textContent = `${changed} ${
      changed === 1 ? "section" : "sections"
    } changed`;
    save.disabled = !changed || !!active && !active.ready();
  }
  function paint(target: Target) {
    target.preview?.remove();
    target.preview = undefined;
    const draft = drafts.get(target.name);
    target.body?.setAttribute("hidden", "");
    target.host.toggleAttribute(
      "data-wiki-draft",
      draft !== undefined || versionDrafts.has(target.name),
    );
    target.host.toggleAttribute("data-wiki-empty", !(draft ?? target.original));
    updateConfirmation(target);
    const visible = draft ?? target.original;
    if (visible) {
      const preview = document.createElement("div");
      preview.className = target.name === null
        ? "my-4"
        : "px-3 py-3 [&>:first-child]:mt-0";
      renderDetails(preview, target, visible);
      target.host.append(preview);
      target.preview = preview;
    }
  }
  // Render method prose separately from its structural headings and parameter
  // identifiers, just as the build does. A parameter name is not a symbol link.
  function renderDetails(root: HTMLElement, target: Target, source: string) {
    const prose = (value: string, classes = "") => {
      const div = document.createElement("div");
      div.className = `${DOCS_PROSE} ${classes}`;
      div.innerHTML = renderProse(value);
      return div;
    };
    const method = methodPreview(target);
    let fields: MethodField[] | undefined;
    if (method) {
      try {
        fields = methodFields(
          source,
          method.params?.map(({ name }) => name) ?? [],
          !!method.returnType,
        ).fields;
      } catch { /* Leave unsupported existing documentation readable. */ }
    }
    if (!fields) {
      root.append(prose(source));
      return;
    }
    if (fields[0].content) root.append(prose(fields[0].content));
    const params = fields.filter((field) =>
      field.kind === "parameter" && field.content
    );
    const heading = (label: string) => {
      const h = document.createElement("h4");
      h.className = "mt-3 mb-1 text-sm font-bold";
      h.textContent = label;
      root.append(h);
    };
    if (params.length) {
      heading("Params");
      const list = document.createElement("dl");
      list.className = "space-y-2";
      for (const field of params) {
        const item = document.createElement("div");
        const label = document.createElement("dt");
        label.className = "font-mono text-sm wrap-anywhere";
        const param = method?.params?.find(({ name }) => name === field.name);
        if (param) label.append(documentationSignature(param));
        else label.textContent = field.name!;
        const description = document.createElement("dd");
        description.className = `mt-1 ml-4 ${DOCS_PROSE}`;
        description.dataset.wikiParameter = field.name!;
        description.innerHTML = renderProse(field.content);
        item.append(label, description);
        list.append(item);
      }
      root.append(list);
    }
    const returns = fields.find((field) =>
      field.kind === "returns" && field.content
    );
    if (returns) {
      heading("Returns");
      if (method?.returnType) {
        const type = document.createElement("div");
        type.className = "font-mono text-xs wrap-anywhere";
        type.append(documentationSignature(method.returnType));
        root.append(type);
      }
      root.append(prose(returns.content, "ml-4"));
    }
  }
  const addedClasses = new Map<HTMLElement, string[]>();
  for (const target of targets.values()) {
    target.host.dataset.wikiTarget = "";
    const classes =
      (EDIT_TARGET + (target.name === null ? ` ${EMPTY_DESCRIPTION}` : ""))
        .split(" ")
        .filter((name) => name && !target.host.classList.contains(name));
    target.host.classList.add(...classes);
    addedClasses.set(target.host, classes);
    target.host.tabIndex = 0;
    if (target.stale && target.lastChange) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.wikiVerify = "";
      button.className =
        `${OUTLINE_BUTTON} ms-2 px-2! py-1! [&[hidden]]:hidden!`;
      const heading = target.name === null
        ? main.querySelector("h1")
        : target.host.querySelector("h3");
      heading?.append(button);
      target.confirmation = button;
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        if (versionDrafts.has(target.name)) versionDrafts.delete(target.name);
        else versionDrafts.set(target.name, target.lastChange);
        // Do not activate the editor or alter another section's editor state.
        target.host.toggleAttribute(
          "data-wiki-draft",
          drafts.has(target.name) || versionDrafts.has(target.name),
        );
        updateConfirmation(target);
        paintSummaries();
        updateActions();
      });
    }
    paint(target);
  }
  paintSummaries();

  function methodPreview(target: Target) {
    if (target.host.dataset.wikiMember !== "method") return;
    const owner = search.t.indexOf(data.path!);
    const i = search.n.findIndex((value, i) =>
      value === target.name && search.o[i] === owner && search.k[i] === "m"
    );
    if (i < 0) return;
    const preview = searchPreview(search, i, true);
    return preview?.kind === "method" ? preview : undefined;
  }
  function activate(target: Target, focus = true, event?: MouseEvent) {
    if (disposed || active?.target === target) return;
    const initial = drafts.get(target.name) ?? target.original;
    const isMethod = target.host.dataset.wikiMember === "method";
    const method = methodPreview(target);
    if (isMethod && !method) {
      errorMessage("Method signature unavailable. Edit this method on GitHub.");
      return;
    }
    const names = method?.params?.map(({ name }) => name) ?? [];
    let model: ReturnType<typeof methodFields> | undefined;
    try {
      if (method) model = methodFields(initial, names, !!method.returnType);
      else validateProse(initial);
    } catch (error) {
      errorMessage(error);
      return;
    }
    const fields: MethodField[] = model?.fields ??
      [{ kind: "description", content: initial }];
    let initialField = fields[0];
    let caret: ClickCaret | undefined;
    if (event) {
      const prose = (event.target as Element).closest<HTMLElement>(".prose");
      if (
        prose &&
        (target.body?.contains(prose) || target.preview?.contains(prose))
      ) {
        if (model) {
          if (prose.tagName === "DD") {
            const parameter = prose.dataset.wikiParameter ??
              prose.previousElementSibling?.querySelector("b")?.textContent;
            initialField = fields.find((field) =>
              field.kind === "parameter" && field.name === parameter
            ) ?? initialField;
          } else if (prose.classList.contains("ml-4")) {
            initialField = fields.find((field) => field.kind === "returns") ??
              initialField;
          }
        }
        caret = clickCaret(prose, event);
      }
    }
    if (active && !active.sync()) return;
    active?.close();
    status.textContent = "";
    const name = target.name;
    target.preview?.remove();
    target.preview = undefined;
    target.body?.setAttribute("hidden", "");
    target.host.dataset.wikiActive = "";
    const panel = document.createElement("div");
    panel.dataset.wikiInline = "";
    panel.className = "min-w-0 px-3 py-2 [&_[hidden]]:hidden!";
    target.host.append(panel);

    let closed = false;
    let fieldEditor: {
      field: MethodField;
      sync: () => boolean;
      close: () => void;
      ready: () => boolean;
    } | undefined;
    const rows = new Map<
      MethodField,
      { row: HTMLElement; preview: HTMLElement }
    >();
    function labelOf(field: MethodField) {
      if (field.kind === "description") return "Description";
      if (field.kind === "returns") {
        return method?.returnType ? "Returns" : "Previous return value";
      }
      const param = method?.params?.find(({ name }) => name === field.name);
      return param
        ? `${param.type} ${param.name}${
          param.arrayDim ? `[${param.arrayDim}]` : ""
        }`
        : `${field.name} (no longer in signature)`;
    }
    function paintField(field: MethodField) {
      const { preview } = rows.get(field)!;
      preview.className =
        `${DOCS_PROSE} cursor-text rounded-sm px-2 py-1.5 hover:bg-steel-50 dark:hover:bg-ink-900 ${FOCUS}`;
      if (field.content.trim()) preview.innerHTML = renderProse(field.content);
      else {
        preview.textContent = field.kind === "parameter"
          ? `Describe ${field.name}…`
          : field.kind === "returns"
          ? "Describe the return value…"
          : "Write documentation…";
        preview.classList.add(
          "text-sm",
          "text-steel-700",
          "dark:text-steel-600",
        );
      }
    }
    for (const field of fields) {
      if (
        field.kind === "parameter" &&
        fields[fields.indexOf(field) - 1]?.kind !== "parameter"
      ) {
        const label = document.createElement("div");
        label.className = "mt-3 mb-1 text-sm font-semibold";
        label.textContent = "Parameters";
        panel.append(label);
      }
      const row = document.createElement("div");
      row.className = field.kind === "description" ? "min-w-0" : "mt-2 min-w-0";
      if (model) {
        const label = document.createElement("div");
        label.className = field.kind === "parameter"
          ? "font-mono text-xs wrap-anywhere"
          : "text-sm font-semibold";
        const param = field.kind === "parameter"
          ? method?.params?.find(({ name }) => name === field.name)
          : undefined;
        if (param) label.append(documentationSignature(param));
        else label.textContent = labelOf(field);
        row.append(label);
        if (field.kind === "returns" && method?.returnType) {
          const type = document.createElement("div");
          type.className = "mt-1 font-mono text-xs wrap-anywhere";
          type.append(documentationSignature(method.returnType));
          row.append(type);
        }
      }
      const preview = document.createElement("div");
      preview.tabIndex = 0;
      preview.setAttribute("role", "button");
      preview.setAttribute("aria-label", `Edit ${labelOf(field)}`);
      preview.addEventListener("click", (event) => {
        event.preventDefault();
        openField(
          field,
          true,
          field.content.trim() ? clickCaret(preview, event) : undefined,
        );
      });
      preview.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openField(field);
        }
      });
      row.append(preview);
      panel.append(row);
      rows.set(field, { row, preview });
      paintField(field);
    }
    function syncDraft() {
      const next = model ? model.serialise() : fields[0].content;
      if (next.trim() === target.original.trim()) drafts.delete(name);
      else drafts.set(name, next);
      updateConfirmation(target);
      updateActions();
    }
    async function openField(
      field: MethodField,
      shouldFocus = true,
      caret?: ClickCaret,
    ) {
      if (closed || fieldEditor?.field === field) return;
      try {
        validateProse(field.content);
      } catch (error) {
        errorMessage(error);
        return;
      }
      if (fieldEditor && !fieldEditor.sync()) return;
      fieldEditor?.close();
      fieldEditor = undefined;
      status.textContent = "";
      const { row, preview } = rows.get(field)!;
      const rich = document.createElement("div");
      rich.className = RICH_EDITOR + " [&_[hidden]]:hidden!";
      preview.hidden = true;
      row.append(rich);
      let ready = false, fieldClosed = false, valid = true, baseline = "";
      const value = field.content;
      const loader = document.createElement("div");
      loader.className =
        `flex min-h-16 items-center gap-2 px-2 py-1.5 text-sm ${MUTED}`;
      loader.setAttribute("role", "status");
      loader.append(wikiSpinner(), "Loading editor…");
      rich.append(loader);
      const removeField = () => {
        rich.remove();
        preview.hidden = false;
        paintField(field);
      };
      // Register the pending field before importing. Switching fields or leaving
      // the page cancels this mount without creating an orphan editor.
      fieldEditor = {
        field,
        sync: () => true,
        ready: () => false,
        close: () => {
          fieldClosed = true;
          removeField();
        },
      };
      updateActions();
      let cleanupSuggestions: (() => void) | undefined;
      let cleanupCrepe: (() => Promise<unknown>) | undefined;
      try {
        const {
          createCrepe,
          editorViewCtx,
          editorViewOptionsCtx,
          Plugin,
          TextSelection,
          $prose,
        } = await import("./wiki-crepe.ts");
        if (fieldClosed || closed || disposed) return;
        const suggestions = autocomplete(
          rich,
          () =>
            lookup ??= symbolAutocomplete(
              search,
              data.package,
              data.path,
              resolve,
            ),
        );
        cleanupSuggestions = suggestions.destroy;
        const crepe = createCrepe(
          rich,
          value,
          field.kind === "parameter"
            ? `Describe ${field.name}…`
            : field.kind === "returns"
            ? "Describe the return value…"
            : "Write documentation…",
        );
        cleanupCrepe = () => crepe.destroy();
        crepe.editor.config((ctx) => {
          ctx.update(editorViewOptionsCtx, (options) => ({
            ...options,
            handleKeyDown: suggestions.keydown,
            attributes: {
              ...options.attributes,
              "aria-label": `Edit ${labelOf(field)}`,
              "aria-multiline": "true",
              role: "textbox",
            },
          }));
        }).use($prose(() =>
          new Plugin({
            props: {
              handleDOMEvents: {
                focus(view) {
                  suggestions.schedule(view);
                  return false;
                },
              },
            },
            view(view) {
              suggestions.schedule(view);
              return {
                update(next) {
                  suggestions.schedule(next);
                },
              };
            },
            // Block headings through every input path (shortcuts, Markdown rules,
            // paste and toolbar commands), not only the slash menu.
            filterTransaction(tr) {
              if (!tr.docChanged) return true;
              let allowed = true;
              tr.doc.descendants((node) => {
                if (/^(heading|image|html)/i.test(node.type.name)) {
                  allowed = false;
                }
                for (const mark of node.marks) {
                  if (mark.type.name === "link") {
                    try {
                      const url = new URL(mark.attrs.href);
                      if (
                        !/^https?:$/.test(url.protocol) || url.username ||
                        url.password
                      ) allowed = false;
                    } catch {
                      allowed = false;
                    }
                  }
                }
              });
              return allowed;
            },
          })
        ));
        const sync = (): boolean => {
          if (!ready || fieldClosed) return true;
          const previous = field.content;
          try {
            const content = crepe.getMarkdown();
            const next = content === baseline ? value : content;
            validateProse(next);
            field.content = next;
            if (!valid) status.textContent = "";
            valid = true;
            syncDraft();
            return true;
          } catch (error) {
            field.content = previous;
            valid = false;
            errorMessage(error);
            updateActions();
            return false;
          }
        };
        crepe.on((listener) => listener.markdownUpdated(sync));
        const creation = crepe.create();
        const closeField = () => {
          if (fieldClosed) return;
          sync();
          fieldClosed = true;
          suggestions.destroy();
          void creation.then(() => crepe.destroy(), () => crepe.destroy())
            .catch(console.error);
          removeField();
        };
        fieldEditor = {
          field,
          sync,
          close: closeField,
          ready: () => ready && valid,
        };
        updateActions();
        void creation.then(() => {
          if (fieldClosed || closed || disposed) return;
          loader.remove();
          baseline = crepe.getMarkdown();
          ready = true;
          sync();
          if (shouldFocus) {
            crepe.editor.action((ctx) => {
              const view = ctx.get(editorViewCtx);
              const pos = caret && editorCaret(view, caret, resolve);
              if (pos !== undefined) {
                view.dispatch(
                  view.state.tr.setSelection(
                    TextSelection.create(view.state.doc, pos),
                  ).scrollIntoView(),
                );
              }
              view.focus();
              suggestions.schedule(view);
            });
          }
        }).catch((error) => {
          if (fieldClosed || closed || disposed) return;
          closeField();
          fieldEditor = undefined;
          updateActions();
          errorMessage(error);
        });
      } catch (error) {
        if (fieldClosed || closed || disposed) return;
        fieldClosed = true;
        cleanupSuggestions?.();
        void cleanupCrepe?.().catch(console.error);
        removeField();
        fieldEditor = undefined;
        updateActions();
        errorMessage(error);
      }
    }
    function close() {
      if (closed) return;
      fieldEditor?.close();
      fieldEditor = undefined;
      closed = true;
      panel.remove();
      delete target.host.dataset.wikiActive;
      paint(target);
      paintSummaries();
    }
    active = {
      target,
      close,
      sync: () => fieldEditor?.sync() ?? true,
      ready: () => fieldEditor?.ready() ?? true,
    };
    openField(initialField, focus, caret);
    updateActions();
  }
  function targetOf(event: Event) {
    const element = event.target instanceof Element ? event.target : null;
    if (
      !element ||
      element.closest(
        "[data-wiki-inline], [data-wiki-verify], [data-stale-trigger], [data-wiki-member-edit]",
      )
    ) return;
    const host = element.closest<HTMLElement>("[data-wiki-target]");
    return host ? targets.get(host) : undefined;
  }
  function click(event: MouseEvent) {
    if (
      event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey ||
      event.altKey
    ) return;
    const target = targetOf(event);
    if (!target || target === active?.target) return;
    const selection = globalThis.getSelection();
    if (
      selection && !selection.isCollapsed && selection.anchorNode &&
      target.host.contains(selection.anchorNode)
    ) return;
    // Existing type/history links remain usable; the signature's own anchor
    // and documentation body activate the editor in page editing mode.
    const link = (event.target as Element).closest<HTMLAnchorElement>(
      "a[href]",
    );
    if (
      link && !target.body?.contains(link) && !target.preview?.contains(link) &&
      !link.closest("h3")
    ) return;
    if (link && link.closest("h3")) {
      // Do not turn links to other reflected types into edit controls.
      if (link.hash !== `#${encodeURIComponent(target.host.id)}`) return;
    }
    event.preventDefault();
    activate(target, true, event);
  }
  function keydown(event: KeyboardEvent) {
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = targetOf(event);
    if (!target || event.target !== target.host) return;
    event.preventDefault();
    activate(target);
  }
  main.addEventListener("click", click);
  main.addEventListener("keydown", keydown);
  function restoreView(target: Target) {
    target.preview?.remove();
    target.warning?.classList.remove("hidden!");
    target.body?.removeAttribute("hidden");
  }
  function destroy(discard = false, completedSource?: string) {
    if (disposed) return;
    active?.close();
    active = undefined;
    if (discard) {
      drafts.clear();
      versionDrafts.clear();
    }
    const keepPreview = completedSource !== undefined;
    updateActions();
    disposed = true;
    dialogController?.destroy();
    dialog?.remove();
    dialogController = undefined;
    dialog = undefined;
    barResize.disconnect();
    main.style.removeProperty("--wiki-actions-height");
    bar.remove();
    for (const target of targets.values()) {
      if (!keepPreview) restoreView(target);
      target.confirmation?.remove();
      target.host.removeAttribute("tabindex");
      target.host.classList.remove(...(addedClasses.get(target.host) ?? []));
      delete target.host.dataset.wikiTarget;
      delete target.host.dataset.wikiActive;
      delete target.host.dataset.wikiDraft;
      delete target.host.dataset.wikiEmpty;
    }
    if (keepPreview) {
      const rendered = [...targets.values()].filter((target) =>
        target.preview || target.body?.hidden ||
        target.warning?.classList.contains("hidden!")
      );
      localViews.set(declaration, {
        base: data,
        source: completedSource ?? data.source,
        sections: new Map(drafts),
        versions: new Map(versionDrafts),
        restore() {
          rendered.forEach(restoreView);
          restoreSummaries();
          previewTable.restore();
        },
      });
    } else {
      restoreSummaries();
      previewTable.restore();
    }
    main.removeEventListener("click", click);
    main.removeEventListener("keydown", keydown);
    globalThis.removeEventListener("beforeunload", beforeUnload);
    delete main.dataset.wikiEditing;
    trigger.disabled = false;
    trigger.hidden = false;
  }
  bar.querySelector("[data-wiki-cancel]")!.addEventListener("click", () => {
    const valid = active?.sync() ?? true;
    if (
      (changedCount() || !valid) &&
      !globalThis.confirm("Discard your changes to this page?")
    ) return;
    destroy(true);
    (initialHost?.querySelector<HTMLButtonElement>("[data-wiki-member-edit]") ??
      trigger).focus({ preventScroll: true });
  });
  save.addEventListener("click", () => {
    try {
      if (active && !active.sync()) return;
      if (!changedCount() || dialog) return;
      let source = data.source;
      // Preserve source order and all sections that have not been edited.
      for (const target of targets.values()) {
        const markdown = drafts.get(target.name);
        const version = stagedVersion(target);
        if (markdown === undefined && version === undefined) continue;
        try {
          if (markdown !== undefined) {
            if (target.host.dataset.wikiMember === "method") {
              const method = methodPreview(target);
              if (!method) throw new Error("Method signature unavailable.");
              const model = methodFields(
                markdown,
                method.params?.map(({ name }) => name) ?? [],
                !!method.returnType,
              );
              for (const field of model.fields) validateProse(field.content);
            } else validateProse(markdown);
            source = replaceFragment(source, target.name, isPackage, markdown);
          }
          if (version !== undefined) {
            source = replaceVersion(source, target.name, version);
          }
        } catch (error) {
          activate(target);
          target.host.scrollIntoView({ block: "nearest" });
          throw new Error(
            `${target.name ?? "Description"}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
      if (new TextEncoder().encode(source).length > 64 * 1024) {
        throw new Error("The wiki page exceeds 64 KiB.");
      }
      updateActions();
      dialog = document.createElement("dialog");
      dialog.className = WIKI_DIALOG;
      dialog.setAttribute("aria-labelledby", "wiki-finish-title");
      dialog.innerHTML =
        `<header class="shrink-0 px-5 pt-5 max-md:pt-0 max-md:touch-pan-x max-md:select-none">
        <div class="flex justify-center py-3 md:hidden" aria-hidden="true"><span class="h-1.5 w-12 rounded-full bg-steel-500 dark:bg-ink-500"></span></div>
        <div class="flex items-center justify-between gap-2">
          <h2 id="wiki-finish-title" tabindex="-1" autofocus class="text-xl font-semibold focus:outline-none">Finish on GitHub</h2>
          <button type="button" class="${GHOST_ICON_BUTTON} -m-2.25 max-md:hidden" data-close aria-label="Continue editing"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 6-12 12"/><path d="m6 6 12 12"/></svg></button>
        </div></header>
        <div data-dialog-scroll class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5"><p class="my-3 text-sm">Paste your changes into the GitHub wiki editor and save the page.</p>
        <div data-new-title hidden class="my-3">
          <div class="mb-1.5 flex flex-wrap items-baseline gap-x-2 text-sm"><span class="font-medium">New page title</span><span role="status" data-title-status class="${STATUS}"></span></div>
          <button type="button" data-copy-title aria-label="Copy new page title" class="${OUTLINE_BUTTON} w-full justify-between text-left"><code class="min-w-0 font-mono text-xs/5 whitespace-normal wrap-anywhere select-text"></code><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg></button>
        </div>
        <details class="my-3 text-sm"><summary class="cursor-pointer rounded-sm ${FOCUS}">View generated Markdown</summary><textarea class="mt-2 block w-full resize-y rounded-md border border-steel-500 p-2 font-mono text-xs dark:border-ink-500 ${FOCUS} max-md:max-h-[32dvh]" readonly aria-label="Generated wiki Markdown" rows="9"></textarea></details>
        <p role="status" data-copy-status class="my-3 ${STATUS}"></p><a data-open-fallback hidden class="my-3 text-sm underline ${FOCUS}" target="_blank" rel="noopener noreferrer">Open GitHub</a>
        </div><footer class="flex shrink-0 flex-wrap items-center justify-end gap-2 px-5 pb-5 max-md:flex-col max-md:flex-nowrap max-md:items-stretch max-md:border-t max-md:border-steel-500 max-md:pt-5 max-md:pb-[max(1.25rem,env(safe-area-inset-bottom))] dark:max-md:border-ink-500">
          <button type="button" class="${OUTLINE_BUTTON} max-md:justify-center" data-done>Done</button>
          <button type="button" class="${PRIMARY_BUTTON} max-md:justify-center" data-copy-open>Copy and open GitHub <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h6"/><path d="m21 3-9 9"/><path d="M15 3h6v6"/></svg></button>
        </footer>`;
      const output = dialog.querySelector("textarea")!;
      output.value = source;
      const editUrl = data.exists
        ? `${WIKI}/${encodeURIComponent(data.title)}/_edit`
        : `${WIKI}/_new`;
      const fallback = dialog.querySelector<HTMLAnchorElement>(
        "[data-open-fallback]",
      )!;
      fallback.href = editUrl;
      if (!data.exists) {
        const title = dialog.querySelector<HTMLElement>("[data-new-title]")!;
        title.hidden = false;
        // GitHub accepts a page title, not the hyphenated wiki filename.
        const text = data.title.replace(/^(Package|Class|Struct|Enum)-/, "$1 ");
        const code = title.querySelector("code")!;
        code.textContent = text;
        const status = title.querySelector<HTMLElement>("[data-title-status]")!;
        title.querySelector("[data-copy-title]")!.addEventListener(
          "click",
          async () => {
            try {
              await navigator.clipboard.writeText(text);
              status.textContent = "Title copied.";
            } catch {
              const selection = globalThis.getSelection();
              if (selection) {
                const range = document.createRange();
                range.selectNodeContents(code);
                selection.removeAllRanges();
                selection.addRange(range);
              }
              status.textContent =
                "Could not copy automatically. Copy the title manually.";
            }
          },
        );
      }
      const copyStatus = dialog.querySelector<HTMLElement>(
        "[data-copy-status]",
      )!;
      const copyOpen = dialog.querySelector<HTMLButtonElement>(
        "[data-copy-open]",
      )!;
      copyOpen.addEventListener("click", async () => {
        copyOpen.disabled = true;
        fallback.hidden = true;
        copyStatus.textContent = "";
        let tab: Window | null = null;
        try {
          // Start copying and reserve the tab during the click's user activation.
          const copying = navigator.clipboard.writeText(source);
          tab = globalThis.open("about:blank", "_blank");
          if (tab) tab.opener = null;
          await copying;
        } catch {
          tab?.close();
          output.closest("details")!.open = true;
          output.focus();
          output.select();
          copyStatus.textContent =
            "Could not copy automatically. Copy the selected Markdown manually, then open GitHub.";
          fallback.hidden = false;
          copyOpen.disabled = false;
          return;
        }
        if (tab && !tab.closed) {
          tab.location.replace(editUrl);
          copyStatus.textContent = "Markdown copied.";
        } else {
          copyStatus.textContent =
            "Markdown copied. Open GitHub using the link below.";
          fallback.hidden = false;
        }
        copyOpen.disabled = false;
      });
      const modal = dialog;
      let done = false;
      modal.querySelector("[data-close]")!.addEventListener(
        "click",
        () => dialogController?.close(),
      );
      modal.querySelector("[data-done]")!.addEventListener("click", () => {
        done = true;
        dialogController?.close();
      });
      dialogController = openWikiDialog(modal, () => {
        if (dialog !== modal) return;
        modal.remove();
        dialog = undefined;
        dialogController = undefined;
        if (done) {
          destroy(false, source);
          (initialHost?.querySelector<HTMLButtonElement>(
            "[data-wiki-member-edit]",
          ) ?? trigger).focus({ preventScroll: true });
        } else if (!disposed) save.focus({ preventScroll: true });
      });
    } catch (error) {
      dialogController?.destroy();
      dialog?.remove();
      dialogController = undefined;
      dialog = undefined;
      errorMessage(error);
    }
  });
  updateActions();
  // Entering page mode from the page action does not mount a Markdown editor.
  // A member's contextual pencil opens that member immediately, in place.
  if (initialHost && initialTop !== undefined) {
    main.scrollTop += initialHost.getBoundingClientRect().top - initialTop;
    const target = targets.get(initialHost);
    if (target) activate(target);
    else {errorMessage(
        "This member cannot be edited safely here. Edit it on GitHub.",
      );}
  }
  globalThis.addEventListener("beforeunload", beforeUnload);
  return { hasUnsavedChanges, destroy: () => destroy() };
}
