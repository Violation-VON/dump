import MarkdownIt, { type Env } from "markdown-it";
import { MATH_ATTRIBUTES, MATH_TAGS, wikiMath } from "../src/wiki-math.ts";
import { esc } from "../src/shared.ts";
import { markWikiSymbols } from "../src/wiki-symbol-links.ts";
import type { ResolveSymbol, SymbolLink } from "./wiki-symbols.ts";
import type {
  DeclarationDocumentation,
  MemberDocumentation,
} from "../src/documentation.ts";
// @ts-types="npm:@types/sanitize-html@^2.16.2"
import sanitizeHtml, { type Tag } from "sanitize-html";
import {
  CODE_BLOCK,
  CODE_CLASSES,
  CODE_CONTENT,
  CODE_LANGUAGE,
  highlightWikiCode,
} from "./wiki-code.ts";

function allowedLink(href: string): boolean {
  // Authored links must be explicit HTTP(S) destinations. No relative, protocol-relative,
  // executable, local-file or credential-bearing URLs.
  if (!/^https?:\/\//i.test(href)) return false;
  try {
    const url = new URL(href);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username && !url.password;
  } catch {
    return false;
  }
}

const markdown = new MarkdownIt({ html: false }).use(wikiMath);
markdown.validateLink = allowedLink;
// Keep image parsing enabled so image syntax is consumed, not turned into
// a link to the image. Never emit an image or load a remote resource.
markdown.renderer.rules.image = () => "";

// Highlight fenced code only during static page generation, never in the browser.
markdown.renderer.rules.fence = (tokens, index) => {
  const { content, info } = tokens[index];
  const language = info.trim().split(/\s+/, 1)[0];
  const { code, label } = highlightWikiCode(content, language);
  const header = label
    ? `<span class="${CODE_LANGUAGE}">${esc(label)}</span>`
    : "";
  return `<pre class="${CODE_BLOCK}">${header}<code class="${CODE_CONTENT}">${code}</code></pre>\n`;
};

interface WikiEnvironment extends Env {
  resolve?: ResolveSymbol;
  links: Set<string>;
  siteOrigin?: string;
}

// Keep the original token content for headings and parameter parsing. Only
// standalone code spans in prose can become links; explicit Markdown links win.
markdown.core.ruler.after("inline", "wiki_symbols", (state) => {
  const env = state.env as WikiEnvironment;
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
  const env = environment as WikiEnvironment;
  env.links.add(link.href);
  return `<a href="${esc(link.href)}" data-symbol-preview="true"><code>${
    esc(link.label)
  }</code></a>`;
};

// A leading version line provides the declaration and default member version.
function declarationSource(source: string) {
  const match = /^\s*Version:[ \t]*([^\r\n]*)\r?\n?/.exec(source);
  return match
    ? { source: source.slice(match[0].length), version: match[1].trim() }
    : { source, version: undefined };
}

/** Render a description and extract its first paragraph as HTML and plain text. */
export function renderWikiDescription(
  source: string,
  resolve?: ResolveSymbol,
  siteOrigin?: string,
): DeclarationDocumentation {
  const env: WikiEnvironment = { resolve, links: new Set(), siteOrigin };
  const declaration = declarationSource(source);
  return {
    ...renderDescription(markdown.parse(declaration.source, env), env),
    version: declaration.version,
  };
}

function renderSummary(
  tokens: ReturnType<typeof markdown.parse>,
  env: WikiEnvironment,
): Pick<DeclarationDocumentation, "summary" | "summaryText"> {
  const start = tokens.findIndex((token) =>
    token.type === "paragraph_open" && token.level === 0
  );
  if (start === -1) return { summary: "", summaryText: "" };
  const paragraph = tokens.slice(start, start + 3);
  let summaryText = "";
  for (const token of paragraph[1]?.children ?? []) {
    switch (token.type) {
      case "text":
      case "math_inline":
        summaryText += token.content;
        break;
      case "code_inline":
        summaryText += (token.meta as SymbolLink | null)?.label ??
          token.content;
        break;
      case "softbreak":
      case "hardbreak":
        summaryText += " ";
        break;
    }
  }
  return {
    summary: sanitizeWikiHtml(
      markdown.renderer.render(paragraph, markdown.options, env),
      env,
    ),
    summaryText: summaryText.replace(/\s+/g, " ").trim(),
  };
}

function renderDescription(
  tokens: ReturnType<typeof markdown.parse>,
  env: WikiEnvironment,
): DeclarationDocumentation {
  const html = sanitizeWikiHtml(
    markdown.renderer.render(tokens, markdown.options, env),
    env,
  );
  return { html, ...renderSummary(tokens, env) };
}

function sanitizeWikiHtml(html: string, env: WikiEnvironment): string {
  return sanitizeHtml(html, {
    allowedTags: [
      "div",
      "p",
      "br",
      "hr",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "strong",
      "em",
      "s",
      "del",
      "blockquote",
      "pre",
      "code",
      "ul",
      "ol",
      "li",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
      "a",
      "span",
      ...MATH_TAGS,
    ],
    allowedAttributes: {
      a: ["href", "title", "rel", "target", "data-symbol-preview"],
      ol: ["start"],
      ...MATH_ATTRIBUTES,
    },
    allowedSchemes: ["http", "https"],
    allowedClasses: CODE_CLASSES,
    allowProtocolRelative: false,
    transformTags: {
      a: (_tag, attrs): Tag => {
        // Only destinations emitted by the symbol renderer can be relative.
        if (
          attrs["data-symbol-preview"] === "true" && env.links.has(attrs.href)
        ) {
          return {
            tagName: "a",
            attribs: { href: attrs.href, "data-symbol-preview": "true" },
          };
        }
        if (!attrs.href || !allowedLink(attrs.href)) {
          return { tagName: "span", attribs: {} };
        }
        const external = new URL(attrs.href).origin !== env.siteOrigin;
        return {
          tagName: "a",
          attribs: {
            href: attrs.href,
            ...(attrs.title === undefined ? {} : { title: attrs.title }),
            rel: external ? "ugc nofollow noopener" : "ugc nofollow",
            ...(external ? { target: "_blank" } : {}),
          },
        };
      },
    },
  }).trim();
}

interface ParsedMember {
  name: string;
  documentation: MemberDocumentation;
  params: { name: string; description: string }[];
  returns?: string;
  hasMethodSections: boolean;
  issues: string[];
}

/** Split declaration Markdown at top-level H2 headings, with optional method sections. */
export function renderWikiDeclaration(
  source: string,
  resolve?: ResolveSymbol,
  siteOrigin?: string,
) {
  const env: WikiEnvironment = { resolve, links: new Set(), siteOrigin };
  const declaration = declarationSource(source);
  const tokens = markdown.parse(declaration.source, env);
  const render = (start: number, end: number) =>
    sanitizeWikiHtml(
      markdown.renderer.render(tokens.slice(start, end), markdown.options, env),
      env,
    );

  let description: DeclarationDocumentation = {
    html: "",
    summary: "",
    summaryText: "",
  };
  const members: ParsedMember[] = [];
  let name: string | undefined;
  let version: string | undefined;
  let start = 0;
  const parseParams = (start: number, end: number, member: ParsedMember) => {
    // Params consists of unordered list items; nested lists belong to the item.
    for (let i = start; i < end; i++) {
      const token = tokens[i];
      if (
        token.level === 0 && token.type !== "bullet_list_open" &&
        token.type !== "bullet_list_close"
      ) {
        member.issues.push("Params must be an unordered list");
        return;
      }
    }
    for (let i = start; i < end; i++) {
      if (tokens[i].type !== "list_item_open" || tokens[i].level !== 1) {
        continue;
      }
      const first = i + 1;
      let last = first;
      while (
        last < end &&
        !(tokens[last].type === "list_item_close" && tokens[last].level === 1)
      ) last++;
      i = last;
      const inline = tokens[first + 1];
      const children = inline?.children;
      const identifier = children?.[0];
      if (
        tokens[first]?.type !== "paragraph_open" || inline?.type !== "inline" ||
        identifier?.type !== "code_inline" || !identifier.content
      ) {
        member.issues.push(
          "expected a Params item of the form `name` description",
        );
        continue;
      }
      // Remove the name and leading whitespace, preserving the description's Markdown.
      inline.children = children!.slice(1);
      const firstChild = inline.children[0];
      if (firstChild?.type === "text") {
        firstChild.content = firstChild.content.trimStart();
        if (!firstChild.content) inline.children.shift();
      } else if (
        firstChild?.type === "softbreak" || firstChild?.type === "hardbreak"
      ) {
        inline.children.shift();
      }
      // Lift tight-list paragraphs out of their hidden state before rendering the item body.
      for (let j = first; j < last; j++) {
        if (
          tokens[j].level === 2 &&
          (tokens[j].type === "paragraph_open" ||
            tokens[j].type === "paragraph_close")
        ) {
          tokens[j].hidden = false;
        }
      }
      const description = render(
        inline.children.length ? first : first + 3,
        last,
      );
      member.params.push({ name: identifier.content, description });
    }
  };

  const finish = (end: number) => {
    if (name === undefined) {
      description = {
        ...renderDescription(tokens.slice(start, end), env),
        version: declaration.version,
      };
      return;
    }

    const member: ParsedMember = {
      name,
      documentation: { summary: "", version },
      params: [],
      hasMethodSections: false,
      issues: [],
    };
    const sections: {
      name: "Params" | "Returns";
      start: number;
      end: number;
    }[] = [];
    let descriptionEnd = end;
    for (let i = start; i < end; i++) {
      const token = tokens[i];
      if (
        token.type !== "heading_open" || token.tag !== "h3" || token.level !== 0
      ) continue;
      const heading = tokens[i + 1].content.trim();
      if (heading !== "Params" && heading !== "Returns") continue;
      if (sections.length) sections[sections.length - 1].end = i;
      else descriptionEnd = i;
      sections.push({ name: heading, start: i + 3, end });
      i += 2;
    }
    member.hasMethodSections = sections.length > 0;
    const { html, summary, summaryText } = renderDescription(
      tokens.slice(start, descriptionEnd),
      env,
    );
    member.documentation.summary = summary;
    member.documentation.summaryText = summaryText;
    if (html !== summary) member.documentation.detail = html;

    for (const sectionName of ["Params", "Returns"] as const) {
      const matching = sections.filter((section) =>
        section.name === sectionName
      );
      if (matching.length > 1) {
        member.issues.push(`duplicate ${sectionName} heading`);
        continue;
      }
      const section = matching[0];
      if (!section) continue;
      if (sectionName === "Params") {
        parseParams(section.start, section.end, member);
      } else member.returns = render(section.start, section.end);
    }
    members.push(member);
  };

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (
      token.type !== "heading_open" || token.tag !== "h2" || token.level !== 0
    ) continue;
    finish(i);
    const heading = tokens[i + 1].content.trim();
    const suffix = /^(.*?)\s+\(([^()]*)\)$/.exec(heading);
    name = suffix ? suffix[1].trim() : heading;
    version = suffix?.[2].trim();
    i += 2; // The heading's inline token and closing token.
    start = i + 1;
  }
  finish(tokens.length);
  return { description, members };
}
