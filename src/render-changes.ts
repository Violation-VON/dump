import { sameMember, typeEqual } from "./declaration-equality.ts";
import {
  type ChangeSet,
  compareKeys,
  composeChanges,
  defaultComparison,
  type History,
  type MemberChange,
  requireCurrent,
  status,
  type TypeChange,
  type TypeKind,
  withoutOffsets,
} from "./changes.ts";
import type { Page } from "./render.ts";
import { detectRenames, type DisplayMember } from "./member-renames.ts";
import { cardFrame } from "./social-card.ts";
import {
  FOCUS,
  LINK_DECORATION,
  MEMBER,
  MEMBER_ROW,
  ROW,
} from "./reference-style.ts";
import { collator, esc, isNative, pkgUrl, typeUrl } from "./shared.ts";

// Match the reference renderer's typography, tables, and focus states.
const LINK = `text-azure-700 ${LINK_DECORATION} dark:text-azure-300 ${FOCUS}`;
const MUTED = "text-steel-700 dark:text-steel-600";
const HEADING =
  "mt-6.5 rounded-t-sm bg-ink-300 px-2.5 py-1.5 text-sm font-bold text-white dark:bg-ink-400 dark:text-steel-200";
const BOX =
  "overflow-x-auto border border-t-0 border-steel-500 dark:border-ink-500";
const CELL = "px-2.5 py-1.25 align-top";
const NUM = `w-px whitespace-nowrap text-right tabular-nums ${CELL}`;
const COUNT = `${NUM} ${MUTED}`;
const KIND_CELL = `w-px whitespace-nowrap text-right ${CELL}`;
const STATUS_CELL = `w-px whitespace-nowrap ${CELL}`;
const CONTROL =
  "focus-visible:outline-2 focus-visible:outline-azure-700 dark:focus-visible:outline-azure-300 rounded-sm border border-steel-500 bg-white px-2.25 py-1.75 max-md:text-base dark:border-ink-500 dark:bg-ink-950";
const CHECKBOX = `my-0.75 mr-0.75 ml-1 ${FOCUS}`;

// Inline SVG keeps the navigation and inheritance glyphs aligned with the
// surrounding text, independent of the platform's font metrics.
const ICON_PATHS = {
  arrow: "M4.5 12h15m-6-6 6 6-6 6",
  chevron: "m9 6 6 6-6 6",
  branch: "M6 3v12h13",
} as const;

function icon(name: keyof typeof ICON_PATHS, classes = "size-4"): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" class="${classes} shrink-0"><path d="${
    ICON_PATHS[name]
  }"/></svg>`;
}

const arrow = () =>
  `<span class="sr-only"> to </span>${
    icon("arrow", "inline-block size-[1em] align-[-0.125em]")
  }`;
const ADDED_COLOR = "text-green-800 dark:text-green-300";
const REMOVED_COLOR = "text-red-800 dark:text-red-300";
const ADDED = `${ADDED_COLOR} no-underline [&_a]:text-inherit`;
const REMOVED = `${REMOVED_COLOR} line-through [&_a]:text-inherit`;
const CATEGORY = {
  parent: "Inheritance",
  field: "Field summary",
  method: "Method summary",
  value: "Values",
} as const;
const CATEGORIES = ["parent", "field", "method", "value"] as const;

export interface ComparisonFilters {
  query: string;
  native: boolean;
  offsets: boolean;
  group: "All" | "Added" | "Removed" | "Modified" | "Renamed";
}

export const DEFAULT_FILTERS: Readonly<ComparisonFilters> = {
  query: "",
  native: true,
  offsets: false,
  group: "All",
};

export interface Selection {
  pkg: string | null;
  path: string | null;
}

interface VisibleType {
  type: TypeChange;
  members: DisplayMember[];
  changes: number;
}

interface ChangedPackage {
  path: string;
  types: VisibleType[];
  changes: number;
  members: number;
  status: "Added" | "Removed" | "Modified";
}

const packageOf = (path: string) => {
  const dot = path.lastIndexOf(".");
  return dot < 0 ? "" : path.slice(0, dot);
};
const nameOf = (path: string) => path.slice(path.lastIndexOf(".") + 1);
const packageLabel = (path: string) => path || "(none)";
const number = (n: number) => n.toLocaleString("en-US");
const memberSearchText = (member: DisplayMember) =>
  `${member.category} ${member.oldName ?? ""} ${member.name} ${
    member.before ?? ""
  } ${member.after ?? ""}`;
const qualifiedMemberText = (path: string, member: DisplayMember) =>
  `${path} ${path}.${member.name} ${nameOf(path)}::${member.name} ${
    member.oldName === undefined
      ? ""
      : `${path}.${member.oldName} ${nameOf(path)}::${member.oldName}`
  } ${memberSearchText(member)}`;

// Reconstruct endpoint inventories and inheritance from the current dump and
// the reversible history. Unchanged types must be included in package status.
interface Snapshot {
  paths: Set<string>;
  packages: Set<string>;
  parents: Map<string, string>;
  kinds: Map<string, TypeKind>;
}

export interface ComparisonContext {
  before: Snapshot;
  after: Snapshot;
}

export function comparisonContext(
  history: History,
  current: Set<string>,
  currentParents: Record<string, string>,
  from: string,
  to: string,
  currentKinds: Record<string, TypeKind> = {},
): ComparisonContext {
  function snapshot(version: string): Snapshot {
    const paths = new Set(current);
    const parents = new Map(Object.entries(currentParents));
    const kinds = new Map(Object.entries(currentKinds));
    for (let i = history.changes.length - 1; i >= 0; i--) {
      const change = history.changes[i];
      if (change.to === version) break;
      for (const type of change.types) {
        if (type.before === null) {
          paths.delete(type.path);
          parents.delete(type.path);
          kinds.delete(type.path);
          continue;
        }
        paths.add(type.path);
        kinds.set(type.path, type.before);
        const parent = type.members.find((member) =>
          member.category === "parent"
        );
        if (parent) {
          if (parent.before === null) parents.delete(type.path);
          else parents.set(type.path, parent.before);
        } else if (type.after === null) {
          parents.delete(type.path);
        }
      }
    }
    return {
      paths,
      parents,
      kinds,
      packages: new Set([...paths].map(packageOf)),
    };
  }
  return { before: snapshot(from), after: snapshot(to) };
}

// The archive stores full signatures including offsets. Normalise only the
// presentation, after composing the endpoints, so the history stays lossless.

function displayMember(member: DisplayMember, offsets: boolean): DisplayMember {
  if (offsets || member.category !== "field") return member;
  return {
    ...member,
    before: withoutOffsets(member.before),
    after: withoutOffsets(member.after),
  };
}

function displayStatus(
  change: { before: unknown; after: unknown; oldName?: string },
) {
  return change.oldName !== undefined ? "Renamed" : status(change);
}

export function filterComparison(
  change: ChangeSet,
  filters: ComparisonFilters,
  context?: ComparisonContext,
) {
  const terms = filters.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) =>
    terms.every((term) => text.toLowerCase().includes(term));
  const grouped = new Map<string, ChangedPackage>();
  let hiddenOffsets = 0;
  let total = 0;
  let memberTotal = 0;
  const included = (
    change: { before: unknown; after: unknown; oldName?: string },
  ) => filters.group === "All" || displayStatus(change) === filters.group;
  for (const type of change.types) {
    if (filters.native && !isNative(type.path)) continue;
    const paired = type.before !== null && type.after !== null
      ? detectRenames(type.members)
      : type.members;
    const members = paired.map((member) =>
      displayMember(member, filters.offsets)
    )
      .filter((member) => {
        if (member.oldName !== undefined || !sameMember(member)) return true;
        hiddenOffsets++;
        return false;
      }).filter(included);
    const typeChanged = type.before !== type.after && included(type);
    if (!typeChanged && !members.length) continue;
    const typeMatch = matches(
      `${type.path} ${type.before ?? ""} ${type.after ?? ""}`,
    );
    const visible = typeMatch
      ? members
      : members.filter((member) =>
        matches(qualifiedMemberText(type.path, member))
      );
    if (!typeMatch && !visible.length) continue;
    const path = packageOf(type.path);
    let pkg = grouped.get(path);
    if (!pkg) {
      const packageStatus = context
        ? !context.before.packages.has(path)
          ? "Added"
          : !context.after.packages.has(path)
          ? "Removed"
          : "Modified"
        : "Modified";
      pkg = { path, types: [], changes: 0, members: 0, status: packageStatus };
      grouped.set(path, pkg);
    }
    const changes = visible.length + Number(typeChanged);
    pkg.types.push({ type, members: visible, changes });
    pkg.changes += changes;
    pkg.members += visible.length;
    total++;
    memberTotal += visible.length;
  }
  const packages = [...grouped.values()].sort((a, b) =>
    b.changes - a.changes || compareKeys(a.path, b.path)
  );
  for (const pkg of packages) {
    pkg.types.sort((a, b) =>
      collator.compare(nameOf(a.type.path), nameOf(b.type.path)) ||
      compareKeys(a.type.path, b.type.path)
    );
  }
  return { packages, total, memberTotal, hiddenOffsets };
}

// Treat a reference path as one token, so a change of package or referenced
// type cannot leave a partial/broken link in the middle of a declaration.
const REFERENCE = /\/[\p{L}\p{N}_./:$-]+/gu;
const tokens = (s: string) =>
  s.match(/\/[\p{L}\p{N}_./:$-]+|[\p{L}\p{N}_]+|\s+|[^\s]/gu) ?? [];

interface ReferenceLinks {
  current: Set<string>;
  href: (selection: Selection, anchor?: string) => string;
}

function comparisonLinks(
  change: ChangeSet,
  filters: ComparisonFilters,
  current: Set<string>,
): ReferenceLinks {
  return {
    current,
    href(selection, anchor) {
      const params = new URLSearchParams({ from: change.from, to: change.to });
      params.set("change-group", filters.group);
      params.set("change-native", filters.native ? "1" : "0");
      params.set("change-offsets", filters.offsets ? "1" : "0");
      const path = selection.path ?? selection.pkg;
      if (path !== null) params.set("path", path);
      return `changes?${params}${
        anchor ? `#${encodeURIComponent(anchor)}` : ""
      }`;
    },
  };
}

function typeLink(
  path: string,
  links: ReferenceLinks,
  label = nameOf(path),
): string {
  return `<a class="${LINK}" href="${
    esc(links.href({ pkg: packageOf(path), path }))
  }" data-change-action="type" data-value="${esc(path)}">${esc(label)}</a>`;
}

function declaration(value: string, links: ReferenceLinks): string {
  let html = "", end = 0;
  for (const match of value.matchAll(REFERENCE)) {
    const path = match[0];
    html += esc(value.slice(end, match.index));
    html += links.current.has(path) ? typeLink(path, links) : esc(path);
    end = match.index! + path.length;
  }
  return html + esc(value.slice(end));
}

function highlight(
  value: string,
  kind: "Added" | "Removed" | "Modified",
  links: ReferenceLinks,
): string {
  const html = declaration(value, links);
  if (!value) return "";
  return kind === "Added"
    ? `<ins class="${ADDED}">${html}</ins>`
    : kind === "Removed"
    ? `<del class="${REMOVED}">${html}</del>`
    : html;
}

// A token-level LCS highlights only changed words. Full paths stay atomic.
function inlineDiff(
  before: string | null,
  after: string | null,
  links: ReferenceLinks,
): string {
  const removed = (s: string) => highlight(s, "Removed", links);
  const added = (s: string) => highlight(s, "Added", links);
  if (before === null) return added(after ?? "");
  if (after === null) return removed(before);
  if (before === after) return declaration(before, links);
  const a = tokens(before);
  const b = tokens(after);
  const width = b.length + 1;
  if ((a.length + 1) * width > 100_000) {
    return removed(before) + " " + added(after);
  }
  const lengths = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const p = i * width + j;
      lengths[p] = a[i] === b[j]
        ? lengths[p + width + 1] + 1
        : Math.max(lengths[p + width], lengths[p + 1]);
    }
  }
  let i = 0, j = 0;
  let html = "", old = "", next = "";
  const flush = () => {
    html += removed(old) + (old && next ? " " : "") + added(next);
    old = next = "";
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      flush();
      html += declaration(a[i++], links);
    } else if (
      i < a.length &&
      (j === b.length ||
        lengths[(i + 1) * width + j] >= lengths[i * width + j + 1])
    ) {
      old += a[i++];
    } else {
      next += b[j++];
    }
  }
  flush();
  return html;
}

// Align parameters by name, not punctuation. Separators belong to the method
// syntax, never to the added/removed argument highlight.
function argumentsOf(signature: string): string[] {
  const args = signature.slice(signature.indexOf("(") + 1, -1);
  if (!args) return [];
  const result: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "<") depth++;
    if (args[i] === ">") depth--;
    if (args[i] === "," && depth === 0) {
      result.push(args.slice(start, i).trim());
      start = i + 1;
    }
  }
  result.push(args.slice(start).trim());
  return result;
}

function methodDiff(
  a: string | null,
  b: string | null,
  nameLink: string,
  links: ReferenceLinks,
  whole: boolean,
): string {
  if (whole) {
    return `${nameLink}(${
      argumentsOf(b ?? a ?? "()").map((arg) => declaration(arg, links)).join(
        ", ",
      )
    })`;
  }
  const old = a === null ? [] : argumentsOf(a);
  const next = b === null ? [] : argumentsOf(b);
  const key = (arg: string) => arg.slice(arg.lastIndexOf(" ") + 1);
  const width = next.length + 1;
  if ((old.length + 1) * width > 100_000) {
    return `${nameLink}(${inlineDiff(old.join(", "), next.join(", "), links)})`;
  }
  const lengths = new Uint32Array((old.length + 1) * width);
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = next.length - 1; j >= 0; j--) {
      const p = i * width + j;
      lengths[p] = key(old[i]) === key(next[j])
        ? lengths[p + width + 1] + 1
        : Math.max(lengths[p + width], lengths[p + 1]);
    }
  }
  const args: string[] = [];
  let i = 0, j = 0;
  while (i < old.length || j < next.length) {
    if (i < old.length && j < next.length && key(old[i]) === key(next[j])) {
      const a = old[i++], b = next[j++];
      args.push(
        typeEqual(
            a.slice(0, a.lastIndexOf(" ")),
            b.slice(0, b.lastIndexOf(" ")),
          )
          ? declaration(b, links)
          : inlineDiff(a, b, links),
      );
    } else if (
      i < old.length &&
      (j === next.length ||
        lengths[(i + 1) * width + j] >= lengths[i * width + j + 1])
    ) {
      args.push(inlineDiff(old[i++], null, links));
    } else {
      args.push(inlineDiff(null, next[j++], links));
    }
  }
  return `${nameLink}(${args.join(", ")})`;
}

function changedName(member: DisplayMember): string {
  return member.oldName === undefined
    ? esc(member.name)
    : `<del class="${REMOVED}">${
      esc(member.oldName)
    }</del> ${arrow()} <span class="${ADDED}">${esc(member.name)}</span>`;
}

function changeLabel(
  change: { before: unknown; after: unknown; oldName?: string },
): string {
  const label = displayStatus(change);
  if (label === "Added") {
    return '<span class="text-green-800 dark:text-green-300">Added</span>';
  }
  if (label === "Removed") {
    return '<span class="text-red-800 dark:text-red-300">Removed</span>';
  }
  return `<span class="${MUTED}">${label}</span>`;
}

function indexButton(
  label: string,
  action: "package" | "type" | "overview",
  value: string,
  links: ReferenceLinks,
  kind: "Added" | "Removed" | "Modified" = "Modified",
): string {
  const style = kind === "Added"
    ? `${ADDED_COLOR} ${LINK_DECORATION} ${FOCUS}`
    : kind === "Removed"
    ? `${REMOVED_COLOR} ${LINK_DECORATION} ${FOCUS}`
    : LINK;
  const content = kind === "Removed"
    ? `<del class="line-through">${esc(label)}</del>`
    : esc(label);
  const selection = action === "type"
    ? { pkg: packageOf(value), path: value }
    : { pkg: action === "package" ? value : null, path: null };
  return `<a href="${
    esc(links.href(selection))
  }" class="${style} cursor-pointer text-left" data-change-action="${action}" data-value="${
    esc(value)
  }">${content}</a>`;
}

function table(
  title: string,
  headings: [string, string][],
  rows: string,
  id = "",
): string {
  return `<h2${id ? ` id="${id}" tabindex="-1"` : ""} class="${HEADING}">${
    esc(title)
  }</h2>` +
    `<div class="${BOX}"><table class="w-full font-mono text-sm"><thead class="sr-only"><tr>${
      headings.map(([label, cell]) =>
        `<th scope="col" class="${cell}">${esc(label)}</th>`
      ).join("")
    }</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function packageIndex(
  packages: ChangedPackage[],
  links: ReferenceLinks,
): string {
  return table(
    `Changed packages (${number(packages.length)})`,
    [
      ["Package", CELL],
      ["Status", STATUS_CELL],
      ["Classes, structs and enums", NUM],
      ["Changes", NUM],
    ],
    packages.map((pkg) =>
      `<tr class="${ROW}"><td class="${CELL}">${
        indexButton(
          packageLabel(pkg.path),
          "package",
          pkg.path,
          links,
          pkg.status,
        )
      }</td><td class="${STATUS_CELL}">${
        changeLabel({
          before: pkg.status === "Added" ? null : true,
          after: pkg.status === "Removed" ? null : true,
        })
      }</td><td class="${COUNT}">${
        number(pkg.types.length)
      }</td><td class="${COUNT}">${number(pkg.changes)}</td></tr>`
    ).join(""),
    "change-packages",
  );
}

function typeIndex(pkg: ChangedPackage, links: ReferenceLinks): string {
  const whole = pkg.status !== "Modified";
  const headings: [string, string][] = [["Kind", KIND_CELL], ["Name", CELL]];
  if (!whole) headings.push(["Status", STATUS_CELL]);
  headings.push(["Changes", NUM]);
  return table(
    `Classes, structs and enums (${number(pkg.types.length)})`,
    headings,
    pkg.types.map(({ type, changes }) => {
      const kind = type.before && type.after && type.before !== type.after
        ? `${esc(type.before)} ${arrow()} ${esc(type.after)}`
        : esc(type.after ?? type.before ?? "");
      return `<tr class="${ROW}"><td class="${KIND_CELL}">${kind}</td><td class="${CELL}">${
        indexButton(
          nameOf(type.path),
          "type",
          type.path,
          links,
          whole ? "Modified" : status(type),
        )
      }</td>${
        whole ? "" : `<td class="${STATUS_CELL}">${changeLabel(type)}</td>`
      }<td class="${COUNT}">${number(changes)}</td></tr>`;
    }).join(""),
    "change-types",
  );
}

function searchResults(
  packages: ChangedPackage[],
  query: string,
  links: ReferenceLinks,
): string {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) =>
    terms.every((term) => text.toLowerCase().includes(term));
  const types = packages.flatMap((pkg) => pkg.types)
    .sort((a, b) =>
      collator.compare(nameOf(a.type.path), nameOf(b.type.path)) ||
      compareKeys(a.type.path, b.type.path)
    );
  const typeRows: string[] = [];
  const memberRows: string[] = [];
  for (const { type, members, changes } of types) {
    const pkg = packageOf(type.path);
    const typeMatch = matches(
      `${type.path} ${type.before ?? ""} ${type.after ?? ""}`,
    );
    if (typeMatch) {
      typeRows.push(
        `<tr class="${ROW}"><td class="${KIND_CELL}">${
          esc(type.after ?? type.before ?? "")
        }</td><td class="${CELL}">${
          indexButton(nameOf(type.path), "type", type.path, links, status(type))
        }<span class="block text-xs ${MUTED}">${
          esc(packageLabel(pkg))
        }</span></td><td class="${STATUS_CELL}">${
          changeLabel(type)
        }</td><td class="${COUNT}">${number(changes)}</td></tr>`,
      );
    }
    for (const member of members) {
      const text = memberSearchText(member);
      // A type-name match alone should not flood the member results. A
      // qualified search can still combine the owner and member terms.
      if (
        typeMatch
          ? !matches(text)
          : !matches(qualifiedMemberText(type.path, member))
      ) continue;
      const anchor = member.category === "parent"
        ? "change-inheritance"
        : `${member.category}-${member.name}`;
      const href = links.href({ pkg, path: type.path }, anchor);
      const name = changedName(member);
      const label = member.category === "method" ? `${name}()` : name;
      const removed = status(member) === "Removed";
      const style = removed
        ? `${REMOVED_COLOR} ${LINK_DECORATION} ${FOCUS}`
        : LINK;
      const content = removed
        ? `<del class="line-through">${label}</del>`
        : label;
      memberRows.push(
        `<tr class="${ROW}"><td class="${KIND_CELL}">${
          esc(member.category)
        }</td><td class="${CELL}"><a class="${style} font-bold" href="${
          esc(href)
        }" data-change-action="type" data-value="${
          esc(type.path)
        }" data-anchor="${
          esc(anchor)
        }">${content}</a><span class="block text-xs ${MUTED}">${
          typeLink(type.path, links)
        } · ${esc(packageLabel(pkg))}</span></td><td class="${STATUS_CELL}">${
          changeLabel(member)
        }</td></tr>`,
      );
    }
  }
  const sections =
    (typeRows.length
      ? table(`Classes, structs and enums (${number(typeRows.length)})`, [
        ["Kind", KIND_CELL],
        ["Name", CELL],
        ["Status", STATUS_CELL],
        ["Changes", NUM],
      ], typeRows.join(""))
      : "") +
    (memberRows.length
      ? table(`Members (${number(memberRows.length)})`, [["Kind", KIND_CELL], [
        "Member",
        CELL,
      ], ["Status", STATUS_CELL]], memberRows.join(""))
      : "");
  return `<h2 id="change-range" class="mt-5 mb-2 font-serif text-2xl font-bold">Search results</h2>` +
    (sections ||
      `<p class="my-4 font-serif ${MUTED}">No matching declarations. Try another search or change the filters.</p>`);
}

// Split the existing signature format into the same columns as the reference
// pages. Duplicate declarations fall back to a full, lossless inline diff.
// Enum declarations are ordered by their numeric value in the destination
// version (the source value for removals). BigInt preserves 64-bit values.
function compareEnumValues(a: MemberChange, b: MemberChange): number {
  const value = (member: MemberChange) => member.after ?? member.before ?? "";
  const x = value(a), y = value(b);
  if (/^-?\d+$/.test(x) && /^-?\d+$/.test(y)) {
    const left = BigInt(x), right = BigInt(y);
    if (left !== right) return left < right ? -1 : 1;
  } else {
    const numeric = (v: string) => /^-?\d+$/.test(v);
    if (numeric(x) !== numeric(y)) return numeric(x) ? -1 : 1;
  }
  return collator.compare(a.name, b.name) || compareKeys(a.name, b.name);
}

function fieldParts(
  value: string | null,
  name: string,
): [string, string, string] | null {
  if (value === null) return null;
  if (value.includes("\n")) return null;
  const suffix = / @ (0x[0-9A-Fa-f]+)$/.exec(value);
  const declaration = suffix ? value.slice(0, suffix.index) : value;
  if (!declaration.endsWith(` ${name}`)) return null;
  return [declaration.slice(0, -name.length - 1), name, suffix?.[1] ?? ""];
}

function methodParts(
  value: string | null,
  name: string,
): [string, string] | null {
  if (value === null || value.includes("\n")) return null;
  const i = value.indexOf(` ${name}(`);
  if (i < 0) return null;
  return [value.slice(0, i), value.slice(i + 1)];
}

function memberRows(
  member: DisplayMember,
  offsets: boolean,
  links: ReferenceLinks,
  whole: boolean,
  path: string,
): string {
  const { before, after, name, category, oldName } = member;
  const complete = whole || before === null || after === null;
  const diff = (a: string | null, b: string | null) =>
    complete ? declaration(b ?? a ?? "", links) : inlineDiff(a, b, links);
  const typeDiff = (a: string | null, b: string | null) =>
    a !== null && b !== null && typeEqual(a, b)
      ? declaration(b, links)
      : diff(a, b);
  const offsetDiff = (a: string | null, b: string | null) =>
    a !== null && b !== null && (!a || !b)
      ? declaration(b || a, links)
      : diff(a, b);
  const marker = whole
    ? ""
    : `<td class="${STATUS_CELL}">${changeLabel(member)}</td>`;
  const left = `class="${NUM} font-mono"`;
  const body = `class="${CELL} font-mono whitespace-pre-wrap"`;
  const id = `${category}-${name}`;
  const alias = oldName === undefined
    ? ""
    : ` data-member-alias="${esc(`${category}-${oldName}`)}"`;
  const nameHtml = changedName(member);
  const anchor = `<a class="${MEMBER}" href="${
    esc(links.href({ pkg: packageOf(path), path }, id))
  }" data-change-action="member" data-value="${esc(id)}">${nameHtml}</a>`;
  const row = `<tr id="${
    esc(id)
  }" data-changelog-member${alias} class="${MEMBER_ROW}${
    !whole && after === null ? ` ${REMOVED} [&_td]:line-through` : ""
  }">`;
  if (category === "field") {
    const a = fieldParts(before, oldName ?? name), b = fieldParts(after, name);
    if ((before === null || a) && (after === null || b)) {
      return `${row}${marker}<td ${left}>${
        typeDiff(a?.[0] ?? null, b?.[0] ?? null)
      }</td><td ${body}>${anchor}</td>${
        offsets
          ? `<td ${left}>${offsetDiff(a?.[2] ?? null, b?.[2] ?? null)}</td>`
          : ""
      }</tr>`;
    }
  }
  if (category === "method") {
    const a = methodParts(before, oldName ?? name),
      b = methodParts(after, name);
    if ((before === null || a) && (after === null || b)) {
      return `${row}${marker}<td ${left}>${
        typeDiff(a?.[0] ?? null, b?.[0] ?? null)
      }</td><td ${body}>${
        methodDiff(a?.[1] ?? null, b?.[1] ?? null, anchor, links, complete)
      }</td></tr>`;
    }
  }
  if (category === "value") {
    return `${row}${marker}<td ${left}>${
      diff(before, after)
    }</td><td ${body}>${anchor}</td></tr>`;
  }
  return `${row}${marker}<td ${body} colspan="${
    category === "field" && offsets ? 3 : 2
  }">${anchor}<br>${diff(before, after)}</td></tr>`;
}

function inheritance(
  type: TypeChange,
  links: ReferenceLinks,
  context?: ComparisonContext,
): string {
  function chain(
    snapshot: Snapshot | undefined,
    side: "before" | "after",
  ): string[] {
    if (type[side] === null) return [];
    const paths = [type.path];
    const parent = type.members.find((m) => m.category === "parent");
    let next = snapshot
      ? snapshot.parents.get(type.path)
      : parent?.[side] ?? undefined;
    while (next && paths.length < 65 && !paths.includes(next)) {
      paths.push(next);
      next = snapshot?.parents.get(next);
    }
    return paths.reverse();
  }
  const before = chain(context?.before, "before"),
    after = chain(context?.after, "after");
  const tree = (
    paths: string[],
    kind: "Added" | "Removed" | "Modified",
    start = 0,
  ) =>
    paths.slice(start).map((path, i) => {
      const depth = start + i;
      const prefix = depth
        ? '<span aria-hidden="true" class="w-4 shrink-0"></span>'.repeat(
          depth - 1,
        ) + icon("branch", "mr-1 size-4")
        : "";
      const label = path === type.path
        ? `<b>${esc(nameOf(path))}</b>`
        : declaration(path, links);
      const content = path === type.path
        ? label
        : kind === "Added"
        ? `<ins class="${ADDED}">${label}</ins>`
        : kind === "Removed"
        ? `<del class="${REMOVED}">${label}</del>`
        : label;
      return `<div class="flex min-w-max items-center">${prefix}${content}</div>`;
    }).join("");
  let text: string;
  if (!before.length || !after.length) {
    text = tree(after.length ? after : before, "Modified");
  } else {
    let common = 0;
    while (
      common < before.length && common < after.length &&
      before[common] === after[common]
    ) common++;
    text = tree(after.slice(0, common), "Modified") +
      tree(before, "Removed", common) + tree(after, "Added", common);
  }
  return `<div id="change-inheritance" class="overflow-auto border border-steel-500 bg-steel-50 px-3.5 py-2.5 font-mono text-sm dark:border-ink-500 dark:bg-ink-900">${text}</div>`;
}

function typeDetail(
  entry: VisibleType,
  links: ReferenceLinks,
  offsets: boolean,
  packageStatus: ChangedPackage["status"],
  context?: ComparisonContext,
): string {
  const { type, members } = entry;
  const whole = type.before === null || type.after === null;
  const absent = type.before === null && type.after === null;
  const kindLabel = (kind: string | null) =>
    kind ? kind[0].toUpperCase() + kind.slice(1) : null;
  const kind = whole
    ? esc(kindLabel(type.after ?? type.before) ?? "")
    : inlineDiff(kindLabel(type.before), kindLabel(type.after), links);
  const name = whole && !absent && packageStatus === "Modified"
    ? highlight(nameOf(type.path), status(type), links)
    : esc(nameOf(type.path));
  const doc = links.current.has(type.path)
    ? `<a data-symbol-preview class="${LINK}" href="${
      esc(typeUrl(type.path))
    }">Current documentation</a>`
    : `<span class="${MUTED}">Not present in the current dump</span>`;
  const sections = CATEGORIES.filter((category) => category !== "parent").map(
    (category) => {
      const list = members.filter((member) => member.category === category);
      if (category === "value") list.sort(compareEnumValues);
      if (!list.length) return "";
      return `<h2 class="${HEADING}">${
        CATEGORY[category]
      }</h2><div class="${BOX}"><table class="w-full font-mono text-sm"><tbody>${
        list.map((member) =>
          memberRows(member, offsets, links, whole, type.path)
        ).join("")
      }</tbody></table></div>`;
    },
  ).join("");
  const changed = !absent && (type.before !== type.after || members.length > 0);
  const marker = absent || !changed || packageStatus !== "Modified"
    ? ""
    : `${changeLabel(type)} · `;
  return `<section id="change-detail"><h1 class="mb-3.5 font-serif text-3xl font-bold wrap-anywhere">${
    kind ? `${kind} ` : ""
  }${name}</h1>${
    absent ? "" : inheritance(type, links, context)
  }<p class="my-2.5 text-sm">${marker}${number(members.length)} ${
    whole && !absent ? "declared members" : "changed members"
  } · ${doc}</p>${
    sections || `<p class="my-4 font-serif ${MUTED}">${
      absent
        ? "Not present in either selected version."
        : changed
        ? "No declared member changes."
        : type.members.length
        ? "No matching changes."
        : "No changes."
    }</p>`
  }</section>`;
}

// A linked type can be unchanged or hidden by the active filters. Keep that
// explicit selection rather than silently redirecting to the package index.
export function resolveSelection(
  packages: ChangedPackage[],
  selection: Selection,
  context?: ComparisonContext,
  current = new Set<string>(),
): Selection {
  if (
    selection.path !== null &&
    (current.has(selection.path) || context?.before.paths.has(selection.path) ||
      context?.after.paths.has(selection.path) ||
      packages.some((p) => p.types.some((t) => t.type.path === selection.path)))
  ) {
    return { pkg: packageOf(selection.path), path: selection.path };
  }
  if (
    selection.pkg !== null &&
    (packages.some((p) => p.path === selection.pkg) ||
      context?.before.packages.has(selection.pkg) ||
      context?.after.packages.has(selection.pkg))
  ) {
    return { pkg: selection.pkg, path: null };
  }
  return { pkg: null, path: null };
}

export function renderComparison(
  change: ChangeSet,
  current: Set<string>,
  filters: ComparisonFilters = { ...DEFAULT_FILTERS },
  selection: Selection = { pkg: null, path: null },
  context?: ComparisonContext,
): string {
  const links = comparisonLinks(change, filters, current);
  const selected = selection.pkg !== null || selection.path !== null;
  const visibleFilters = selected ? { ...filters, query: "" } : filters;
  const { packages, memberTotal, hiddenOffsets } = filterComparison(
    change,
    visibleFilters,
    context,
  );
  const resolved = resolveSelection(packages, selection, context, current);
  const pkg = packages.find((p) => p.path === resolved.pkg);
  const entry = pkg?.types.find((t) => t.type.path === resolved.path);
  const counts = { class: 0, struct: 0, enum: 0 };
  for (const pkg of packages) {
    for (const { type } of pkg.types) {
      const kind = type.after ?? type.before;
      if (kind) counts[kind]++;
    }
  }
  const stats =
    (packages.length
      ? `<p id="change-range" class="mt-5 text-sm ${MUTED}">Changed: ${
        number(counts.class)
      } ${counts.class === 1 ? "class" : "classes"} · ${
        number(counts.struct)
      } ${counts.struct === 1 ? "struct" : "structs"} · ${
        number(counts.enum)
      } ${counts.enum === 1 ? "enum" : "enums"} · ${number(memberTotal)} ${
        memberTotal === 1 ? "member" : "members"
      }</p>`
      : "") +
    (hiddenOffsets
      ? `<p class="mt-1 text-sm ${MUTED}">${
        number(hiddenOffsets)
      } offset-only field changes hidden in the selected package scope.</p>`
      : "");
  if (resolved.pkg === null) {
    if (filters.query.trim()) {
      return searchResults(packages, filters.query, links);
    }
    if (!change.types.length) {
      return `<p id="change-range" class="my-4 font-serif">No structural changes detected.</p>`;
    }
    if (!packages.length) {
      return stats +
        `<p class="my-4 font-serif">No matching changes. Try another search or include other packages or offsets.</p>`;
    }
    return stats + packageIndex(packages, links);
  }
  const path = resolved.pkg;
  const packageStatus = pkg?.status ??
    (context && !context.before.packages.has(path) &&
        context.after.packages.has(path)
      ? "Added"
      : context && context.before.packages.has(path) &&
          !context.after.packages.has(path)
      ? "Removed"
      : "Modified");
  const crumbs =
    `<nav aria-label="Changelog breadcrumb" class="mt-5 mb-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 font-mono text-sm ${MUTED}">${
      indexButton("Changed packages", "overview", "", links)
    }${icon("chevron")}${
      resolved.path !== null
        ? indexButton(packageLabel(path), "package", path, links, packageStatus)
        : '<span aria-current="page">Package</span>'
    }</nav>`;
  if (resolved.path !== null) {
    const typePath = resolved.path;
    const type = change.types.find((t) => t.path === typePath) ?? {
      path: typePath,
      before: context?.before.kinds.get(typePath) ?? null,
      after: context?.after.kinds.get(typePath) ?? null,
      members: [],
    };
    return crumbs +
      typeDetail(
        entry ?? { type, members: [], changes: 0 },
        links,
        filters.offsets,
        packageStatus,
        context,
      );
  }
  const title = packageStatus === "Modified"
    ? esc(packageLabel(path))
    : `<span class="${packageStatus === "Added" ? ADDED : REMOVED}">${
      esc(packageLabel(path))
    }</span>`;
  const hasCurrentPackage = [...current].some((typePath) =>
    packageOf(typePath) === path
  );
  const doc = hasCurrentPackage
    ? ` · <a class="${LINK}" href="${
      esc(pkgUrl(path))
    }">Current documentation</a>`
    : "";
  if (!pkg) {
    return crumbs +
      `<h1 class="mb-3.5 font-serif text-3xl font-bold wrap-anywhere">${title}</h1><p class="my-4 font-serif ${MUTED}">No matching changes${doc}.</p>`;
  }
  return crumbs +
    `<h1 class="mb-3.5 font-serif text-3xl font-bold wrap-anywhere">${title}</h1><p class="text-sm ${MUTED}">${
      changeLabel({
        before: pkg.status === "Added" ? null : true,
        after: pkg.status === "Removed" ? null : true,
      })
    } · ${number(pkg.changes)} changes${doc}</p>` + typeIndex(pkg, links);
}

function socialCard(
  name: string,
  current: string,
  change: ChangeSet | null,
): string {
  const mono = "ui-monospace, Menlo, Consolas, DejaVu Sans Mono, monospace";
  const grey = "#5b6678";
  const count = change ? filterComparison(change, DEFAULT_FILTERS) : null;
  const length = change
    ? change.from.length + change.to.length + 3
    : current.length + 7;
  const size = Math.min(16, Math.floor(500 / (length * 0.7)));
  const arrowX = change
    ? 42 + Math.ceil(change.from.length * size * 0.61) + 6
    : 0;
  const range = change
    ? `<text x="${
      arrowX - 6
    }" y="80" text-anchor="end" fill="${grey}" font-family="${mono}" font-size="${size}">${
      esc(change.from)
    }</text>` +
      `<path d="M0 0h12m-4-4 4 4-4 4" transform="translate(${arrowX} 75)" fill="none" stroke="${grey}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<text x="${
        arrowX + 18
      }" y="80" fill="${grey}" font-family="${mono}" font-size="${size}">${
        esc(change.to)
      }</text>`
    : `<text x="42" y="80" fill="${grey}" font-family="${mono}" font-size="${size}">Evrima ${
      esc(current)
    }</text>`;
  let stats = "";
  if (count) {
    const changes = { Added: 0, Removed: 0, Modified: 0 };
    for (const pkg of count.packages) {
      for (const entry of pkg.types) {
        for (const member of entry.members) changes[status(member)]++;
      }
    }
    const groups = [
      { value: changes.Added, color: "#1a7f37", prefix: "+", label: "added" },
      {
        value: changes.Removed,
        color: "#cf222e",
        prefix: "−",
        label: "removed",
      },
      { value: changes.Modified, color: grey, prefix: "~", label: "modified" },
    ];
    // Five proportional blocks, like GitHub's diff summary. The adjacent
    // exact counts are member changes, not lines of the raw dump.
    const blocks = groups.map((group) =>
      count.memberTotal ? group.value * 5 / count.memberTotal : 0
    );
    const allocated = blocks.map(Math.floor);
    if (count.memberTotal) {
      const order = [0, 1, 2].sort((a, b) =>
        (blocks[b] - allocated[b]) - (blocks[a] - allocated[a])
      );
      const remaining = 5 - allocated.reduce((a, b) => a + b, 0);
      for (let i = 0; i < remaining; i++) allocated[order[i]]++;
    }
    const colors = groups.flatMap((group, i) =>
      Array<string>(allocated[i]).fill(group.color)
    );
    const summary = `${
      number(count.total)
    } changed classes, structs and enums · ${
      number(count.memberTotal)
    } changed members`;
    stats =
      `<text x="0" y="124" fill="${grey}" font-family="Arial, sans-serif" font-size="${
        Math.min(15, Math.floor(552 / (summary.length * 0.58)))
      }">${summary}</text>` +
      groups.map((group, i) => {
        const label = `${group.prefix}${number(group.value)} ${group.label}`;
        return `<text x="${
          i * 138
        }" y="152" fill="${group.color}" font-family="Arial, sans-serif" font-size="${
          Math.min(14, Math.floor(128 / (label.length * 0.63)))
        }" font-weight="600">${label}</text>`;
      }).join("") +
      Array.from(
        { length: 5 },
        (_, i) =>
          `<rect x="${
            432 + i * 18
          }" y="140" width="13" height="13" rx="1" fill="${
            colors[i] ?? "#d9dee6"
          }"/>`,
      ).join("");
  } else {
    stats =
      `<text x="0" y="124" fill="${grey}" font-family="Arial, sans-serif" font-size="15">No recorded comparisons yet</text>`;
  }
  return cardFrame(
    name,
    null,
    '<rect width="32" height="32" y="30" fill="#e3e9f2" rx="6"/>' +
      `<g transform="translate(5 35)" fill="none" stroke="${grey}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 1h10l6 6v14H3zM13 1v6h6M7 10h8m-4-4v8M7 17h8"/></g>` +
      '<text x="42" y="55" fill="#000" font-family="Arial, sans-serif" font-size="25" font-weight="700">Changelog</text>' +
      range + stats,
  );
}

export function changesPage(
  history: History,
  name: string,
  currentVersion: string,
  current: Set<string>,
  dataUrl: string,
  currentParents: Record<string, string> = {},
  currentKinds: Record<string, TypeKind> = {},
): Page {
  const versions = requireCurrent(history, currentVersion);
  const [from, to] = defaultComparison(history, currentVersion);
  const options = (selected: string) =>
    versions.slice().reverse().map((version) =>
      `<option value="${esc(version)}"${
        version === selected ? " selected" : ""
      }>${esc(version)}${
        version === currentVersion ? " (current)" : ""
      }</option>`
    ).join("");
  const disabled = versions.length < 2 ? " disabled" : "";
  const selectors =
    `<div class="grid w-full grid-cols-[minmax(0,1fr)_1rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1"><label for="change-from">From</label><span aria-hidden="true"></span><label for="change-to">To</label><select id="change-from" class="${CONTROL} w-full min-w-0"${disabled}>${
      options(from)
    }</select>${
      icon("arrow", `size-4 ${MUTED}`)
    }<select id="change-to" class="${CONTROL} w-full min-w-0"${disabled}>${
      options(to)
    }</select></div>`;
  const filters =
    `<div class="flex w-full items-center gap-2"><label for="change-query" class="sr-only">Search changes</label><input id="change-query" type="search" placeholder="Search changes" autocomplete="off" class="${CONTROL} w-full min-w-0 flex-1"${disabled}><label for="change-group" class="sr-only">Filter declarations by change</label><select id="change-group" class="${CONTROL} w-auto max-w-[48%] shrink-0"${disabled}><option value="All">All changes</option><option value="Added">Added</option><option value="Removed">Removed</option><option value="Modified">Modified</option><option value="Renamed">Renamed</option></select></div><div class="flex flex-wrap justify-end gap-x-3 gap-y-1 ${MUTED} max-md:justify-start"><label><input id="change-native" type="checkbox" checked class="${CHECKBOX}"${disabled}> Native only (/Script)</label><label><input id="change-offsets" type="checkbox" class="${CHECKBOX}"${disabled}> Include field offsets</label></div>`;
  const header =
    `<div class="flex flex-wrap items-start justify-between gap-x-6 gap-y-3"><div class="min-w-0 max-w-2xl flex-[1_1_16rem] text-pretty"><h1 class="mb-3.5 font-serif text-3xl font-bold">Changelog</h1><p class="my-4 font-serif">Track changes to The Isle: Evrima’s dedicated server across versions. Compare any two recorded versions to identify added, removed, renamed, and modified declarations.</p></div><div class="ml-auto flex min-w-0 max-w-full flex-[0_1_25rem] flex-col gap-2 text-sm max-md:ml-0 max-md:w-full">${selectors}${filters}</div></div>`;
  const change = history.changes.length
    ? composeChanges(history, from, to)
    : null;
  const comparison = change
    ? renderComparison(
      change,
      current,
      { ...DEFAULT_FILTERS },
      { pkg: null, path: null },
      comparisonContext(
        history,
        current,
        currentParents,
        from,
        to,
        currentKinds,
      ),
    )
    : `<p class="my-4 max-w-2xl font-serif">No version comparisons have been recorded yet.</p>`;
  return {
    title: "Changelog",
    description:
      "Compare declarations across The Isle: Evrima server versions to identify added, removed, renamed, and modified types and members.",
    main:
      `<section id="changelog" data-history-url="${esc(dataUrl)}">${header}` +
      '<p id="change-status" role="status" class="my-2 text-sm" hidden></p><p id="change-announcement" role="status" class="sr-only"></p>' +
      `<div id="change-results" aria-busy="false">${comparison}</div></section>`,
    crumbs: [[name, ""], ["Changelog", "changes"]],
    icon: "E",
    card: socialCard(name, currentVersion, change),
    indexable: true,
  };
}
