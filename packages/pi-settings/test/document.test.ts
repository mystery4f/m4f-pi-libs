import { describe, expect, it } from "vitest";
import {
  getAtPointer,
  parseJsonPointer,
  removeSettingValue,
  setAtPointer,
  setSettingValue,
} from "../src/index.js";

describe("JSON pointer helpers", () => {
  it("parses empty pointers, nested tokens and escaped characters", () => {
    expect(parseJsonPointer("")).toEqual([]);
    expect(parseJsonPointer("/settings")).toEqual(["settings"]);
    expect(parseJsonPointer("/a/b/c")).toEqual(["a", "b", "c"]);
    expect(parseJsonPointer("/a~1b/c~0d")).toEqual(["a/b", "c~d"]);
    expect(() => parseJsonPointer("settings")).toThrow(/invalid JSON pointer/);
  });

  it("reads values at a pointer and returns undefined for missing steps", () => {
    const document = { settings: { notify: "on", shortcuts: { tasks: "ctrl+t" } }, templates: {} };
    expect(getAtPointer(document, "/settings/notify")).toBe("on");
    expect(getAtPointer(document, "/settings/shortcuts/tasks")).toBe("ctrl+t");
    expect(getAtPointer(document, "/settings/missing")).toBeUndefined();
    expect(getAtPointer(document, "/missing/notify")).toBeUndefined();
    expect(getAtPointer({ "a/b": 1 }, "/a~1b")).toBe(1);
    expect(getAtPointer(document)).toBe(document);
  });

  it("replaces one section and keeps sibling keys and order", () => {
    const document = {
      settings: { notify: "off" },
      templates: { build: { command: "npm run build" } },
    };
    const next = setAtPointer(
      document,
      "/settings",
      { notify: "on" },
      {
        metaKey: "$schema",
        metaValue: "https://example.test/schema.json",
      },
    );
    expect(Object.keys(next)).toEqual(["$schema", "settings", "templates"]);
    expect(next).toEqual({
      $schema: "https://example.test/schema.json",
      settings: { notify: "on" },
      templates: { build: { command: "npm run build" } },
    });
    expect(document.settings.notify).toBe("off");
    expect(next.templates).toBe(document.templates);
    expect(next.settings).not.toBe(document.settings);
  });

  it("moves an existing meta key to the front without duplicating it", () => {
    const document = { templates: {}, $schema: "old", settings: { notify: "off" } };
    const next = setAtPointer(
      document,
      "/settings",
      { notify: "on" },
      {
        metaKey: "$schema",
        metaValue: "new",
      },
    );
    expect(Object.keys(next)).toEqual(["$schema", "templates", "settings"]);
    expect(next.$schema).toBe("new");
  });

  it("supports a root pointer and creates missing intermediate objects", () => {
    const root = setAtPointer(
      { old: true },
      "",
      { fresh: 1 },
      { metaKey: "$schema", metaValue: "id" },
    );
    expect(root).toEqual({ $schema: "id", fresh: 1 });
    expect(() => setAtPointer({}, "", "not-an-object")).toThrow(
      /root section value must be an object/,
    );
    const nested = setAtPointer({}, "/a/b/c", 7);
    expect(nested).toEqual({ a: { b: { c: 7 } } });
    expect(() => setAtPointer({ a: 1 }, "/a/b", 2)).toThrow(/cannot descend/);
  });
});

describe("dotted setting values", () => {
  it("sets top-level and nested keys without mutating the input", () => {
    const section = { notify: "on", shortcuts: { tasks: "ctrl+t" } };
    const top = setSettingValue(section, "notify", "off");
    expect(top).toEqual({ notify: "off", shortcuts: { tasks: "ctrl+t" } });
    expect(section.notify).toBe("on");
    const nested = setSettingValue(section, "shortcuts.release", "ctrl+r");
    expect(nested).toEqual({ notify: "on", shortcuts: { tasks: "ctrl+t", release: "ctrl+r" } });
    expect(nested.shortcuts).not.toBe(section.shortcuts);
    expect((section.shortcuts as Record<string, unknown>).release).toBeUndefined();
    expect(setSettingValue({}, "wakebus.enabled", true)).toEqual({ wakebus: { enabled: true } });
  });

  it("throws when setting a nested key through a non-object", () => {
    expect(() => setSettingValue({ shortcuts: "ctrl+t" }, "shortcuts.tasks", "x")).toThrow(
      /"shortcuts" is not an object/,
    );
  });

  it("removes leaves and prunes group objects left empty", () => {
    const section = {
      notify: "on",
      shortcuts: { tasks: "ctrl+t", release: "ctrl+r" },
      wakebus: { enabled: false },
    };
    const one = removeSettingValue(section, "shortcuts.tasks");
    expect(one).toEqual({
      notify: "on",
      shortcuts: { release: "ctrl+r" },
      wakebus: { enabled: false },
    });
    expect(removeSettingValue(one, "shortcuts.release")).toEqual({
      notify: "on",
      wakebus: { enabled: false },
    });
    expect(removeSettingValue(one, "wakebus.enabled")).toEqual({
      notify: "on",
      shortcuts: { release: "ctrl+r" },
    });
    expect(removeSettingValue(one, "notify")).toEqual({
      shortcuts: { release: "ctrl+r" },
      wakebus: { enabled: false },
    });
  });

  it("treats missing paths as a no-op and keeps the original untouched", () => {
    const section = { notify: "on", shortcuts: { tasks: "ctrl+t" } };
    const unchanged = removeSettingValue(section, "shortcuts.missing");
    expect(unchanged).toEqual(section);
    expect(unchanged).not.toBe(section);
    expect(removeSettingValue({ shortcuts: "bad" }, "shortcuts.tasks")).toEqual({
      shortcuts: "bad",
    });
    expect(removeSettingValue({}, "shortcuts.tasks")).toEqual({});
    expect(section.shortcuts.tasks).toBe("ctrl+t");
  });
});
