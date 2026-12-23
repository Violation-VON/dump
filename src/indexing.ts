import type { DeclarationDocumentation } from "./documentation.ts";
import { pkgUrl, STATIC_PAGE_URLS, typeUrl } from "./shared.ts";
import type { Members, Meta } from "./types.ts";

export function indexingPolicy(
  config: string,
  meta: Meta,
  members: Record<number, Members>,
  typeDocs: ReadonlyMap<string, DeclarationDocumentation>,
  siteUrl: string,
) {
  const rules = config.split(/\r?\n/).map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const allow = line.startsWith("!");
      const pattern = allow ? line.slice(1) : line;
      if (!pattern.startsWith("/")) {
        throw new Error("Indexing patterns must be root-relative: " + line);
      }
      const regex = pattern.replace(/[.+^$(){}|[\]\\]/g, "\\$&")
        .replace(/\*\*|\*|\?/g, (glob) =>
          glob === "**" ? ".*" : glob === "*" ? "[^/]*" : "[^/]"
        );
      return { allow, pattern: new RegExp("^" + regex + "$") };
    });
  function allowedByRules(url: string): boolean {
    const path = "/" + url;
    let allowed = true;
    for (const rule of rules) {
      if (rule.pattern.test(path)) allowed = rule.allow;
    }
    return allowed;
  }

  const eligible = new Set<string>([
    ...Object.values(STATIC_PAGE_URLS),
    ...meta.pk.map(pkgUrl),
  ].filter(allowedByRules));
  for (const [i, [name, pk]] of meta.t.entries()) {
    const path = meta.pk[pk] ? `${meta.pk[pk]}.${name}` : name;
    const url = typeUrl(path);
    if (!allowedByRules(url)) continue;
    const mm = members[i];
    if (
      typeDocs.get(path)?.html ||
      (mm &&
        mm.properties.length + mm.functions.length + (mm.names?.length ?? 0) >
          0)
    ) {
      eligible.add(url);
    }
  }

  function isIndexable(url: string | null): boolean {
    return url !== null && eligible.has(url);
  }

  const origin = new URL(siteUrl || "https://reference.invalid").origin;
  function nofollow(href: string, page: string | null): boolean {
    if (href.startsWith("#") || href.startsWith("?") || !href) {
      return !isIndexable(page);
    }
    try {
      const target = new URL(href, origin + "/");
      return target.origin === origin &&
        !isIndexable(target.pathname.slice(1));
    } catch {
      return false;
    }
  }

  return { isIndexable, nofollow };
}
