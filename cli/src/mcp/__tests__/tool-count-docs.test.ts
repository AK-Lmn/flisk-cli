// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TOOL_TABLE } from "../tools/table.js";

// The docs sit at the repository root, four levels above this folder.
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const DOCUMENTED = ["README.md", "docs/agents/flisk-for-agents.md"];

function read(relative: string): string {
  return readFileSync(join(repoRoot, relative), "utf8");
}

// The counts a reader sees must be the counts tools/list returns. Both drifted
// before (#132): the README promised a tool the server did not list.
describe("the documented MCP tool counts match the server (#132)", () => {
  const total = TOOL_TABLE.length;
  const readOnly = TOOL_TABLE.filter((tool) => tool.annotations.readOnlyHint === true).length;

  it("states the number of tools in the table", () => {
    expect(total).toBeGreaterThan(0);
    for (const file of DOCUMENTED) {
      const counts = [...read(file).matchAll(/(\d+) tools\b/g)].map((match) => Number(match[1]));
      expect(counts.length, `${file} names the tool count`).toBeGreaterThan(0);
      for (const count of counts) {
        expect(count, `${file} says ${count} tools, the server lists ${total}`).toBe(total);
      }
    }
  });

  it("states how many tools --read-only leaves", () => {
    for (const file of DOCUMENTED) {
      const counts = [...read(file).matchAll(/(\d+) read-only\b/g)].map((match) =>
        Number(match[1]),
      );
      expect(counts.length, `${file} names the read-only count`).toBeGreaterThan(0);
      for (const count of counts) {
        expect(count, `${file} says ${count} read-only, the table marks ${readOnly}`).toBe(
          readOnly,
        );
      }
    }
  });

  it("keeps the read-only list in the agent guide exact", () => {
    const guide = read("docs/agents/flisk-for-agents.md");
    const readOnlyNames = TOOL_TABLE.filter((tool) => tool.annotations.readOnlyHint === true).map(
      (tool) => tool.name,
    );
    // Compare only the sentence that lists the read-only tools, not every mention in the guide.
    const match = guide.match(/^The read-only ones change nothing: ([^.]+)\./m);
    expect(match, "read-only tool list sentence is present").not.toBeNull();
    const listed = [...(match?.[1] ?? "").matchAll(/`([^`]+)`/g)].map((m) => m[1]).sort();
    expect(listed).toEqual([...readOnlyNames].sort());
  });
});
