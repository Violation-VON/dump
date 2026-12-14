import { esc } from "./shared.ts";

// The regular reference and the changelog share the same frame and branding.
// A comparison already identifies both server versions in its main content.
export function cardFrame(
  name: string,
  version: string | null,
  content: string,
  footer = "",
): string {
  const mono = "ui-monospace, Menlo, Consolas, monospace";
  const grey = "#5b6678";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 300"><path fill="#f4f6f9" d="M0 0h600v300H0z"/><g transform="translate(24 24)">${content}` +
    `<g font-family="Arial, sans-serif" transform="translate(0 220)">${footer}<text x="552" y="-2" fill="${grey}" font-size="19" font-weight="700" text-anchor="end">${
      esc(name)
    }</text>` +
    `<text x="552" y="20" fill="${grey}" font-size="13" text-anchor="end">The Isle: Evrima${
      version === null
        ? ""
        : ` <tspan font-family="${mono}">${esc(version)}</tspan>`
    }</text></g></g><path fill="#4f6d8f" d="M0 284h600v16H0z"/></svg>`;
}
