// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
/**
 * `flisk export render|wrangler|compose`: runs the pinned @flisk-sh/flisk-export, which writes render.yaml, wrangler.toml
 * or a standalone docker-compose.yml from service.json and stops there. It never deploys, never creates DNS records and never calls a cloud API (the
 * export scope agreed in AGENTS.md, "Local-only by default").
 */
import { type SpawnOptions, spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { isAbsolute, resolve, sep } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { stripVTControlCharacters } from "node:util";
import { Command } from "commander";
import pkg from "../../package.json" with { type: "json" };
import { errorFactories, runCommand } from "../utils/errors.js";
import { failureFromStderr, JsonCommandError, runJsonCommand } from "../utils/json-command.js";
import {
  findPackageRunner,
  type NpxInvocation,
  type PackageRunner,
  type PackageRunnerRuntime,
  packageRunnerError,
  packageRunnerInvocation,
  safePackageSpec,
} from "../utils/npx-invocation.js";
import { findProjectRoot } from "../utils/paths.js";

/**
 * The generators live in their own repo (flisk-sh/flisk-export) so they can ship without a CLI release, and are run
 * from npm at a pinned version so a push to its main branch cannot change what `flisk export` does. Move the pin
 * when a new version is published. `FLISK_EXPORT_PACKAGE` overrides the package spec.
 */
export const EXPORT_PACKAGE = "@flisk-sh/flisk-export@0.10.0";

type SpawnFn = (command: string, args: string[], options: SpawnOptions) => ReturnType<typeof spawn>;

interface ExportCapture {
  stdout: string;
  stderr: string;
  json: boolean;
}

export function exportInvocation(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  runtime: Omit<PackageRunnerRuntime, "platform"> = {},
): NpxInvocation & { pkg: string } {
  const pkg = safePackageSpec(env.FLISK_EXPORT_PACKAGE, EXPORT_PACKAGE);
  const invocation = packageRunnerInvocation([pkg, ...args], {
    ...runtime,
    platform,
    pathEnv: runtime.pathEnv ?? env.PATH ?? env.Path,
  });
  return { ...invocation, pkg };
}

function unavailableHint(pkg: string, exitCode: number, runner: PackageRunner): string {
  return `flisk export: ${runner} could not download or start ${pkg} (exit code ${exitCode}). Check package availability and network access, or set FLISK_EXPORT_PACKAGE.`;
}

const NPM_FETCH_ERROR =
  /^npm (?:ERR!|error) code (?:E401|E403|E404|ETARGET|ENOTCACHED|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT)$/i;
const NPM_HTTP_ERROR_CODE = /^npm (?:ERR!|error) code E(429|5\d\d)$/i;
const NPM_HTTP_FETCH_ERROR = /^npm (?:ERR!|error) (\d{3}) .+? - GET (https?:\/\/\S+)(?: - .*)?$/i;
const NPM_BIN_ERROR = /^npm (?:ERR!|error) could not determine executable to run$/i;
const CMD_NPX_ERROR = /^'npx\.cmd' is not recognized as an internal or external command,?$/i;

function isPackageRequest(address: string, pkg: string, packageName: string | undefined): boolean {
  try {
    const url = new URL(address);
    if (!packageName) return URL.parse(pkg)?.href === url.href;

    const path = decodeURIComponent(url.pathname).replace(/\/-\/[^/]+\.tgz$/, "");
    return (
      path.endsWith(`/${packageName}`) &&
      (packageName.startsWith("@") || !path.split("/").at(-2)?.startsWith("@"))
    );
  } catch {
    return false;
  }
}

/** Match package runner diagnostics. A generic error or exit code can come from the exporter itself. */
function reportsPackageUnavailable(
  stderr: string,
  { pkg, windowsVerbatimArguments }: NpxInvocation & { pkg: string },
  runner: PackageRunner,
): boolean {
  const lines = stripVTControlCharacters(stderr)
    .split(/\r?\n/)
    .map((line) => line.trim());
  const packageName = /^((?:@[\w.-]+\/)?[\w.-]+)(?:@.+)?$/.exec(pkg)?.[1];
  if (runner === "bunx") {
    return (
      lines.includes(`error: ${pkg} failed to resolve`) ||
      lines.includes(
        `error: could not determine executable to run for package ${packageName ?? pkg}`,
      )
    );
  }

  return lines.some((line) => {
    if (
      NPM_FETCH_ERROR.test(line) ||
      NPM_BIN_ERROR.test(line) ||
      (windowsVerbatimArguments && CMD_NPX_ERROR.test(line))
    ) {
      return true;
    }
    const status = NPM_HTTP_ERROR_CODE.exec(line)?.[1];
    if (!status) return false;
    return lines.some((entry) => {
      const request = NPM_HTTP_FETCH_ERROR.exec(entry);
      const address = request?.[2];
      return (
        address !== undefined &&
        request?.[1] === status &&
        isPackageRequest(address, pkg, packageName)
      );
    });
  });
}

/** Runs flisk-export with the caller's terminal and resolves to its exit code. */
export function runExport(
  args: string[],
  spawnFn: SpawnFn = spawn,
  env: NodeJS.ProcessEnv = process.env,
  runtime: PackageRunnerRuntime = {},
  capture?: ExportCapture,
): Promise<number> {
  const pathEnv = runtime.pathEnv ?? env.PATH ?? env.Path;
  const platform = runtime.platform ?? process.platform;
  const invocation = exportInvocation(args, env, platform, { ...runtime, pathEnv });
  const runner = findPackageRunner(pathEnv, platform);
  return new Promise((resolve) => {
    let spawnFailed = false;
    let stderr = "";
    const stderrDecoder = new StringDecoder("utf8");
    const stdoutDecoder = new StringDecoder("utf8");
    const diagnostic = (message: string) => {
      if (capture) capture.stderr += `${message}\n`;
      else console.error(message);
    };
    const child = spawnFn(invocation.command, invocation.args, {
      stdio: capture?.json ? ["ignore", "pipe", "pipe"] : ["inherit", "inherit", "pipe"],
      shell: false,
      windowsVerbatimArguments: invocation.windowsVerbatimArguments,
      // A pipe is not a TTY, so ask colour-aware tools to keep their colour on stderr.
      ...(!capture?.json && process.stderr.isTTY
        ? { env: { ...process.env, FORCE_COLOR: "1" } }
        : {}),
    });
    child.stdout?.on("data", (chunk: Buffer) => {
      if (capture) capture.stdout += stdoutDecoder.write(chunk);
    });
    // Relay stderr live while keeping diagnostics that may be split across chunks.
    child.stderr?.on("data", (chunk: Buffer | string) => {
      stderr += typeof chunk === "string" ? chunk : stderrDecoder.write(chunk);
      if (!capture) process.stderr.write(chunk);
    });
    child.on("error", (err) => {
      spawnFailed = true;
      diagnostic(packageRunnerError("flisk export", err.message));
      resolve(127);
    });
    child.on("close", (code) => {
      if (spawnFailed) return;
      stderr += stderrDecoder.end();
      const exitCode = code ?? 1;
      if (capture) {
        capture.stdout += stdoutDecoder.end();
        capture.stderr += stderr;
      }
      if (exitCode !== 0 && reportsPackageUnavailable(stderr, invocation, runner)) {
        diagnostic(unavailableHint(invocation.pkg, exitCode, runner));
      }
      resolve(exitCode);
    });
  });
}

/** Every argument goes to flisk-export as given; --dry-run is declared here so it shows in help and is put back. */
export function buildForwardedExportArgs(
  args: string[],
  options: { dryRun?: boolean } = {},
): string[] {
  const forwarded = [...args];
  if (options.dryRun && !forwarded.includes("--dry-run")) forwarded.push("--dry-run");
  return forwarded;
}

const EXPORT_TARGETS = new Set(["render", "wrangler", "compose"]);
/** Exporter options that take a value, so the value is not read as the project directory. */
const EXPORT_VALUE_OPTIONS = new Set(["--resource", "--route", "--out"]);

/**
 * The directory an export target reads service.json from: its `[dir]` argument, or the current directory.
 * Returns null for anything that is not render, wrangler or compose, and for --help, which need no project.
 */
export function exportProjectDir(args: string[], cwd: string = process.cwd()): string | null {
  const [target, ...rest] = args;
  if (!target || !EXPORT_TARGETS.has(target)) return null;
  if (rest.includes("--help") || rest.includes("-h")) return null;
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] as string;
    if (EXPORT_VALUE_OPTIONS.has(arg)) i++;
    else if (!arg.startsWith("-")) return projectDirArg(cwd, arg);
  }
  return cwd;
}

/**
 * The `[dir]` argument as the exporter reads it: symlinks are followed before a `..` is applied, so `link/..` is
 * the real parent of what the link points to, not the parent of the link. Lexical `resolve` is the fallback for a
 * path that does not exist.
 */
function projectDirArg(cwd: string, arg: string): string {
  const joined = isAbsolute(arg) ? arg : `${cwd}${sep}${arg}`;
  const real = canonicalDir(joined);
  return real === joined ? resolve(joined) : real;
}

/**
 * Resolves symlinks in an existing directory, as the exporter does before it searches ancestors, so a link into a
 * project subdirectory is searched from its real location. A path that does not exist is returned unchanged.
 */
export function canonicalDir(dir: string): string {
  try {
    // .native asks the OS, which applies a `..` after following a link; the JS realpathSync collapses it first.
    return realpathSync.native(dir);
  } catch {
    return dir;
  }
}

function exportFailure(stderr: string, status: number): JsonCommandError {
  const failure = failureFromStderr(stderr, `flisk export exited with code ${status}`);
  const usage =
    /^error: (?:unknown|missing required|too many arguments|option .* argument missing)/i.test(
      failure.message,
    );
  const lines = failure.message.split("\n").map((line) => line.trim());
  const message = lines
    .filter((line) => !line.startsWith("-> "))
    .join("\n")
    .replace(/^Error: /i, "");
  const suggestions = [
    ...(failure.suggestions ?? []),
    ...lines.filter((line) => line.startsWith("-> ")).map((line) => line.slice(3)),
  ];
  return new JsonCommandError(
    usage ? "USAGE" : "EXPORT_FAILED",
    message,
    suggestions,
    usage ? 2 : status,
  );
}

export const exportCommand = new Command("export")
  .description(
    "Write render.yaml, wrangler.toml or a standalone docker-compose.yml from service.json; never deploys or calls a cloud API (runs flisk-export)",
  )
  .argument(
    "[args...]",
    "Passed to flisk-export: render [dir] [--resource <name>] [--out <dir>] [--force] | wrangler [dir] --resource <name> [--route <host>] [--out <dir>] [--allow-non-worker] [--force] | compose [dir] [--out <dir>] [--force] [--check]",
  )
  .option("--dry-run", "Print the file and write nothing", false)
  .option("--json", "Print one JSON envelope with the exporter output")
  .option("-V, --version", "Print the flisk version")
  .allowUnknownOption()
  .addHelpText(
    "after",
    "\nNotes:\n  --check and --force cannot be used together.\n\nExamples:\n  flisk export render\n  flisk export wrangler --resource api --dry-run\n  flisk export compose --out ./out",
  )
  .action(
    async (args: string[], options: { dryRun?: boolean; version?: boolean; json?: boolean }) => {
      if (options.version) {
        console.log(pkg.version);
        return;
      }
      // Check for a project first, so an empty directory gets the same message as every other command instead of an
      // exporter error (or its network hint, #179).
      const dir = exportProjectDir(args);
      const action = async () => {
        if (args.includes("--check") && args.includes("--force")) {
          throw new JsonCommandError(
            "USAGE",
            "--check and --force cannot be used together",
            ["Run without --force to check, or without --check to overwrite."],
            2,
          );
        }
        if (dir && !findProjectRoot(canonicalDir(dir))) throw errorFactories.notInProject();
        const capture = { stdout: "", stderr: "", json: Boolean(options.json) };
        const status = await runExport(
          buildForwardedExportArgs(args, options),
          spawn,
          process.env,
          {},
          capture,
        );
        if (status !== 0) throw exportFailure(capture.stderr, status);
        if (capture.stderr.trim()) console.error(capture.stderr.trimEnd());
        return { data: { target: args[0] ?? null, output: capture.stdout } };
      };
      if (options.json) await runJsonCommand("EXPORT_FAILED", "flisk export", action);
      else await runCommand(action);
    },
  );
