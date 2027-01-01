import { describe, expect, it } from "vitest";
import { readSettingsSchema } from "../src/index.js";
import { createSettingsPage } from "../src/ui/index.js";
import { fixtureSchema } from "./fixture.js";

function pageOnLinux() {
  return createSettingsPage({
    schema: fixtureSchema(),
    platform: "linux",
    controls: { shortcut: "capture" },
    formatValue: (leaf, value) =>
      leaf.key === "outputCapBytes" && typeof value === "number"
        ? `${(value / 1024 / 1024).toFixed(1)} MiB`
        : String(value),
  });
}

describe("settings page reducer", () => {
  it("starts on the all tab with no query and no capturing key", () => {
    const page = pageOnLinux();
    expect(page.state()).toEqual({ tab: "all", query: "", index: 0, capturing: undefined });
    expect(page.tabs().map((tab) => tab.id)).toEqual([
      "all",
      "process",
      "shell",
      "shortcuts",
      "wakebus",
      "panel",
    ]);
    expect(page.groups().map((group) => group.id)).toEqual([
      "process",
      "shell",
      "shortcuts",
      "wakebus",
      "panel",
    ]);
  });

  it("moves the cursor with wrap-around and clamps page jumps", () => {
    const page = pageOnLinux();
    page.dispatch({ type: "up" });
    expect(page.state().index).toBe(7);
    page.dispatch({ type: "down" });
    expect(page.state().index).toBe(0);
    page.dispatch({ type: "down" });
    page.dispatch({ type: "down" });
    expect(page.state().index).toBe(2);
    page.dispatch({ type: "end" });
    expect(page.state().index).toBe(7);
    page.dispatch({ type: "home" });
    expect(page.state().index).toBe(0);
    page.dispatch({ type: "page-down", amount: 3 });
    expect(page.state().index).toBe(3);
    page.dispatch({ type: "page-down", amount: 99 });
    expect(page.state().index).toBe(7);
    page.dispatch({ type: "page-up", amount: 99 });
    expect(page.state().index).toBe(0);
  });

  it("cycles tabs and resets the cursor on a tab change", () => {
    const page = pageOnLinux();
    page.dispatch({ type: "down" });
    page.dispatch({ type: "next-tab" });
    expect(page.state()).toMatchObject({ tab: "process", index: 0 });
    page.dispatch({ type: "prev-tab" });
    expect(page.state().tab).toBe("all");
    page.dispatch({ type: "prev-tab" });
    expect(page.state().tab).toBe("panel");
    page.dispatch({ type: "next-tab" });
    expect(page.state().tab).toBe("all");
    page.dispatch({ type: "select-tab", tab: "shortcuts" });
    expect(page.state().tab).toBe("shortcuts");
    page.dispatch({ type: "select-tab", tab: "nope" });
    expect(page.state().tab).toBe("shortcuts");
  });

  it("types a search query, resets the cursor, and clears it on backspace or escape", () => {
    const page = pageOnLinux();
    page.dispatch({ type: "down" });
    page.dispatch({ type: "char", char: "s" });
    page.dispatch({ type: "char", char: "h" });
    expect(page.state()).toMatchObject({ query: "sh", index: 0 });
    expect(page.rows({ effective: {} }).map((leaf) => leaf.key)).toEqual([
      "notify",
      "posixShell",
      "shortcuts.tasks",
      "shortcuts.release",
    ]);
    page.dispatch({ type: "backspace" });
    expect(page.state().query).toBe("s");
    expect(page.dispatch({ type: "escape" })).toBeUndefined();
    expect(page.state().query).toBe("");
    expect(page.dispatch({ type: "char", char: "20.0" })).toBeUndefined();
    expect(page.rows({ effective: { outputCapBytes: 20971520 } }).map((leaf) => leaf.key)).toEqual([
      "outputCapBytes",
    ]);
    page.dispatch({ type: "clear-query" });
    expect(page.state().query).toBe("");
    expect(page.dispatch({ type: "escape" })).toEqual({ type: "exit" });
  });

  it("cycles string toggles and enums on enter and emits write intents", () => {
    const page = pageOnLinux();
    const effective = { notify: "on" };
    page.dispatch({ type: "down" });
    page.dispatch({ type: "down" });
    expect(page.state().index).toBe(2);
    expect(page.dispatch({ type: "enter" }, { effective })).toEqual({
      type: "write",
      key: "notify",
      value: "off",
    });
    expect(page.dispatch({ type: "enter" }, { effective: { notify: "off" } })).toEqual({
      type: "write",
      key: "notify",
      value: "on",
    });
    page.dispatch({ type: "select-tab", tab: "shell" });
    expect(page.dispatch({ type: "enter" }, { effective: { posixShell: "bash" } })).toEqual({
      type: "write",
      key: "posixShell",
      value: "sh",
    });
    expect(page.dispatch({ type: "enter" }, { effective: { posixShell: "sh" } })).toEqual({
      type: "write",
      key: "posixShell",
      value: "inherit",
    });
    expect(page.dispatch({ type: "enter" }, { effective: { posixShell: "inherit" } })).toEqual({
      type: "write",
      key: "posixShell",
      value: "bash",
    });
  });

  it("flips boolean toggles starting from the effective value or the schema default", () => {
    const page = pageOnLinux();
    page.dispatch({ type: "select-tab", tab: "wakebus" });
    expect(page.dispatch({ type: "enter" }, { effective: { "wakebus.enabled": false } })).toEqual({
      type: "write",
      key: "wakebus.enabled",
      value: true,
    });
    expect(page.dispatch({ type: "enter" }, { effective: { "wakebus.enabled": true } })).toEqual({
      type: "write",
      key: "wakebus.enabled",
      value: false,
    });
    expect(page.dispatch({ type: "enter" }, { effective: {} })).toEqual({
      type: "write",
      key: "wakebus.enabled",
      value: true,
    });
  });

  it("asks the host to edit text and number controls and to unset on reset", () => {
    const page = pageOnLinux();
    expect(page.dispatch({ type: "enter" }, { effective: { outputCapBytes: 20971520 } })).toEqual({
      type: "edit",
      key: "outputCapBytes",
    });
    expect(page.dispatch({ type: "reset" })).toEqual({ type: "unset", key: "outputCapBytes" });
  });

  it("enters capture mode for a custom control and ignores keys until finished", () => {
    const page = pageOnLinux();
    page.dispatch({ type: "select-tab", tab: "shortcuts" });
    expect(page.dispatch({ type: "enter" })).toEqual({ type: "capture", key: "shortcuts.tasks" });
    expect(page.state().capturing).toBe("shortcuts.tasks");
    expect(page.dispatch({ type: "down" })).toBeUndefined();
    expect(page.dispatch({ type: "char", char: "x" })).toBeUndefined();
    expect(page.state()).toMatchObject({ index: 0, query: "", capturing: "shortcuts.tasks" });
    page.dispatch({ type: "finish-capture" });
    expect(page.state().capturing).toBeUndefined();
    expect(page.dispatch({ type: "enter" })).toEqual({ type: "capture", key: "shortcuts.tasks" });
    page.dispatch({ type: "escape" });
    expect(page.state().capturing).toBeUndefined();
    expect(page.state().query).toBe("");
    expect(page.dispatch({ type: "escape" })).toEqual({ type: "exit" });
  });

  it("rejects leaves whose control has no interaction and cycle controls without values", () => {
    expect(() => createSettingsPage({ schema: fixtureSchema(), platform: "linux" })).toThrow(
      /no interaction registered for control "shortcut"/,
    );
    const broken = readSettingsSchema(
      {
        type: "object",
        "x-groups": [{ id: "g", title: "G" }],
        properties: {
          toggleString: {
            type: "string",
            "x-label": "Toggle",
            "x-summary": "",
            "x-group": "g",
            "x-control": "toggle",
          },
        },
      },
      { controls: [] },
    );
    expect(() => createSettingsPage({ schema: broken, platform: "linux" })).toThrow(
      /neither enum values nor a boolean type/,
    );
  });
});
