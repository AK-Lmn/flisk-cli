import { Command } from "commander";
import type { DiscoveredResource } from "../types/index.js";
export interface FrontendTarget {
    name: string;
    url: string;
}
/**
 * Container projects wait out the startup grace period once `flisk up` has started Tilt, which it
 * records in the saved host-port plan, or while a Tilt answers. Native projects wait only while their
 * supervisor is alive. Without either, nothing is coming up to wait for.
 */
export declare function shouldWaitForFrontend(projectRoot: string): Promise<boolean>;
/** The frontends of the current project, with the URL each one is published under. */
export declare function listFrontendTargets(projectRoot: string): Promise<FrontendTarget[]>;
/** The frontends to act on: the named one, or every frontend when no name is given. */
export declare function selectFrontends(targets: FrontendTarget[], name?: string): FrontendTarget[];
/** Says which frontends exist, the way `resource not found` names the project's resources. */
export declare function unknownFrontendSuggestions(name: string, targets: FrontendTarget[]): string[];
export interface NamedResourceProblem {
    message: string;
    suggestions: string[];
}
/**
 * Why a named resource cannot be opened, or undefined when it is one of the frontends. The name is
 * checked before the "project has no frontend" case, so a typo or a backend name is never answered
 * as if no name had been given.
 */
export declare function explainUnopenableName(name: string, { targets, resources }: {
    targets: FrontendTarget[];
    resources: DiscoveredResource[];
}): NamedResourceProblem | undefined;
/** True when the URL answers. A booting frontend needs a moment, so this is asked more than once. */
export declare function isFrontendReady(url: string, timeoutMs?: number): Promise<boolean>;
/**
 * The first frontend that answers. Returns undefined when none answers within the wait, so the
 * caller can say so instead of opening a URL that refuses the connection.
 */
export declare function pickReadyFrontend(targets: FrontendTarget[], waitMs?: number, onWait?: (elapsedMs: number) => void): Promise<FrontendTarget | undefined>;
/**
 * The first frontend of the project that answers, or undefined when none does. With a wait of
 * zero this is a cheap "is a stack for this project already running?" check.
 */
export declare function findReadyFrontend(projectRoot: string, waitMs?: number, onWait?: (elapsedMs: number) => void): Promise<FrontendTarget | undefined>;
/**
 * Opens the first ready frontend, or prints its URL when isPrintOnly is set. Returns the URL,
 * or null when there is no ready frontend.
 */
export declare function openFirstFrontend(projectRootOverride?: string, options?: {
    isPrintOnly?: boolean;
    resource?: string;
}): Promise<string | null>;
export declare const openCommand: Command;
