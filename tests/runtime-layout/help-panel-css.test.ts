// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot } from "./helpers.js";

const HELP_PANEL_CSS_PATH = join(
  repoRoot,
  "runtime",
  "ext",
  "ui-enhancements",
  "ui",
  "help-panel.css",
);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getRuleBody(css: string, selector: string): string {
  const match = css.match(new RegExp(`(?:^|[\\s,}])${escapeRegExp(selector)}\\s*\\{([^}]*)\\}`));
  expect(match, `Expected CSS rule for ${selector}`).not.toBeNull();
  return match?.[1] ?? "";
}

describe("ui-enhancements help-panel.css", () => {
  const css = readFileSync(HELP_PANEL_CSS_PATH, "utf8");

  it("constrains panel width on narrow viewports and slides via transform", () => {
    const panelRule = getRuleBody(css, ".tilt-help-panel");
    expect(panelRule).toContain("box-sizing: border-box;");
    expect(panelRule).toContain("width: min(450px, 100%);");
    expect(panelRule).toContain("right: 0;");
    expect(panelRule).toContain("transform: translateX(100%);");
    expect(panelRule).toMatch(/transition:\s*transform\b/);
    expect(panelRule).not.toMatch(/transition:\s*right\b/);
    expect(panelRule).not.toContain("right: -450px");

    const openRule = getRuleBody(css, ".tilt-help-panel.open");
    expect(openRule).toContain("transform: translateX(0);");
  });

  it("defines :focus-visible outlines on the trigger and close buttons", () => {
    for (const selector of [".tilt-help-button:focus-visible", ".tilt-help-close:focus-visible"]) {
      const rule = getRuleBody(css, selector);
      expect(rule).toMatch(/outline:\s*[^;]+;/);
      expect(rule).not.toMatch(/outline:\s*(?:none|0)\b/i);
      expect(rule).toMatch(/outline-offset:\s*[^;]+;/);
    }
  });
});
