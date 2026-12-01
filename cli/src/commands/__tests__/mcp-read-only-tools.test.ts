// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runFlisk } from "../../test-support/run-flisk.js";

const listTools = `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })}\n`;

describe("flisk mcp --read-only --tools (#134)", () => {
  let cwd: string | undefined;
  afterEach(() => {
    if (cwd) rmSync(cwd, { recursive: true, force: true });
    cwd = undefined;
  });

  function serve(args: string[]) {
    cwd = mkdtempSync(join(tmpdir(), "flisk-mcp-read-only-"));
    const result = runFlisk(["mcp", ...args], { cwd, input: listTools, timeout: 30_000 });
    const response = JSON.parse(result.stdout.trim().split("\n")[0] ?? "null") as {
      result: { tools: { name: string }[] };
    };
    return { ...result, served: response.result.tools.map((tool) => tool.name) };
  }

  it("warns on stderr about a named write tool that read-only removes, and still serves the rest", () => {
    const result = serve(["--read-only", "--tools", "up,status"]);
    expect(result.status).toBe(0);
    expect(result.served).toEqual(["status"]);
    expect(result.stderr).toContain(
      "up is not read-only; skipped because of --read-only (or FLISK_MCP_READ_ONLY)",
    );
    expect(result.stderr).not.toContain("status is not read-only");
  });

  it("says nothing when every named tool is read-only", () => {
    const result = serve(["--read-only", "--tools", "status"]);
    expect(result.status).toBe(0);
    expect(result.served).toEqual(["status"]);
    expect(result.stderr).not.toContain("skipped because of");
  });
});
