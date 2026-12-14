import type { MemberChange } from "./changes.ts";

interface TypeNode {
  base: string;
  args?: TypeNode[];
  suffix: string;
}
function splitTopLevel(text: string): string[] | undefined {
  if (!text.trim()) return [];
  let depth = 0, start = 0;
  const result: string[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "<") depth++;
    if (text[i] === ">") depth--;
    if (depth < 0) return undefined;
    if (text[i] === "," && depth === 0) {
      result.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (depth !== 0) return undefined;
  result.push(text.slice(start).trim());
  return result.every(Boolean) ? result : undefined;
}
function parseType(text: string): TypeNode | undefined {
  text = text.trim();
  const i = text.indexOf("<");
  if (i < 0) {
    const m = /^(\S+?)(\**)$/.exec(text);
    return m ? { base: m[1], suffix: m[2] } : undefined;
  }
  const end = text.lastIndexOf(">");
  if (end < i || !/^\**$/.test(text.slice(end + 1))) return undefined;
  const args = splitTopLevel(text.slice(i + 1, end))?.map(parseType);
  return args && args.every((a): a is TypeNode => a !== undefined)
    ? { base: text.slice(0, i), args, suffix: text.slice(end + 1) }
    : undefined;
}
function typesEqual(a: TypeNode, b: TypeNode): boolean {
  if (a.base === "?" || b.base === "?") return true;
  if (a.suffix !== b.suffix) return false;
  // These are legacy fallbacks, not complete type paths. Never wildcard a known full path.
  const ref = (t: TypeNode) => t.base.startsWith("/") && !t.args;
  if ((a.base === "UObject" && ref(b)) || (b.base === "UObject" && ref(a))) {
    return true;
  }
  // Legacy enum/struct fallback has no reliable target kind to check in a string.
  // Only fully qualified references can be an unknown enum/struct's candidate.
  if (
    (["enum", "struct"].includes(a.base) && ref(b)) ||
    (["enum", "struct"].includes(b.base) && ref(a))
  ) return true;
  if (a.base !== b.base) return false;
  if (a.base === "TMap" && (!a.args || !b.args)) return true;
  if (!a.args || !b.args) return !a.args && !b.args;
  return a.args.length === b.args.length &&
    a.args.every((v, i) => typesEqual(v, b.args![i]));
}
export function typeEqual(a: string, b: string): boolean {
  if (a === b) return true;
  const x = parseType(a), y = parseType(b);
  return !!x && !!y && typesEqual(x, y);
}
function field(s: string, name: string) {
  const m = / @ 0x([0-9a-f]+)$/i.exec(s);
  const declaration = m ? s.slice(0, m.index) : s;
  const suffix = ` ${name}`;
  return declaration.endsWith(suffix)
    ? {
      type: declaration.slice(0, -suffix.length),
      offset: m ? BigInt(`0x${m[1]}`) : undefined,
    }
    : undefined;
}
function method(s: string, name: string) {
  const marker = ` ${name}(`, i = s.indexOf(marker);
  if (i < 0 || !s.endsWith(")")) return undefined;
  const args = splitTopLevel(s.slice(i + marker.length, -1))?.map((arg) => {
    const split = arg.lastIndexOf(" ");
    return split > 0
      ? { type: arg.slice(0, split), name: arg.slice(split + 1) }
      : undefined;
  });
  return args &&
      args.every((a): a is { type: string; name: string } => a !== undefined)
    ? { returns: s.slice(0, i), args }
    : undefined;
}
function lineEqual(
  category: MemberChange["category"],
  name: string,
  a: string,
  b: string,
): boolean {
  if (a === b) return true;
  if (category === "field") {
    const x = field(a, name), y = field(b, name);
    return !!x && !!y && typeEqual(x.type, y.type) &&
      (x.offset === undefined || y.offset === undefined ||
        x.offset === y.offset);
  }
  if (category === "method") {
    const x = method(a, name), y = method(b, name);
    return !!x && !!y && typeEqual(x.returns, y.returns) &&
      x.args.length === y.args.length && x.args.every((arg, i) =>
        arg.name === y.args[i].name && typeEqual(arg.type, y.args[i].type)
      );
  }
  if (category === "value") return a === "" || b === "";
  return false;
}
// Compatibility is intentionally not transitive. Never use it to discard
// observed intermediate states or as a map key. Null is declaration absence.
export function sameMember(member: MemberChange): boolean {
  const { category, name, before, after } = member;
  if (before === after) return true;
  if (before === null || after === null) return false;
  const a = before.split("\n"), b = after.split("\n");
  if (a.length !== b.length) return false;
  const match = new Array<number>(b.length).fill(-1);
  // Bipartite matching avoids greedily pairing an unknown duplicate with a known one.
  const visit = (i: number, seen: Set<number>): boolean => {
    for (let j = 0; j < b.length; j++) {
      if (seen.has(j) || !lineEqual(category, name, a[i], b[j])) continue;
      seen.add(j);
      if (match[j] < 0 || visit(match[j], seen)) {
        match[j] = i;
        return true;
      }
    }
    return false;
  };
  return a.every((_, i) => visit(i, new Set()));
}
