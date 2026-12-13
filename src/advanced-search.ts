import docsearch from "@docsearch/js/docsearch";
import "@docsearch/css";
import { installSearchCompletions } from "./search-completions.ts";
import { packageLookup, relationshipQuery, typeLookup } from "./docsearch-query.ts";

const theme = matchMedia("(prefers-color-scheme: dark)");
function syncTheme() {
  document.documentElement.dataset.theme = theme.matches ? "dark" : "light";
}
syncTheme();
theme.addEventListener("change", syncTheme);

// Reuse the generated type catalogue, without changing the sidebar search.
// Fetch it lazily, only when a filter uses a short type or package name.
let lookup: Promise<{
  paths: readonly string[];
  type: ReturnType<typeof typeLookup>;
  package: ReturnType<typeof packageLookup>;
}> | undefined;
function getLookup() {
  lookup ??= (async () => {
    const url = document.querySelector<HTMLElement>("#list")?.dataset.searchUrl;
    if (!url) throw new Error("Missing type catalogue URL");
    const response = await fetch(new URL(url, document.baseURI));
    if (!response.ok) throw new Error(`Type catalogue: ${response.status}`);
    const { t } = await response.json() as { t: string[] };
    return { paths: t, type: typeLookup(t), package: packageLookup(t) };
  })().catch((error) => {
    lookup = undefined;
    throw error;
  });
  return lookup;
}

async function resolveType(name: string) {
  return (await getLookup()).type(name);
}

async function resolvePackage(name: string) {
  return (await getLookup()).package(name);
}

const INDEX = "Evrima Object Reference";
const APP_ID = "7GJCU37RF7";
const API_KEY = "57ba35406c56e21bc6a1342f6f66d867";
const DECLARATION_BADGES: Readonly<Record<string, string>> = {
  package: "P",
  class: "C",
  struct: "S",
  enum: "E",
  field: "f",
  method: "m",
  value: "v",
};

function showRelationshipHints() {
  const header = document.querySelector<HTMLElement>(
    ".DocSearch-Modal > .DocSearch-SearchBar",
  );
  if (!header || header.querySelector("[data-relationship-hints]")) return;

  const hints = document.createElement("div");
  hints.dataset.relationshipHints = "";
  // Show hints only when the query and result list are both empty.
  hints.className =
    "grid shrink-0 grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1 px-4 py-3 text-base text-steel-700/90 dark:text-steel-600/85 " +
    "[.DocSearch-SearchBar:not(:has(.DocSearch-Input:placeholder-shown))>&]:hidden [.DocSearch-Modal:has(.DocSearch-Hit)_&]:hidden";
  hints.setAttribute("aria-label", "Search filters");

  for (
    const [operator, description] of [
      ["is", "Declaration kind (class, struct, enum, method, field, value, package)"],
      ["name", "Exact declaration name"],
      ["pkg", "Declarations in a package"],
      ["in", "Direct members of a type or declarations in a package"],
      ["returns", "Methods returning a given type"],
      ["accepts", "Methods accepting a given type"],
      ["field", "Fields containing a given type"],
      ["extends", "Types inheriting from a given type"],
      ["ref", "Declarations referencing a given type"],
    ]
  ) {
    const code = document.createElement("code");
    code.textContent = `${operator}:`;
    const text = document.createElement("span");
    text.textContent = description;
    hints.append(code, text);
  }
  header.classList.add("flex-col");
  header.append(hints);
}

document.addEventListener("click", (event) => {
  const action = event.target instanceof Element
    ? event.target.closest<HTMLButtonElement>("button[data-reference-search]")
    : null;
  const type = action?.dataset.referenceSearch;
  if (!type) return;

  document.dispatchEvent(
    new CustomEvent("reference-search", {
      detail: `ref:${type}`,
    }),
  );
});

let pendingQuery: string | undefined;
document.addEventListener("reference-search", (event) => {
  const button = document.querySelector<HTMLButtonElement>(
    "#docsearch .DocSearch-Button",
  );
  if (
    !button || !(event instanceof CustomEvent) ||
    typeof event.detail !== "string"
  ) return;
  pendingQuery = event.detail;
  button.click();
});

docsearch({
  container: "#docsearch",
  appId: APP_ID,
  apiKey: API_KEY,
  indices: [INDEX],
  placeholder: "Search documentation",
  hitComponent({ hit, children }, { html }) {
    const kind = (hit as { kind?: string }).kind;
    const badge = kind && Object.hasOwn(DECLARATION_BADGES, kind)
      ? DECLARATION_BADGES[kind]
      : undefined;
    return badge
      ? html`
        <a href=${hit.url} data-reference-badge=${badge}
          style=${`--reference-badge: "${badge}"`}>${children}</a>
      `
      : html`<a href=${hit.url}>${children}</a>`;
  },
  onOpen() {
    // The modal is portalled to the body; wait until it has mounted.
    const query = pendingQuery;
    pendingQuery = undefined;
    requestAnimationFrame(() => {
      showRelationshipHints();
      installSearchCompletions({
        appId: APP_ID,
        apiKey: API_KEY,
        index: INDEX,
        types: async () => (await getLookup()).paths,
        parse: (query) => relationshipQuery(query, resolveType, resolvePackage),
      });
      if (!query) return;
      const input = document.querySelector<HTMLInputElement>(
        ".DocSearch-Modal .DocSearch-Input",
      );
      if (!input) return;
      input.value = `${query.trimEnd()} `;
      input.setSelectionRange(input.value.length, input.value.length);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  },
  // DocSearch otherwise caps each result group, even for an exact filter.
  maxResultsPerGroup: 1000,
  transformSearchClient(client) {
    return {
      ...client,
      async search<T>(
        params: Parameters<typeof client.search>[0],
        options?: Parameters<typeof client.search>[1],
      ) {
        // DocSearch v5 sends the modern multi-query request format.
        if (!("requests" in params)) return client.search<T>(params, options);
        const requests = await Promise.all(
          params.requests.map(async (request) => {
            if (
              request.indexName !== INDEX || request.type === "facet" ||
              typeof request.query !== "string"
            ) return request;
            // DocSearch normally retrieves only its own display attributes.
            const withKind = request.attributesToRetrieve
              ? {
                ...request,
                attributesToRetrieve: [
                  ...new Set([...request.attributesToRetrieve, "kind"]),
                ],
              }
              : request;
            const parsed = await relationshipQuery(
              request.query,
              resolveType,
              resolvePackage,
            );
            const query = (parsed?.query ?? request.query).trim();
            const withBoost = /^\w+$/.test(query)
              ? {
                ...withKind,
                optionalFilters: [
                  ...(request.optionalFilters ?? []),
                  `name:${query}`,
                ],
              }
              : withKind;

            if (!parsed) return withBoost;
            return {
              ...withBoost,
              query: parsed.query,
              filters: request.filters
                ? `${request.filters} AND ${parsed.filters}`
                : parsed.filters,
              hitsPerPage: 1000,
              distinct: 1,
            };
          }),
        );
        return client.search<T>({ ...params, requests }, options);
      },
    };
  },
  keyboardShortcuts: { "/": false },
  translations: {
    button: {
      buttonText: "Advanced search",
      buttonAriaLabel: "Advanced search",
    },
  },
});
