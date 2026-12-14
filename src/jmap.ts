import type { JMapFunction, JMapProperty } from "./types.ts";

const SIMPLE: Record<string, string> = {
  FloatProperty: "float",
  DoubleProperty: "double",
  IntProperty: "int32",
  Int8Property: "int8",
  Int16Property: "int16",
  Int64Property: "int64",
  UInt16Property: "uint16",
  UInt32Property: "uint32",
  UInt64Property: "uint64",
  ByteProperty: "uint8",
  BoolProperty: "bool",
  NameProperty: "FName",
  StrProperty: "FString",
  TextProperty: "FText",
};

// The native property record is retained, not reduced to a proprietary type tuple.
// A single formatter serves the reference pages and the historical declaration syntax.
export function propertyType(
  p: JMapProperty | undefined,
  reference: (path: string) => string = (path) => path,
  literal: (text: string) => string = (text) => text,
): string {
  if (!p) return literal("?");
  const target = (path: string | null | undefined, fallback: string) =>
    path && path !== "None" ? reference(path) : literal(fallback);
  const wrap = (name: string, ...args: (JMapProperty | undefined)[]) =>
    literal(name + "<") + args.map((arg) =>
      propertyType(arg, reference, literal)
    ).join(literal(", ")) + literal(">");
  switch (p.type) {
    case "ArrayProperty":
      return wrap("TArray", p.inner);
    case "SetProperty":
      return wrap("TSet", p.key_prop);
    case "MapProperty":
      return wrap("TMap", p.key_prop, p.value_prop);
    case "OptionalProperty":
      return wrap("TOptional", p.inner);
    case "EnumProperty":
      return target(p.enum, "enum");
    case "ByteProperty":
      return p.enum && p.enum !== "None" ? reference(p.enum) : literal("uint8");
    case "StructProperty":
      return target(p.struct, "struct");
    case "ClassProperty":
    case "SoftClassProperty":
      return literal("TSubclassOf<") + target(p.meta_class, "UObject") +
        literal(">");
    case "ObjectProperty":
    case "ObjectPtrProperty":
    case "WeakObjectProperty":
    case "SoftObjectProperty":
    case "LazyObjectProperty":
      return target(p.property_class, "UObject") + literal("*");
    case "InterfaceProperty":
      return target(p.interface_class, "UObject") + literal("*");
    default:
      return literal(SIMPLE[p.type] ?? p.type.replace(/Property$/, ""));
  }
}
function flag(p: JMapProperty, name: string): boolean {
  return typeof p.flags === "string" &&
    new RegExp(`\\b${name}\\b`).test(p.flags);
}
export function returnProperty(fn: JMapFunction): JMapProperty | undefined {
  return fn.properties?.find((p) =>
    flag(p, "CPF_ReturnParm") || p.name === "ReturnValue"
  );
}
export function parameters(fn: JMapFunction): JMapProperty[] {
  const ret = returnProperty(fn);
  return (fn.properties ?? []).filter((p) => p !== ret && flag(p, "CPF_Parm"));
}
