import { join } from "node:path";
import { xxhash128 } from "hash-wasm";
import Mustache from "mustache";
import { type Page, Renderer } from "../src/render.ts";
import { type ChangelogData, type History, composeChanges, requireCurrent } from "../src/changes.ts";
import { changesPage } from "../src/render-changes.ts";
import { esc, pkgUrl, typeUrl } from "../src/shared.ts";
import { KINDS, type Members, type Meta } from "../src/types.ts";
import { loadWikiDescriptions } from "./wiki-docs.ts";
import { symbolPreviewAsset, type SymbolPreviews } from "../src/symbol-previews.ts";
import { write as writeFile } from "./write.ts";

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

const { packageDocs, typeDocs, memberDocs, symbolPreviews } = await loadWikiDescriptions(meta, members, versions);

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
const current = new Set(site.types.map((type) => type.path));
const currentParents = Object.fromEntries(site.types.flatMap((type) => {
  const parent = site.types[type.sup];
  return parent ? [[type.path, parent.path]] : [];
}));
const currentKinds = Object.fromEntries(site.types.map((type) => [type.path, KINDS[type.kind].name]));
const historyData: ChangelogData = {
  history,
  currentVersion: stamp.version,
  currentPaths: [...current].sort(),
  currentParents,
  currentKinds,
};
const historyJson = JSON.stringify(historyData);
const historyUrl = `assets/changelog-${await assetHash(historyJson)}.json`;

interface Entry {
  file: string;
  url: string | null;
  page: Page;
}

function* pages(): Generator<Entry> {
  yield { file: "index.html", url: "", page: site.home() };
  yield { file: "404.html", url: null, page: site.notFound() };
  yield {
    file: "changes.html",
    url: "changes",
    page: changesPage(history, NAME, stamp.version, current, historyUrl, currentParents, currentKinds),
  };
  for (let i = 0; i < site.packages.length; i++) {
    const url = pkgUrl(site.packages[i]);
    yield { file: `${decodeURIComponent(url)}.html`, url, page: site.pkg(i) };
  }
  for (const c of site.types) {
    const url = typeUrl(c.path);
    yield { file: `${decodeURIComponent(url)}.html`, url, page: site.type(c) };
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
const previewShards = new Map<string, SymbolPreviews>();
for (const [href, preview] of symbolPreviews) {
  const asset = symbolPreviewAsset(href);
  let shard = previewShards.get(asset);
  if (!shard) {
    shard = Object.create(null) as SymbolPreviews;
    previewShards.set(asset, shard);
  }
  shard[href] = preview;
}
for (const [asset, shard] of previewShards) await write(asset, JSON.stringify(shard));
previewShards.clear();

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
  const cardUrl = page.card && url !== null
    ? `assets/og/${url}-${await assetHash(page.card)}.svg`
    : "";
  const html = Mustache.render(template, {
    ...stamp,
    name: NAME,
    title: page.title ? `${page.title} · ${NAME}` : NAME,
    description: page.description,
    canonical: siteUrl && url !== null ? `${siteUrl}/${url}` : "",
    noindex: !page.indexable,
    icon: { [page.icon.toLowerCase()]: true },
    image: siteUrl && cardUrl
      ? `https://wsrv.nl/?url=${
        encodeURIComponent(`${siteUrl}/${cardUrl}`)
      }&output=webp&ll&w=1200&h=600`
      : "",
    jsonld: breadcrumbs(page.crumbs),
    main: page.main,
  });
  if (page.card && cardUrl) {
    batch.push(write(decodeURIComponent(cardUrl), page.card));
  }
  if (url !== null) {
    if (page.indexable) urls.push(`${siteUrl}/${url}`);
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
