import type { History } from "../src/changes.ts";
import { pkgUrl, typeUrl, wikiPageTitle } from "../src/shared.ts";
import { KINDS, type Meta } from "../src/types.ts";

export function versionPaths(
  history: History,
  previous: string,
  current: string,
): string[] {
  if (previous === current) return [];
  const latest = history.changes.at(-1);
  if (!latest || latest.from !== previous || latest.to !== current) {
    throw new Error(
      "The latest changelog entry does not match the version update",
    );
  }
  return latest.types.map(({ path }) => typeUrl(path));
}

export function wikiPaths(meta: Meta, files: string[]): string[] {
  const targets = new Map<string, string | null>();
  const add = (kind: string, path: string, url: string) => {
    const file = `${wikiPageTitle(kind, path)}.md`;
    // As in loadWikiDescriptions, ambiguous filenames have no target.
    targets.set(file, targets.has(file) ? null : url);
  };
  for (const pkg of meta.pk) add("Package", pkg, pkgUrl(pkg));
  for (const [name, pk, , kind] of meta.t) {
    const pkg = meta.pk[pk];
    const path = pkg ? `${pkg}.${name}` : name;
    const category = KINDS[kind].name;
    add(category[0].toUpperCase() + category.slice(1), path, typeUrl(path));
  }
  return files.flatMap((file) => {
    const target = targets.get(file);
    return target == null ? [] : [target];
  });
}

export function absoluteUrls(paths: string[], siteUrl: string): string[] {
  if (!paths.length) return [];
  const site = new URL(siteUrl);
  if (
    site.protocol !== "https:" || site.pathname !== "/" || site.search ||
    site.hash || site.username || site.password
  ) {
    throw new Error("SITE_URL must be an HTTPS origin");
  }
  return [...new Set(paths.map((path) => `${site.origin}/${path}`))].sort();
}

if (import.meta.main) {
  let paths: string[];
  const [mode, previous] = Deno.args;
  if (mode === "version" && previous && Deno.args.length === 2) {
    const history: History = JSON.parse(
      await Deno.readTextFile("changes.json"),
    );
    const current = (await Deno.readTextFile("VERSION")).trim();
    paths = versionPaths(history, previous, current);
  } else if (mode === "wiki" && Deno.args.length === 1) {
    const meta: Meta = JSON.parse(
      await Deno.readTextFile("src/data/meta.json"),
    );
    const files = (await new Response(Deno.stdin.readable).text()).split("\0");
    paths = wikiPaths(meta, files);
  } else {
    throw new Error(
      "Usage: deno task indexnow:urls version <previous-version> | wiki < changed-files",
    );
  }
  const urls = absoluteUrls(paths, Deno.env.get("SITE_URL") ?? "");
  if (urls.length) console.log(urls.join("\n"));
}
