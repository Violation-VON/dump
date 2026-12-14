// Native JMap reflection records. Only search/navigation indices are derived.
export interface JMapProperty {
  type: string;
  name: string;
  offset: number;
  size?: number;
  array_dim?: number;
  flags?: string;
  inner?: JMapProperty;
  key_prop?: JMapProperty;
  value_prop?: JMapProperty;
  container?: JMapProperty;
  enum?: string | null;
  struct?: string | null;
  property_class?: string | null;
  meta_class?: string | null;
  interface_class?: string | null;
  signature_function?: string | null;
  [key: string]: unknown;
}
export interface JMapObject {
  type: string;
  outer?: string | null;
  super_struct?: string | null;
  properties?: JMapProperty[];
  names?: [string, string | number][];
  [key: string]: unknown;
}
export interface JMap {
  metadata?: Record<string, unknown>;
  objects: Record<string, JMapObject>;
}
export interface JMapFunction extends JMapObject {
  name: string;
}
export interface Members {
  properties: JMapProperty[];
  functions: JMapFunction[];
  names?: [string, string][];
}
export enum Kind {
  Class,
  Struct,
  Enum,
}
export const KINDS = [
  { name: "class", letter: "C" },
  { name: "struct", letter: "S" },
  { name: "enum", letter: "E" },
] as const;
export type TypeRow = [name: string, pkg: number, parent: number, kind: Kind];
export interface Meta {
  counts: { fields: number; methods: number; values: number };
  pk: string[];
  t: TypeRow[];
}
export interface SearchIndex {
  t: string[];
  s: string;
  n: string[];
  o: number[];
  k: string;
}
