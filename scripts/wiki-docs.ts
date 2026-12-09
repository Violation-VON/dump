import { join } from "node:path";
import { KINDS, type Meta } from "../src/types.ts";
import { renderWikiMarkdown } from "./wiki-markdown.ts";

const MAX_PAGE_BYTES = 64 * 1024;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;

export async function loadWikiDescriptions(meta: Meta, directory = ".wiki") {
  const packageDocs = new Map<string, string>();
  const typeDocs = new Map<string, string>();
  const targets = new Map<string, { path: string; docs: Map<string, string> } | null>();
  const add = (kind: string, path: string, docs: Map<string, string>) => {
    const file = `${kind}-${path.replace(/^\//, "").replaceAll("/", ".")}.md`;
    if (targets.has(file)) targets.set(file, null);
    else targets.set(file, { path, docs });
  };
  for (const pkg of meta.pk) add("Package", pkg, packageDocs);
  for (const [name, pk, , kind] of meta.t) {
    const path = meta.pk[pk] ? `${meta.pk[pk]}.${name}` : name;
    const category = KINDS[kind].name;
    add(category[0].toUpperCase() + category.slice(1), path, typeDocs);
  }

  let stat: Deno.FileInfo;
  try {
    stat = await Deno.lstat(directory);
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return { packageDocs, typeDocs };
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
    if (!targets.has(entry.name)) {
      warn("unknown declaration");
      continue;
    }
    const target = targets.get(entry.name);
    if (!target) {
      warn("ambiguous declaration");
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
    if (total > MAX_TOTAL_BYTES) throw new Error("Wiki documentation exceeds 8 MiB.");
    let source: string;
    try {
      source = decoder.decode(bytes);
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
      warn("invalid UTF-8");
      continue;
    }
    const html = renderWikiMarkdown(source);
    if (html) target.docs.set(target.path, html);
  }
  console.log(`Loaded ${packageDocs.size} package descriptions.`);
  console.log(`Loaded ${typeDocs.size} class, struct and enum descriptions.`);
  return { packageDocs, typeDocs };
}
