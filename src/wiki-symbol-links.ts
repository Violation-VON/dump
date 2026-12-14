import type MarkdownIt from "markdown-it";
import { typeUrl } from "./shared.ts";
import type { SearchIndex } from "./types.ts";

export interface SymbolLink {
  href: string;
  label: string;
}
export type ResolveSymbol = (symbol: string) => SymbolLink | undefined;
export interface LinkMember {
  name: string;
  method: boolean;
}

export function symbolName(path: string): string {
  return path.slice(path.lastIndexOf(".") + 1);
}
export function symbolPackage(path: string): string {
  const dot = path.lastIndexOf(".");
  return dot < 0 ? "" : path.slice(0, dot);
}

// A reflected name must never escape the site's base URL.
export function safeHref(href: string): boolean {
  if (
    !href || href.startsWith("/") || href.includes("\\") ||
    /^[a-z][a-z0-9+.-]*:/i.test(href)
  ) return false;
  const base = new URL("https://example.invalid/reference/");
  try {
    const url = new URL(href, base);
    return url.origin === base.origin && url.pathname.startsWith(base.pathname);
  } catch {
    return false;
  }
}

export function createSymbolResolver(
  paths: readonly string[],
  membersOf: (index: number) => Iterable<LinkMember>,
  packageOf: (index: number) => string = (index) => symbolPackage(paths[index]),
  nameOf: (index: number) => string = (index) => symbolName(paths[index]),
) {
  const byPath = new Map<string, number[]>();
  for (const [i, path] of paths.entries()) {
    const matches = byPath.get(path);
    if (matches) matches.push(i);
    else byPath.set(path, [i]);
  }
  return (pkg: string, local?: number): ResolveSymbol => {
    const types = (name: string) =>
      byPath.get(name.startsWith("/") || !pkg ? name : `${pkg}.${name}`) ?? [];
    return (symbol) => {
      const methodOnly = symbol.endsWith("()");
      const name = methodOnly ? symbol.slice(0, -2) : symbol;
      const candidates: { index: number; member?: LinkMember }[] = [];
      if (!methodOnly) {
        for (const index of types(name)) candidates.push({ index });
      }
      function findMembers(index: number, name: string) {
        for (const member of membersOf(index)) {
          if (member.name === name && (!methodOnly || member.method)) {
            candidates.push({ index, member });
          }
        }
      }
      const dot = name.lastIndexOf(".");
      if (dot === -1) {
        if (local !== undefined) findMembers(local, name);
      } else {
        for (const index of types(name.slice(0, dot))) {
          findMembers(index, name.slice(dot + 1));
        }
      }
      if (candidates.length !== 1) return;
      const { index, member } = candidates[0];
      const id = member ? member.name + (member.method ? "()" : "") : undefined;
      const href = typeUrl(paths[index], id);
      if (!safeHref(href)) return;
      const type = packageOf(index) === pkg ? nameOf(index) : paths[index];
      return {
        href,
        label: id === undefined ? type : index === local ? id : `${type}.${id}`,
      };
    };
  };
}

// Keep original token content intact; headings and explicit links never resolve
// code spans as wiki symbols. Shared by the build and browser renderers.
export function markWikiSymbols(
  tokens: ReturnType<MarkdownIt["parse"]>,
  resolve: ResolveSymbol,
) {
  for (const [i, token] of tokens.entries()) {
    if (token.type !== "inline" || tokens[i - 1]?.type === "heading_open") {
      continue;
    }
    let inLink = false;
    for (const child of token.children ?? []) {
      if (child.type === "link_open") inLink = true;
      else if (child.type === "link_close") inLink = false;
      else if (child.type === "code_inline" && !inLink) {
        const link = resolve(child.content);
        if (link) child.meta = link;
      }
    }
  }
}

export function searchSymbolResolver(
  index: SearchIndex,
  pkg: string,
  localPath?: string,
): ResolveSymbol {
  const local = localPath === undefined ? -1 : index.t.indexOf(localPath);
  const members: LinkMember[][] = [];
  for (let i = 0; i < index.n.length; i++) {
    (members[index.o[i]] ??= []).push({
      name: index.n[i],
      method: index.k[i] === "m",
    });
  }
  return createSymbolResolver(index.t, (i) => members[i] ?? [])(
    pkg,
    local === -1 ? undefined : local,
  );
}

export interface SymbolSuggestion {
  text: string;
  label: string;
  context: string;
}

// Rank each target once. A qualified query may find a short reference, but
// never changes the shortest valid spelling that we insert into Markdown.
export function symbolAutocomplete(
  index: SearchIndex,
  pkg: string,
  localPath?: string,
  resolve = searchSymbolResolver(index, pkg, localPath),
) {
  const local = localPath === undefined ? -1 : index.t.indexOf(localPath);
  interface Entry {
    href: string;
    spellings: string[];
    label: string;
    context: string;
    aliases: string[];
    rank: number;
    text?: string | null;
  }
  const entries = new Map<string, Entry>();
  function add(owner: number, id?: string) {
    const path = index.t[owner],
      name = symbolName(path),
      context = symbolPackage(path);
    const same = context === pkg;
    const localMember = id !== undefined && owner === local;
    const qualified = id === undefined ? name : `${name}.${id}`;
    const full = id === undefined ? path : `${path}.${id}`;
    const href = typeUrl(path, id);
    if (entries.has(href)) return;
    const spellings = [
      ...new Set([
        ...(localMember ? [id] : []),
        ...(same ? [qualified] : []),
        full,
      ]),
    ];
    const label = localMember ? id : qualified;
    entries.set(href, {
      href,
      spellings,
      label,
      context,
      rank: owner === local ? 0 : same ? 1 : 2,
      aliases: [...new Set([label, qualified, full, id ?? name])].map((value) =>
        value.toLowerCase()
      ),
    });
  }
  for (let i = 0; i < index.t.length; i++) add(i);
  for (let i = 0; i < index.n.length; i++) {
    add(index.o[i], index.n[i] + (index.k[i] === "m" ? "()" : ""));
  }
  return (query: string, limit = 10): SymbolSuggestion[] => {
    const q = query.toLowerCase();
    const ranked: { suggestion: SymbolSuggestion; score: number }[] = [];
    for (const entry of entries.values()) {
      if (!q && entry.rank > 1) continue;
      let match = Infinity;
      for (const alias of entry.aliases) {
        const offset = alias.indexOf(q);
        if (offset >= 0) match = Math.min(match, offset === 0 ? 0 : 10);
      }
      if (!Number.isFinite(match)) continue;
      const score = match + entry.rank;
      if (ranked.length === limit && score > ranked.at(-1)!.score) continue;
      if (entry.text === undefined) {
        entry.text = entry.spellings.find((text) =>
          !/[\s`]/.test(text) && resolve(text)?.href === entry.href
        ) ?? null;
      }
      if (!entry.text) continue;
      // For local/package references the displayed text equals the insertion.
      // Cross-package entries show a readable short name with package context.
      const label = entry.rank < 2 && !entry.text.startsWith("/")
        ? entry.text
        : entry.label;
      ranked.push({
        suggestion: {
          text: entry.text,
          label,
          context: entry.text.startsWith("/") ? entry.context : "",
        },
        score,
      });
      ranked.sort((a, b) =>
        a.score - b.score ||
        a.suggestion.label.localeCompare(b.suggestion.label)
      );
      if (ranked.length > limit) ranked.pop();
    }
    return ranked.map(({ suggestion }) => suggestion);
  };
}
