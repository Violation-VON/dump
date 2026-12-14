import {
  type BundledLanguage,
  bundledLanguagesInfo,
  createHighlighter,
  type ThemeRegistrationRaw,
} from "shiki";
import { esc } from "../src/shared.ts";

/* Nightfall by Brandon Coetzee, adapted from the JetBrains colour scheme:
 * https://github.com/coeiico/jetbrains-nightfall-theme/blob/main/src/main/resources/nightfall.xml
 * Shiki emits token classes during static page generation.
 *
 * MIT License
 * Copyright (c) 2025 Brandon Coetzee
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

// Translate editor attributes to TextMate scopes. Emit only literal Tailwind utilities.
const foreground = "#b6c4f2";
const theme: ThemeRegistrationRaw = {
  name: "wiki-code",
  type: "dark",
  colors: { "editor.foreground": foreground, "editor.background": "#1c1e26" },
  settings: [
    { settings: { foreground, background: "#1c1e26" } },
    {
      scope: ["comment", "punctuation.definition.comment"],
      settings: { foreground: "#5c6e80" },
    },
    {
      scope: ["keyword", "storage"],
      settings: { foreground: "#b877db", fontStyle: "italic" },
    },
    {
      scope: "keyword.operator",
      settings: { foreground: "#baacff", fontStyle: "" },
    },
    {
      scope: ["punctuation", "meta.brace"],
      settings: { foreground: "#b4c2f0" },
    },
    {
      scope: [
        "punctuation.definition.block",
        "punctuation.definition.bracket",
        "meta.brace.curly",
        "meta.brace.square",
      ],
      settings: { foreground: "#7fdaff" },
    },
    {
      scope: [
        "string",
        "punctuation.definition.string",
        "constant.character.escape",
      ],
      settings: { foreground: "#64d1a9" },
    },
    { scope: "string.regexp", settings: { foreground: "#b4f9f8" } },
    {
      scope: ["constant.numeric", "constant.other.enum"],
      settings: { foreground: "#ff9668" },
    },
    {
      scope: ["constant.language", "constant.other", "variable.other.constant"],
      settings: { foreground: "#e95678" },
    },
    {
      scope: [
        "entity.name.function",
        "variable.function",
        "meta.function-call entity.name",
      ],
      settings: { foreground: "#fab795" },
    },
    {
      scope: [
        "entity.name.type",
        "entity.name.class",
        "support.type",
        "support.class",
      ],
      settings: { foreground: "#dbbe7f" },
    },
    {
      scope: "entity.name.type.interface",
      settings: { foreground: "#64d1a9", fontStyle: "italic" },
    },
    {
      scope: ["support.function", "support.variable", "support.constant"],
      settings: { foreground: "#70b0ff", fontStyle: "italic" },
    },
    {
      scope: [
        "meta.annotation",
        "meta.decorator",
        "meta.preprocessor",
        "entity.name.function.preprocessor",
      ],
      settings: { foreground: "#70b0ff" },
    },
    { scope: "variable", settings: { foreground: "#d5d8da" } },
    { scope: "variable.other.constant", settings: { foreground: "#e95678" } },
    {
      scope: "meta.definition.variable variable.other.constant",
      settings: { foreground: "#d5d8da" },
    },
    { scope: "variable.other.enummember", settings: { foreground: "#ff9668" } },
    {
      scope: ["variable.parameter", "entity.name.variable.parameter"],
      settings: { foreground: "#f3c1ff" },
    },
    {
      scope: [
        "variable.other.property",
        "variable.other.object.property",
        "variable.other.member",
        "entity.name.variable.property",
      ],
      settings: { foreground: "#34d3fb" },
    },
    { scope: "variable.language", settings: { foreground: "#ff757f" } },
    { scope: "entity.name.tag", settings: { foreground: "#ff757f" } },
    {
      scope: ["entity.other.attribute-name", "support.type.property-name"],
      settings: { foreground: "#ffbd76", fontStyle: "italic" },
    },
    { scope: "markup.inserted", settings: { foreground: "#a6cc70" } },
    {
      scope: ["markup.deleted", "invalid"],
      settings: { foreground: "#ff5370" },
    },
    { scope: "markup.italic", settings: { fontStyle: "italic" } },
    { scope: "markup.bold", settings: { fontStyle: "bold" } },
    { scope: "markup.underline", settings: { fontStyle: "underline" } },
  ],
};

const tokenColours: Record<string, string> = {
  "#34d3fb": "text-[#34d3fb]",
  "#5c6e80": "text-[#5c6e80]",
  "#64d1a9": "text-[#64d1a9]",
  "#70b0ff": "text-[#70b0ff]",
  "#7fdaff": "text-[#7fdaff]",
  "#a6cc70": "text-[#a6cc70]",
  "#b4c2f0": "text-[#b4c2f0]",
  "#b4f9f8": "text-[#b4f9f8]",
  "#b877db": "text-[#b877db]",
  "#baacff": "text-[#baacff]",
  "#d5d8da": "text-[#d5d8da]",
  "#dbbe7f": "text-[#dbbe7f]",
  "#e95678": "text-[#e95678]",
  "#f3c1ff": "text-[#f3c1ff]",
  "#fab795": "text-[#fab795]",
  "#ff5370": "text-[#ff5370]",
  "#ff757f": "text-[#ff757f]",
  "#ff9668": "text-[#ff9668]",
  "#ffbd76": "text-[#ffbd76]",
};

export const CODE_BLOCK =
  "overflow-hidden rounded-md bg-[#1c1e26] p-0 text-[#b6c4f2]";
export const CODE_CONTENT =
  "block overflow-x-auto whitespace-pre wrap-normal px-3 py-2.5 font-normal text-inherit";
export const CODE_LANGUAGE =
  "block bg-white/5 px-3 py-1.5 font-sans text-xs font-medium text-white/70 whitespace-normal";

export const CODE_CLASSES = {
  pre: CODE_BLOCK.split(" "),
  code: CODE_CONTENT.split(" "),
  span: [
    ...CODE_LANGUAGE.split(" "),
    ...Object.values(tokenColours),
    "italic",
    "font-bold",
    "underline",
  ],
};

// Markdown-it's renderer is synchronous. Initialise the grammars once, only
// in the page generator; never import this module from the browser bundle.
const highlighter = await createHighlighter({
  themes: [theme],
  langs: bundledLanguagesInfo.map(({ id }) => id as BundledLanguage),
});
const languages = new Map(
  bundledLanguagesInfo.flatMap((info) =>
    [info.id, ...(info.aliases ?? [])].map((alias) => [alias, info] as const)
  ),
);

export function highlightWikiCode(content: string, language: string) {
  const grammar = languages.get(language.toLowerCase());
  if (!grammar) return { code: esc(content), label: language };
  const lines = highlighter.codeToTokensBase(content, {
    lang: grammar.id as BundledLanguage,
    theme,
  });
  let code = "";
  let offset = 0;
  for (const line of lines) {
    for (const token of line) {
      code += esc(content.slice(offset, token.offset));
      const color = token.color?.toLowerCase();
      const classes: string[] = [];
      if (color && Object.hasOwn(tokenColours, color)) {
        classes.push(tokenColours[color]);
      }
      const style = Math.max(0, token.fontStyle ?? 0);
      if (style & 1) classes.push("italic");
      if (style & 2) classes.push("font-bold");
      if (style & 4) classes.push("underline");
      const text = esc(token.content);
      code += classes.length && token.content.trim()
        ? `<span class="${classes.join(" ")}">${text}</span>`
        : text;
      offset = token.offset + token.content.length;
    }
  }
  code += esc(content.slice(offset));
  return { code, label: grammar.name };
}
