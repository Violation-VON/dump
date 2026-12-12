import type { WikiEditData } from "./wiki-edit-source.ts";

const RAW_WIKI = "https://raw.githubusercontent.com/wiki/Violation-VON/dump/";
const MAX_PAGE_BYTES = 64 * 1024;

// A fresh request for each edit session. Never silently edit the deployed
// snapshot if GitHub is unreachable or returns an unexpected response.
export async function fetchWikiPage(snapshot: WikiEditData, signal?: AbortSignal): Promise<WikiEditData> {
  const url = new URL(`${encodeURIComponent(snapshot.title)}.md`, RAW_WIKI);
  url.searchParams.set("_", String(Date.now()));
  const timeout = AbortSignal.timeout(15_000);
  const response = await fetch(url, {
    cache: "no-store",
    credentials: "omit",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }).catch((error) => {
    if (signal?.aborted) throw error;
    throw new Error("Could not load the latest documentation from GitHub. Try again.");
  });
  if (response.status === 404 && !snapshot.exists) return { ...snapshot, source: "", exists: false };
  if (!response.ok) {
    throw new Error(response.status === 404
      ? "This wiki page no longer exists on GitHub. Check the wiki before editing."
      : `Could not load the latest documentation from GitHub (${response.status}). Try again.`);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("GitHub returned no documentation content. Try again.");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let source = "", bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_PAGE_BYTES) throw new Error("The wiki page exceeds 64 KiB. Edit it directly on GitHub.");
      source += decoder.decode(value, { stream: true });
    }
    source += decoder.decode();
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  return { ...snapshot, source, exists: true };
}

// Keep the same icon footprint as the edit pencil so loading never moves text.
export function wikiSpinner(): SVGSVGElement {
  const template = document.createElement("template");
  template.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2" viewBox="-8 -8 16 16" width="16" height="16" class="size-4 shrink-0" aria-hidden="true">
    <circle r="7" stroke-opacity=".15" />
    <circle r="7" stroke-linecap="round" pathLength="36">
      <animateTransform attributeName="transform" dur="1.2s" from="0" repeatCount="indefinite" to="360" type="rotate" />
      <animate attributeName="stroke-dasharray" dur="1.59s" repeatCount="indefinite" values=".25 31;.68 31;1.91 31;3.83 31;6.13 31;8.15 31;9.66 31;10.3 31;10.09 31;8.9 31;6.81 31;4.73 31;2.95 31;1.51 31;.58 31;.19 31;.25 31;.25 31;.25 31;.25 31;.25 31;.25 31" />
      <animate attributeName="stroke-dashoffset" dur="1.59s" repeatCount="indefinite" values="-6.27;-5.56;-4.86;-4.21;-3.53;-3.4;-3.8;-4.64;-5.81;-7.19;-8.62;-9.97;-11.04;-11.78;-12;-11.69;-10.93;-10.23;-9.52;-8.81;-7.4;-6.7;-6" />
    </circle>
  </svg>`;
  return template.content.firstElementChild as SVGSVGElement;
}
