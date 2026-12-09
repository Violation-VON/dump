import MarkdownIt from "markdown-it";
import type { MemberDocumentation } from "../src/documentation.ts";
// @ts-types="npm:@types/sanitize-html@^2.16.2"
import sanitizeHtml from "sanitize-html";

function allowedLink(href: string): boolean {
  // Only explicit HTTP(S) destinations. No relative, protocol-relative,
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

const markdown = new MarkdownIt({ html: false });
markdown.validateLink = allowedLink;
// Keep image parsing enabled so image syntax is consumed, not turned into
// a link to the image. Never emit an image or load a remote resource.
markdown.renderer.rules.image = () => "";

/** Render untrusted wiki Markdown to an allowlisted HTML fragment. */
export function renderWikiMarkdown(source: string): string {
  if (!source.trim()) return "";
  return sanitizeWikiHtml(markdown.render(source));
}

function sanitizeWikiHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [
      "p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "em",
      "s", "del", "blockquote", "pre", "code", "ul", "ol", "li", "table",
      "thead", "tbody", "tr", "th", "td", "a", "span",
    ],
    allowedAttributes: { a: ["href", "title", "rel"], ol: ["start"] },
    allowedSchemes: ["http", "https"],
    allowProtocolRelative: false,
    transformTags: {
      a: (_tag, attrs) => {
        if (!attrs.href || !allowedLink(attrs.href)) {
          return { tagName: "span", attribs: {} };
        }
        return {
          tagName: "a",
          attribs: {
            href: attrs.href,
            ...(attrs.title === undefined ? {} : { title: attrs.title }),
            rel: "ugc nofollow",
          },
        };
      },
    },
  }).trim();
}

/** Split declaration Markdown at top-level H2 headings, retaining all other blocks. */
export function renderWikiDeclaration(source: string) {
  const env = {};
  const tokens = markdown.parse(source, env);
  const render = (start: number, end: number) =>
    sanitizeWikiHtml(markdown.renderer.render(tokens.slice(start, end), markdown.options, env));

  let description = "";
  const members: { name: string; documentation: MemberDocumentation }[] = [];
  let name: string | undefined;
  let start = 0;
  const finish = (end: number) => {
    const html = render(start, end);
    if (name === undefined) {
      description = html;
      return;
    }

    let summary = "";
    for (let i = start; i < end; i++) {
      if (tokens[i].type === "paragraph_open" && tokens[i].level === 0) {
        // A paragraph has an inline token and a closing token.
        summary = render(i, i + 3);
        break;
      }
    }
    members.push({
      name,
      documentation: {
        summary,
        ...(html !== summary ? { detail: html } : {}),
      },
    });
  };

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type !== "heading_open" || token.tag !== "h2" || token.level !== 0) continue;
    finish(i);
    name = tokens[i + 1].content.trim();
    i += 2; // The heading's inline token and closing token.
    start = i + 1;
  }
  finish(tokens.length);
  return { description, members };
}
