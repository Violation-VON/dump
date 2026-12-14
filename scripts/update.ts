import {
  DUMP,
  formatChanges,
  HISTORY,
  readHistory,
  VERSION,
} from "./changes.ts";
import { insertChange, requireCurrent, validVersion } from "../src/changes.ts";
import { diffModels } from "./diff.ts";
import { parseDump } from "./parse.ts";

const [incoming, to, build, option] = Deno.args;
const force = option === "--force";
if (
  !(Deno.args.length === 3 || (Deno.args.length === 4 && force)) ||
  !validVersion(to) || !/^\d+$/.test(build)
) {
  throw new Error(
    "Usage: deno task update <new-jmap> <version> <steam-build-id> [--force]",
  );
}

// A Steam build is published at most once unless explicitly forced or missing.
if (!force) {
  const recorded = await Deno.readTextFile("STEAM_BUILD_ID").catch((error) => {
    if (error instanceof Deno.errors.NotFound) return "";
    throw error;
  });
  const dump = await Deno.stat(DUMP).catch((error) => {
    if (error instanceof Deno.errors.NotFound) return null;
    throw error;
  });
  if (recorded.trim() === build && dump?.isFile && dump.size > 0) {
    console.log(`Steam build ${build} unchanged; skipping publication`);
    Deno.exit(0);
  }
}

const from = (await Deno.readTextFile(VERSION)).trim();
const history = await readHistory();
requireCurrent(history, from);

if (to !== from) {
  const old = await parseDump(DUMP);
  const next = await parseDump(incoming);
  const change = diffModels(old, next, from, to);
  await Deno.writeTextFile(
    HISTORY,
    formatChanges(insertChange(history, change)),
  );
  await Deno.writeTextFile(VERSION, `${to}\n`);
}

// The JMap is the original UE4SS output, including metadata unused by the site.
await Deno.copyFile(incoming, DUMP);
await Deno.writeTextFile("STEAM_BUILD_ID", `${build}\n`);
