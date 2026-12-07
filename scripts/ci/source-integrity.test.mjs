import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inspectRange, inspectSource } from "./source-integrity.mjs";

test("detects the reported placeholder replacement with line counts", () => {
  assert.equal(inspectSource({ path: "cli/src/config.ts", text: " [FILE_CONTENT]\n", added: 1, deleted: 516 }),
    "cli/src/config.ts: template placeholder (516 lines before, 1 after (+1/-516))");
});

test("rejects embedded known tokens and single uppercase placeholders even with the override", () => {
  for (const text of ["const x = '[FILE_CONTENT]';\n", " [NEXT_BLOCK] \n"]) {
    assert.match(inspectSource({ path: "cli/src/config.ts", text, added: 1, deleted: 1, allowLargeDeletion: true }),
      /template placeholder/);
  }
});

test("distinguishes a near-total deletion from a large rewrite or a small source file", () => {
  const entry = { path: "cli/src/config.ts", text: "export {};\n", added: 1, deleted: 516 };
  assert.match(inspectSource(entry), /large source deletion/);
  assert.equal(inspectSource({ ...entry, allowLargeDeletion: true }), null);
  assert.equal(inspectSource({ ...entry, deleted: 10 }), null);
  assert.equal(inspectSource({ ...entry, text: "export {};\n".repeat(450), added: 450 }), null);
});

test("checks committed source replacements and ignores complete deletions and generated files", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "source-integrity-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "--quiet");
  const src = join(cwd, "cli", "src");
  mkdirSync(src, { recursive: true });
  const old = "export {};\n".repeat(516);
  for (const name of ["feature file.ts", "gone.ts", "spec.generated.ts"]) writeFileSync(join(src, name), old);
  git("add", ".");
  const commit = () => {
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture");
    return git("rev-parse", "HEAD");
  };
  const base = commit();
  writeFileSync(join(src, "feature file.ts"), "[FILE_CONTENT]\n");
  writeFileSync(join(src, "spec.generated.ts"), "[FILE_CONTENT]\n");
  rmSync(join(src, "gone.ts"));
  git("add", "-A");
  const head = commit();
  assert.deepEqual(inspectRange(cwd, base, head), [
    "cli/src/feature file.ts: template placeholder (516 lines before, 1 after (+1/-516))",
  ]);
});
