import { validatePair, memberKey, type ChangeSet, type MemberChange, type TypeChange } from "../src/changes.ts";
import { KINDS, type TypeDesc } from "../src/types.ts";
import type { Model } from "./parse.ts";

type Category = MemberChange["category"];
type Member = [category: Category, name: string, signature: string];

function describe(model: Model, desc: TypeDesc | 0): string {
  if (desc === 0) return "void";
  if (typeof desc === "string") return desc;
  switch (desc[0]) {
    case "a":
    case "S": {
      const inner = desc[1] ? describe(model, desc[1]) : "?";
      return `${desc[0] === "a" ? "TArray" : "TSet"}<${inner}>`;
    }
    case "k":
      return `TSubclassOf<${model.types[desc[1]]?.path ?? "UObject"}>`;
    case "o":
      return `${model.types[desc[1]]?.path ?? "UObject"}*`;
    case "e":
      return model.types[desc[1]]?.path ?? "enum";
    case "s":
      return model.types[desc[1]]?.path ?? "struct";
  }
}

function members(model: Model, i: number | undefined): Member[] {
  if (i === undefined) return [];
  const result: Member[] = [];
  const parent = model.types[model.types[i].sup];
  if (parent) result.push(["parent", "Parent", parent.path]);
  const entry = model.entries.get(i);
  if (!entry) return result;
  for (const [name, type, offset] of entry.f) {
    result.push([
      "field",
      name,
      `${describe(model, type)} ${name} @ 0x${offset.toString(16).toUpperCase()}`,
    ]);
  }
  for (const [name, returns, params] of entry.m) {
    const args = params.map(([n, t]) => `${describe(model, t)} ${n}`);
    result.push([
      "method",
      name,
      `${describe(model, returns)} ${name}(${args.join(", ")})`,
    ]);
  }
  for (const [name, value] of entry.v ?? []) {
    result.push(["value", name, value]);
  }
  return result;
}

// Keep duplicate declarations rather than silently discarding them.
function byMember(list: Member[]) {
  const map = new Map<string, { category: Category; name: string; values: string[] }>();
  for (const [category, name, signature] of list) {
    const key = memberKey({ category, name });
    let item = map.get(key);
    if (!item) {
      item = { category, name, values: [] };
      map.set(key, item);
    }
    item.values.push(signature);
  }
  return map;
}

function diffMembers(oldMembers: Member[], newMembers: Member[]): MemberChange[] {
  const a = byMember(oldMembers);
  const b = byMember(newMembers);
  const result: MemberChange[] = [];
  for (const key of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const old = a.get(key);
    const next = b.get(key);
    const before = old ? old.values.sort().join("\n") : null;
    const after = next ? next.values.sort().join("\n") : null;
    if (before === after) continue;
    const { category, name } = (old ?? next)!;
    result.push({ category, name, before, after });
  }
  return result;
}

export function diffModels(
  oldModel: Model,
  newModel: Model,
  from: string,
  to: string,
): ChangeSet {
  validatePair(from, to);
  const a = new Map(oldModel.types.map((t, i) => [t.path, i]));
  const b = new Map(newModel.types.map((t, i) => [t.path, i]));
  const types: TypeChange[] = [];
  for (const path of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const i = a.get(path);
    const j = b.get(path);
    const before = i === undefined ? null : KINDS[oldModel.types[i].kind].name;
    const after = j === undefined ? null : KINDS[newModel.types[j].kind].name;
    const changes = diffMembers(members(oldModel, i), members(newModel, j));
    if (before !== after || changes.length) {
      types.push({ path, before, after, members: changes });
    }
  }
  return { from, to, types };
}
