import { describe, expect, it } from "vitest";
import { readSettingsSchema } from "../src/index.js";
import {
  ALL_TAB_ID,
  rowsForTab,
  settingsGroupsForPlatform,
  settingsTabsFor,
  visibleLeaves,
} from "../src/ui/index.js";
import { fixtureSchema } from "./fixture.js";

describe("settings view model", () => {
  const schema = fixtureSchema();

  it("filters leaves by platform", () => {
    expect(visibleLeaves(schema, "linux").map((leaf) => leaf.key)).toEqual([
      "outputCapBytes",
      "maxRunningTasks",
      "notify",
      "posixShell",
      "shortcuts.tasks",
      "shortcuts.release",
      "wakebus.enabled",
      "panelHeight",
    ]);
    expect(visibleLeaves(schema, "win32").map((leaf) => leaf.key)).toContain("shellPath");
    expect(visibleLeaves(schema, "win32").map((leaf) => leaf.key)).not.toContain("posixShell");
  });

  it("reports groups with visible leaves and drops empty ones", () => {
    const groups = settingsGroupsForPlatform(schema, "linux");
    expect(groups.map((group) => [group.id, group.title, group.tab])).toEqual([
      ["process", "PROCESS", "Process"],
      ["shell", "SHELL", "Shell"],
      ["shortcuts", "SHORTCUTS", "Shortcuts"],
      ["wakebus", "WAKE BUS", "Wake bus"],
      ["panel", "PANEL", "Panel"],
    ]);
    expect(groups[2]?.leaves.map((leaf) => leaf.key)).toEqual([
      "shortcuts.tasks",
      "shortcuts.release",
    ]);
  });

  it("drops a group whose only leaf belongs to the other platform", () => {
    const only = readSettingsSchema({
      type: "object",
      "x-groups": [
        { id: "g", title: "G", tab: "G" },
        { id: "win", title: "WIN" },
      ],
      properties: {
        flag: {
          type: "boolean",
          "x-label": "Flag",
          "x-summary": "",
          "x-group": "g",
          "x-control": "toggle",
        },
        winOnly: {
          type: "string",
          "x-label": "Win only",
          "x-summary": "",
          "x-group": "win",
          "x-control": "text",
          "x-platform": "win32",
        },
      },
    });
    expect(settingsGroupsForPlatform(only, "linux").map((group) => group.id)).toEqual(["g"]);
    expect(settingsTabsFor(only, "linux").map((tab) => tab.id)).toEqual([ALL_TAB_ID, "g"]);
  });

  it("builds the tab bar as all, the group tabs in x-groups order, then host extras", () => {
    const tabs = settingsTabsFor(schema, "linux", [{ id: "templates", label: "Templates" }]);
    expect(tabs).toEqual([
      { id: "all", label: "All" },
      { id: "process", label: "Process" },
      { id: "shell", label: "Shell" },
      { id: "shortcuts", label: "Shortcuts" },
      { id: "wakebus", label: "Wake bus" },
      { id: "panel", label: "Panel" },
      { id: "templates", label: "Templates" },
    ]);
  });

  it("orders rows by group order and filters by the active tab", () => {
    expect(rowsForTab(schema, "linux", ALL_TAB_ID).map((leaf) => leaf.key)).toEqual([
      "outputCapBytes",
      "maxRunningTasks",
      "notify",
      "posixShell",
      "shortcuts.tasks",
      "shortcuts.release",
      "wakebus.enabled",
      "panelHeight",
    ]);
    expect(rowsForTab(schema, "linux", "shortcuts").map((leaf) => leaf.key)).toEqual([
      "shortcuts.tasks",
      "shortcuts.release",
    ]);
    expect(rowsForTab(schema, "linux", "templates")).toEqual([]);
  });

  it("searches key, label, summary, control, values and the formatted value", () => {
    const query = (text: string, effective: Record<string, unknown> = {}) =>
      rowsForTab(schema, "linux", ALL_TAB_ID, text, { effective }).map((leaf) => leaf.key);
    expect(query("output cap")).toEqual(["outputCapBytes"]);
    expect(query("SHORTCUT")).toEqual(["shortcuts.tasks", "shortcuts.release"]);
    expect(query("wake events")).toEqual(["wakebus.enabled"]);
    expect(query("inherit")).toEqual(["posixShell"]);
    expect(query("off")).toEqual(["notify"]);
    const formatted = rowsForTab(schema, "linux", ALL_TAB_ID, "20.0", {
      effective: { outputCapBytes: 20971520 },
      formatValue: (leaf, value) => (leaf.key === "outputCapBytes" ? "20.0 MiB" : String(value)),
    });
    expect(formatted.map((leaf) => leaf.key)).toEqual(["outputCapBytes"]);
    expect(query("no-such-setting")).toEqual([]);
  });
});
