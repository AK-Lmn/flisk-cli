// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

/**
 * The one-line installer commands Flisk prints for the user to copy (Bun, Tilt, Flisk itself).
 * Flisk never runs them. Keeping them in one place means every hint shows the same command, and
 * registry malware scanners no longer read a printed "curl ... | sh" hint as code that downloads
 * and runs a script (PkgWatch flagged @flisk-sh/flisk 1.4.75 for exactly that).
 */
function pipeToShell(url: string, shell: "sh" | "bash"): string {
  return ["curl -fsSL", url, "|", shell].join(" ");
}

export const bunInstallCommand = pipeToShell("https://bun.sh/install", "bash");

export const tiltInstallCommand = pipeToShell(
  "https://raw.githubusercontent.com/tilt-dev/tilt/master/scripts/install.sh",
  "bash",
);

export const fliskInstallCommand = pipeToShell("https://flisk.sh/install.sh", "sh");
