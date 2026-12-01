// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { FliskError } from "../utils/errors.js";
import type { McpTool, McpToolPolicy } from "./server.js";

export interface McpPolicyOptions {
  readOnly?: boolean;
  /** Comma-separated tool names (the `--tools` value). */
  tools?: string;
}

function isTruthy(value: string | undefined): boolean {
  return value !== undefined && ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

/** The read-only switch and the allowlist names, from the flags or, when a flag is absent, the environment. */
function policyInput(
  options: McpPolicyOptions,
  env: NodeJS.ProcessEnv,
): { readOnly: boolean; names: string[] } {
  const readOnly = options.readOnly ?? isTruthy(env.FLISK_MCP_READ_ONLY);
  const rawList = options.tools ?? env.FLISK_MCP_TOOLS;
  const names = (rawList ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  return { readOnly, names };
}

/**
 * The tools named in the allowlist that read-only mode removes because they can change something. Read-only and
 * `--tools` intersect, so `--read-only --tools up,status` serves only `status`; `flisk mcp` warns about each name here
 * on stderr instead of dropping it silently. Unknown names are left to `resolveToolPolicy`, which rejects them.
 */
export function toolsSkippedByReadOnly(
  tools: readonly McpTool[],
  options: McpPolicyOptions,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const { readOnly, names } = policyInput(options, env);
  if (!readOnly) return [];
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  return names.filter((name) => {
    const tool = byName.get(name);
    return tool !== undefined && tool.annotations?.readOnlyHint !== true;
  });
}

/**
 * Builds the policy for `flisk mcp --read-only` and `--tools a,b`; the environment variables FLISK_MCP_READ_ONLY and
 * FLISK_MCP_TOOLS apply when the flag is absent. Read-only keeps only tools annotated `readOnlyHint`; an allowlist keeps only
 * the named tools; both together keep the read-only tools that are named. Returns null when nothing is restricted.
 */
export function resolveToolPolicy(
  tools: readonly McpTool[],
  options: McpPolicyOptions,
  env: NodeJS.ProcessEnv = process.env,
): McpToolPolicy | null {
  const { readOnly, names } = policyInput(options, env);
  if (!readOnly && names.length === 0) return null;

  const known = new Set(tools.map((tool) => tool.name));
  const unknown = names.filter((name) => !known.has(name));
  if (unknown.length > 0) {
    throw new FliskError(`Unknown MCP tool in the allowlist: ${unknown.join(", ")}`, [
      `Available tools: ${[...known].join(", ")}`,
    ]);
  }
  const allowed = new Set(names);
  const hasAllowlist = names.length > 0;

  return {
    isAllowed: (tool) =>
      (!readOnly || tool.annotations?.readOnlyHint === true) &&
      (!hasAllowlist || allowed.has(tool.name)),
    refusal: (tool) => {
      const why =
        readOnly && tool.annotations?.readOnlyHint !== true
          ? "this Flisk MCP server is read-only (started with --read-only or FLISK_MCP_READ_ONLY), so it only runs tools that change nothing"
          : "this Flisk MCP server only allows an explicit list of tools (--tools or FLISK_MCP_TOOLS)";
      return `${tool.name} is not available: ${why}. Do not retry it. Ask the user to run the command themselves, or to restart the MCP server without ${readOnly ? "--read-only" : "--tools"} to give you write access.`;
    },
  };
}
