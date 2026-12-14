const ENDPOINT = "https://api.indexnow.org/IndexNow";
const LIMIT = 10_000;

export function queuedUrls(text: string, siteUrl: string): string[] {
  const urls = [
    ...new Set(text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)),
  ];
  if (!urls.length) return [];
  const site = new URL(siteUrl);
  if (
    site.protocol !== "https:" || site.pathname !== "/" || site.search ||
    site.hash || site.username || site.password
  ) {
    throw new Error("SITE_URL must be an HTTPS origin");
  }
  for (const value of urls) {
    const url = new URL(value);
    if (
      url.origin !== site.origin || url.username || url.password ||
      url.search || url.hash
    ) {
      throw new Error(`Invalid queued IndexNow URL: ${value}`);
    }
  }
  return urls;
}

export async function submit(urls: string[], key: string, send = fetch) {
  if (!urls.length) return;
  if (!/^[A-Za-z0-9-]{8,128}$/.test(key)) {
    throw new Error("INDEXNOW_KEY is missing or invalid");
  }

  const { host, origin } = new URL(urls[0]);
  const parts = Math.ceil(urls.length / LIMIT);
  const size = Math.ceil(urls.length / parts);
  for (let i = 0; i < urls.length; i += size) {
    const r = await send(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host,
        key,
        keyLocation: `${origin}/${key}.txt`,
        urlList: urls.slice(i, i + size),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  }
  console.log(`Submitted ${urls.length.toLocaleString()} URLs to IndexNow`);
}

if (import.meta.main) {
  const urls = queuedUrls(
    await new Response(Deno.stdin.readable).text(),
    Deno.env.get("SITE_URL") ?? "",
  );
  await submit(urls, Deno.env.get("INDEXNOW_KEY") ?? "");
}
