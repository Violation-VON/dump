import { DUMP, formatChanges, HISTORY, readHistory, VERSION } from "./changes.ts";
import { insertChange, requireCurrent, validVersion } from "../src/changes.ts";
import { diffModels } from "./diff.ts";
import { parseDump } from "./parse.ts";

const [incoming, to, build] = Deno.args;
if (Deno.args.length !== 3 || !validVersion(to) || !/^\d+$/.test(build)) {
  throw new Error("Usage: deno task update <new-jmap> <version> <steam-build-id>");
}

const from = (await Deno.readTextFile(VERSION)).trim();
const history = await readHistory();
requireCurrent(history, from);

if (to !== from) {
  const old = await parseDump(DUMP);
  const next = await parseDump(incoming);
  const change = diffModels(old, next, from, to);
  await Deno.writeTextFile(HISTORY, formatChanges(insertChange(history, change)));
  await Deno.writeTextFile(VERSION, `${to}\n`);
}

// The JMap is the original UE4SS output, including metadata unused by the site.
await Deno.copyFile(incoming, DUMP);
await Deno.writeTextFile("STEAM_BUILD_ID", `${build}\n`);
