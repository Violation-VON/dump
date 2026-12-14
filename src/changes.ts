import { sameMember } from "./declaration-equality.ts";
import type { SymbolPreviews } from "./symbol-previews.ts";

export type TypeKind = "class" | "struct" | "enum";

export interface MemberChange {
  category: "parent" | "field" | "method" | "value";
  name: string;
  before: string | null;
  after: string | null;
}

export interface TypeChange {
  path: string;
  before: TypeKind | null;
  after: TypeKind | null;
  members: MemberChange[];
}

export interface ChangeSet {
  from: string;
  to: string;
  types: TypeChange[];
}

export interface History {
  schema: 1;
  changes: ChangeSet[];
}

export interface ChangelogData {
  history: History;
  currentVersion: string;
  currentPaths: string[];
  currentParents: Record<string, string>;
  currentKinds: Record<string, TypeKind>;
  typePreviews: SymbolPreviews;
}

export function validVersion(version: string): boolean {
  return /^\d+(?:\.\d+)+$/.test(version);
}

export function validatePair(from: string, to: string) {
  if (!validVersion(from) || !validVersion(to) || from === to) {
    throw new Error("Expected two distinct dotted numeric server versions.");
  }
}

export function memberKey(
  member: Pick<MemberChange, "category" | "name">,
): string {
  return JSON.stringify([member.category, member.name]);
}

// Code-unit order, independent of OS locale and parser type indices.
export function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// History is a single chronological chain, not a numerically sorted set of
// versions. A missing transition or a repeated version cannot be inferred.
export function versionsOf(history: History): string[] {
  if (history.schema !== 1 || !Array.isArray(history.changes)) {
    throw new Error("Unsupported changelog schema.");
  }
  const versions: string[] = [];
  const seen = new Set<string>();
  for (const change of history.changes) {
    validatePair(change.from, change.to);
    if (!versions.length) {
      versions.push(change.from);
      seen.add(change.from);
    }
    if (versions.at(-1) !== change.from || seen.has(change.to)) {
      throw new Error(
        `Disconnected or repeated transition: ${change.from} → ${change.to}`,
      );
    }
    if (!Array.isArray(change.types)) throw new Error("Invalid type changes.");
    versions.push(change.to);
    seen.add(change.to);
  }
  return versions;
}

export function insertChange(history: History, change: ChangeSet): History {
  const versions = versionsOf(history);
  validatePair(change.from, change.to);
  let changes: ChangeSet[];
  if (!versions.length || versions.at(-1) === change.from) {
    changes = [...history.changes, change];
  } else if (versions[0] === change.to) {
    changes = [change, ...history.changes];
  } else {
    throw new Error(
      "Comparison must extend the existing history at either end.",
    );
  }
  const next: History = { schema: 1, changes };
  versionsOf(next);
  // Check that all known before/after declarations agree across the chain.
  const all = versionsOf(next);
  composeChanges(next, all[0], all.at(-1)!);
  return next;
}

export function requireCurrent(history: History, current: string) {
  const versions = versionsOf(history);
  if (!validVersion(current)) {
    throw new Error(`Invalid current version: ${current}`);
  }
  if (versions.length && versions.at(-1) !== current) {
    throw new Error(
      `History ends at ${
        versions.at(-1)
      }, but VERSION is ${current}. Backfill missing transitions first.`,
    );
  }
  return versions.length ? versions : [current];
}

export function defaultComparison(
  history: History,
  current: string,
): [string, string] {
  const versions = requireCurrent(history, current);
  return [versions.at(-2) ?? current, current];
}

interface AccumulatedType {
  before: TypeKind | null;
  after: TypeKind | null;
  members: Map<string, MemberChange>;
}

export function composeChanges(
  history: History,
  from: string,
  to: string,
): ChangeSet {
  const versions = versionsOf(history);
  const start = versions.indexOf(from);
  const end = versions.indexOf(to);
  if (start < 0 || end < 0) throw new Error("Unknown comparison version.");
  const reverse = start > end;
  const accumulated = new Map<string, AccumulatedType>();
  for (
    const change of history.changes.slice(
      Math.min(start, end),
      Math.max(start, end),
    )
  ) {
    for (const type of change.types) {
      let record = accumulated.get(type.path);
      if (!record) {
        record = {
          before: type.before,
          after: type.before,
          members: new Map(),
        };
        accumulated.set(type.path, record);
      }
      if (record.after !== type.before) {
        throw new Error(
          `Inconsistent type history: ${type.path} in ${change.from}`,
        );
      }
      record.after = type.after;
      for (const member of type.members) {
        const key = memberKey(member);
        const previous = record.members.get(key);
        if (
          previous &&
          !sameMember({
            ...member,
            before: previous.after,
            after: member.before,
          })
        ) {
          throw new Error(
            `Inconsistent member history: ${type.path}:${member.name} in ${change.from}`,
          );
        }
        if (previous) previous.after = member.after;
        else record.members.set(key, { ...member });
      }
    }
  }
  const types: TypeChange[] = [];
  for (
    const [path, record] of [...accumulated].sort(([a], [b]) =>
      compareKeys(a, b)
    )
  ) {
    const before = reverse ? record.after : record.before;
    const after = reverse ? record.before : record.after;
    if (before === null && after === null) continue;
    const members = [...record.members.entries()]
      .sort(([a], [b]) => compareKeys(a, b))
      .map(([, member]) =>
        reverse
          ? { ...member, before: member.after, after: member.before }
          : member
      )
      .filter((member) => !sameMember(member));
    if (before !== after || members.length) {
      types.push({ path, before, after, members });
    }
  }
  return { from, to, types };
}

export function status(change: { before: unknown; after: unknown }) {
  return change.before === null
    ? "Added"
    : change.after === null
    ? "Removed"
    : "Modified";
}

export function totals(change: ChangeSet) {
  const counts = { Added: 0, Removed: 0, Modified: 0 };
  for (const type of change.types) {
    if (
      type.before !== type.after || type.members.some((m) => !sameMember(m))
    ) counts[status(type)]++;
  }
  return counts;
}

export function withoutOffsets(value: string | null): string | null {
  return value === null ? null : value.split("\n")
    .map((line) => line.replace(/ @ 0x[0-9A-Fa-f]+$/, ""))
    .sort(compareKeys).join("\n");
}
