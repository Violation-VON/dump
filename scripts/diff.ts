import {
  type ChangeSet,
  type MemberChange,
  memberKey,
  type TypeChange,
  validatePair,
} from "../src/changes.ts";
import { KINDS } from "../src/types.ts";
import { parameters, propertyType, returnProperty } from "../src/jmap.ts";
import type { Model } from "./parse.ts";

type Category = MemberChange["category"];
export interface Declaration {
  category: Category;
  name: string;
  signature: string;
}
export interface SnapshotType {
  path: string;
  kind: TypeChange["after"];
  members: Declaration[];
}
export function snapshot(model: Model): SnapshotType[] {
  return model.types.map((t, i) => {
    const members: Declaration[] = [];
    const add = (category: Category, name: string, signature: string) =>
      members.push({ category, name, signature });
    const parent = model.types[t.sup];
    if (parent) add("parent", "Parent", parent.path);
    const entry = model.entries.get(i);
    for (const p of entry?.properties ?? []) {
      add(
        "field",
        p.name,
        `${propertyType(p)} ${p.name} @ 0x${
          p.offset.toString(16).toUpperCase()
        }`,
      );
    }
    for (const fn of entry?.functions ?? []) {
      const ret = returnProperty(fn);
      add(
        "method",
        fn.name,
        `${ret ? propertyType(ret) : "void"} ${fn.name}(${
          parameters(fn).map((p) => `${propertyType(p)} ${p.name}`).join(", ")
        })`,
      );
    }
    for (const [name, value] of entry?.names ?? []) add("value", name, value);
    return { path: t.path, kind: KINDS[t.kind].name, members };
  });
}
function byMember(list: Declaration[]) {
  const map = new Map<
    string,
    { category: Category; name: string; values: string[] }
  >();
  for (const { category, name, signature } of list) {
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
export function diffSnapshots(
  old: SnapshotType[],
  next: SnapshotType[],
  from: string,
  to: string,
): ChangeSet {
  validatePair(from, to);
  const a = new Map(old.map((t) => [t.path, t]));
  const b = new Map(next.map((t) => [t.path, t]));
  const types: TypeChange[] = [];
  for (const path of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const x = a.get(path), y = b.get(path);
    const before = x?.kind ?? null, after = y?.kind ?? null;
    const m = byMember(x?.members ?? []), n = byMember(y?.members ?? []);
    const members: MemberChange[] = [];
    for (const key of [...new Set([...m.keys(), ...n.keys()])].sort()) {
      const old = m.get(key), next = n.get(key);
      const before = old ? old.values.sort().join("\n") : null;
      const after = next ? next.values.sort().join("\n") : null;
      // Keep endpoint observations for exact composition; consumers ignore unknown-only differences.
      if (before === after) continue;
      const { category, name } = (old ?? next)!;
      members.push({ category, name, before, after });
    }
    if (before !== after || members.length) {
      types.push({ path, before, after, members });
    }
  }
  return { from, to, types };
}
export function diffModels(
  old: Model,
  next: Model,
  from: string,
  to: string,
): ChangeSet {
  return diffSnapshots(snapshot(old), snapshot(next), from, to);
}
