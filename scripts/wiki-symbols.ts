import { KINDS, type JMapFunction, type JMapProperty, type Members, type Meta } from "../src/types.ts";
import { parameters, propertyType, returnProperty } from "../src/jmap.ts";
import { typeUrl } from "../src/shared.ts";
import type { DeclarationDocumentation, MemberDocumentation } from "../src/documentation.ts";
import type { SymbolPreview } from "../src/symbol-previews.ts";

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
const primitives = new Set([
  "void", "bool", "float", "double", "int8", "int16", "int32", "int64",
  "uint8", "uint16", "uint32", "uint64", "enum", "struct",
]);

const containers = new Set(["TArray", "TSet", "TMap", "TOptional", "TSubclassOf"]);

// Colour the existing reflected type expression, including nested containers.
// This is not a general C++ lexer: only the formatter's type vocabulary is used.
function typeSignature(property: JMapProperty | undefined): SymbolPreview["signature"] {
  const text = property ? propertyType(property, short) : "void";
  return (text.match(/[^<>,*\s]+|[<>,*]|\s+/g) ?? []).map((part) =>
    /^[<>,*\s]+$/.test(part) ? [part] : [part, primitives.has(part) ? "keyword" : containers.has(part) ? "container" : "type"]
  );
}

function propertySignature(property: JMapProperty, role: "field" | "parameter"): SymbolPreview["signature"] {
  const result: SymbolPreview["signature"] = [...typeSignature(property), [" "], [property.name, role]];
  if (property.array_dim && property.array_dim > 1) {
    result.push(["["], [String(property.array_dim), "value"], ["]"]);
  }
  return result;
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

  function signature(target: SymbolTarget): SymbolPreview["signature"] {
    switch (target.kind) {
      case "type": {
        const [name, , parent, kind] = meta.t[target.index];
        const result: SymbolPreview["signature"] = [[KINDS[kind].name, "keyword"], [" "], [name, "type"]];
        if (meta.t[parent]) result.push([" : "], [meta.t[parent][0], "type"]);
        return result;
      }
      case "field": return [...propertySignature(target.property, "field"), [";"]];
      case "method": {
        const fn = target.method;
        const ret = returnProperty(fn);
        const result: SymbolPreview["signature"] = [
          ...typeSignature(ret), [" "], [fn.name, "method"], ["("],
        ];
        const params = parameters(fn).map((param) => propertySignature(param, "parameter"));
        const length = (tokens: SymbolPreview["signature"]) =>
          tokens.reduce((sum, [text]) => sum + text.length, 0);
        const multiline = params.length > 0 &&
          length(result) + params.reduce((sum, param) => sum + length(param), 0) +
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
      case "value": return [[target.name, "constant"], [" = "], [target.value, "value"]];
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
      return { href, label: displayName(target, pkg, local) };
    };
  }

  function* previews(
    typeDocs: Map<string, DeclarationDocumentation>,
    memberDocs: Map<string, Map<string, MemberDocumentation>>,
  ): Generator<[string, SymbolPreview]> {
    for (const [index, path] of paths.entries()) {
      if (byPath.get(path)?.length !== 1 || !safeHref(typeUrl(path))) continue;
      yield [typeUrl(path), {
        summary: typeDocs.get(path)?.summaryText ?? "",
        signature: signature({ index, kind: "type" }),
      }];

      const entry = members[index];
      if (!entry) continue;
      // Do not generate a preview for an ambiguous member anchor.
      const targets = new Map<string, SymbolTarget | null>();
      const add = (target: SymbolTarget) => {
        const name = memberName(target);
        if (!name) return;
        const id = name + (target.kind === "method" ? "()" : "");
        targets.set(id, targets.has(id) ? null : target);
      };
      for (const property of entry.properties) add({ index, kind: "field", property });
      for (const method of entry.functions) add({ index, kind: "method", method });
      for (const [name, value] of entry.names ?? []) add({ index, kind: "value", name, value });
      for (const [id, target] of targets) {
        if (!target) continue;
        yield [typeUrl(path, id), {
          summary: memberDocs.get(path)?.get(memberName(target)!)?.summaryText ?? "",
          signature: signature(target),
        }];
      }
    }
  }

  return { resolver, previews };
}
