const relationships = {
  returns: "returnTypes",
  accepts: "parameterTypes",
  field: "fieldTypes",
  extends: "ancestors",
  references: "referencedTypes",
  returntypes: "returnTypes",
  parametertypes: "parameterTypes",
  fieldtypes: "fieldTypes",
  ancestors: "ancestors",
  referencedtypes: "referencedTypes",
} as const;

type Relation = typeof relationships[keyof typeof relationships];
type ResolveType = (name: string) => Promise<readonly string[]>;

// Only recognised qualifiers with complete type names are removed from the query.
// Ordinary quoted search phrases and unrecognised tokens remain untouched.
const tokenPattern = /(?:[^\s"']+|"[^"]*"|'[^']*')+/g;
const relationPattern = /^([a-z]+):(?:"([\w./-]+)"|'([\w./-]+)'|([\w./-]+))$/i;

export async function relationshipQuery(query: string, resolveType: ResolveType) {
  const terms: string[] = [];
  const clauses: string[] = [];
  for (const token of query.match(tokenPattern) ?? []) {
    const match = relationPattern.exec(token);
    const key = match?.[1].toLowerCase();
    if (!match || !key || !Object.hasOwn(relationships, key)) {
      terms.push(token);
      continue;
    }
    const attribute: Relation = relationships[key as keyof typeof relationships];
    const name = match[2] ?? match[3] ?? match[4];
    const values = name.startsWith("/")
      ? [name]
      : [...new Set([name, ...await resolveType(name)])];
    // JSON quoting escapes the value; attribute names are from the fixed map.
    const alternatives = values.map((value) => `${attribute}:${JSON.stringify(value)}`);
    clauses.push(alternatives.length === 1 ? alternatives[0] : `(${alternatives.join(" OR ")})`);
  }
  return clauses.length ? { query: terms.join(" "), filters: clauses.join(" AND ") } : null;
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
  return (name: string): readonly string[] => names.get(name.toLowerCase()) ?? [];
}
