import {
  type JMapFunction,
  type JMapProperty,
  KINDS,
  type Members,
  type Meta,
} from "../src/types.ts";
import { parameters, propertyType, returnProperty } from "../src/jmap.ts";
import { typeUrl } from "../src/shared.ts";
import type {
  DeclarationDocumentation,
  MemberDocumentation,
} from "../src/documentation.ts";
import type { SymbolPreview } from "../src/symbol-previews.ts";

import {
  createSymbolResolver,
  type LinkMember,
  safeHref,
} from "../src/wiki-symbol-links.ts";
export type { ResolveSymbol, SymbolLink } from "../src/wiki-symbol-links.ts";

type SymbolTarget =
  & { index: number }
  & (
    | { kind: "type" }
    | { kind: "field"; property: JMapProperty }
    | { kind: "method"; method: JMapFunction }
    | { kind: "value"; name: string; value: string }
  );

function memberName(target: SymbolTarget): string | undefined {
  switch (target.kind) {
    case "type":
      return undefined;
    case "field":
      return target.property.name;
    case "method":
      return target.method.name;
    case "value":
      return target.name;
  }
}

const short = (path: string) => path.slice(path.lastIndexOf(".") + 1);
// Retain the semantic type expression, not its presentation tokens.
function propertyPreview(property: JMapProperty) {
  return {
    name: property.name,
    type: propertyType(property, short),
    arrayDim: property.array_dim && property.array_dim > 1
      ? property.array_dim
      : undefined,
  };
}

export function createWikiSymbols(
  meta: Meta,
  members: Record<number, Members>,
) {
  const path = (pkg: string, name: string) => pkg ? `${pkg}.${name}` : name;
  const paths = meta.t.map(([name, pkg]) => path(meta.pk[pkg], name));
  const byPath = new Map<string, number[]>();
  for (const [index, name] of paths.entries()) {
    const matches = byPath.get(name);
    if (matches) matches.push(index);
    else byPath.set(name, [index]);
  }

  function preview(target: SymbolTarget, summary?: string): SymbolPreview {
    const documentation = summary || undefined;
    switch (target.kind) {
      case "type": {
        const [name, , parent, kind] = meta.t[target.index];
        return {
          kind: KINDS[kind].name,
          name,
          parent: meta.t[parent]?.[0],
          summary: documentation,
        };
      }
      case "field":
        return {
          kind: "field",
          ...propertyPreview(target.property),
          summary: documentation,
        };
      case "method": {
        const fn = target.method;
        const ret = returnProperty(fn);
        const params = parameters(fn).map(propertyPreview);
        return {
          kind: "method",
          name: fn.name,
          returnType: ret ? propertyType(ret, short) : undefined,
          params: params.length ? params : undefined,
          summary: documentation,
        };
      }
      case "value":
        return {
          kind: "value",
          name: target.name,
          value: target.value,
          summary: documentation,
        };
    }
  }

  const resolver = createSymbolResolver(
    paths,
    function* (index): Generator<LinkMember> {
      const entry = members[index];
      if (!entry) return;
      for (const property of entry.properties) {
        yield {
          name: property.name,
          method: false,
        };
      }
      for (const method of entry.functions) {
        yield {
          name: method.name,
          method: true,
        };
      }
      for (const [name] of entry.names ?? []) yield { name, method: false };
    },
    (index) => meta.pk[meta.t[index][1]],
    (index) => meta.t[index][0],
  );

  function* previews(
    typeDocs: Map<string, DeclarationDocumentation>,
    memberDocs: Map<string, Map<string, MemberDocumentation>>,
  ): Generator<[string, SymbolPreview]> {
    for (const [index, path] of paths.entries()) {
      if (byPath.get(path)?.length !== 1 || !safeHref(typeUrl(path))) continue;
      yield [
        typeUrl(path),
        preview({ index, kind: "type" }, typeDocs.get(path)?.summaryText),
      ];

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
      for (const property of entry.properties) {
        add({ index, kind: "field", property });
      }
      for (const method of entry.functions) {
        add({ index, kind: "method", method });
      }
      for (const [name, value] of entry.names ?? []) {
        add({ index, kind: "value", name, value });
      }
      for (const [id, target] of targets) {
        if (!target) continue;
        yield [
          typeUrl(path, id),
          preview(
            target,
            memberDocs.get(path)?.get(memberName(target)!)?.summaryText,
          ),
        ];
      }
    }
  }

  return { resolver, previews };
}
