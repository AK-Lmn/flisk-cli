// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import assert from "node:assert/strict";
import test from "node:test";
import { evaluate, evidenceOf, render, SUMMARY_CHECK, testsReasonOf, uncheckedDod } from "./pr-readiness.mjs";

const run = (name, conclusion = "SUCCESS", status = "COMPLETED") => ({ name, conclusion, status });
const ready = () => ({
	mergeable: "MERGEABLE",
	isDraft: false,
	body: "## Evidence\n\n`node --test` 3 passed\n",
	files: ["scripts/a.test.mjs"],
	commits: [{ oid: "abcdef012", message: "x\n\nSigned-off-by: A <a@example.com>", author: "A", parents: 1 }],
	checks: [run(SUMMARY_CHECK), run("🧪 Test")],
	unresolvedThreads: 0,
	changesRequested: false,
	approvals: 1,
	closingIssues: [1],
	openDod: [],
	duplicates: [],
	truncated: [],
});
const failing = (change) => evaluate({ ...ready(), ...change }).items.filter((i) => i.state !== "pass").map((i) => `${i.rule}:${i.state}`);

test("a complete pull request is ready", () => assert.equal(evaluate(ready()).ready, true));

test("each rule fails on its own", () => {
	const cases = [
		[{ isDraft: true }, "Not a draft:fail"],
		[{ unresolvedThreads: 1 }, "Review threads:fail"],
		[{ changesRequested: true }, "Change requests:fail"],
		[{ approvals: 0 }, "Approval:fail"],
		[{ files: ["README.md"] }, "Tests added or why not:fail"],
		[{ body: "no evidence" }, "Evidence:fail"],
		[{ commits: [{ oid: "1234567", message: "x", author: "A", parents: 1 }] }, "DCO sign-off:fail"],
		[{ closingIssues: [] }, "Linked issue:fail"],
		[{ duplicates: [9] }, "No duplicate PR:fail"],
		[{ truncated: ["files"] }, "Complete data:fail"],
	];
	for (const [change, expected] of cases) assert.deepEqual(failing(change), [expected]);
});

test("checks: red, cancelled, running and missing are not ready", () => {
	for (const checks of [[run(SUMMARY_CHECK), run("🧪 Test", "FAILURE")], [run(SUMMARY_CHECK, "CANCELLED")], [run(SUMMARY_CHECK, "SKIPPED")]])
		assert.deepEqual(failing({ checks }), ["CI checks on this commit:fail"]);
	for (const checks of [[], [run(SUMMARY_CHECK), run("🧪 Test", null, "IN_PROGRESS")]])
		assert.deepEqual(failing({ checks }), ["CI checks on this commit:pending"]);
});

test("conflicts and unknown mergeability are not ready", () => {
	assert.deepEqual(failing({ mergeable: "CONFLICTING" }), ["No merge conflicts:fail"]);
	assert.deepEqual(failing({ mergeable: "UNKNOWN" }), ["No merge conflicts:pending"]);
});

test("closing an issue with unticked definition of done is not ready", () => {
	assert.deepEqual(failing({ openDod: [{ number: 464, count: 7 }] }), ["Definition of done:fail"]);
	const body = "## Acceptance criteria\n- [ ] ac\n## Definition of done (DoD)\n- [x] a\n- [ ] b\n### Later\n- [ ] c\n## Test plan\n- [ ] d\n";
	assert.equal(uncheckedDod(body), 2);
	assert.equal(uncheckedDod("no section"), 0);
});

test("a skipped test job and a cancelled non-required check do not block", () => {
	assert.deepEqual(failing({ checks: [run(SUMMARY_CHECK), run("🧪 Test", "SKIPPED"), run("SonarCloud Code Analysis", "CANCELLED")] }), []);
});

test("bot and merge commits need no sign-off", () => {
	const commit = { oid: "1", message: "x", author: "a[bot]", parents: 1 };
	assert.deepEqual(failing({ commits: [commit, { ...commit, author: "A", parents: 2 }] }), []);
});

test("template comments and empty answers do not count", () => {
	assert.equal(evidenceOf("## Evidence\n\n<!-- Paste output -->\n\n<!-- ai-review-buttons -->\nlinks"), "");
	assert.equal(testsReasonOf("Tests added or why not: <!-- say why -->\nmore text"), "");
	assert.equal(testsReasonOf("Tests added or why not: n/a"), "");
	assert.equal(testsReasonOf("Tests added or why not: Not needed: docs only"), "Not needed: docs only");
});

test("the report names the head commit", () => assert.match(render(evaluate(ready()), "abc123"), /Evaluated head commit abc123/));
