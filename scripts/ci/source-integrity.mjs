import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const MIN_LINES = 100;
const MIN_DELETED_FRACTION = 0.9;
const MAX_ADDITIONS = 4;
const PLACEHOLDERS = ["[FILE_CONTENT]"];

function lineCount(text) {
  return text === "" ? 0 : text.split("\n").length - Number(text.endsWith("\n"));
}

export function inspectSource({ path, text, added, deleted, allowLargeDeletion = false }) {
  const after = lineCount(text);
  const before = after + deleted - added;
  const counts = `${before} lines before, ${after} after (+${added}/-${deleted})`;
  if (PLACEHOLDERS.some((token) => text.includes(token)) || /^\[[A-Z][A-Z_]*\]$/.test(text.trim())) {
    return `${path}: template placeholder (${counts})`;
  }
  if (!allowLargeDeletion && before >= MIN_LINES && added <= MAX_ADDITIONS &&
      (before - after) / before > MIN_DELETED_FRACTION) {
    return `${path}: large source deletion (${counts})`;
  }
  return null;
}

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
}

export function inspectRange(cwd, base, head, allowLargeDeletion = false) {
  if (![base, head].every((value) => /^[\da-f]{40}$/i.test(value ?? ""))) {
    throw new Error("Expected two full Git commit SHAs");
  }
  const ancestor = git(cwd, "merge-base", base, head).trim();
  return git(cwd, "diff", "--numstat", "-z", "--no-renames", "--diff-filter=AM", ancestor, head, "--", "cli/src")
    .split("\0")
    .flatMap((entry) => {
      const record = /^(\d+)\t(\d+)\t([\s\S]+)$/.exec(entry);
      if (!record || !/\.[cm]?[jt]sx?$/.test(record[3]) || /\.generated\.[^.]+$/.test(record[3])) {
        return [];
      }
      const [, added, deleted, path] = record;
      const finding = inspectSource({
        path,
        text: git(cwd, "show", `${head}:${path}`),
        added: Number(added),
        deleted: Number(deleted),
        allowLargeDeletion,
      });
      return finding ? [finding] : [];
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , base, head, ...flags] = process.argv;
  const findings = inspectRange(process.cwd(), base, head, flags.includes("--allow-large-deletion"));
  for (const finding of findings) console.error(JSON.stringify(finding));
  if (findings.length && !flags.includes("--report")) process.exitCode = 1;
}
