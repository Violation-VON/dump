import {
  type JMap,
  type JMapObject,
  Kind,
  type Members,
} from "../src/types.ts";
import { collator } from "../src/shared.ts";
export interface ModelType {
  path: string;
  name: string;
  pk: number;
  sup: number;
  kind: Kind;
}
export interface Model {
  packages: string[];
  types: ModelType[];
  entries: Map<number, Members>;
  counts: { fields: number; methods: number; values: number };
}
const kinds = new Map<string, Kind>([["Class", Kind.Class], [
  "ScriptStruct",
  Kind.Struct,
], ["Enum", Kind.Enum]]);
function enumNames(name: string, obj: JMapObject): [string, string][] {
  const values = (obj.names ?? []).map((
    [n, v],
  ): [string, string] => [
    n.startsWith(`${name}::`) ? n.slice(name.length + 2) : n,
    String(v),
  ]);
  const last = values.at(-1);
  if (last && values.length > 1 && last[0].endsWith("_MAX")) {
    const stem = last[0].slice(0, -4);
    if (
      stem === name || values.slice(0, -1).every(([n]) => n.startsWith(stem))
    ) values.pop();
  }
  return values;
}
export function indexJMap(dump: JMap): Model {
  if (
    !dump || !dump.objects || Array.isArray(dump.objects) ||
    typeof dump.objects !== "object"
  ) throw new Error("Invalid JMap objects dictionary");
  const objects = Object.entries(dump.objects);
  const declarations = objects.filter(([, o]) => kinds.has(o.type)).sort((
    [a],
    [b],
  ) => collator.compare(a, b));
  if (!declarations.length) throw new Error("No reflected types in JMap");
  const byPath = new Map(declarations.map(([path], i) => [path, i]));
  const packages: string[] = [];
  const byPackage = new Map<string, number>();
  const entries = new Map<number, Members>();
  const counts = { fields: 0, methods: 0, values: 0 };
  const types = declarations.map(([path, obj], i): ModelType => {
    const dot = path.lastIndexOf(".");
    const pkg = dot > 0 ? path.slice(0, dot) : "";
    const name = dot > 0 ? path.slice(dot + 1) : path;
    if (!byPackage.has(pkg)) {
      byPackage.set(pkg, packages.length);
      packages.push(pkg);
    }
    const properties = (obj.properties ?? []).slice().sort((a, b) =>
      a.offset - b.offset
    );
    const member: Members = { properties, functions: [] };
    if (obj.type === "Enum") member.names = enumNames(name, obj);
    entries.set(i, member);
    counts.fields += properties.length;
    counts.values += member.names?.length ?? 0;
    return {
      path,
      name,
      pk: byPackage.get(pkg)!,
      sup: byPath.get(obj.super_struct ?? "") ?? -1,
      kind: kinds.get(obj.type)!,
    };
  });
  for (const [path, obj] of objects) {
    if (obj.type !== "Function" || !obj.outer) continue;
    const owner = byPath.get(obj.outer);
    if (owner === undefined) continue;
    const prefix = `${obj.outer}:`;
    const name = path.startsWith(prefix)
      ? path.slice(prefix.length)
      : path.slice(path.lastIndexOf(":") + 1);
    entries.get(owner)!.functions.push({
      type: obj.type,
      name,
      properties: obj.properties,
    });
    counts.methods++;
  }
  for (const member of entries.values()) {
    member.functions.sort((a, b) => collator.compare(a.name, b.name));
  }
  return { packages, types, entries, counts };
}
export function parseJMap(text: string): Model {
  // JSON source text preserves enum integers outside JS's safe integer range.
  const parse = JSON.parse as (
    text: string,
    reviver: (
      key: string,
      value: unknown,
      context?: { source?: string },
    ) => unknown,
  ) => JMap;
  return indexJMap(parse(text, (_key, value, context) => {
    if (
      typeof value === "number" && Number.isInteger(value) &&
      !Number.isSafeInteger(value)
    ) {
      if (context?.source && /^-?\d+$/.test(context.source)) {
        return context.source;
      }
    }
    return value;
  }));
}

export async function parseDump(path: string): Promise<Model> {
  return parseJMap(await Deno.readTextFile(path));
}
