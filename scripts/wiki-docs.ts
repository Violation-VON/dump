import { join } from "node:path";
import { minify } from "html-minifier-terser";
import { KINDS, type Members, type Meta } from "../src/types.ts";
import { parameters, returnProperty } from "../src/jmap.ts";
import type {
  DeclarationDocumentation,
  MemberDocumentation,
} from "../src/documentation.ts";
import {
  renderWikiDeclaration,
  renderWikiDescription,
} from "./wiki-markdown.ts";
import { createWikiSymbols } from "./wiki-symbols.ts";
import { wikiPageTitle } from "../src/shared.ts";

export { wikiPageTitle };

const MAX_PAGE_BYTES = 64 * 1024;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;

// Minify each sanitised wiki fragment before it is reused across pages.
const minifyWikiHtml = (html: string) =>
  minify(html, {
    collapseWhitespace: true,
    removeComments: true,
    ignoreCustomFragments: [/<span><math\b[^>]*>[\s\S]*?<\/math><\/span>/],
  });

export async function loadWikiDescriptions(
  meta: Meta,
  members: Record<number, Members>,
  versions: readonly string[],
  directory = ".wiki",
  siteOrigin?: string,
) {
  const knownVersions = new Set(versions);
  const validVersion = (version: string | undefined) =>
    version === undefined || knownVersions.has(version);
  const packageDocs = new Map<string, DeclarationDocumentation>();
  const typeDocs = new Map<string, DeclarationDocumentation>();
  const memberDocs = new Map<string, Map<string, MemberDocumentation>>();
  const targets = new Map<
    string,
    {
      path: string;
      docs: Map<string, DeclarationDocumentation>;
      index?: number;
    }
  >();
  const add = (
    kind: string,
    path: string,
    docs: Map<string, DeclarationDocumentation>,
    index?: number,
  ) => {
    const file = `${wikiPageTitle(kind, path)}.md`;
    targets.set(file, { path, docs, index });
  };
  for (const pkg of meta.pk) add("Package", pkg, packageDocs);
  for (const [index, [name, pk, , kind]] of meta.t.entries()) {
    const path = meta.pk[pk] ? `${meta.pk[pk]}.${name}` : name;
    const category = KINDS[kind].name;
    add(category[0].toUpperCase() + category.slice(1), path, typeDocs, index);
  }

  const symbols = createWikiSymbols(meta, members);
  let stat: Deno.FileInfo;
  try {
    stat = await Deno.lstat(directory);
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) {
      return {
        packageDocs,
        typeDocs,
        memberDocs,
        symbolPreviews: symbols.previews(typeDocs, memberDocs),
      };
    }
    throw e;
  }
  if (!stat.isDirectory || stat.isSymlink) {
    throw new Error("Wiki checkout must be a real directory.");
  }

  let total = 0;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for await (const entry of Deno.readDir(directory)) {
    if (!/^(Package|Class|Struct|Enum)-.*\.md$/.test(entry.name)) continue;
    const warn = (reason: string) =>
      console.warn(`Wiki: ignoring ${JSON.stringify(entry.name)} (${reason}).`);
    const target = targets.get(entry.name);
    if (!target) {
      warn("unknown declaration");
      continue;
    }
    if (!entry.isFile || entry.isSymlink) {
      warn("not a regular file");
      continue;
    }
    const file = join(directory, entry.name);
    const info = await Deno.lstat(file);
    if (!info.isFile || info.isSymlink || info.size > MAX_PAGE_BYTES) {
      warn("not a regular file or exceeds 64 KiB");
      continue;
    }
    const bytes = await Deno.readFile(file);
    if (bytes.length > MAX_PAGE_BYTES) {
      warn("exceeds 64 KiB");
      continue;
    }
    total += bytes.length;
    if (total > MAX_TOTAL_BYTES) {
      throw new Error("Wiki documentation exceeds 8 MiB.");
    }
    let source: string;
    try {
      source = decoder.decode(bytes);
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
      warn("invalid UTF-8");
      continue;
    }
    if (target.index === undefined) {
      const description = renderWikiDescription(
        source,
        symbols.resolver(target.path),
        siteOrigin,
      );
      if (!validVersion(description.version)) {
        warn(
          `unknown documentation version ${
            JSON.stringify(description.version)
          }`,
        );
      } else if (description.html) target.docs.set(target.path, description);
      continue;
    }

    const parsed = renderWikiDeclaration(
      source,
      symbols.resolver(meta.pk[meta.t[target.index][1]], target.index),
      siteOrigin,
    );
    if (!validVersion(parsed.description.version)) {
      warn(
        `unknown documentation version ${
          JSON.stringify(parsed.description.version)
        } for declaration`,
      );
    } else if (
      parsed.description.html || parsed.description.version !== undefined
    ) {
      target.docs.set(target.path, parsed.description);
    }
    if (!parsed.members.length) continue;

    const declared = members[target.index];
    const names = new Map<string, number>();
    for (
      const { name } of [
        ...(declared?.properties ?? []),
        ...(declared?.functions ?? []),
      ]
    ) {
      names.set(name, (names.get(name) ?? 0) + 1);
    }
    for (const [name] of declared?.names ?? []) {
      names.set(name, (names.get(name) ?? 0) + 1);
    }
    const methods = new Map(
      (declared?.functions ?? []).map((method) =>
        [method.name, method] as const
      ),
    );
    const seen = new Set<string>();
    const docs = new Map<string, MemberDocumentation>();
    for (
      const { name, documentation, params, returns, hasMethodSections, issues }
        of parsed.members
    ) {
      const warnMember = (reason: string) =>
        console.warn(
          `Wiki: ignoring member ${JSON.stringify(name)} in ${
            JSON.stringify(entry.name)
          } (${reason}).`,
        );
      if (seen.has(name)) {
        docs.delete(name);
        warnMember("duplicate heading");
        continue;
      }
      seen.add(name);
      if (!validVersion(documentation.version)) {
        warnMember(
          `unknown documentation version ${
            JSON.stringify(documentation.version)
          }`,
        );
        continue;
      }
      const count = names.get(name) ?? 0;
      if (count !== 1) {
        warnMember(count ? "ambiguous member" : "unknown member");
        continue;
      }
      const method = methods.get(name);
      const warnSection = (reason: string) =>
        console.warn(
          `Wiki: ignoring method documentation in ${
            JSON.stringify(entry.name)
          }, member ${JSON.stringify(name)} (${reason}).`,
        );
      if (hasMethodSections && !method) {
        warnSection("Params and Returns are only valid for methods");
      } else if (method) {
        for (const issue of issues) warnSection(issue);
        const names = new Map<string, number>();
        for (const { name: param } of parameters(method)) {
          names.set(param, (names.get(param) ?? 0) + 1);
        }
        const seen = new Set<string>();
        const accepted = new Map<string, string>();
        for (const param of params) {
          if (seen.has(param.name)) {
            accepted.delete(param.name);
            warnSection(`duplicate parameter ${JSON.stringify(param.name)}`);
            continue;
          }
          seen.add(param.name);
          if (names.get(param.name) !== 1) {
            warnSection(
              `unknown or ambiguous parameter ${JSON.stringify(param.name)}`,
            );
            continue;
          }
          if (param.description) accepted.set(param.name, param.description);
        }
        if (accepted.size) {
          documentation.params = new Map();
          for (const { name: param } of parameters(method)) {
            const description = accepted.get(param);
            if (description) documentation.params.set(param, description);
          }
        }
        if (returns) {
          if (returnProperty(method)) documentation.returns = returns;
          else warnSection("Returns is not valid for a void method");
        }
      }
      if (
        documentation.summary || documentation.detail ||
        documentation.params?.size || documentation.returns
      ) {
        docs.set(name, documentation);
      }
    }
    if (docs.size) memberDocs.set(target.path, docs);
  }
  for (const docs of [packageDocs, typeDocs]) {
    for (const doc of docs.values()) {
      const sameSummary = doc.html === doc.summary;
      doc.html = await minifyWikiHtml(doc.html);
      doc.summary = sameSummary ? doc.html : await minifyWikiHtml(doc.summary);
    }
  }
  for (const docs of memberDocs.values()) {
    for (const doc of docs.values()) {
      doc.summary = await minifyWikiHtml(doc.summary);
      if (doc.detail !== undefined) {
        doc.detail = await minifyWikiHtml(doc.detail);
      }
      if (doc.returns !== undefined) {
        doc.returns = await minifyWikiHtml(doc.returns);
      }
      if (doc.params) {
        for (const [name, html] of doc.params) {
          doc.params.set(name, await minifyWikiHtml(html));
        }
      }
    }
  }
  console.log(`Loaded ${packageDocs.size} package descriptions.`);
  console.log(
    `Loaded ${
      [...typeDocs.values()].filter((doc) => doc.html).length
    } class, struct and enum descriptions.`,
  );
  const memberCount = [...memberDocs.values()].reduce(
    (sum, docs) => sum + docs.size,
    0,
  );
  console.log(`Loaded ${memberCount} member descriptions.`);
  return {
    packageDocs,
    typeDocs,
    memberDocs,
    symbolPreviews: symbols.previews(typeDocs, memberDocs),
  };
}
