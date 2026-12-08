import {
  compareDumps,
  DUMP,
  formatChanges,
  HISTORY,
  readHistory,
  VERSION,
} from "./changes.ts";
import { insertChange, requireCurrent, validatePair } from "../src/changes.ts";

const decoder = new TextDecoder();

async function git(...args: string[]): Promise<string> {
  const result = await new Deno.Command("git", {
    args,
    stdout: "piped",
    stderr: "piped",
  }).output();
  if (!result.success) {
    throw new Error(`git ${args.join(" ")}: ${decoder.decode(result.stderr).trim()}`);
  }
  return decoder.decode(result.stdout);
}

async function exists(path: string): Promise<boolean> {
  try {
    await Deno.lstat(path);
    return true;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return false;
    throw error;
  }
}

async function removeIfExists(path: string) {
  try {
    await Deno.remove(path);
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
}

async function requireCleanTree() {
  if ((await git("status", "--porcelain=v1", "--untracked-files=no")).trim()) {
    throw new Error("Commit or stash tracked changes before updating the dump.");
  }
}

async function requireIdleGit() {
  if ((await git("rev-parse", "--show-prefix")).trim()) {
    throw new Error("Run deno task update from the repository root.");
  }
  await git("symbolic-ref", "--quiet", "HEAD");
  for (const state of [
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "rebase-merge",
    "rebase-apply",
    "sequencer",
    "BISECT_LOG",
  ]) {
    if (await exists((await git("rev-parse", "--git-path", state)).trim())) {
      throw new Error("Finish the current Git operation before updating the dump.");
    }
  }
  await requireCleanTree();
}

async function requireLfsPointer(size: number) {
  const ref = `:${DUMP}`;
  // Avoid reading an accidentally staged multi-gigabyte Git blob into memory.
  if (Number((await git("cat-file", "-s", ref)).trim()) > 1024) {
    throw new Error(`${DUMP} was not staged as a Git LFS pointer.`);
  }
  const pointer = (await git("show", ref)).trim();
  const match = /^version https:\/\/git-lfs\.github\.com\/spec\/v1\r?\noid sha256:[a-f0-9]{64}\r?\nsize (\d+)$/.exec(pointer);
  if (!match || Number(match[1]) !== size) {
    throw new Error(`${DUMP} was not staged as a valid Git LFS pointer.`);
  }
}

async function update(incoming: string, to: string) {
  await requireIdleGit();
  const head = (await git("rev-parse", "HEAD")).trim();
  await git("lfs", "version");
  if ((await git("check-attr", "filter", "--", DUMP)).trim() !== `${DUMP}: filter: lfs`) {
    throw new Error(`${DUMP} must be tracked by Git LFS.`);
  }
  const from = (await Deno.readTextFile(VERSION)).trim();
  validatePair(from, to);
  const history = await readHistory();
  const versions = requireCurrent(history, from);
  if (versions.includes(to)) throw new Error(`Version already recorded: ${to}`);
  await git("ls-files", "--error-unmatch", "--", DUMP, VERSION, HISTORY);
  const source = await Deno.realPath(incoming);
  if (source === await Deno.realPath(DUMP)) {
    throw new Error("Supply the new dump separately; do not replace the old dump first.");
  }
  if (!(await Deno.stat(source)).isFile) {
    throw new Error("The incoming dump must be a regular file.");
  }

  // Keep the original files on the same filesystem for inexpensive rollback.
  // Copy the incoming dump once so the compared bytes are the committed bytes.
  const temp = await Deno.makeTempDir({ dir: ".", prefix: ".dump-update-" });
  const paths = [DUMP, VERSION, HISTORY];
  let dumpMoved = false;
  let versionMoved = false;
  let historyMoved = false;
  let stagingStarted = false;
  let preserveTemp = false;
  try {
    const nextDump = `${temp}/new-dump`;
    await Deno.copyFile(source, nextDump);
    const change = await compareDumps(DUMP, nextDump, from, to);
    const size = (await Deno.stat(nextDump)).size;
    await Deno.writeTextFile(`${temp}/new-version`, `${to}\n`);
    await Deno.writeTextFile(`${temp}/history.json`, formatChanges(insertChange(history, change)));

    // Recheck after the potentially lengthy comparison, before changing files.
    await requireIdleGit();
    if ((await git("rev-parse", "HEAD")).trim() !== head) {
      throw new Error("HEAD changed during the comparison. Retry the update.");
    }

    await Deno.rename(HISTORY, `${temp}/old-history`);
    historyMoved = true;
    await Deno.rename(`${temp}/history.json`, HISTORY);
    await Deno.rename(DUMP, `${temp}/old-dump`);
    dumpMoved = true;
    await Deno.rename(nextDump, DUMP);
    await Deno.rename(VERSION, `${temp}/old-version`);
    versionMoved = true;
    await Deno.rename(`${temp}/new-version`, VERSION);

    stagingStarted = true;
    await git("add", "--", ...paths);
    await requireLfsPointer(size);
    const staged = (await git("diff", "--cached", "--name-only", "-z"))
      .split("\0").filter(Boolean);
    if (!staged.includes(VERSION) || !staged.includes(HISTORY) ||
      staged.some((path) => !paths.includes(path))) {
      throw new Error("Unexpected staged files; refusing to commit.");
    }
    if (!staged.includes(DUMP)) {
      console.log("The incoming dump is byte-identical; only VERSION and history changed.");
    }
    const message = `Update Evrima dump from ${from} to ${to}`;
    // The index was clean initially and now contains only this update.
    console.log((await git("commit", "-m", message)).trim());
  } catch (error) {
    if (dumpMoved || versionMoved || historyMoved || stagingStarted) {
      try {
        if ((await git("rev-parse", "HEAD")).trim() !== head) {
          throw new Error("HEAD changed; refusing automatic rollback.");
        }
        if (stagingStarted) await git("reset", "--quiet", head, "--", ...paths);
        if (dumpMoved) {
          await removeIfExists(DUMP);
          await Deno.rename(`${temp}/old-dump`, DUMP);
        }
        if (versionMoved) {
          await removeIfExists(VERSION);
          await Deno.rename(`${temp}/old-version`, VERSION);
        }
        if (historyMoved) {
          await removeIfExists(HISTORY);
          await Deno.rename(`${temp}/old-history`, HISTORY);
        }
      } catch (rollbackError) {
        preserveTemp = true;
        throw new AggregateError(
          [error, rollbackError],
          `Update and rollback failed. Recovery files are in ${temp}. Inspect Git status.`,
        );
      }
    }
    throw error;
  } finally {
    if (!preserveTemp) {
      try {
        await Deno.remove(temp, { recursive: true });
      } catch (error) {
        console.warn(`Could not remove ${temp}: ${error}`);
      }
    }
  }
  console.log("Update committed locally. Run git push when ready.");
}

if (import.meta.main) {
  const [incoming, to] = Deno.args;
  if (!incoming || !to || Deno.args.length !== 2) {
    throw new Error("Usage: deno task update <new-dump> <new-version>");
  }
  await update(incoming, to);
}
