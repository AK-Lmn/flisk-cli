// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * GitHub has disabled github.com/flisk-sh/flisk (#127). Everything a user receives from `flisk create`, the
 * plugins or the Gemini extension must link to flisk-sh/flisk-cli instead. A link that continues with "-" (as in
 * flisk-cli or flisk-import) is fine. Historical records under docs/ and openspec/ keep their links on purpose.
 */
const DISABLED_REPO_LINK = /github\.com\/flisk-sh\/flisk(?![-\w])/;

const repoRoot = resolve(import.meta.dirname, "..", "..", "..", "..");
const SHIPPED = ["cli/templates", "cli/src", "plugins", "gemini"];
const SKIPPED_DIRS = new Set([
  "node_modules",
  "__tests__",
  "dist",
  "dist-bundle",
  "coverage",
  "test-results",
]);
const TEXT_FILE = /\.(md|mdx|txt|json|ya?ml|toml|ts|tsx|js|mjs|cjs|sh|star|tmpl|html|css|hbs)$/;

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return SKIPPED_DIRS.has(name) ? [] : filesUnder(path);
    return TEXT_FILE.test(name) ? [path] : [];
  });
}

describe("links to the disabled flisk-sh/flisk repository (#127)", () => {
  it("matches the disabled repository and nothing else", () => {
    expect(DISABLED_REPO_LINK.test("https://github.com/flisk-sh/flisk")).toBe(true);
    expect(DISABLED_REPO_LINK.test("[Flisk](https://github.com/flisk-sh/flisk)")).toBe(true);
    expect(DISABLED_REPO_LINK.test("https://github.com/flisk-sh/flisk/blob/main/docs/byo.md")).toBe(
      true,
    );
    expect(
      DISABLED_REPO_LINK.test("https://github.com/flisk-sh/flisk-cli/blob/main/docs/byo.md"),
    ).toBe(false);
    expect(DISABLED_REPO_LINK.test("https://github.com/flisk-sh/flisk-import")).toBe(false);
  });

  it("are absent from the templates, skills, plugins and CLI sources that ship to users", () => {
    const offenders = SHIPPED.flatMap((dir) => filesUnder(join(repoRoot, dir)))
      .filter((file) => DISABLED_REPO_LINK.test(readFileSync(file, "utf8")))
      .map((file) => relative(repoRoot, file));
    expect(offenders).toEqual([]);
  });
});
