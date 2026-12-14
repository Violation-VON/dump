import {
  type ChangeSet,
  type History,
  insertChange,
  totals,
  validatePair,
  versionsOf,
} from "../src/changes.ts";
import { diffModels } from "./diff.ts";
import { parseDump } from "./parse.ts";

export const DUMP = "UE4SS.jmap";
export const VERSION = "VERSION";
export const HISTORY = "changes.json";

export function formatChanges(history: History): string {
  return JSON.stringify(history, null, 2) + "\n";
}

export async function readHistory(): Promise<History> {
  const history: History = JSON.parse(await Deno.readTextFile(HISTORY));
  versionsOf(history);
  return history;
}

export async function compareDumps(
  oldDump: string,
  newDump: string,
  from: string,
  to: string,
): Promise<ChangeSet> {
  validatePair(from, to);
  console.log(`Comparing ${from} → ${to}`);
  const oldModel = await parseDump(oldDump);
  if (!oldModel.types.length) {
    throw new Error(
      `No types found in ${oldDump}. Is the Git LFS dump available?`,
    );
  }
  const newModel = await parseDump(newDump);
  if (!newModel.types.length) {
    throw new Error(`No types found in ${newDump}. Is this a UE4SS JMap?`);
  }
  const change = diffModels(oldModel, newModel, from, to);
  const counts = totals(change);
  console.log(
    `${counts.Added} added, ${counts.Removed} removed, ${counts.Modified} modified types`,
  );
  return change;
}

if (import.meta.main) {
  const [newDump, to, oldDump = DUMP, oldVersion] = Deno.args;
  if (!newDump || !to || ![2, 4].includes(Deno.args.length)) {
    throw new Error(
      "Usage: deno task changes <new-dump> <new-version> [<old-dump> <old-version>]",
    );
  }
  const from = oldVersion ?? (await Deno.readTextFile(VERSION)).trim();
  const original = await readHistory();
  const change = await compareDumps(oldDump, newDump, from, to);
  const next = insertChange(original, change);
  // Same-directory temporary file, so an interrupted write cannot truncate history.
  const temp = await Deno.makeTempFile({ dir: ".", prefix: ".changes-" });
  try {
    await Deno.writeTextFile(temp, formatChanges(next));
    if (formatChanges(await readHistory()) !== formatChanges(original)) {
      throw new Error("History changed during comparison. Retry the command.");
    }
    await Deno.rename(temp, HISTORY);
  } finally {
    await Deno.remove(temp).catch((error) => {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
    });
  }
  console.log(
    `Updated ${HISTORY}. The source dumps and VERSION were not changed.`,
  );
}
