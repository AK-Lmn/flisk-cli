// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// Says whether a pull request is ready to merge, by the rules in .github/CONTRIBUTING.md#ready-to-merge (#464).
//   node scripts/pr-readiness.mjs <pr number> [--comment]
// Prints the report. Exit code: 0 ready, 1 not ready, 2 could not tell. An automated merge pass must merge only on 0.
// --comment also posts the report as one comment on the PR, edited in place on later runs.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MARKER = "<!-- pr-readiness -->";
// "📋 Summary" is the required check and must have passed. The others may be skipped (docs-only changes) but never red or running.
export const SUMMARY_CHECK = "📋 Summary";
export const TEST_CHECKS = ["🧪 Test", "🧰 Repo script checks", "📦 Pack CLI and published package smoke test"];
const TEST_FILE = /(^|\/)(tests?|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$|_test\.(py|go|star)$/;
const ICONS = { pass: "✅ pass", fail: "❌ fail", pending: "⏳ pending" };

// The PR body without HTML comments and without the AI review links a bot appends.
function cleanBody(body) {
	return String(body ?? "").split("<!-- ai-review-buttons")[0].replace(/<!--[\s\S]*?(-->|$)/g, "");
}

export function evidenceOf(body) {
	const section = cleanBody(body).split(/^## Evidence[ \t]*\r?$/m)[1];
	return section === undefined ? "" : section.split(/^## /m)[0].trim();
}

export function testsReasonOf(body) {
	const match = cleanBody(body).match(/^Tests added or why not:[ \t]*(.*)$/im);
	const reason = match ? match[1].trim() : "";
	return /^(|-|n\/?a|none|no|tbd|todo)\.?$/i.test(reason) ? "" : reason;
}

// Unticked boxes under a "Definition of done" heading of an issue, up to the next heading of the same or a higher level.
export function uncheckedDod(body) {
	let level = 0;
	let count = 0;
	for (const line of String(body ?? "").replace(/<!--[\s\S]*?(-->|$)/g, "").split(/\r?\n/)) {
		const heading = line.match(/^(#{1,6})\s+(.*)/);
		if (heading) {
			if (/^definition of done\b/i.test(heading[2])) level = heading[1].length;
			else if (heading[1].length <= level) level = 0;
		} else if (level && /^\s*[-*+] \[ \]/.test(line)) count += 1;
	}
	return count;
}

function checkState(checks) {
	const bad = [];
	const waiting = [];
	for (const name of [SUMMARY_CHECK, ...TEST_CHECKS]) {
		const runs = checks.filter((c) => c.name === name);
		if (runs.length === 0) {
			if (name === SUMMARY_CHECK) waiting.push(name);
			continue;
		}
		if (runs.some((c) => c.status !== "COMPLETED")) waiting.push(name);
		else if (runs.some((c) => c.conclusion !== "SUCCESS" && !(c.conclusion === "SKIPPED" && name !== SUMMARY_CHECK))) bad.push(name);
	}
	if (bad.length) return ["fail", `not passing: ${bad.join(", ")}`];
	if (waiting.length) return ["pending", `not finished: ${waiting.join(", ")}`];
	return ["pass", "finished and passing"];
}

// pr: { mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN", isDraft, body, files: [path], commits: [{ oid, message, author, parents }], checks: [{ name, status, conclusion }],
//       unresolvedThreads, changesRequested, approvals, closingIssues: [number], openDod: [{ number, count }], duplicates: [number], truncated: [what] }
export function evaluate(pr) {
	const items = [];
	const add = (rule, state, detail) => items.push({ rule, state, detail });
	const yes = (rule, ok, good, bad) => add(rule, ok ? "pass" : "fail", ok ? good : bad);

	yes("Not a draft", !pr.isDraft, "marked ready for review", "still a draft; the author marks it ready");
	// GitHub works this out in the background and says UNKNOWN until it has.
	if (pr.mergeable === "MERGEABLE") add("No merge conflicts", "pass", "merges cleanly");
	else if (pr.mergeable === "CONFLICTING") add("No merge conflicts", "fail", "conflicts with the base branch");
	else add("No merge conflicts", "pending", "GitHub has not worked it out yet; re-run");
	add("CI checks on this commit", ...checkState(pr.checks));
	yes("Review threads", pr.unresolvedThreads === 0, "all resolved", `${pr.unresolvedThreads} unresolved`);
	yes("Change requests", !pr.changesRequested, "none open", "a reviewer requested changes");
	yes("Approval", pr.approvals > 0, "approved", "no approval yet");
	const hasTests = pr.files.some((f) => TEST_FILE.test(f));
	yes("Tests added or why not", hasTests || testsReasonOf(pr.body) !== "", hasTests ? "test files changed" : "reason given", "no test file changed and no reason given");
	yes("Evidence", evidenceOf(pr.body) !== "", "filled in", "the Evidence section is empty or missing");
	const unsigned = pr.commits.filter((c) => c.parents < 2 && !c.author.endsWith("[bot]") && !/^Signed-off-by: .+ <.+>\r?$/m.test(c.message));
	yes("DCO sign-off", unsigned.length === 0, "every commit is signed off", `unsigned: ${unsigned.map((c) => c.oid.slice(0, 7)).join(", ")}`);
	yes("Linked issue", pr.closingIssues.length > 0 || /^(Related to|Refs) #\d+|\btrivial\b/im.test(cleanBody(pr.body)), "linked", "no `Fixes #n`, `Related to #n` or `trivial` note");
	yes("Definition of done", pr.openDod.length === 0, pr.closingIssues.length ? "no unticked box in the closed issues" : "this PR closes no issue", pr.openDod.map((i) => `#${i.number}: ${i.count} unticked`).join(", "));
	yes("No duplicate PR", pr.duplicates.length === 0, "no other open PR closes the same issue", `also closed by ${pr.duplicates.map((n) => `#${n}`).join(", ")}`);
	if (pr.truncated.length) add("Complete data", "fail", `more than 100 ${pr.truncated.join(" and ")}; check by hand`);

	return { ready: items.every((i) => i.state === "pass"), items };
}

export function render({ ready, items }, sha) {
	return [
		MARKER,
		`### ${ready ? "✅ Ready to merge" : "❌ Not ready to merge"}`,
		"",
		`Evaluated head commit ${sha}.`,
		"",
		"| Rule | Status | Detail |",
		"| --- | --- | --- |",
		...items.map((i) => `| ${i.rule} | ${ICONS[i.state]} | ${i.detail} |`),
		"",
		"[What these rules mean and how to re-run this](https://github.com/flisk-sh/flisk-cli/blob/main/.github/CONTRIBUTING.md#ready-to-merge)",
		"",
	].join("\n");
}

const QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      isDraft body headRefOid mergeable
      files(first: 100) { pageInfo { hasNextPage } nodes { path } }
      reviewThreads(first: 100) { pageInfo { hasNextPage } nodes { isResolved } }
      latestOpinionatedReviews(first: 100, writersOnly: true) { nodes { state } }
      closingIssuesReferences(first: 20) { nodes { number body repository { nameWithOwner } closedByPullRequestsReferences(first: 20) { nodes { number state } } } }
      commits(first: 100) { pageInfo { hasNextPage } nodes { commit { oid message author { name } parents { totalCount } } } }
      head: commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { pageInfo { hasNextPage } nodes {
        ... on CheckRun { name status conclusion }
      } } } } } }
    }
  }
}`;

export function fromGraphql(data, number) {
	const p = data.data.repository.pullRequest;
	const contexts = p.head.nodes[0]?.commit.statusCheckRollup?.contexts;
	const reviews = p.latestOpinionatedReviews.nodes;
	const issues = p.closingIssuesReferences.nodes;
	const lists = { files: p.files, "review threads": p.reviewThreads, commits: p.commits, checks: contexts };
	return {
		sha: p.headRefOid,
		isDraft: p.isDraft,
		mergeable: p.mergeable,
		body: p.body,
		files: p.files.nodes.map((f) => f.path),
		commits: p.commits.nodes.map(({ commit: c }) => ({ oid: c.oid, message: c.message, author: c.author?.name ?? "", parents: c.parents.totalCount })),
		checks: (contexts?.nodes ?? []).filter((c) => c.name),
		unresolvedThreads: p.reviewThreads.nodes.filter((t) => !t.isResolved).length,
		changesRequested: reviews.some((r) => r.state === "CHANGES_REQUESTED"),
		approvals: reviews.filter((r) => r.state === "APPROVED").length,
		closingIssues: issues.map((i) => i.number),
		openDod: issues.map((i) => ({ number: i.number, count: uncheckedDod(i.body) })).filter((i) => i.count > 0),
		duplicates: [...new Set(issues.flatMap((i) => i.closedByPullRequestsReferences.nodes.filter((o) => o.state === "OPEN" && o.number !== number).map((o) => o.number)))],
		truncated: Object.entries(lists).filter(([, list]) => list?.pageInfo.hasNextPage).map(([what]) => what),
	};
}

const gh = (args, input) => execFileSync("gh", args, { encoding: "utf8", input, maxBuffer: 32 * 1024 * 1024 });

function upsertComment(repo, number, body) {
	const found = gh(["api", "--paginate", `repos/${repo}/issues/${number}/comments`, "--jq", `.[] | select(.user.login == "github-actions[bot]" and (.body | startswith("${MARKER}"))) | .id`]).trim().split("\n")[0];
	const target = found ? ["--method", "PATCH", `repos/${repo}/issues/comments/${found}`] : ["--method", "POST", `repos/${repo}/issues/${number}/comments`];
	gh(["api", ...target, "--input", "-"], JSON.stringify({ body }));
}

function main(argv) {
	const number = Number(argv.find((a) => /^\d+$/.test(a)));
	if (!number) throw new Error("usage: node scripts/pr-readiness.mjs <pr number> [--comment]");
	const repo = process.env.GITHUB_REPOSITORY ?? "flisk-sh/flisk-cli";
	const [owner, name] = repo.split("/");
	const read = () => fromGraphql(JSON.parse(gh(["api", "graphql", "-f", `query=${QUERY}`, "-f", `owner=${owner}`, "-f", `repo=${name}`, "-F", `number=${number}`])), number);
	let pr = read();
	// Asking makes GitHub compute mergeability, so ask again shortly.
	for (let tries = 0; tries < 3 && pr.mergeable === "UNKNOWN"; tries += 1) {
		Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
		pr = read();
	}
	const result = evaluate(pr);
	const report = render(result, pr.sha);
	console.log(report);
	if (argv.includes("--comment")) upsertComment(repo, number, report);
	// In the workflow "not ready" is a result, not a broken job.
	return result.ready || argv.includes("--comment") ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	try {
		process.exitCode = main(process.argv.slice(2));
	} catch (error) {
		console.error(`pr-readiness: ${error.message}`);
		process.exitCode = 2;
	}
}
