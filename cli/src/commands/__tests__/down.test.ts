// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as docker from "../../utils/docker.js";
import * as nativeRuntime from "../../utils/native-runtime.js";

const emitted: Array<Record<string, unknown>> = [];

vi.mock("../../utils/json-output.js", () => ({
  createJsonEmitter: () => (data: Record<string, unknown>) => {
    emitted.push(data);
  },
}));

import { downCommand } from "../down.js";

const originalCwd = process.cwd();
const tempDirs: string[] = [];

function createProject(nativeRun = false): string {
  const dir = mkdtempSync(join(tmpdir(), "flisk-down-json-"));
  tempDirs.push(dir);
  mkdirSync(join(dir, ".flisk"), { recursive: true });
  writeFileSync(
    join(dir, ".flisk", "project.json"),
    JSON.stringify({ version: "1.0.0", project: { name: "app1" } }),
    "utf-8",
  );
  if (nativeRun) {
    mkdirSync(join(dir, ".flisk", "native"), { recursive: true });
    writeFileSync(
      join(dir, ".flisk", "native", "run.json"),
      JSON.stringify({ pid: 999999, services: { api: { pid: 999998 } } }),
      "utf-8",
    );
  }
  return dir;
}

describe("down command module contract", () => {
  afterEach(() => {
    emitted.length = 0;
    process.chdir(originalCwd);
    vi.restoreAllMocks();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("publishes the down command", () => {
    expect(typeof downCommand.parseAsync).toBe("function");
  });

  it("emits the shared runtime, idle, and stopped keys for native and docker --json", async () => {
    const nativeDir = createProject(true);
    vi.spyOn(nativeRuntime, "stopNativeRun").mockResolvedValue({
      wasRunning: true,
      services: ["api"],
      stale: false,
    });
    await downCommand.parseAsync(["node", "flisk", "--project", nativeDir, "--json"], {
      from: "node",
    });
    expect(emitted[0]).toMatchObject({
      ok: true,
      runtime: "native",
      idle: false,
      stopped: ["api"],
    });

    emitted.length = 0;
    vi.restoreAllMocks();
    const dockerDir = createProject(false);
    vi.spyOn(docker, "getContainerRuntimeStatus").mockReturnValue("missing");
    await downCommand.parseAsync(["node", "flisk", "--project", dockerDir, "--json"], {
      from: "node",
    });
    expect(emitted[0]).toMatchObject({
      ok: true,
      runtime: "docker",
      idle: true,
      stopped: [],
    });
  });
});
