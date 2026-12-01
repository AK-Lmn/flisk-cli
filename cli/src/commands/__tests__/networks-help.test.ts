// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { expect, it } from "vitest";
import { COMMAND_GROUPS } from "../help.js";
import { networksCommand } from "../networks.js";

it("shows examples in networks help", () => {
  let help = "";
  networksCommand.configureOutput({ writeOut: (text) => (help += text) });
  networksCommand.outputHelp();
  expect(help).toContain("Examples:");
  expect(help).toContain("flisk networks --stack shop");
});

it("lists every registered networks alias in the root help", () => {
  const entry = COMMAND_GROUPS.flatMap((group) => group.commands).find((command) =>
    command.name.startsWith("networks"),
  );
  const listed = entry?.name.split(", ") ?? [];
  for (const alias of networksCommand.aliases()) {
    expect(listed).toContain(alias);
  }
});
