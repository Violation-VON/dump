const WIKI = ".wiki";
const URL = "https://github.com/Violation-VON/dump.wiki.git";

let exists = true;
try {
  await Deno.stat(`${WIKI}/.git`);
} catch (e) {
  if (!(e instanceof Deno.errors.NotFound)) throw e;
  exists = false;
}

const args = exists
  ? ["-C", WIKI, "pull", "--ff-only"]
  : ["clone", "--depth=1", URL, WIKI];

const { success, code } = await new Deno.Command("git", {
  args,
  stdout: "inherit",
  stderr: "inherit",
}).spawn().status;

if (!success) {
  throw new Error(`Wiki synchronisation failed (git exit ${code}).`);
}
