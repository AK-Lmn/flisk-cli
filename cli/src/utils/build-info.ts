// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface BuildInfo {
  commit: string;
  commitSha?: string;
  version?: string;
  [key: string]: unknown;
}

let buildInfoCache: BuildInfo | null | undefined;

export function clearBuildInfoCache(): void {
  buildInfoCache = undefined;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function findBuildInfoFile(): string | null {
  if (process.env.FLISK_BUILD_INFO_PATH !== undefined) {
    return process.env.FLISK_BUILD_INFO_PATH;
  }
  if (process.env.FLISK_BUILD_INFO_FILE !== undefined) {
    return process.env.FLISK_BUILD_INFO_FILE;
  }

  const cliRoot = resolve(__dirname, "..", "..");
  const distDir = resolve(__dirname, "..");
  const exeDir = dirname(process.execPath);
  const isStandalone = !/^(node|bun)(\.exe)?$/i.test(basename(process.execPath));

  const candidates = [
    ...(isStandalone
      ? [join(exeDir, "flisk-cli", "build-info.json"), join(exeDir, "build-info.json")]
      : []),
    join(cliRoot, "dist-bundle", "build-info.json"),
    join(distDir, "build-info.json"),
    join(cliRoot, "build-info.json"),
    join(__dirname, "build-info.json"),
    join(process.cwd(), "build-info.json"),
    join(process.cwd(), "node_modules", "@flisk-sh", "flisk", "build-info.json"),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

export function getBuildInfo(customPath?: string): BuildInfo | null {
  if (!customPath && buildInfoCache !== undefined) {
    return buildInfoCache;
  }

  const filePath = customPath ?? findBuildInfoFile();
  if (!filePath || !existsSync(filePath)) {
    if (!customPath) {
      buildInfoCache = null;
    }
    return null;
  }

  try {
    const raw = readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const candidates = [parsed.commit, parsed.commitSha, parsed.sha];
    let commit = "";
    for (const val of candidates) {
      if (typeof val === "string" && val.trim().length > 0) {
        commit = val.trim();
        break;
      }
    }
    if (!commit) {
      if (!customPath) buildInfoCache = null;
      return null;
    }
    const info: BuildInfo = {
      ...parsed,
      commit,
      commitSha: commit,
    };
    if (!customPath) {
      buildInfoCache = info;
    }
    return info;
  } catch {
    if (!customPath) {
      buildInfoCache = null;
    }
    return null;
  }
}

export function getBuildCommit(customPath?: string): string | null {
  if (process.env.FLISK_BUILD_COMMIT?.trim()) {
    const envCommit = process.env.FLISK_BUILD_COMMIT.trim();
    if (envCommit !== "unknown") {
      return envCommit;
    }
  }
  const info = getBuildInfo(customPath);
  if (info?.commit && info.commit !== "unknown") {
    return info.commit;
  }
  if (process.env.GITHUB_SHA?.trim()) {
    const ghSha = process.env.GITHUB_SHA.trim();
    if (ghSha !== "unknown") {
      return ghSha;
    }
  }
  return null;
}
