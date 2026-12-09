import MarkdownIt from "markdown-it";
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
  return sanitizeHtml(markdown.render(source), {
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
