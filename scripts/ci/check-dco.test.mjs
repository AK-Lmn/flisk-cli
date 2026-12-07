import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { unsignedCommits } from "./check-dco.mjs";

test("reports only unsigned human commits, and prints repair commands on failure", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "flisk-dco-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-qb", "main");
  git("config", "user.name", "Contributor");
  git("config", "user.email", "contributor@example.invalid");
  git("config", "commit.gpgsign", "false");
  const commit = (...args) => {
    git("commit", "--allow-empty", "-qm", "Fixture", ...args);
    return git("rev-parse", "HEAD");
  };
  const base = commit();
  const signed = commit("-s");
  const unsigned = commit();
  commit("--author=fixture[bot] <bot@example.invalid>");
  git("switch", "-qc", "side", signed);
  commit("-s");
  git("switch", "-q", "main");
  git("merge", "--no-ff", "-qm", "Unsigned merge", "side");
  const head = git("rev-parse", "HEAD");
  assert.deepEqual(unsignedCommits(cwd, base, head), [unsigned]);
  assert.deepEqual(unsignedCommits(cwd, base, signed), []);

  const script = fileURLToPath(new URL("./check-dco.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [script, base, head], { cwd, encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes(unsigned));
  assert.ok(result.stderr.includes("git commit --amend -s"));
  assert.ok(result.stderr.includes("git rebase --signoff"));
});
