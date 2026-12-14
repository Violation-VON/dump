const relationships = {
  returns: "returnTypes",
  accepts: "parameterTypes",
  field: "fieldTypes",
  extends: "ancestors",
  ref: "referencedTypes",
  returntypes: "returnTypes",
  parametertypes: "parameterTypes",
  fieldtypes: "fieldTypes",
  ancestors: "ancestors",
} as const;

type Relation = typeof relationships[keyof typeof relationships];
type ResolveName = (name: string) => Promise<readonly string[]>;

// Only recognised qualifiers with complete values are removed from the query.
// Ordinary quoted search phrases and unrecognised tokens remain untouched.
const tokenPattern = /(?:[^\s"']+|"[^"]*"|'[^']*')+/g;
const relationPattern = /^([a-z]+):(?:"([\w./-]+)"|'([\w./-]+)'|([\w./-]+))$/i;

const filter = (attribute: string, value: string) =>
  `${attribute}:${JSON.stringify(value)}`;

function alternatives(filters: string[]) {
  const values = [...new Set(filters)];
  return values.length === 1 ? values[0] : `(${values.join(" OR ")})`;
}

async function resolveValues(name: string, resolve: ResolveName) {
  return name.startsWith("/")
    ? [name]
    : [...new Set([name, ...await resolve(name)])];
}

export async function relationshipQuery(
  query: string,
  resolveType: ResolveName,
  resolvePackage: ResolveName,
) {
  const terms: string[] = [];
  const clauses: string[] = [];
  for (const token of query.match(tokenPattern) ?? []) {
    const match = relationPattern.exec(token);
    const key = match?.[1].toLowerCase();
    if (!match || !key) {
      terms.push(token);
      continue;
    }
    const name = match[2] ?? match[3] ?? match[4];
    if (key === "is") {
      const kind = name.toLowerCase();
      clauses.push(
        filter(
          "kind",
          kind === "property" ? "field" : kind === "function" ? "method" : kind,
        ),
      );
    } else if (key === "name") {
      clauses.push(filter("name", name));
    } else if (key === "pkg" || key === "package") {
      clauses.push(
        alternatives(
          (await resolveValues(name, resolvePackage)).map((value) =>
            filter("package", value)
          ),
        ),
      );
    } else if (key === "in") {
      const [owners, packages] = await Promise.all([
        resolveValues(name, resolveType),
        resolveValues(name, resolvePackage),
      ]);
      clauses.push(alternatives([
        ...owners.map((value) => filter("owner", value)),
        ...packages.map((value) => filter("package", value)),
      ]));
    } else if (Object.hasOwn(relationships, key)) {
      const attribute: Relation =
        relationships[key as keyof typeof relationships];
      clauses.push(
        alternatives(
          (await resolveValues(name, resolveType)).map((value) =>
            filter(attribute, value)
          ),
        ),
      );
    } else {
      terms.push(token);
    }
  }
  return clauses.length
    ? { query: terms.join(" "), filters: clauses.join(" AND ") }
    : null;
}

// A short name can refer to several types in different packages. Resolve all
// exact short-name matches; never use a substring or typo-tolerant match.
export function typeLookup(paths: readonly string[]) {
  const names = new Map<string, string[]>();
  for (const path of paths) {
    const name = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
    const matches = names.get(name);
    if (matches) matches.push(path);
    else names.set(name, [path]);
  }
  return (name: string): readonly string[] =>
    names.get(name.toLowerCase()) ?? [];
}

// Packages are already encoded in the qualified type paths in the catalogue.
export function packageLookup(paths: readonly string[]) {
  const packages = new Set(
    paths.filter((path) => path.includes(".")).map((path) =>
      path.slice(0, path.lastIndexOf("."))
    ),
  );
  const names = new Map<string, string[]>();
  for (const path of packages) {
    const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
    const matches = names.get(name);
    if (matches) matches.push(path);
    else names.set(name, [path]);
  }
  return (name: string): readonly string[] =>
    names.get(name.toLowerCase()) ?? [];
}
