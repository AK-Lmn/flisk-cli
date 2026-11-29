// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
/**
 * Checks the X-Wake-* header values before the gateway passes them to `docker`, `docker compose`,
 * `tilt` or its proxy. The generated Traefik route sets every one of them (traefik_static_routes.star),
 * so a value that fails here was not written by Flisk: the request is refused instead of running a
 * command with it. Each check returns an error message, or null when the value is acceptable.
 */

// Docker container, Compose project, Compose service and Tilt resource names. A leading "-" would be
// read as a command-line option.
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,254}$/;
// [registry[:port]/]<repo>[:tag][@sha256:...], the image references Flisk generates.
const IMAGE =
  /^([a-z0-9][a-z0-9.-]*(:[0-9]{1,5})?\/)?[a-z0-9][a-z0-9._/-]{0,254}(:[A-Za-z0-9_][A-Za-z0-9_.-]{0,127})?(@sha256:[a-f0-9]{64})?$/;
const DURATION = /^[0-9]{1,6}(ms|s|m|h)$/;

export function checkName(header: string, value: string): string | null {
  return NAME.test(value) ? null : `${header} is not a container or resource name`;
}

export function checkPort(value: string): string | null {
  if (!/^[0-9]{1,5}$/.test(value)) return "X-Wake-Proxy-Port is not a port number";
  const port = Number(value);
  return port >= 1 && port <= 65535 ? null : "X-Wake-Proxy-Port is out of range";
}

export function checkDuration(value: string): string | null {
  return DURATION.test(value) ? null : "X-Wake-Session-Duration is not a duration such as 10m";
}

export function checkImage(value: string): string | null {
  return IMAGE.test(value) ? null : "X-Wake-Image is not an image reference";
}

/** An absolute path with no `..` segment, ending in one of `suffixes` (any file when none are given). */
export function checkAbsolutePath(header: string, value: string, suffixes: string[] = []): string | null {
  if (!value.startsWith("/") || value.includes("\0")) return `${header} must be an absolute path`;
  if (value.split("/").includes("..")) return `${header} must not contain ".."`;
  const base = value.slice(value.lastIndexOf("/") + 1);
  if (suffixes.length && !suffixes.some((s) => base.endsWith(s))) {
    return `${header} must end in ${suffixes.join(" or ")}`;
  }
  return null;
}

export interface WakeHeaderValues {
  resource: string;
  container: string;
  deps: { resourceName: string; containerName: string }[];
  proxyPort: string;
  sessionDuration: string;
  compose: { project: string; files: string[]; envFile: string; image: string };
}

/** The first problem with the request's wake headers, or null when every value is acceptable. */
export function checkWakeHeaders(values: WakeHeaderValues): string | null {
  const checks: (string | null)[] = [
    checkName("X-Wake-Resource", values.resource),
    checkName("X-Wake-Container", values.container),
    ...values.deps.flatMap((dep) => [
      checkName("X-Wake-Deps", dep.resourceName),
      checkName("X-Wake-Deps", dep.containerName),
    ]),
    checkPort(values.proxyPort),
    checkDuration(values.sessionDuration),
  ];
  const { compose } = values;
  if (compose.project) checks.push(checkName("X-Wake-Compose-Project", compose.project));
  for (const file of compose.files) {
    checks.push(checkAbsolutePath("X-Wake-Compose-Files", file, [".yml", ".yaml"]));
  }
  if (compose.envFile) checks.push(checkAbsolutePath("X-Wake-Env-File", compose.envFile));
  if (compose.image) checks.push(checkImage(compose.image));
  return checks.find((problem) => problem !== null) ?? null;
}
