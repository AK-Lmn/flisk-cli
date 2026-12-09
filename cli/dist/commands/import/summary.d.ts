/** One line of the import coverage summary: a Compose feature that did not translate exactly. */
export interface CoverageFinding {
    /** The feature and what the importer did with it. */
    label: string;
    /** The anchor on docs/project/ADOPTER-COVERAGE.md naming the coverage row. */
    anchor: string;
}
/** The summary of what an import dropped, approximated or skipped by design. */
export interface ImportCoverage {
    dropped: CoverageFinding[];
    approximated: CoverageFinding[];
    byDesign: CoverageFinding[];
}
/**
 * Reads the importer's printed plan into the summary: the per-service `note:` lines and the
 * "Skipped / not fully imported:" lines, bucketed as dropped, approximated or by design. Scan
 * notes and purely informational lines (port publication, env hints) are left out.
 */
export declare function importCoverage(importerStdout: string): ImportCoverage;
/** The files the importer says it read, from the plan's "Read only: a, b." line. */
export declare function importedFiles(importerStdout: string): string[];
/**
 * The custom networks a Compose file declares: children of the top-level `networks:` map and
 * the names a service `networks:` entry gives. `default` is Compose's own, so it never counts.
 * The importer collapses these to the one Flisk network without a note, so the summary reads
 * the file itself (#3108).
 */
export declare function customNetworkNames(composeText: string): string[];
/** The `networks` approximation the importer leaves unreported, read from the Compose file. */
export declare function networksFinding(dir: string, files: string[], readFile?: (path: string) => string | null): CoverageFinding | null;
/**
 * The full summary: the plan's findings plus the `networks` approximation the importer does
 * not name. `dir` is the directory argument given to `flisk import`; without it (or when the
 * Compose files cannot be read) the summary reports the plan alone.
 */
export declare function importCoverageSummary(importerStdout: string, options?: {
    dir?: string;
    readFile?: (path: string) => string | null;
}): ImportCoverage;
/**
 * The Compose port ranges (#156) a file declares, each as a dropped finding: the importer
 * rewrites the range to a single 127.0.0.1 port with no skip line, so the summary names it with
 * the skip text the importer would have printed. Read from the Compose file like the networks
 * finding, because the plan never mentions the range.
 */
export declare function portRangeFindings(dir: string, files: string[], readFile?: (path: string) => string | null): CoverageFinding[];
/**
 * The explicit `restart:` values of each service in a Compose file, read from the file itself.
 * The importer's plan only notes services whose restart is absent, so an explicit `on-failure`
 * or `"no"` would otherwise go unreported.
 */
export declare function composeRestartPolicies(composeText: string): {
    service: string;
    value: string;
}[];
/**
 * The explicit `restart:` values a Compose file sets (the absent case keeps its existing `restart
 * not set` note from the plan), each as a by-design finding with the cov-no-restart anchor.
 */
export declare function restartPolicyFindings(dir: string, files: string[], readFile?: (path: string) => string | null): CoverageFinding[];
/**
 * The `env_file` entries a Compose text declares, per service: a scalar, a block list of scalars
 * or `{path, required}` maps, or a flow list. `required` is false only where Compose says so.
 */
export declare function composeEnvFiles(composeText: string): {
    service: string;
    path: string;
    required: boolean;
}[];
/**
 * The required `env_file` references a Compose file declares that do not exist (#593): the
 * importer carries the paths into `envFile` without checking them, so a missing file (which
 * Compose would reject) would otherwise import silently. Read from the Compose file like the
 * port-range finding, because the plan never mentions `env_file`.
 */
export declare function envFileFindings(dir: string, files: string[], readFile?: (path: string) => string | null): CoverageFinding[];
/**
 * The one block `flisk import` prints after the plan (#3108): each finding with the anchor of
 * its row in docs/project/ADOPTER-COVERAGE.md. Empty when nothing was dropped, approximated or
 * skipped by design.
 */
export declare function formatCoverageBlock(coverage: ImportCoverage): string;
