import {
  type JMapProperty,
  Kind,
  KINDS,
  type Members,
  type Meta,
} from "./types.ts";
import { esc, isNative, pkgUrl, typeUrl } from "./shared.ts";
import { parameters, propertyType, returnProperty } from "./jmap.ts";
import { type History, type MemberChange, requireCurrent } from "./changes.ts";
import { LastChanges, lastChangeUrl, type Transition } from "./last-changed.ts";
import { cardFrame } from "./social-card.ts";
import {
  DOCS_PROSE,
  FOCUS,
  LINK_DECORATION,
  MEMBER,
  ROW,
} from "./reference-style.ts";
import type {
  DeclarationDocumentation,
  MemberDocumentation,
} from "./documentation.ts";

const MEMBER_LINK = `font-bold ${FOCUS} ${LINK_DECORATION}`;

export interface TypeEntry {
  i: number;
  name: string;
  pk: number;
  sup: number;
  kind: Kind;
  path: string;
}

export type Icon = "C" | "S" | "P" | "E";

export interface Page {
  title: string;
  description: string;
  indexable: boolean;
  icon: Icon;
  crumbs: [name: string, url: string][];
  card: string | null;
  main: string;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const label = (p: string) => p || "(none)";
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const LINK = `text-azure-700 ${LINK_DECORATION} dark:text-azure-300 ${FOCUS}`;
const LINKS =
  "[&_a]:text-azure-700 dark:[&_a]:text-azure-300 [&_a]:focus-visible:outline-2 [&_a]:focus-visible:outline-offset-1 [&_a]:focus-visible:outline-azure-700 dark:[&_a]:focus-visible:outline-azure-300";
const MUTED = "text-steel-700 dark:text-steel-600";
const HEADING =
  "mt-6.5 rounded-t-sm bg-ink-300 px-2.5 py-1.5 text-sm font-bold text-white dark:bg-ink-400 dark:text-steel-200";
const BOX =
  "overflow-x-auto border border-t-0 border-steel-500 dark:border-ink-500";
const TYPE_CELL = "w-px whitespace-nowrap px-2.5 py-1.25 text-right align-top";
const CELL = "px-2.5 py-1.25 align-top";
const DIM_CELL = `w-px whitespace-nowrap px-2.5 py-1.25 align-top ${MUTED}`;

function withStaleIcon(content: string, icon: string, compact = false): string {
  return icon
    ? `<div class="flex items-start gap-2 ${
      compact ? "leading-5" : "leading-7"
    }">${icon}<div class="min-w-0 [&>:first-child]:mt-0">${content}</div></div>`
    : content;
}

function descriptionCell(description: string | undefined, icon = ""): string {
  return `<td data-doc-summary class="${CELL} w-full">${
    description
      ? withStaleIcon(
        `<div class="${DOCS_PROSE} prose-sm leading-5 min-w-64">${description}</div>`,
        icon,
        true,
      )
      : ""
  }</td>`;
}

function metadataDescription(summary: string, context: string): string {
  return `${summary}${/[.!?…]$/u.test(summary) ? " " : ". "}${context}`;
}

export class Renderer {
  public readonly types: TypeEntry[];
  public readonly packages: string[];
  private readonly children = new Map<number, TypeEntry[]>();
  private readonly byPath = new Map<string, TypeEntry>();
  private readonly pkgTypes: TypeEntry[][];
  private readonly lastChanges: LastChanges;
  private readonly oldestVersion: string;
  private readonly versions: string[];

  public constructor(
    private readonly meta: Meta,
    private readonly members: Record<number, Members>,
    private readonly name: string,
    private readonly version: string,
    history: History = { schema: 1, changes: [] },
    // HTML fragments are sanitised by the wiki loader; summaries are plain text.
    private readonly packageDocs = new Map<string, DeclarationDocumentation>(),
    private readonly typeDocs = new Map<string, DeclarationDocumentation>(),
    private readonly memberDocs = new Map<
      string,
      Map<string, MemberDocumentation>
    >(),
  ) {
    this.lastChanges = new LastChanges(history);
    this.versions = requireCurrent(history, version);
    this.oldestVersion = this.versions[0];
    this.packages = meta.pk;
    this.types = meta.t.map(([n, pk, sup, st], i) => ({
      i,
      name: n,
      pk,
      sup,
      kind: st,
      path: meta.pk[pk] ? `${meta.pk[pk]}.${n}` : n,
    }));
    this.pkgTypes = meta.pk.map((): TypeEntry[] => []);
    for (const c of this.types) {
      this.byPath.set(c.path, c);
      this.pkgTypes[c.pk].push(c);
      if (c.sup >= 0) {
        if (!this.children.has(c.sup)) this.children.set(c.sup, []);
        this.children.get(c.sup)!.push(c);
      }
    }
  }

  private changedSince(verified: string, last: Transition): boolean {
    if (verified === this.version) return false;
    let sinceVerified = false;
    for (const version of this.versions) {
      if (version === last.to) return sinceVerified;
      if (version === verified) sinceVerified = true;
    }
    return false;
  }

  private staleIcon(
    documentation: DeclarationDocumentation | MemberDocumentation | undefined,
    last: Transition | undefined,
    added?: Transition,
    inherited?: string,
  ): string {
    if (
      !documentation || !last ||
      ("html" in documentation && !documentation.html)
    ) return "";
    const verified = documentation.version ?? inherited ?? added?.to ??
      this.oldestVersion;
    if (!this.changedSince(verified, last)) return "";
    const message = esc(
      `Documented for version ${verified}, but the declaration has since changed in version ${last.to}.`,
    );
    return `<span tabindex="0" data-stale-trigger class="inline-flex h-lh shrink-0 cursor-help items-center [anchor-scope:--stale] ${MUTED} ${FOCUS}">` +
      `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="size-4 [anchor-name:--stale]"><path d="M10.3 3.9 2.5 18a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 4h.01"/></svg>` +
      `<span class="sr-only">${message}</span>` +
      `<span popover="manual" data-stale-tooltip aria-hidden="true" class="hidden [&:popover-open]:block pointer-events-none fixed inset-0 m-auto w-64 max-w-[calc(100dvw_-_--spacing(2))] max-h-[calc(100dvh_-_--spacing(2))] overflow-auto whitespace-normal wrap-anywhere rounded-md border border-ink-300 bg-ink-700 px-3 py-2 text-left font-sans text-sm font-normal text-white shadow-lg dark:border-steel-600 dark:bg-steel-100 dark:text-ink-700 opacity-0 [&:popover-open]:opacity-100 starting:[&:popover-open]:opacity-0 transition-[opacity,display,overlay] transition-discrete duration-150 ease-out motion-reduce:transition-none supports-[(anchor-scope:--stale)_and_(position-area:bottom)]:inset-auto supports-[(anchor-scope:--stale)_and_(position-area:bottom)]:m-1 supports-[(anchor-scope:--stale)_and_(position-area:bottom)]:[position-anchor:--stale] supports-[(anchor-scope:--stale)_and_(position-area:bottom)]:[position-area:bottom_span-right] supports-[(anchor-scope:--stale)_and_(position-area:bottom)]:[position-try-fallbacks:flip-inline,flip-block,flip-block_flip-inline,bottom_span-all,top_span-all,span-all]">${message}</span></span>`;
  }

  private packageStaleIcon(path: string): string {
    const documentation = this.packageDocs.get(path);
    if (documentation?.version === undefined) return "";
    return this.staleIcon(documentation, this.lastChanges.packages.get(path));
  }

  private memberStaleIcon(
    path: string,
    category: MemberChange["category"],
    name: string,
  ): string {
    const member = { category, name };
    return this.staleIcon(
      this.memberDocs.get(path)?.get(name),
      this.lastChanges.member(path, member),
      this.lastChanges.memberAdded(path, member) ??
        this.lastChanges.added.get(path),
      this.typeDocs.get(path)?.version,
    );
  }

  private changeLink(
    transition: Transition | undefined,
    path: string,
    member?: Pick<MemberChange, "category" | "name">,
    label = "Last changed in",
  ): string {
    if (!transition) return "";
    return `<a class="${LINK_DECORATION} ${FOCUS}" title="${
      esc(`${label} ${transition.to}`)
    }" href="${esc(lastChangeUrl(transition, path, member))}">${
      esc(transition.to)
    }</a>`;
  }

  private versionCell(
    transition: Transition | undefined,
    path: string,
    member?: Pick<MemberChange, "category" | "name">,
  ): string {
    return `<td class="${DIM_CELL} text-right">${
      this.changeLink(transition, path, member)
    }</td>`;
  }

  private typeHistory(path: string): string {
    const added = this.lastChanges.added.get(path);
    const last = this.lastChanges.types.get(path);
    const parts: string[] = [];
    if (added) {
      parts.push(
        `Added in ${this.changeLink(added, path, undefined, "Added in")}`,
      );
    }
    if (last && last.to !== added?.to) {
      parts.push(`Last changed in ${this.changeLink(last, path)}`);
    }
    return parts.length
      ? `<p class="mb-3.5 text-sm ${MUTED}">${parts.join(" · ")}</p>`
      : "";
  }

  private memberVersionCell(
    path: string,
    category: MemberChange["category"],
    name: string,
  ): string {
    const member = { category, name };
    return this.versionCell(
      this.lastChanges.member(path, member),
      path,
      member,
    );
  }

  public home(): Page {
    const sizes = this.meta.pk
      .map((p, i): [string, number] => [p, this.pkgTypes[i].length])
      .sort((a, b) => b[1] - a[1]);
    const native = sizes.filter(([p]) => isNative(p));
    const other = sizes.filter(([p]) => !isNative(p));
    const structs = this.types.filter((c) => c.kind === Kind.Struct).length;
    const enums = this.types.filter((c) => c.kind === Kind.Enum).length;
    const stats: [number, string][] = [
      [this.types.length - structs - enums, "classes"],
      [structs, "structs"],
      [enums, "enums"],
      [this.meta.counts.fields, "fields"],
      [this.meta.counts.methods, "methods"],
      [this.meta.counts.values, "enum values"],
    ];
    return {
      title: "",
      description:
        `Reference for The Isle: Evrima’s dedicated server, covering Unreal Engine classes, structs, enums, fields, and methods extracted using UE4SS.`,
      indexable: true,
      icon: "E",
      crumbs: [],
      card: cardFrame(
        this.name,
        this.version,
        '<rect x="0" y="30" width="32" height="32" rx="6" fill="#e3e9f2"/>' +
          '<g transform="translate(6 37)" fill="none" stroke="#5b6678" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3C7 0 3 0 1 1.5V17c3-1.5 6-1 9 2 3-3 6-3.5 9-2V1.5C17 0 13 0 10 3Z"/><path d="M10 3v16"/></g>' +
          '<text x="42" y="55" fill="#000" font-family="Arial, sans-serif" font-size="25" font-weight="700">The Isle: Evrima Object Reference</text>' +
          '<text x="42" y="80" fill="#5b6678" font-family="Arial, sans-serif" font-size="16">Explore types, inheritance, fields, and method signatures,</text>' +
          '<text x="42" y="101" fill="#5b6678" font-family="Arial, sans-serif" font-size="16">and compare declarations across server versions.</text>' +
          stats.map(([n, text], i) =>
            `<text x="${
              i * 94
            }" y="154" fill="#000" font-family="Arial, sans-serif" font-size="20" font-weight="500">${
              n.toLocaleString("en-US")
            }</text>` +
            `<text x="${
              i * 94
            }" y="174" fill="#5b6678" font-family="Arial, sans-serif" font-size="13">${
              esc(text)
            }</text>`
          ).join(""),
      ),
      main:
        `<div class="max-w-2xl text-pretty"><h1 class="mb-3.5 font-serif text-3xl font-bold">${
          esc(this.name)
        }</h1>` +
        `<p class="my-4 font-serif">Reference for the Unreal Engine classes, structs, enums, fields, and methods exposed by The&nbsp;Isle:&nbsp;Evrima’s dedicated server, generated from a UE4SS object dump of version ${
          esc(this.version)
        }.</p>` +
        `<p class="my-4 font-serif">Types are organised into their respective Unreal Engine packages. Game-specific declarations can be found in <a class="whitespace-nowrap ${LINK}" href="${
          esc(pkgUrl("/Script/TheIsle"))
        }">/Script/TheIsle</a>. Browse the packages below or search for individual types and members.</p></div>` +
        `<div class="mt-3 mb-2 flex flex-wrap gap-x-7 gap-y-2 text-sm"><span><b class="block text-xl">${
          (this.types.length - structs - enums).toLocaleString()
        }</b>classes</span>` +
        `<span><b class="block text-xl">${structs.toLocaleString()}</b>structs</span>` +
        `<span><b class="block text-xl">${enums.toLocaleString()}</b>enums</span>` +
        `<span><b class="block text-xl">${this.meta.counts.fields.toLocaleString()}</b>fields</span>` +
        `<span><b class="block text-xl">${this.meta.counts.methods.toLocaleString()}</b>methods</span>` +
        `<span><b class="block text-xl">${this.meta.counts.values.toLocaleString()}</b>enum values</span></div>` +
        this.pkgTable("Native packages", native) +
        (other.length ? this.pkgTable("Other packages", other) : ""),
    };
  }

  private pkgTable(title: string, list: [string, number][]): string {
    const showVersions = list.some(([p]) => this.lastChanges.packages.has(p));
    return `<h2 class="${HEADING}">${title} (${list.length})</h2><div class="${BOX}"><table class="w-full font-mono text-sm">` +
      list
        .map(([p, n]) => {
          const description = this.packageDocs.get(p);
          return `<tr class="${ROW}"><td class="${CELL} w-px whitespace-nowrap"><a class="${LINK}" href="${
            esc(pkgUrl(p))
          }">${esc(label(p))}</a></td>` +
            descriptionCell(description?.summary, this.packageStaleIcon(p)) +
            `${
              showVersions
                ? this.versionCell(this.lastChanges.packages.get(p), p)
                : ""
            }<td class="${DIM_CELL}">${n.toLocaleString()}</td></tr>`;
        })
        .join("") +
      "</table></div>";
  }

  public notFound(): Page {
    return {
      title: "Page not found",
      description: "",
      indexable: false,
      icon: "E",
      crumbs: [],
      card: null,
      main:
        `<h1 class="mb-3.5 font-serif text-3xl font-bold">Page not found</h1><p class="my-4 max-w-2xl font-serif">The requested page does not exist or may have been removed. <a class="${LINK}" href=".">Return to the overview</a> or search for a type or member.</p>`,
    };
  }

  public pkg(i: number): Page {
    const pkg = this.meta.pk[i];
    const description = this.packageDocs.get(pkg);
    const list = this.pkgTypes[i];
    const showVersions = list.some((c) => this.lastChanges.types.has(c.path));
    const structs = list.filter((c) => c.kind === Kind.Struct).length;
    const enums = list.filter((c) => c.kind === Kind.Enum).length;
    return {
      title: `${label(pkg)} package`,
      description: description?.summaryText
        ? metadataDescription(
          description.summaryText,
          `Package ${label(pkg)}. The Isle: Evrima.`,
        )
        : `Classes, structs, and enums in the ${
          label(pkg)
        } package of ${this.game}.`,
      indexable: true,
      icon: "P",
      crumbs: [[this.name, ""], [label(pkg), pkgUrl(pkg)]],
      card: this.card("P", "Package", label(pkg), "", "", [
        [list.length - structs - enums, "classes"],
        [structs, "structs"],
        [enums, "enums"],
      ]),
      main:
        `<div class="wrap-anywhere font-mono text-sm ${MUTED}">Package</div><h1 data-declaration-path="${
          esc(pkg)
        }" data-declaration-kind="P" class="mb-3.5 font-serif text-3xl font-bold">${
          esc(label(pkg))
        }</h1>` +
        `<div data-wiki-description data-wiki-last-change="${
          esc(this.lastChanges.packages.get(pkg)?.to ?? "")
        }">` +
        (description?.html
          ? `<div data-wiki-description-content class="my-4">${
            withStaleIcon(
              `<div class="${DOCS_PROSE}">${description.html}</div>`,
              this.packageStaleIcon(pkg),
            )
          }</div>`
          : "") +
        "<!--wiki-edit--></div>" +
        `<h2 class="${HEADING}">Classes, structs and enums (${list.length.toLocaleString()})</h2><div class="${BOX}"><table class="w-full font-mono text-sm">` +
        list
          .map((c) => {
            const description = this.typeDocs.get(c.path);
            return `<tr class="${ROW}"><td class="${TYPE_CELL}">${
              KINDS[c.kind].name
            }</td><td class="${CELL} w-px whitespace-nowrap">${
              this.link(c)
            }</td>` +
              descriptionCell(
                description?.summary,
                this.staleIcon(
                  description,
                  this.lastChanges.declarations.get(c.path),
                  this.lastChanges.added.get(c.path),
                ),
              ) +
              (showVersions
                ? this.versionCell(this.lastChanges.types.get(c.path), c.path)
                : "") +
              "</tr>";
          })
          .join("") +
        "</table></div>",
    };
  }

  public type(c: TypeEntry): Page {
    const ancestors: TypeEntry[] = [];
    for (
      let a: TypeEntry | undefined = this.types[c.sup];
      a && ancestors.length < 64;
      a = this.types[a.sup]
    ) {
      ancestors.push(a);
    }
    const mm = this.membersOf(c);
    const chain = [...ancestors].reverse();
    chain.push(c);
    const tree = chain
      .map((a, i) =>
        (i ? `${"   ".repeat(i - 1)}└─ ` : "") +
        (a === c ? `<b>${esc(a.name)}</b>` : this.link(a))
      )
      .join("\n");
    const kids = this.children.get(c.i) || [];
    const pkg = this.meta.pk[c.pk];
    let h =
      `<div class="wrap-anywhere font-mono text-sm ${MUTED}"><a class="${LINK}" href="${
        esc(pkgUrl(pkg))
      }">${esc(label(pkg))}</a></div>`;
    const description = this.typeDocs.get(c.path);
    const preview = {
      kind: KINDS[c.kind].name,
      name: c.name,
      parent: this.types[c.sup]?.name,
      summary: description?.summaryText,
    };
    h +=
      `<h1 data-declaration-path="${esc(c.path)}" data-declaration-kind="${
        KINDS[c.kind].letter
      }" data-declaration-preview="${
        esc(JSON.stringify(preview))
      }" class="mb-3.5 font-serif text-3xl font-bold">${
        cap(KINDS[c.kind].name)
      } ${esc(c.name)}</h1>` +
      this.typeHistory(c.path) +
      `<pre class="overflow-auto border border-steel-500 bg-steel-50 px-3.5 py-2.5 font-mono text-sm dark:border-ink-500 dark:bg-ink-900">${tree}</pre>`;
    if (kids.length) {
      h += `<div class="my-2.5 max-w-2xl font-serif text-sm"><b>${
        c.kind === Kind.Struct ? "Child structs" : "Direct subclasses"
      }:</b> ${kids.slice(0, 60).map((k) => this.link(k)).join(", ")}`;
      h += kids.length > 60 ? ` and ${kids.length - 60} more</div>` : "</div>";
    }
    h += `<div data-wiki-description data-wiki-last-change="${
      esc(this.lastChanges.declarations.get(c.path)?.to ?? "")
    }" data-wiki-added="${esc(this.lastChanges.added.get(c.path)?.to ?? "")}">`;
    if (description?.html) {
      h += `<div data-wiki-description-content class="my-4">${
        withStaleIcon(
          `<div class="${DOCS_PROSE}">${description.html}</div>`,
          this.staleIcon(
            description,
            this.lastChanges.declarations.get(c.path),
            this.lastChanges.added.get(c.path),
          ),
        )
      }</div>`;
    }
    h += "<!--wiki-edit--></div>";
    const memberDocs = this.memberDocs.get(c.path);
    if (mm.properties.length) {
      const showDocs = mm.properties.some(({ name }) =>
        memberDocs?.get(name)?.summary
      );
      const showVersions = mm.properties.some(({ name }) =>
        this.lastChanges.member(c.path, { category: "field", name })
      );
      h +=
        `<h2 class="${HEADING}">Field summary</h2><div class="${BOX}"><table data-wiki-summaries="field" class="w-full font-mono text-sm">${
          mm.properties
            .map(
              (p) => {
                const { name: n, offset: o } = p;
                return `<tr data-wiki-summary-member="${
                  esc(n)
                }" class="${ROW}"><td class="${TYPE_CELL}">${
                  this.tstr(p)
                }</td>` +
                  `<td class="${CELL}${
                    showDocs ? " w-px whitespace-nowrap" : ""
                  }"><a data-symbol-preview class="${MEMBER_LINK}" href="${
                    esc(typeUrl(c.path, n))
                  }">${esc(n)}</a></td>${
                    showDocs
                      ? descriptionCell(
                        memberDocs?.get(n)?.summary,
                        this.memberStaleIcon(c.path, "field", n),
                      )
                      : ""
                  }${
                    showVersions
                      ? this.memberVersionCell(c.path, "field", n)
                      : ""
                  }<td class="${DIM_CELL}">${this.hex(o)}</td></tr>`;
              },
            )
            .join("")
        }</table></div>`;
    }
    if (mm.functions.length) {
      const showDocs = mm.functions.some(({ name }) =>
        memberDocs?.get(name)?.summary
      );
      const showVersions = mm.functions.some(({ name }) =>
        this.lastChanges.member(c.path, { category: "method", name })
      );
      h +=
        `<h2 class="${HEADING}">Method summary</h2><div class="${BOX}"><table data-wiki-summaries="method" class="w-full font-mono text-sm">${
          mm.functions
            .map(
              (fn) => {
                const n = fn.name, r = returnProperty(fn), ps = parameters(fn);
                return `<tr data-wiki-summary-member="${
                  esc(`${n}()`)
                }" class="${ROW}"><td class="${TYPE_CELL}">${
                  r ? this.tstr(r) : "void"
                }</td>` +
                  `<td class="${CELL}"><a data-symbol-preview class="${MEMBER_LINK}" href="${
                    esc(typeUrl(c.path, `${n}()`))
                  }">${esc(n)}</a>` +
                  `(${
                    ps.map((p) => `${this.tstr(p)} ${esc(p.name)}`).join(", ")
                  })</td>${
                    showDocs
                      ? descriptionCell(
                        memberDocs?.get(n)?.summary,
                        this.memberStaleIcon(c.path, "method", n),
                      )
                      : ""
                  }${
                    showVersions
                      ? this.memberVersionCell(c.path, "method", n)
                      : ""
                  }</tr>`;
              },
            )
            .join("")
        }</table></div>`;
    }
    if (mm.names?.length) {
      const showDocs = mm.names.some(([name]) =>
        memberDocs?.get(name)?.summary
      );
      const showVersions = mm.names.some(([name]) =>
        this.lastChanges.member(c.path, { category: "value", name })
      );
      h +=
        `<h2 class="${HEADING}">Values</h2><div class="${BOX}"><table data-wiki-summaries="value" class="w-full font-mono text-sm">${
          mm.names
            .map(
              ([n, v]) =>
                `<tr data-wiki-summary-member="${
                  esc(n)
                }" class="${ROW}"><td class="${TYPE_CELL}">${
                  esc(v)
                }</td><td class="${CELL}${
                  showDocs ? " w-px whitespace-nowrap" : ""
                }"><a data-symbol-preview class="${MEMBER_LINK}" href="${
                  esc(typeUrl(c.path, n))
                }">${esc(n)}</a></td>${
                  showDocs
                    ? descriptionCell(
                      memberDocs?.get(n)?.summary,
                      this.memberStaleIcon(c.path, "value", n),
                    )
                    : ""
                }${
                  showVersions ? this.memberVersionCell(c.path, "value", n) : ""
                }</tr>`,
            )
            .join("")
        }</table></div>`;
    }
    if (!mm.properties.length && !mm.functions.length && !mm.names?.length) {
      h +=
        `<p class="my-4 max-w-2xl font-serif ${MUTED}">No members declared directly on this type.</p>`;
    }
    const parent = this.types[c.sup];
    const kind = KINDS[c.kind].name;
    const stats: [number, string][] = c.kind === Kind.Enum
      ? [[mm.names?.length ?? 0, "values"]]
      : [[mm.properties.length, "fields"]];
    if (c.kind === Kind.Class || mm.functions.length) {
      stats.push([mm.functions.length, "methods"]);
    }
    return {
      title: `${c.name} ${kind} (${pkg})`,
      description: description?.summaryText
        ? metadataDescription(
          description.summaryText,
          `${cap(kind)}${pkg ? ` in ${pkg}` : ""}${
            parent ? `, extending ${parent.name}` : ""
          }. The Isle: Evrima.`,
        )
        : `Reference for the ${c.name} ${kind}${pkg ? ` in ${pkg}` : ""}${
          parent ? `, extending ${parent.name}` : ""
        }, as exposed by ${this.game}.`,
      indexable: !!description?.html ||
        mm.properties.length + mm.functions.length + (mm.names?.length ?? 0) >
          0,
      icon: KINDS[c.kind].letter,
      crumbs: [
        [this.name, ""],
        [label(pkg), pkgUrl(pkg)],
        [c.name, typeUrl(c.path)],
      ],
      card: this.card(
        KINDS[c.kind].letter,
        cap(KINDS[c.kind].name),
        c.name,
        pkg,
        parent ? parent.name : "",
        stats,
      ),
      main: h + this.inherited(ancestors) +
        this.memberDetails(c, mm, memberDocs),
    };
  }

  private memberDetails(
    c: TypeEntry,
    members: Members,
    docs: Map<string, MemberDocumentation> | undefined,
  ): string {
    const link = (name: string, id: string) =>
      `<a data-symbol-preview class="${MEMBER} text-base" href="${
        esc(typeUrl(c.path, id))
      }">${esc(name)}</a>`;
    const entry = (
      name: string,
      id: string,
      signature: string,
      category: MemberChange["category"],
      { offset, sections = "" }: { offset?: number; sections?: string } = {},
    ) => {
      const documentation = docs?.get(name);
      const detail = documentation?.detail ?? documentation?.summary;
      const member = { category, name };
      const added = this.lastChanges.memberAdded(c.path, member);
      const last = this.lastChanges.member(c.path, member);
      const metadata: string[] = [];
      if (added) {
        metadata.push(
          `Added in ${this.changeLink(added, c.path, member, "Added in")}`,
        );
      }
      if (last && last.to !== added?.to) {
        metadata.push(
          `Last changed in ${this.changeLink(last, c.path, member)}`,
        );
      }
      const body =
        (detail ? `<div class="${DOCS_PROSE}">${detail}</div>` : "") + sections;
      return `<section id="${
        esc(id)
      }" data-wiki-member="${category}" data-wiki-last-change="${
        esc(last?.to ?? "")
      }" data-wiki-added="${
        esc(added?.to ?? this.lastChanges.added.get(c.path)?.to ?? "")
      }" class="group rounded-md border border-steel-500 dark:border-ink-500">` +
        `<header class="${
          body
            ? "rounded-t-md border-b border-steel-500 dark:border-ink-500"
            : "rounded-md"
        } bg-steel-100 px-3 py-2.5 dark:bg-ink-800">` +
        `<div class="flex items-start gap-3"><h3 class="min-w-0 font-mono text-sm wrap-anywhere">${signature}</h3>` +
        (offset !== undefined
          ? `<span class="ml-auto shrink-0 font-mono text-xs ${MUTED}" title="Offset">${
            this.hex(offset)
          }</span>`
          : "") +
        "</div>" +
        (metadata.length
          ? `<p class="mt-1 font-mono text-sm ${MUTED}">${
            metadata.join(" · ")
          }</p>`
          : "") +
        "</header>" +
        (body
          ? `<div data-wiki-member-body class="px-3 py-3 [&>:first-child]:mt-0">${
            withStaleIcon(
              body,
              this.memberStaleIcon(c.path, category, name),
              !detail,
            )
          }</div>`
          : "") +
        "</section>";
    };
    const group = (title: string, entries: string[]) =>
      entries.length
        ? `<h2 class="mt-8 mb-4 border-b border-steel-500 pb-2 font-serif text-xl font-bold dark:border-ink-500">${title}</h2><div class="space-y-5">${
          entries.join("")
        }</div>`
        : "";

    const fields: string[] = [];
    for (const p of members.properties) {
      const { name, offset } = p;
      fields.push(
        entry(name, name, `${this.tstr(p)} ${link(name, name)}`, "field", {
          offset,
        }),
      );
    }
    const methods: string[] = [];
    for (const fn of members.functions) {
      const name = fn.name,
        returns = returnProperty(fn),
        params = parameters(fn);
      const id = `${name}()`;
      const signature = `${returns ? this.tstr(returns) : "void"} ${
        link(name, id)
      }(${params.map((p) => `${this.tstr(p)} ${esc(p.name)}`).join(", ")})`;
      const documentation = docs?.get(name);
      let sections = "";
      if (documentation?.params?.size) {
        const entries = params.flatMap((p) => {
          const param = p.name;
          const description = documentation.params?.get(param);
          return description
            ? [
              `<div><dt class="font-mono text-sm wrap-anywhere">${
                this.tstr(p)
              } <b>${esc(param)}</b></dt>` +
              `<dd class="mt-1 ml-4 ${DOCS_PROSE}">${description}</dd></div>`,
            ]
            : [];
        });
        if (entries.length) {
          sections +=
            `<h4 class="mt-3 mb-1 text-sm font-bold">Params</h4><dl class="space-y-2">${
              entries.join("")
            }</dl>`;
        }
      }
      if (returns && documentation?.returns) {
        sections +=
          `<h4 class="mt-3 mb-1 text-sm font-bold wrap-anywhere">Returns <span class="ml-2 font-mono font-normal">${
            this.tstr(returns)
          }</span></h4>` +
          `<div class="ml-4 ${DOCS_PROSE}">${documentation.returns}</div>`;
      }
      methods.push(entry(name, id, signature, "method", { sections }));
    }
    const values: string[] = [];
    for (const [name, value] of members.names ?? []) {
      values.push(
        entry(name, name, `${link(name, name)} = ${esc(value)}`, "value"),
      );
    }
    return group("Field details", fields) + group("Method details", methods) +
      group("Value details", values);
  }

  private card(
    icon: Icon,
    kind: string,
    name: string,
    pkg: string,
    parent: string,
    stats: [number, string][],
  ): string {
    const cut = (s: string, n: number) =>
      s.length > n ? `${s.slice(0, n - 1)}…` : s;
    const mono = "ui-monospace, Menlo, Consolas, monospace";
    const grey = "#5b6678";
    return cardFrame(
      this.name,
      this.version,
      (pkg
        ? `<text y="12" fill="#0a4ea3" font-family="${mono}" font-size="14">${
          esc(cut(pkg, 64))
        }</text>`
        : "") +
        `<rect width="32" height="32" y="30" fill="#e3e9f2" rx="6"/>` +
        `<text x="16" y="55" fill="${grey}" font-family="${mono}" font-size="24" font-weight="700" text-anchor="middle">${icon}</text>` +
        `<text x="42" y="55" fill="#000" font-family="Arial, sans-serif" font-size="25" font-weight="700">${kind} <tspan font-family="${mono}">${
          esc(cut(name, 28))
        }</tspan></text>` +
        (parent
          ? `<text x="42" y="80" fill="${grey}" font-family="Arial, sans-serif" font-size="16">extends <tspan font-family="${mono}">${
            esc(cut(parent, 46))
          }</tspan></text>`
          : ""),
      stats
        .map(([n, text], i) =>
          `<text x="${
            i * 60
          }" fill="#000" font-size="20" font-weight="500">${n.toLocaleString()}</text><text x="${
            i * 60
          }" y="20" fill="${grey}" font-size="13">${text}</text>`
        )
        .join(""),
    );
  }

  private get game(): string {
    return `The Isle: Evrima’s dedicated server version ${this.version}`;
  }

  private membersOf(c: TypeEntry): Members {
    return this.members[c.i] ?? { properties: [], functions: [] };
  }

  private hex(n: number): string {
    return `0x${n.toString(16).toUpperCase()}`;
  }

  private link(c: TypeEntry): string {
    return `<a data-symbol-preview class="${LINK}" href="${
      esc(typeUrl(c.path))
    }">${esc(c.name)}</a>`;
  }

  private tstr(p: JMapProperty): string {
    return propertyType(p, (path) => {
      const c = this.byPath.get(path);
      return c ? this.link(c) : esc(path.slice(path.lastIndexOf(".") + 1));
    }, esc);
  }

  private inherited(ancestors: TypeEntry[]): string {
    let h = "";
    for (const a of ancestors) {
      const mm = this.membersOf(a);
      if (!mm.properties.length && !mm.functions.length) continue;
      const names = (list: { name: string }[], suffix: string) =>
        list
          .map((x) =>
            `<a data-symbol-preview class="${LINK_DECORATION}" href="${
              esc(typeUrl(a.path, x.name + suffix))
            }">${esc(x.name)}</a>`
          )
          .join(", ");
      h +=
        `<details class="my-2 text-sm"><summary class="cursor-pointer font-semibold ${FOCUS}">Inherited from ${
          esc(a.name)
        } (${plural(mm.properties.length, "field")}, ${
          plural(mm.functions.length, "method")
        })</summary>` +
        (mm.properties.length
          ? `<p class="wrap-anywhere my-1.5 ml-3.5 font-mono"><b>Fields:</b> ${
            names(mm.properties, "")
          }</p>`
          : "") +
        (mm.functions.length
          ? `<p class="wrap-anywhere my-1.5 ml-3.5 font-mono"><b>Methods:</b> ${
            names(mm.functions, "()")
          }</p>`
          : "") +
        "</details>";
    }
    return h
      ? `<h2 class="${HEADING}">Inherited members</h2><div class="${BOX} px-2.5 py-1.5 ${LINKS}">${h}</div>`
      : "";
  }
}
