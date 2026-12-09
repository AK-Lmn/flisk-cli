// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { missingBuildContextFindings } from "./build-contexts.js";
import { parseImportPlan } from "./plan.js";
import { parseComposePortRanges } from "./port-ranges.js";
const COVERAGE_DOC = "docs/project/ADOPTER-COVERAGE.md";
const COVERAGE_DOC_URL = `https://github.com/flisk-sh/flisk-cli/blob/main/${COVERAGE_DOC}`;
const TABLE_ANCHOR = "compose-features";
// The coverage rows a finding can link to by name; anything else links to the table itself.
const FEATURE_ANCHORS = [
    [/container_name/, "cov-container-name"],
    [/deploy\.resources\.reservations/, "cov-deploy-resources-reservations"],
    [/^restart not set for /, "cov-no-restart"],
    [/host port ranges are not supported/, "cov-port-ranges"],
    [/build context .* does not exist|Dockerfile .* not found in build context/, "cov-build-context"],
    [/it is outside the project\b/, "cov-outside-project"],
];
/** The anchor for the coverage row a plan line belongs to. */
function anchorFor(text) {
    return FEATURE_ANCHORS.find(([pattern]) => pattern.test(text))?.[1] ?? TABLE_ANCHOR;
}
// A feature Flisk kept approximately: it renamed, assigned, assumed or substituted something.
const APPROXIMATED = [
    /^renamed from /,
    /^port \d+ assigned:/,
    / is assumed:/,
    / keeps the Compose name,/,
    / is kept as Compose wrote it;/,
    / reads its path from /,
];
// A feature that was not carried over at all.
const DROPPED = [
    / is dropped:/,
    / is not carried over/,
    / is not translated/,
    /keys not translated:/,
    / not written:/,
    / is not written:/,
    /; not used\b/,
    /; not mounted\b/,
    / is not kept as /,
    / is not imported\b/,
    / not understood and ignored/,
];
/**
 * Which bucket a plan line falls into, or null when it only informs. "By design" wins over
 * "dropped" for lines that describe a deliberate difference (an outside-the-project file is
 * skipped on purpose even though it is "not written"), matching the coverage table's status.
 */
function categoryOf(text) {
    if (/^restart not set for /.test(text))
        return "byDesign";
    if (/it is outside the project\b/.test(text))
        return "byDesign";
    if (APPROXIMATED.some((pattern) => pattern.test(text)))
        return "approximated";
    if (DROPPED.some((pattern) => pattern.test(text)))
        return "dropped";
    return null;
}
const SERVICE_HEADER = /^ {2}(\S+)\s+\((?:service|job)\b/;
const NOTE_LINE = /^\s+note:\s+(\S.*)$/;
const REJECTED_LINE = /^ {2}not written: (.*?): (.*)$/;
const SKIPPED_HEADER = /^Skipped \/ not fully imported:\s*$/;
const SCAN_NOTES_HEADER = /^Scan notes:\s*$/;
// A skip line is "<indent><name> [<tag>]: <text>". The indented head and the tag are matched
// separately and the tag from the right: a ".*" between overlapping sets is what made the old
// single expression super-linear (typescript:S8786).
const SKIP_HEAD = /^ {2}\S/;
const SKIP_TAG = /\[[^\][]+\]:/g;
const READ_ONLY_LINE = /^Read only: (.+?)\. Lines below/m;
/**
 * Reads the importer's printed plan into the summary: the per-service `note:` lines and the
 * "Skipped / not fully imported:" lines, bucketed as dropped, approximated or by design. Scan
 * notes and purely informational lines (port publication, env hints) are left out.
 */
export function importCoverage(importerStdout) {
    const coverage = { dropped: [], approximated: [], byDesign: [] };
    const seen = new Set();
    const add = (category, label, anchor) => {
        const key = `${category}|${label}`;
        if (seen.has(key))
            return;
        seen.add(key);
        coverage[category].push({ label, anchor });
    };
    let service = "";
    let inSkips = false;
    for (const rawLine of importerStdout.split("\n")) {
        const line = rawLine.trimEnd();
        if (!line.trim()) {
            inSkips = false;
            continue;
        }
        const header = SERVICE_HEADER.exec(line);
        if (header) {
            service = header[1];
            continue;
        }
        if (SKIPPED_HEADER.test(line)) {
            inSkips = true;
            continue;
        }
        if (SCAN_NOTES_HEADER.test(line)) {
            inSkips = false;
            continue;
        }
        const note = NOTE_LINE.exec(line);
        if (note) {
            const category = categoryOf(note[1]);
            if (category) {
                add(category, service ? `${service}: ${note[1]}` : note[1], anchorFor(note[1]));
            }
            continue;
        }
        const rejected = REJECTED_LINE.exec(line);
        if (rejected) {
            add("dropped", `service "${rejected[1]}" not written: ${rejected[2]}`, TABLE_ANCHOR);
            continue;
        }
        if (!inSkips || !SKIP_HEAD.test(line))
            continue;
        // The tag the text belongs to is the last "[tag]:" on the line, which is what the greedy
        // ".*\[" the old expression used picked out as well.
        let tag = null;
        for (const m of line.matchAll(SKIP_TAG)) {
            if (m.index > 2)
                tag = m;
        }
        if (!tag)
            continue;
        const text = line.slice(tag.index + tag[0].length).trimStart();
        const category = categoryOf(text);
        if (category)
            add(category, text, anchorFor(text));
    }
    return coverage;
}
/** The files the importer says it read, from the plan's "Read only: a, b." line. */
export function importedFiles(importerStdout) {
    const match = READ_ONLY_LINE.exec(importerStdout);
    return match ? match[1].split(/,\s*/).map((file) => file.trim()) : [];
}
// A `networks:` key and the entries directly under it; deeper keys (aliases, addresses)
// belong to the entry, not to the list, so only the first indent level below is read.
const NETWORKS_LINE = /^(\s*)networks\s*:(.*)$/;
const NETWORK_ENTRY = /^\s*-\s*([A-Za-z0-9_.-]+)\s*$|^\s*([A-Za-z0-9_.-]+)\s*:/;
function stripYamlComment(line) {
    if (/^\s*#/.test(line))
        return "";
    // The comment starts at the first '#' directly behind whitespace; trimEnd drops the run of
    // whitespace in front of it, matching what the old \s+#.*$ replace did (typescript:S8786).
    const comment = line.search(/\s#/);
    return comment < 0 ? line : line.slice(0, comment).trimEnd();
}
/**
 * The custom networks a Compose file declares: children of the top-level `networks:` map and
 * the names a service `networks:` entry gives. `default` is Compose's own, so it never counts.
 * The importer collapses these to the one Flisk network without a note, so the summary reads
 * the file itself (#3108).
 */
export function customNetworkNames(composeText) {
    const names = new Set();
    const lines = composeText.split("\n");
    for (let i = 0; i < lines.length; i++) {
        const line = stripYamlComment(lines[i]);
        const match = NETWORKS_LINE.exec(line);
        if (!match)
            continue;
        const inline = match[2].trim();
        if (inline.startsWith("[")) {
            for (const name of inline.replace(/[[\]]/g, "").split(",")) {
                if (name.trim())
                    names.add(name.trim());
            }
            continue;
        }
        if (inline && inline !== "{}")
            continue;
        const parentIndent = match[1].length;
        let entryIndent = -1;
        for (let j = i + 1; j < lines.length; j++) {
            const child = stripYamlComment(lines[j]);
            if (!child.trim())
                continue;
            const indent = child.length - child.trimStart().length;
            if (indent <= parentIndent)
                break;
            if (entryIndent === -1)
                entryIndent = indent;
            if (indent !== entryIndent)
                continue;
            const entry = NETWORK_ENTRY.exec(child);
            const name = entry?.[1] ?? entry?.[2];
            if (name)
                names.add(name);
        }
    }
    names.delete("default");
    return [...names].sort((a, b) => a.localeCompare(b));
}
/** The `networks` approximation the importer leaves unreported, read from the Compose file. */
export function networksFinding(dir, files, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    for (const file of files) {
        const names = customNetworkNames(readFile(join(dir, file)) ?? "");
        if (names.length > 0) {
            return {
                label: `custom networks "${names.join('", "')}" run as the default Flisk network`,
                anchor: "cov-networks",
            };
        }
    }
    return null;
}
/**
 * The full summary: the plan's findings plus the `networks` approximation the importer does
 * not name. `dir` is the directory argument given to `flisk import`; without it (or when the
 * Compose files cannot be read) the summary reports the plan alone.
 */
export function importCoverageSummary(importerStdout, options = {}) {
    const coverage = importCoverage(importerStdout);
    if (!options.dir)
        return coverage;
    const files = importedFiles(importerStdout);
    const finding = networksFinding(options.dir, files, options.readFile);
    if (finding)
        coverage.approximated.unshift(finding);
    coverage.dropped.push(...portRangeFindings(options.dir, files, options.readFile));
    coverage.dropped.push(...envFileFindings(options.dir, files, options.readFile));
    coverage.byDesign.push(...restartPolicyFindings(options.dir, files, options.readFile));
    coverage.dropped.push(...missingBuildContextFindings(parseImportPlan(importerStdout).services, options.dir));
    return coverage;
}
/**
 * The Compose port ranges (#156) a file declares, each as a dropped finding: the importer
 * rewrites the range to a single 127.0.0.1 port with no skip line, so the summary names it with
 * the skip text the importer would have printed. Read from the Compose file like the networks
 * finding, because the plan never mentions the range.
 */
export function portRangeFindings(dir, files, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    const findings = [];
    const seen = new Set();
    for (const file of files) {
        const text = readFile(join(dir, file));
        if (!text)
            continue;
        for (const range of parseComposePortRanges(text)) {
            const label = `${range.service}: ports "${range.raw}": host port ranges are not supported; ` +
                "publish one port or edit service.json";
            if (seen.has(label))
                continue;
            seen.add(label);
            findings.push({ label, anchor: "cov-port-ranges" });
        }
    }
    return findings;
}
const SERVICES_KEY = /^services\s*:/;
const SERVICE_KEY = /^\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_.-]+))\s*:/;
const RESTART_FIELD = /^\s*restart\s*:\s*(.*)$/;
/**
 * The explicit `restart:` values of each service in a Compose file, read from the file itself.
 * The importer's plan only notes services whose restart is absent, so an explicit `on-failure`
 * or `"no"` would otherwise go unreported.
 */
export function composeRestartPolicies(composeText) {
    const policies = [];
    let inServices = false;
    let serviceIndent = -1;
    let fieldIndent = -1;
    let service = "";
    for (const rawLine of composeText.split("\n")) {
        const line = stripYamlComment(rawLine).trimEnd();
        if (!line.trim())
            continue;
        const indent = line.length - line.trimStart().length;
        if (indent === 0) {
            inServices = SERVICES_KEY.test(line);
            serviceIndent = -1;
            fieldIndent = -1;
            service = "";
            continue;
        }
        if (!inServices)
            continue;
        if (serviceIndent === -1)
            serviceIndent = indent;
        if (indent === serviceIndent) {
            const key = SERVICE_KEY.exec(line);
            service = key ? (key[1] ?? key[2] ?? key[3] ?? "") : "";
            fieldIndent = -1;
            continue;
        }
        if (!service)
            continue;
        if (fieldIndent === -1)
            fieldIndent = indent;
        if (indent !== fieldIndent)
            continue;
        const field = RESTART_FIELD.exec(line);
        if (!field)
            continue;
        const raw = field[1].trim();
        const quoted = /^(["'])(.*)\1$/.exec(raw);
        const value = quoted ? quoted[2] : raw;
        if (value)
            policies.push({ service, value });
    }
    return policies;
}
/**
 * The explicit `restart:` values a Compose file sets (the absent case keeps its existing `restart
 * not set` note from the plan), each as a by-design finding with the cov-no-restart anchor.
 */
export function restartPolicyFindings(dir, files, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    const findings = [];
    const seen = new Set();
    for (const file of files) {
        const text = readFile(join(dir, file));
        if (!text)
            continue;
        for (const { service, value } of composeRestartPolicies(text)) {
            const label = `restart "${value}" for ${service} is not carried over; ` +
                "Flisk restarts services unless-stopped";
            if (seen.has(label))
                continue;
            seen.add(label);
            findings.push({ label, anchor: "cov-no-restart" });
        }
    }
    return findings;
}
const ENV_FILE_FIELD = /^\s*env_file\s*:\s*(.*)$/;
const ENV_LIST_ENTRY = /^\s*-\s+(.*)$/;
const ENV_PATH_FIELD = /^path\s*:\s*(.*)$/;
const ENV_REQUIRED_FIELD = /^required\s*:\s*(.*)$/;
function unquoteYamlValue(value) {
    const quoted = /^(["'])(.*)\1$/.exec(value);
    return quoted?.[2] ?? value;
}
/**
 * The `env_file` entries a Compose text declares, per service: a scalar, a block list of scalars
 * or `{path, required}` maps, or a flow list. `required` is false only where Compose says so.
 */
export function composeEnvFiles(composeText) {
    const entries = [];
    let inServices = false;
    let serviceIndent = -1;
    let fieldIndent = -1;
    let service = "";
    let envListIndent = -1;
    let inEnvList = false;
    let current;
    const add = (raw) => {
        const path = unquoteYamlValue(raw.trim());
        if (path)
            entries.push({ service, path, required: true });
    };
    for (const rawLine of composeText.split("\n")) {
        const line = stripYamlComment(rawLine).trimEnd();
        if (!line.trim())
            continue;
        const indent = line.length - line.trimStart().length;
        if (indent === 0) {
            inServices = SERVICES_KEY.test(line);
            serviceIndent = -1;
            fieldIndent = -1;
            service = "";
            envListIndent = -1;
            inEnvList = false;
            current = undefined;
            continue;
        }
        if (!inServices)
            continue;
        if (serviceIndent === -1)
            serviceIndent = indent;
        if (indent === serviceIndent) {
            const key = SERVICE_KEY.exec(line);
            service = key ? (key[1] ?? key[2] ?? key[3] ?? "") : "";
            fieldIndent = -1;
            envListIndent = -1;
            inEnvList = false;
            current = undefined;
            continue;
        }
        if (!service)
            continue;
        if (fieldIndent === -1)
            fieldIndent = indent;
        if (indent === fieldIndent) {
            envListIndent = -1;
            inEnvList = false;
            current = undefined;
            const field = ENV_FILE_FIELD.exec(line);
            if (!field?.[1] && field)
                inEnvList = true;
            else if (field?.[1]) {
                const raw = field[1].trim();
                if (raw.startsWith("[")) {
                    for (const part of raw.slice(1, raw.lastIndexOf("]")).split(","))
                        add(part);
                }
                else
                    add(raw);
            }
            continue;
        }
        if (!inEnvList)
            continue;
        if (envListIndent === -1)
            envListIndent = indent;
        if (indent === envListIndent) {
            current = undefined;
            const item = ENV_LIST_ENTRY.exec(line);
            const value = item?.[1]?.trim();
            if (!value)
                continue;
            const pathField = ENV_PATH_FIELD.exec(value);
            if (pathField?.[1]) {
                current = { service, path: unquoteYamlValue(pathField[1].trim()), required: true };
            }
            else if (!value.startsWith("{")) {
                current = { service, path: unquoteYamlValue(value), required: true };
            }
            if (current?.path)
                entries.push(current);
            continue;
        }
        if (indent > envListIndent && current) {
            const required = ENV_REQUIRED_FIELD.exec(line.trimStart());
            if (required?.[1])
                current.required = !/^false$/i.test(required[1].trim());
        }
    }
    return entries;
}
/**
 * The required `env_file` references a Compose file declares that do not exist (#593): the
 * importer carries the paths into `envFile` without checking them, so a missing file (which
 * Compose would reject) would otherwise import silently. Read from the Compose file like the
 * port-range finding, because the plan never mentions `env_file`.
 */
export function envFileFindings(dir, files, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    const findings = [];
    const seen = new Set();
    for (const file of files) {
        const text = readFile(join(dir, file));
        if (!text)
            continue;
        for (const entry of composeEnvFiles(text)) {
            if (!entry.required || entry.path.includes("$") || isAbsolute(entry.path))
                continue;
            if (readFile(join(dir, entry.path)) !== null)
                continue;
            const label = `${entry.service}: env_file "${entry.path}" does not exist in the Compose project; ` +
                "the imported envFile reference points at a missing file (Compose would reject it)";
            if (seen.has(label))
                continue;
            seen.add(label);
            findings.push({ label, anchor: TABLE_ANCHOR });
        }
    }
    return findings;
}
/**
 * The one block `flisk import` prints after the plan (#3108): each finding with the anchor of
 * its row in docs/project/ADOPTER-COVERAGE.md. Empty when nothing was dropped, approximated or
 * skipped by design.
 */
export function formatCoverageBlock(coverage) {
    const groups = [
        ["dropped", "dropped"],
        ["approximated", "approximated"],
        ["byDesign", "by design"],
    ];
    const lines = [];
    for (const [category, title] of groups) {
        const findings = coverage[category];
        if (findings.length === 0)
            continue;
        lines.push(`  ${title}:`);
        for (const finding of findings) {
            lines.push(`    - ${finding.label} (${COVERAGE_DOC}#${finding.anchor})`);
        }
    }
    if (lines.length === 0)
        return "";
    return [
        "Some Compose features did not translate exactly:",
        ...lines,
        `  coverage: ${COVERAGE_DOC_URL}#${TABLE_ANCHOR}`,
    ].join("\n");
}
