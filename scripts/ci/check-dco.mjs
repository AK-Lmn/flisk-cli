import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export function unsignedCommits(cwd, base, head) {
  if (![base, head].every((sha) => /^[\da-f]{40}$/i.test(sha ?? ""))) {
    throw new Error("Expected full base and head Git commit SHAs");
  }
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" });
  const shas = git("rev-list", "--no-merges", `${base}..${head}`).trim().split("\n").filter(Boolean);
  return shas.filter((sha) => {
    const [author, message] = git("show", "-s", "--format=%an%x00%B", sha).split("\0");
    return !author.endsWith("[bot]") && !/^Signed-off-by: .+ <.+>$/m.test(message);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , base, head] = process.argv;
  const unsigned = unsignedCommits(process.cwd(), base, head);
  if (unsigned.length) {
    for (const sha of unsigned) console.error(`Commit ${sha} is missing a Signed-off-by line.`);
    console.error("For your latest commit, run git commit --amend -s.");
    console.error(`For multiple commits, run git rebase --signoff ${base}.`);
    console.error("See https://github.com/flisk-sh/flisk-cli/blob/main/.github/CONTRIBUTING.md#sign-your-commits.");
    process.exitCode = 1;
  }
}
