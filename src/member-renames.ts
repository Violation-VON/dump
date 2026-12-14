import { type MemberChange, withoutOffsets } from "./changes.ts";

// Display-only: raw additions and removals are needed for composing history.
export interface DisplayMember extends MemberChange {
  oldName?: string;
}

// Require the same declaration apart from its name. Ignore offsets because
// a layout change should not prevent a name-only rename from being detected.
function shape(member: MemberChange): string | null {
  const value = member.before ?? member.after;
  if (value === null || value.includes("\n")) return null;
  switch (member.category) {
    case "field": {
      const field = withoutOffsets(value)!;
      if (!field.endsWith(` ${member.name}`)) return null;
      return field.slice(0, -member.name.length - 1);
    }
    case "method": {
      const i = value.indexOf(` ${member.name}(`);
      if (i < 0) return null;
      return value.slice(0, i) + value.slice(i + member.name.length + 1);
    }
    case "value":
      return value;
    default:
      return null;
  }
}

function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++) {
      next.push(
        Math.min(
          next[j] + 1,
          previous[j + 1] + 1,
          previous[j] + Number(a[i] !== b[j]),
        ),
      );
    }
    previous = next;
  }
  return previous[b.length];
}

function similarity(a: string, b: string): number | null {
  a = a.toLowerCase();
  b = b.toLowerCase();
  if (a === b) return 0;
  const length = Math.min(a.length, b.length);
  const limit = length >= 8 ? 2 : length >= 4 ? 1 : 0;
  if (!limit || Math.abs(a.length - b.length) > limit) return null;
  const score = distance(a, b);
  return score <= limit ? score : null;
}

interface Match {
  member: MemberChange;
  score: number;
  ambiguous: boolean;
}

// Match only reciprocal, unique best candidates in the same declaration
// category and owner. Ambiguous pairs remain independent additions/removals.
export function detectRenames(members: MemberChange[]): DisplayMember[] {
  const groups = new Map<
    string,
    { removed: MemberChange[]; added: MemberChange[] }
  >();
  for (const member of members) {
    if ((member.before === null) === (member.after === null)) continue;
    const signature = shape(member);
    if (signature === null) continue;
    const key = JSON.stringify([member.category, signature]);
    let group = groups.get(key);
    if (!group) groups.set(key, group = { removed: [], added: [] });
    (member.after === null ? group.removed : group.added).push(member);
  }
  const matches = new Map<MemberChange, Match>();
  function offer(a: MemberChange, b: MemberChange, score: number) {
    const best = matches.get(a);
    if (!best || score < best.score) {
      matches.set(a, { member: b, score, ambiguous: false });
    } else if (score === best.score) best.ambiguous = true;
  }
  for (const { removed, added } of groups.values()) {
    for (const a of removed) {
      for (const b of added) {
        const score = similarity(a.name, b.name);
        if (score === null) continue;
        offer(a, b, score);
        offer(b, a, score);
      }
    }
  }
  const replacements = new Map<MemberChange, DisplayMember>();
  const paired = new Set<MemberChange>();
  for (const member of members) {
    if (member.after !== null) continue;
    const match = matches.get(member);
    if (!match || match.ambiguous) continue;
    const reverse = matches.get(match.member);
    if (!reverse || reverse.ambiguous || reverse.member !== member) continue;
    paired.add(member);
    replacements.set(match.member, {
      ...match.member,
      before: member.before,
      oldName: member.name,
    });
  }
  return members.filter((member) => !paired.has(member))
    .map((member) => replacements.get(member) ?? member);
}
