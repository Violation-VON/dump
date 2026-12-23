import { join } from "node:path";
import { xxhash128 } from "hash-wasm";
import Mustache from "mustache";
import { type Page, Renderer } from "../src/render.ts";
import {
  type ChangelogData,
  composeChanges,
  type History,
  requireCurrent,
} from "../src/changes.ts";
import { changesPage } from "../src/render-changes.ts";
import { esc, pkgUrl, STATIC_PAGE_URLS, typeUrl } from "../src/shared.ts";
import { OUTLINE_BUTTON } from "../src/reference-style.ts";
import {
  KINDS,
  type Members,
  type Meta,
  type SearchIndex,
} from "../src/types.ts";
import { loadWikiDescriptions, wikiPageTitle } from "./wiki-docs.ts";
import type { WikiEditTarget } from "../src/wiki-edit-source.ts";
import {
  embedSymbolPreviews,
  previewDetails,
  type SearchPreviewIndex,
} from "../src/symbol-previews.ts";
import { write as writeFile } from "./write.ts";
import { indexingPolicy } from "../src/indexing.ts";

const DATA = "src/data";
const OUT = "dist";
const SITEMAP_LIMIT = 50_000;
const XML = '<?xml version="1.0" encoding="UTF-8"?>';
const NS = "http://www.sitemaps.org/schemas/sitemap/0.9";
const NAME = "Evrima Object Reference";

Mustache.escape = esc;

const template = await Deno.readTextFile(`${OUT}/index.html`);
if (!template.includes("{{{main}}}")) {
  throw new Error(
    `${OUT}/index.html is not the template. Run deno task bundle.`,
  );
}

const siteUrl = (Deno.env.get("SITE_URL") ?? "").replace(/\/+$/, "");
const indexNowKey = Deno.env.get("INDEXNOW_KEY") ?? "";
if (indexNowKey && !/^[A-Za-z0-9-]{8,128}$/.test(indexNowKey)) {
  throw new Error("INDEXNOW_KEY must be 8 to 128 letters, digits or dashes.");
}
const sha = Deno.env.get("GITHUB_SHA") ?? "";
const repo = Deno.env.get("GITHUB_REPOSITORY") ?? "";
const stamp = {
  version: (await Deno.readTextFile("VERSION")).trim(),
  commit: !!(repo && sha),
  repo,
  sha,
  short: sha.slice(0, 7),
};

const meta: Meta = JSON.parse(await Deno.readTextFile(`${DATA}/meta.json`));
const members: Record<number, Members> = JSON.parse(
  await Deno.readTextFile(`${DATA}/members.json`),
);

const history: History = JSON.parse(await Deno.readTextFile("changes.json"));
const versions = requireCurrent(history, stamp.version);
if (history.changes.length) {
  composeChanges(history, versions[0], versions.at(-1)!);
}

const { packageDocs, typeDocs, memberDocs, symbolPreviews } =
  await loadWikiDescriptions(
    meta,
    members,
    versions,
    ".wiki",
    siteUrl ? new URL(siteUrl).origin : undefined,
  );
const previews = new Map(symbolPreviews);

const site = new Renderer(
  meta,
  members,
  NAME,
  stamp.version,
  history,
  packageDocs,
  typeDocs,
  memberDocs,
);
const indexing = indexingPolicy(
  await Deno.readTextFile(".indexignore"),
  meta,
  members,
  typeDocs,
  siteUrl,
);
const indexedTemplate = embedSymbolPreviews(
  template,
  () => undefined,
  (href) => indexing.nofollow(href, null),
);
const current = new Set(site.types.map((type) => type.path));
const currentParents = Object.fromEntries(site.types.flatMap((type) => {
  const parent = site.types[type.sup];
  return parent ? [[type.path, parent.path]] : [];
}));
const currentKinds = Object.fromEntries(
  site.types.map((type) => [type.path, KINDS[type.kind].name]),
);
const historyData: ChangelogData = {
  history,
  currentVersion: stamp.version,
  currentPaths: [...current].sort(),
  currentParents,
  currentKinds,
  typePreviews: Object.fromEntries(
    [...previews].filter(([href]) => !href.includes("#")),
  ),
};
const historyJson = JSON.stringify(historyData);
const historyUrl = `assets/changelog-${await assetHash(historyJson)}.json`;

// Search results are generated in the browser; enrich the existing index with
// parallel preview arrays instead of requesting additional assets on hover.
const search: SearchIndex = JSON.parse(
  await Deno.readTextFile(`${DATA}/search.json`),
);
const searchData: SearchPreviewIndex = {
  ...search,
  wikiVersions: versions,
  typePreviews: search.t.map((path) =>
    previewDetails(previews.get(typeUrl(path)))
  ),
  memberPreviews: search.n.map((name, i) =>
    previewDetails(
      previews.get(
        typeUrl(
          search.t[search.o[i]],
          search.k[i] === "m" ? `${name}()` : name,
        ),
      ),
    )
  ),
};
const searchJson = JSON.stringify(searchData);
const searchUrl = `assets/search-${await assetHash(searchJson)}.json`;

interface Entry {
  file: string;
  url: string | null;
  page: Page;
}

function editable(page: Page, title: string, pkg: string, path?: string): Page {
  const marker = "<!--wiki-edit-->";
  const data: WikiEditTarget = { title, package: pkg, path };
  const json = JSON.stringify(data).replaceAll("<", "\\u003c");
  const button =
    `<button type="button" data-wiki-edit class="${OUTLINE_BUTTON} ms-auto" aria-label="Edit documentation"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg><span>Edit</span></button>`;
  return {
    ...page,
    main: page.main.replace(marker, button) +
      `<script type="application/json" data-wiki-edit-data>${json}</script>`,
  };
}

function* pages(): Generator<Entry> {
  yield { file: "index.html", url: STATIC_PAGE_URLS.home, page: site.home() };
  yield { file: "404.html", url: null, page: site.notFound() };
  yield {
    file: "changes.html",
    url: STATIC_PAGE_URLS.changes,
    page: changesPage(
      history,
      NAME,
      stamp.version,
      current,
      historyUrl,
      currentParents,
      currentKinds,
    ),
  };
  for (let i = 0; i < site.packages.length; i++) {
    const pkg = site.packages[i];
    const url = pkgUrl(pkg);
    yield {
      file: `${decodeURIComponent(url)}.html`,
      url,
      page: editable(site.pkg(i), wikiPageTitle("Package", pkg), pkg),
    };
  }
  for (const c of site.types) {
    const url = typeUrl(c.path);
    const kind = KINDS[c.kind].name;
    const title = wikiPageTitle(kind[0].toUpperCase() + kind.slice(1), c.path);
    yield {
      file: `${decodeURIComponent(url)}.html`,
      url,
      page: editable(site.type(c), title, site.packages[c.pk], c.path),
    };
  }
}

async function assetHash(text: string): Promise<string> {
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const hex = await xxhash128(text);
  let n = BigInt(`0x${hex.match(/../g)!.reverse().join("")}`);
  let hash = "";
  for (; n > 0n; n /= 64n) hash = alphabet[Number(n % 64n)] + hash;
  return hash.padStart(21, "A").slice(0, 8);
}

const write = (path: string, text: string) => writeFile(join(OUT, path), text);
await write(historyUrl, historyJson);
await write(searchUrl, searchJson);

function breadcrumbs(crumbs: Page["crumbs"]): string {
  if (!siteUrl || !crumbs.length) return "";
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map(([name, url], i) => ({
      "@type": "ListItem",
      position: i + 1,
      name,
      item: `${siteUrl}/${url}`,
    })),
  }).replaceAll("<", "\\u003c");
}

async function writeSitemaps(urls: string[]) {
  const names: string[] = [];
  for (let i = 0; i < urls.length; i += SITEMAP_LIMIT) {
    const name = `sitemap-${names.length + 1}.xml`;
    names.push(name);
    const entries = urls.slice(i, i + SITEMAP_LIMIT)
      .map((u) => `<url><loc>${esc(u)}</loc></url>`)
      .join("");
    await write(name, `${XML}<urlset xmlns="${NS}">${entries}</urlset>`);
  }
  const entries = names
    .map((n) => `<sitemap><loc>${esc(`${siteUrl}/${n}`)}</loc></sitemap>`)
    .join("");
  await write(
    "sitemap.xml",
    `${XML}<sitemapindex xmlns="${NS}">${entries}</sitemapindex>`,
  );
}

const urls: string[] = [];
let count = 0;
let skipped = 0;
let chars = 0;
let batch: Promise<void>[] = [];
for (const { file, url, page } of pages()) {
  const indexable = indexing.isIndexable(url);
  const cardUrl = page.card && url !== null
    ? `assets/og/${url}-${await assetHash(page.card)}.svg`
    : "";
  const html = Mustache.render(indexedTemplate, {
    ...stamp,
    name: NAME,
    title: page.title ? `${page.title} · ${NAME}` : NAME,
    description: page.description,
    canonical: siteUrl && url !== null ? `${siteUrl}/${url}` : "",
    noindex: !indexable,
    icon: { [page.icon.toLowerCase()]: true },
    image: siteUrl && cardUrl
      ? `https://wsrv.nl/?url=${
        encodeURIComponent(`${siteUrl}/${cardUrl}`)
      }&output=webp&ll&w=1200&h=600`
      : "",
    jsonld: breadcrumbs(page.crumbs),
    searchUrl,
    main: embedSymbolPreviews(
      page.main,
      (href) => previews.get(href),
      (href) => indexing.nofollow(href, url),
    ),
  });
  if (page.card && cardUrl) {
    batch.push(write(decodeURIComponent(cardUrl), page.card));
  }
  if (url !== null) {
    if (indexable) urls.push(`${siteUrl}/${url}`);
    else skipped++;
  }
  count++;
  chars += html.length;
  batch.push(write(file, html));
  if (batch.length >= 64) {
    await Promise.all(batch);
    batch = [];
  }
}
await Promise.all(batch);
if (siteUrl) {
  await writeSitemaps(urls);
  await write(
    "robots.txt",
    `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`,
  );
}

if (indexNowKey) await write(`${indexNowKey}.txt`, indexNowKey);

console.log(
  `${count.toLocaleString()} pages, ${
    (chars / 1e6).toFixed(1)
  } MB of HTML, ${skipped.toLocaleString()} not indexed`,
);
