import MarkdownIt, { type Env } from "markdown-it";
import { wikiMath } from "./wiki-math.ts";
import { esc } from "./shared.ts";
import {
  markWikiSymbols,
  type ResolveSymbol,
  type SymbolLink,
} from "./wiki-symbol-links.ts";

export interface WikiEditTarget {
  title: string;
  package: string;
  path?: string;
}

export interface WikiEditData extends WikiEditTarget {
  source: string;
  exists: boolean;
}

const markdown = new MarkdownIt({ html: false }).use(wikiMath);
markdown.validateLink = (href) => {
  if (!/^https?:\/\//i.test(href)) return false;
  try {
    const url = new URL(href);
    return !url.username && !url.password;
  } catch {
    return false;
  }
};
markdown.renderer.rules.image = () => "";

interface DraftRenderEnvironment extends Env {
  resolve?: ResolveSymbol;
  previewAttribute?: (href: string) => string;
}
markdown.core.ruler.after("inline", "wiki_symbols", (state) => {
  const env = state.env as DraftRenderEnvironment;
  if (env.resolve) markWikiSymbols(state.tokens, env.resolve);
});
const renderCode = markdown.renderer.rules.code_inline!;
markdown.renderer.rules.code_inline = (
  tokens,
  index,
  options,
  environment,
  renderer,
) => {
  const link = tokens[index].meta as SymbolLink | null;
  if (!link) return renderCode(tokens, index, options, environment, renderer);
  const env = environment as DraftRenderEnvironment;
  return `<a href="${esc(link.href)}"${
    env.previewAttribute?.(link.href) ?? ""
  }><code>${esc(link.label)}</code></a>`;
};
markdown.renderer.rules.link_open = (
  tokens,
  index,
  options,
  _env,
  renderer,
) => {
  const token = tokens[index];
  const href = token.attrGet("href");
  const external = typeof href === "string" &&
    new URL(href).origin !== globalThis.location?.origin;
  token.attrSet("rel", external ? "ugc nofollow noopener" : "ugc nofollow");
  if (external) token.attrSet("target", "_blank");
  return renderer.renderToken(tokens, index, options);
};

// Do not silently drop unsupported source when opening a rich editor.
// Markdown is the editor's native format; the wiki remains the authority.
export function validateEditorMarkdown(source: string): void {
  const parser = new MarkdownIt({ html: true }).use(wikiMath);
  parser.validateLink = () => true;
  const visit = (tokens: ReturnType<typeof parser.parse>) => {
    for (const token of tokens) {
      if (
        token.type === "image" || token.type === "html_inline" ||
        token.type === "html_block"
      ) {
        throw new Error(
          "This section contains HTML or images. Edit it directly on GitHub.",
        );
      }
      if (token.type === "link_open") {
        const href = token.attrGet("href") ?? "";
        if (typeof href !== "string" || !markdown.validateLink(href)) {
          throw new Error("Only HTTP(S) links are supported in documentation.");
        }
      }
      if (token.children) visit(token.children);
    }
  };
  visit(parser.parse(source, {}));
}
interface Section {
  name: string;
  start: number;
  end: number;
  headingStart: number;
  version?: string;
}

const declarationVersion = (source: string) =>
  /^\s*Version:[ \t]*([^\r\n]*)\r?\n?/.exec(source);

// The wiki parser treats only top-level H2 headings as member boundaries.
// Markdown token maps avoid mistaking headings inside fences or lists for members.
export function wikiSections(source: string) {
  const version = declarationVersion(source);
  const start = version?.[0].length ?? 0;
  const body = source.slice(start);
  const offsets = [start];
  for (const match of body.matchAll(/\r\n|\n|\r/g)) {
    offsets.push(start + match.index + match[0].length);
  }
  const at = (line: number) => offsets[line] ?? source.length;
  const tokens = markdown.parse(body, {});
  const sections: Section[] = [];
  let end = source.length;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (
      token.type !== "heading_open" || token.tag !== "h2" ||
      token.level !== 0 || !token.map
    ) continue;
    const heading = tokens[i + 1].content.trim();
    const suffix = /^(.*?)\s+\(([^()]*)\)$/.exec(heading);
    const boundary = at(token.map[0]);
    if (sections.length) sections.at(-1)!.end = boundary;
    else end = boundary;
    sections.push({
      name: suffix ? suffix[1].trim() : heading,
      start: at(token.map[1]),
      end: source.length,
      headingStart: boundary,
      version: suffix?.[2].trim(),
    });
  }
  return {
    declaration: {
      name: "",
      start,
      end,
      headingStart: 0,
      version: version?.[1].trim(),
    },
    sections,
  };
}

export function fragmentOf(
  source: string,
  member: string | null,
  isPackage: boolean,
  structure?: ReturnType<typeof wikiSections>,
) {
  if (isPackage) {
    const version = declarationVersion(source);
    return source.slice(version?.[0].length ?? 0).trim();
  }
  const { declaration, sections } = structure ?? wikiSections(source);
  const matches = member === null
    ? [declaration]
    : sections.filter((section) => section.name === member);
  if (matches.length > 1) {
    throw new Error(
      "This member has duplicate wiki headings. Resolve them on GitHub first.",
    );
  }
  return matches.length
    ? source.slice(matches[0].start, matches[0].end).trim()
    : "";
}

export function replaceFragment(
  source: string,
  member: string | null,
  isPackage: boolean,
  replacement: string,
): string {
  const text = replacement.trim();
  if (member === null && /^\s*Version:/.test(text)) {
    throw new Error(
      "Version markers are maintained separately from the description.",
    );
  }
  // H2 is reserved for member names; do not allow an edit to create a section
  // accidentally. The package parser has no such restriction.
  if (!isPackage && wikiSections(text).sections.length) {
    throw new Error("Level-two headings are reserved for member names.");
  }
  if (isPackage) {
    const version = declarationVersion(source);
    const prefix = version?.[0] ?? "";
    return prefix + (prefix && text && !prefix.endsWith("\n") ? "\n" : "") +
      (text ? text + "\n" : "");
  }
  const { declaration, sections } = wikiSections(source);
  const matches = member === null
    ? [declaration]
    : sections.filter((section) => section.name === member);
  if (matches.length > 1) {
    throw new Error(
      "This member has duplicate wiki headings. Resolve them on GitHub first.",
    );
  }
  if (!matches.length) {
    if (!text) return source;
    const heading = `## ${member}\n`;
    if (wikiSections(heading).sections[0]?.name !== member) {
      throw new Error(
        "This member name cannot be represented safely as a wiki heading.",
      );
    }
    return source + (source
      ? source.endsWith("\n\n") ? "" : source.endsWith("\n") ? "\n" : "\n\n"
      : "") +
      heading + "\n" + text + "\n";
  }
  const { start, end, headingStart } = matches[0];
  // An undocumented member has no wiki section, including no version heading.
  if (member !== null && !text) {
    return source.slice(0, headingStart) + source.slice(end);
  }
  const prefix = source.slice(0, start);
  const suffix = source.slice(end);
  const before = !prefix || prefix.endsWith("\n\n")
    ? ""
    : prefix.endsWith("\n")
    ? "\n"
    : "\n\n";
  return prefix +
    (text
      ? before + text + "\n" + (suffix ? "\n" : "")
      : suffix
      ? before
      : "") +
    suffix;
}

// Read the explicit marker; an unversioned member inherits the declaration version.
export function versionOf(
  source: string,
  member: string | null,
  structure?: ReturnType<typeof wikiSections>,
): string {
  if (member === null) return declarationVersion(source)?.[1].trim() ?? "";
  return (structure ?? wikiSections(source)).sections.find((section) =>
    section.name === member
  )?.version ?? "";
}

export function replaceVersion(
  source: string,
  member: string | null,
  version: string,
): string {
  if (/[\r\n()]/.test(version)) {
    throw new Error("Invalid documentation version.");
  }
  if (versionOf(source, member) === version) return source;
  if (member === null) {
    const prefix = declarationVersion(source);
    const body = source.slice(prefix?.[0].length ?? 0);
    return (version ? `Version: ${version}\n${prefix ? "" : "\n"}` : "") + body;
  }
  const matches = wikiSections(source).sections.filter((section) =>
    section.name === member
  );
  if (matches.length !== 1) {
    throw new Error("Add member documentation before setting its version.");
  }
  const { headingStart, start } = matches[0];
  const heading = `## ${member}${version ? ` (${version})` : ""}\n`;
  const parsed = wikiSections(heading).sections[0];
  if (parsed?.name !== member || (parsed.version ?? "") !== version) {
    throw new Error("Invalid member version heading.");
  }
  return source.slice(0, headingStart) + heading + source.slice(start);
}

/** Heading structure belongs to the wiki format, not editable prose. */
export function validateProse(source: string): void {
  validateEditorMarkdown(source);
  if (
    markdown.parse(source, {}).some((token) => token.type === "heading_open")
  ) {
    throw new Error(
      "Headings are reserved for the wiki structure. Edit existing headings on GitHub.",
    );
  }
}

export interface MethodField {
  kind: "description" | "parameter" | "returns";
  name?: string;
  content: string;
}

/** Separate editable prose from the wiki's structural headings and parameter names. */
export function methodFields(
  fragment: string,
  names: readonly string[],
  hasReturns: boolean,
) {
  const tokens = markdown.parse(fragment, {});
  const offsets = [0];
  for (const match of fragment.matchAll(/\r\n|\n|\r/g)) {
    offsets.push(match.index + match[0].length);
  }
  const at = (line: number) => offsets[line] ?? fragment.length;
  const sections: { name: string; start: number; body: number; end: number }[] =
    [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (
      token.type !== "heading_open" || token.tag !== "h3" ||
      token.level !== 0 || !token.map
    ) continue;
    const name = tokens[i + 1].content.trim();
    if (name !== "Params" && name !== "Returns") continue;
    if (sections.some((section) => section.name === name)) {
      throw new Error(
        `Duplicate ${name} sections. Resolve them on GitHub first.`,
      );
    }
    const start = at(token.map[0]);
    if (sections.length) sections.at(-1)!.end = start;
    sections.push({
      name,
      start,
      body: at(token.map[1]),
      end: fragment.length,
    });
  }
  const description: MethodField = {
    kind: "description",
    content: fragment.slice(0, sections[0]?.start ?? fragment.length).trim(),
  };
  const params = sections.find(({ name }) => name === "Params");
  const returns = sections.find(({ name }) => name === "Returns");
  const existing = new Map<string, { content: string; raw: string }>();
  if (params) {
    const body = fragment.slice(params.body, params.end);
    const lines = body.split(/\r\n|\n|\r/);
    const parsed = markdown.parse(body, {});
    for (let i = 0; i < parsed.length; i++) {
      const token = parsed[i];
      if (
        token.level === 0 && token.type !== "bullet_list_open" &&
        token.type !== "bullet_list_close"
      ) {
        throw new Error(
          "Params must be an unordered list. Resolve this section on GitHub first.",
        );
      }
      if (token.type !== "list_item_open" || token.level !== 1 || !token.map) {
        continue;
      }
      const identifier = parsed[i + 2]?.children?.[0];
      const [first, end] = token.map;
      // Preserve the original list item for unchanged parameters. Refuse unusual
      // prefixes instead of guessing where the parameter identifier ends.
      const prefix = /^( {0,3}[-+*] {1,4})(`+)(.*?)\2(?:[ \t]+|$)/.exec(
        lines[first],
      );
      if (
        parsed[i + 1]?.type !== "paragraph_open" ||
        identifier?.type !== "code_inline" ||
        !prefix || prefix[3] !== identifier.content ||
        existing.has(identifier.content)
      ) {
        throw new Error(
          "Unsupported or duplicate parameter entry. Resolve it on GitHub first.",
        );
      }
      const indent = prefix[1].length;
      const continuation = lines.slice(first + 1, end).map((line) =>
        line.startsWith(" ".repeat(indent)) ? line.slice(indent) : line
      );
      const content = [lines[first].slice(prefix[0].length), ...continuation]
        .join("\n").trim();
      existing.set(identifier.content, {
        content,
        raw: lines.slice(first, end).join("\n").trimEnd(),
      });
    }
  }
  // Old parameter names remain visible and editable/removable; never discard
  // documentation just because a signature changed in the current dump.
  const parameters: MethodField[] = [...new Set([...names, ...existing.keys()])]
    .map((name) => ({
      kind: "parameter",
      name,
      content: existing.get(name)?.content ?? "",
    }));
  const result: MethodField | undefined = hasReturns || returns
    ? {
      kind: "returns",
      content: returns ? fragment.slice(returns.body, returns.end).trim() : "",
    }
    : undefined;
  const fields = [description, ...parameters, ...(result ? [result] : [])];
  const original = fields.map(({ content }) => content);
  const unchanged = (field: MethodField) =>
    field.content.trim() === original[fields.indexOf(field)].trim();
  function serialise(): string {
    if (fields.every(unchanged)) return fragment;
    if (fields.every((field) => !field.content.trim())) return "";
    const output = [description.content.trim()];
    const sectionText = new Map<string, string>();
    if (params && parameters.every(unchanged)) {
      sectionText.set(
        "Params",
        fragment.slice(params.start, params.end).trim(),
      );
    } else {
      const items = parameters.flatMap((field) => {
        const name = field.name!;
        if (unchanged(field) && existing.has(name)) {
          return [existing.get(name)!.raw];
        }
        const content = field.content.trim();
        if (!content) return [];
        if (/[`\r\n]/.test(name)) {
          throw new Error("This parameter name cannot be represented safely.");
        }
        validateProse(content);
        const lines = content.split("\n");
        const head = `- \`${name}\``;
        // Non-paragraph blocks need their own indented paragraph after the name.
        if (markdown.parse(content, {})[0]?.type !== "paragraph_open") {
          return [
            head + "\n\n" +
            lines.map((line) => line ? "  " + line : "").join("\n"),
          ];
        }
        return [
          head + " " + lines[0] +
          lines.slice(1).map((line) => "\n" + (line ? "  " + line : "")).join(
            "",
          ),
        ];
      });
      if (items.length) {
        sectionText.set("Params", "### Params\n\n" + items.join("\n\n"));
      }
    }
    if (result && returns && unchanged(result)) {
      sectionText.set(
        "Returns",
        fragment.slice(returns.start, returns.end).trim(),
      );
    } else if (result?.content.trim()) {
      sectionText.set("Returns", "### Returns\n\n" + result.content.trim());
    }
    for (
      const name of new Set([
        ...sections.map(({ name }) => name),
        "Params",
        "Returns",
      ])
    ) {
      const text = sectionText.get(name);
      if (text) output.push(text);
    }
    return output.filter(Boolean).join("\n\n");
  }
  return { fields, serialise };
}

// Render a local draft without introducing raw HTML or unsupported links.
export function renderDraft(
  source: string,
  env: DraftRenderEnvironment = {},
): string {
  return markdown.render(source, env);
}

// Match the build's first top-level paragraph, excluding method sections.
export function renderDraftSummary(
  source: string,
  env: DraftRenderEnvironment = {},
): string {
  const tokens = markdown.parse(source, env);
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.level !== 0) continue;
    if (
      token.type === "heading_open" && token.tag === "h3" &&
      ["Params", "Returns"].includes(tokens[i + 1].content.trim())
    ) break;
    if (token.type === "paragraph_open") {
      return markdown.renderer.render(
        tokens.slice(i, i + 3),
        markdown.options,
        env,
      );
    }
  }
  return "";
}
