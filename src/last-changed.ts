import { sameMember } from "./declaration-equality.ts";
import {
  type ChangeSet,
  type History,
  type MemberChange,
  memberKey,
  withoutOffsets,
} from "./changes.ts";
import { isNative } from "./shared.ts";

export type Transition = Pick<ChangeSet, "from" | "to">;
type Member = Pick<MemberChange, "category" | "name">;

// Only observed transitions are evidence of a change. The first recorded
// dump is a baseline, not a set of additions. Do not mark untouched entries.
// As in the default changelog view, offset-only changes are ignored.
export class LastChanges {
  public readonly packages = new Map<string, Transition>();
  public readonly types = new Map<string, Transition>();
  public readonly declarations = new Map<string, Transition>();
  public readonly added = new Map<string, Transition>();
  private readonly members = new Map<string, Map<string, Transition>>();
  private readonly addedMembers = new Map<string, Map<string, Transition>>();

  public constructor(history: History) {
    for (const change of history.changes) {
      const transition = { from: change.from, to: change.to };
      for (const type of change.types) {
        // Record the addition of the current incarnation, not the baseline.
        if (type.before === null && type.after !== null) {
          this.added.set(type.path, transition);
          this.addedMembers.delete(type.path);
        } else if (type.after === null) {
          this.added.delete(type.path);
          this.addedMembers.delete(type.path);
        }
        let declarationChanged = type.before !== type.after;
        let changed = declarationChanged;
        for (const member of type.members) {
          const { before, after, category } = member;
          if (
            sameMember(member) || (category === "field" &&
              sameMember({
                ...member,
                before: withoutOffsets(before),
                after: withoutOffsets(after),
              }))
          ) continue;
          changed = true;
          if (category === "parent") declarationChanged = true;
          let map = this.members.get(type.path);
          if (!map) this.members.set(type.path, map = new Map());
          const key = memberKey(member);
          map.set(key, transition);
          if (before === null && after !== null && type.after !== null) {
            let added = this.addedMembers.get(type.path);
            if (!added) this.addedMembers.set(type.path, added = new Map());
            added.set(key, transition);
          } else if (after === null) {
            this.addedMembers.get(type.path)?.delete(key);
          }
        }
        if (declarationChanged) this.declarations.set(type.path, transition);
        if (!changed) continue;
        const dot = type.path.lastIndexOf(".");
        this.packages.set(dot < 0 ? "" : type.path.slice(0, dot), transition);
        this.types.set(type.path, transition);
      }
    }
  }

  public memberAdded(path: string, member: Member): Transition | undefined {
    return this.addedMembers.get(path)?.get(memberKey(member));
  }

  public member(path: string, member: Member): Transition | undefined {
    return this.members.get(path)?.get(memberKey(member));
  }
}

export function lastChangeUrl(
  transition: Transition,
  path: string | null,
  member?: Member,
): string {
  const params = new URLSearchParams({
    from: transition.from,
    to: transition.to,
  });
  if (path !== null) params.set("path", path);
  if (path === null || !isNative(path)) params.set("change-native", "0");
  const anchor = member
    ? member.category === "parent"
      ? "change-inheritance"
      : `${member.category}-${member.name}`
    : "";
  return `changes?${params}${anchor ? `#${encodeURIComponent(anchor)}` : ""}`;
}
