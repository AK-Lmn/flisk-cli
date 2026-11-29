// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PACKAGE_JSON, PROJECT_JSON } from "../constants.js";
import { findProjectRoot } from "../paths.js";

/*
 * Whether a project expects the local Verdaccio npm registry, decided from files in the project only.
 * The project's .npmrc and package.json are searched for the registry's port or name and nothing else
 * is read from them. This module makes no network calls; the registry probe lives in process.ts.
 */

export function projectConfigEnablesVerdaccio(
  projectRoot: string = findProjectRoot() ?? process.cwd(),
): boolean {
  const projectJsonPath = join(projectRoot, ".flisk", PROJECT_JSON);
  if (!existsSync(projectJsonPath)) return false;
  try {
    const parsed = JSON.parse(readFileSync(projectJsonPath, "utf-8")) as {
      optional_infra?: { verdaccio?: boolean };
      phases?: Record<string, { enabledStacks?: string[] }>;
    };
    return (
      parsed.optional_infra?.verdaccio === true ||
      Object.values(parsed.phases ?? {}).some((phase) =>
        (phase.enabledStacks ?? []).includes("verdaccio"),
      )
    );
  } catch {
    return false;
  }
}

export function npmrcPointsAtVerdaccio(projectRoot: string): boolean {
  for (const candidate of [join(projectRoot, ".npmrc"), join(projectRoot, PACKAGE_JSON)]) {
    if (!existsSync(candidate)) continue;
    try {
      const text = readFileSync(candidate, "utf-8");
      if (/:4873\b/.test(text) || /verdaccio/i.test(text)) {
        return true;
      }
    } catch {
      // ignore
    }
  }
  return false;
}

export function projectExpectsVerdaccio(
  projectRoot: string = findProjectRoot() ?? process.cwd(),
): boolean {
  return projectConfigEnablesVerdaccio(projectRoot) || npmrcPointsAtVerdaccio(projectRoot);
}
