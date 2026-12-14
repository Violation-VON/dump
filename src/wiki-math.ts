import { tex } from "@mdit/plugin-tex";
import katex, { type KatexOptions } from "katex";
import type { MarkdownIt } from "markdown-it";

export const MATH_OPTIONS: KatexOptions = {
  output: "mathml",
  trust: false,
  throwOnError: false,
  maxExpand: 1000,
  maxSize: 20,
};

export function wikiMath(markdown: MarkdownIt): void {
  markdown.use(tex, {
    delimiters: "dollars",
    render: (content, displayMode) =>
      katex.renderToString(content, { ...MATH_OPTIONS, displayMode }),
  });
}

export const MATH_TAGS = [
  "math",
  "semantics",
  "annotation",
  "mrow",
  "mi",
  "mn",
  "mo",
  "mtext",
  "mspace",
  "mfrac",
  "msqrt",
  "mroot",
  "msub",
  "msup",
  "msubsup",
  "munder",
  "mover",
  "munderover",
  "mtable",
  "mtr",
  "mtd",
  "mlabeledtr",
  "menclose",
  "mstyle",
  "mpadded",
  "mphantom",
  "merror",
];

const MATH_PRESENTATION = [
  "mathvariant",
  "mathsize",
  "mathcolor",
  "mathbackground",
  "displaystyle",
  "scriptlevel",
  "scriptminsize",
  "scriptsizemultiplier",
  "stretchy",
  "fence",
  "separator",
  "accent",
  "accentunder",
  "largeop",
  "movablelimits",
  "symmetric",
  "lspace",
  "rspace",
  "minsize",
  "maxsize",
  "form",
  "width",
  "height",
  "depth",
  "voffset",
  "linethickness",
  "bevelled",
  "numalign",
  "denomalign",
  "columnalign",
  "rowalign",
  "columnspacing",
  "rowspacing",
  "columnlines",
  "rowlines",
  "frame",
  "framespacing",
  "equalrows",
  "equalcolumns",
  "notation",
  "rowspan",
  "columnspan",
  "align",
  "side",
  "minlabelspacing",
  "open",
  "close",
  "separators",
];

export const MATH_ATTRIBUTES: Record<string, string[]> = {
  ...Object.fromEntries(MATH_TAGS.map((tag) => [tag, MATH_PRESENTATION])),
  math: ["xmlns", "display", ...MATH_PRESENTATION],
  annotation: ["encoding"],
};
