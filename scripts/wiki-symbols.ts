import { KINDS, type JMapFunction, type JMapProperty, type Members, type Meta } from "../src/types.ts";
import { parameters, propertyType, returnProperty } from "../src/jmap.ts";
import { typeUrl } from "../src/shared.ts";
import type { DeclarationDocumentation, MemberDocumentation } from "../src/documentation.ts";
import type { SymbolPreview, SymbolPreviews } from "../src/symbol-previews.ts";

export interface SymbolLink {
  href: string;
  label: string;
}

export type ResolveSymbol = (symbol: string) => SymbolLink | undefined;

type SymbolTarget = { index: number } & (
  | { kind: "type" }
  | { kind: "field"; property: JMapProperty }
  | { kind: "method"; method: JMapFunction }
  | { kind: "value"; name: string; value: string }
);

function memberName(target: SymbolTarget): string | undefined {
  switch (target.kind) {
    case "type": return undefined;
    case "field": return target.property.name;
    case "method": return target.method.name;
    case "value": return target.name;
  }
}

// The href is site-relative (the site supplies <base>). Never allow a reflected
// name to turn a generated link into an external URL or escape that base path.
function safeHref(href: string): boolean {
  if (!href || href.startsWith("/") || href.includes("\\") || /^[a-z][a-z0-9+.-]*:/i.test(href)) return false;
  const base = new URL("https://example.invalid/reference/");
  try {
    const url = new URL(href, base);
    return url.origin === base.origin && url.pathname.startsWith(base.pathname);
  } catch {
    return false;
  }
}

const short = (path: string) => path.slice(path.lastIndexOf(".") + 1);
const typeText = (property: JMapProperty) => propertyType(property, short);

function propertySignature(property: JMapProperty): SymbolPreview["signature"] {
  return [[typeText(property), "type"], [" "], [property.name, "name"],
    ...(property.array_dim && property.array_dim > 1
      ? [[`[${property.array_dim}]`, "value"] as [string, "value"]]
      : [])];
}

export function createWikiSymbols(meta: Meta, members: Record<number, Members>) {
  const path = (pkg: string, name: string) => pkg ? `${pkg}.${name}` : name;
  const paths = meta.t.map(([name, pkg]) => path(meta.pk[pkg], name));
  const byPath = new Map<string, number[]>();
  for (const [index, name] of paths.entries()) {
    const matches = byPath.get(name);
    if (matches) matches.push(index);
    else byPath.set(name, [index]);
  }
  const used = new Map<string, SymbolTarget>();

  function signature(target: SymbolTarget): SymbolPreview["signature"] {
    switch (target.kind) {
      case "type": {
        const [name, , parent, kind] = meta.t[target.index];
        const result: SymbolPreview["signature"] = [[KINDS[kind].name, "type"], [" "], [name, "name"]];
        if (meta.t[parent]) result.push([" : "], [meta.t[parent][0], "type"]);
        return result;
      }
      case "field": return [...propertySignature(target.property), [";"]];
      case "method": {
        const fn = target.method;
        const ret = returnProperty(fn);
        const result: SymbolPreview["signature"] = [
          [ret ? typeText(ret) : "void", "type"], [" "], [fn.name, "name"], ["("],
        ];
        for (const [i, param] of parameters(fn).entries()) {
          if (i) result.push([", "]);
          result.push(...propertySignature(param));
        }
        result.push([");"]);
        return result;
      }
      case "value": return [[target.name, "name"], [" = "], [target.value, "value"]];
    }
  }

  // Display is derived solely from the resolved target and documentation context.
  function displayName(target: SymbolTarget, pkg: string, local?: number): string {
    const [name, typePkg] = meta.t[target.index];
    const typeName = meta.pk[typePkg] === pkg ? name : paths[target.index];
    const member = memberName(target);
    if (member === undefined) return typeName;
    const id = member + (target.kind === "method" ? "()" : "");
    return target.index === local ? id : `${typeName}.${id}`;
  }

  function resolver(pkg: string, local?: number): ResolveSymbol {
    const types = (name: string) => byPath.get(name.startsWith("/") ? name : path(pkg, name)) ?? [];
    return (symbol) => {
      const methodOnly = symbol.endsWith("()");
      const name = methodOnly ? symbol.slice(0, -2) : symbol;
      const candidates: SymbolTarget[] = [];
      if (!methodOnly) {
        for (const index of types(name)) candidates.push({ index, kind: "type" });
      }
      function findMembers(index: number, name: string) {
        const entry = members[index];
        if (!entry) return;
        if (!methodOnly) {
          for (const property of entry.properties) {
            if (property.name === name) candidates.push({ index, kind: "field", property });
          }
          for (const [valueName, value] of entry.names ?? []) {
            if (valueName === name) candidates.push({ index, kind: "value", name: valueName, value });
          }
        }
        for (const method of entry.functions) {
          if (method.name === name) candidates.push({ index, kind: "method", method });
        }
      }
      const dot = name.lastIndexOf(".");
      if (dot === -1) {
        if (local !== undefined) findMembers(local, name);
      } else {
        for (const index of types(name.slice(0, dot))) findMembers(index, name.slice(dot + 1));
      }
      if (candidates.length !== 1) return;
      const target = candidates[0];
      const targetPath = paths[target.index];
      const member = memberName(target);
      const id = member === undefined ? undefined : member + (target.kind === "method" ? "()" : "");
      const href = typeUrl(targetPath, id);
      if (!safeHref(href)) return;
      used.set(href, target);
      return { href, label: displayName(target, pkg, local) };
    };
  }

  function previews(
    typeDocs: Map<string, DeclarationDocumentation>,
    memberDocs: Map<string, Map<string, MemberDocumentation>>,
  ): SymbolPreviews {
    return Object.fromEntries([...used].map(([href, target]) => {
      const path = paths[target.index];
      const name = memberName(target);
      const title = name === undefined ? path : `${path}.${name}${target.kind === "method" ? "()" : ""}`;
      const summary = name === undefined ? typeDocs.get(path)?.summaryText
        : memberDocs.get(path)?.get(name)?.summaryText;
      return [href, { title, summary: summary ?? "", signature: signature(target) }];
    }));
  }

  return { resolver, previews };
}
