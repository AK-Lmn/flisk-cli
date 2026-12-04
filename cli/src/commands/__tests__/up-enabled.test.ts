// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from "vitest";
import type { DiscoveredResource } from "../../types/index.js";
import { containerServiceSelection, createUpRun, type UpOptions } from "../up-steps.js";

function makeResource(name: string, enabled?: boolean): DiscoveredResource {
  return {
    name,
    type: "backend",
    stack: "main",
    port: enabled === false ? 4001 : 4000,
    path: `/tmp/project/services/main/${name}`,
    configPath: `/tmp/project/services/main/${name}/service.json`,
    config: {
      appName: name,
      appType: "backend",
      stack: "main",
      schemaVersion: 1,
      language: "bun",
      ...(enabled !== undefined ? { enabled } : {}),
    },
  };
}

const baseOptions: UpOptions = {
  verbose: false,
  quiet: true,
  dryRun: true,
  force: false,
  ignoreDrift: false,
  ignoreVersion: false,
  json: false,
  wait: false,
};

describe("container service selection with enabled: false (#363)", () => {
  it("omits enabled: false services from container startup selection", () => {
    const run = createUpRun(undefined, baseOptions);
    run.resources = [makeResource("api"), makeResource("web", false)];

    containerServiceSelection(run);

    expect(run.serviceNames).toEqual(["api"]);
    expect(run.focusServiceNames).toEqual(["api"]);
    expect(run.hasDisabledServices).toBe(true);
    expect(run.stackDescription).toBe("all stacks (1 stack, 1 service)");
  });

  it("keeps an enabled: false service when explicitly requested with --only", () => {
    const run = createUpRun(undefined, { ...baseOptions, only: ["web"] });
    run.resources = [makeResource("api"), makeResource("web", false)];

    containerServiceSelection(run);

    expect(run.serviceNames).toEqual(["web"]);
    expect(run.focusServiceNames).toEqual(["web"]);
  });
});
