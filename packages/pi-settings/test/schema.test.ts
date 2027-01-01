import { describe, expect, it } from "vitest";
import {
  BUILTIN_CONTROLS,
  isValidSettingValue,
  type JsonSchemaNode,
  leafAppliesToPlatform,
  readSettingsSchema,
  validateSettingValue,
} from "../src/index.js";
import { FIXTURE_SCHEMA_JSON, fixtureSchema } from "./fixture.js";

function miniSchema(properties: Record<string, JsonSchemaNode>) {
  return readSettingsSchema({
    type: "object",
    "x-groups": [{ id: "g", title: "GROUP", tab: "Group" }],
    properties,
  });
}

describe("readSettingsSchema", () => {
  it("reads groups, tabs and leaves in schema order with dotted nested keys", () => {
    const schema = fixtureSchema();
    expect(schema.groups.map((group) => [group.id, group.title, group.tab])).toEqual([
      ["process", "PROCESS", "Process"],
      ["shell", "SHELL", "Shell"],
      ["shortcuts", "SHORTCUTS", "Shortcuts"],
      ["wakebus", "WAKE BUS", "Wake bus"],
      ["panel", "PANEL", "Panel"],
    ]);
    expect(schema.leaves.map((leaf) => leaf.key)).toEqual([
      "outputCapBytes",
      "maxRunningTasks",
      "notify",
      "posixShell",
      "shellPath",
      "shortcuts.tasks",
      "shortcuts.release",
      "wakebus.enabled",
      "panelHeight",
    ]);
    const tasks = schema.leaf("shortcuts.tasks");
    expect(tasks.group).toBe("shortcuts");
    expect(tasks.control).toBe("shortcut");
    expect(tasks.reload).toBe(true);
    expect(tasks.label).toBe("Tasks shortcut");
    expect(tasks.summary).toBe("Opens the task panel.");
    const notify = schema.leaf("notify");
    expect(notify.values).toEqual(["on", "off"]);
    expect(notify.default).toBe("on");
    expect(notify.env).toBe("PI_PRETTY_TASK_NOTIFY");
    expect(notify.error).toBeUndefined();
    expect(schema.leaf("outputCapBytes").error).toBe("must be a positive whole number of bytes");
    expect(schema.leaf("posixShell").platform).toBe("posix");
    expect(schema.leaf("wakebus.enabled").reload).toBe(true);
    expect(schema.leaf("panelHeight").reload).toBe(false);
    expect(schema.leafOrUndefined("missing")).toBeUndefined();
    expect(() => schema.leaf("missing")).toThrow(/no setting leaf for "missing"/);
  });

  it("defaults a group tab label to its title", () => {
    const schema = readSettingsSchema({
      type: "object",
      "x-groups": [{ id: "g", title: "GROUP" }],
      properties: {
        flag: {
          type: "boolean",
          "x-label": "Flag",
          "x-summary": "",
          "x-group": "g",
          "x-control": "toggle",
        },
      },
    });
    expect(schema.groups[0]?.tab).toBe("GROUP");
  });

  it("rejects a schema without x-groups or with duplicate group ids", () => {
    expect(() => readSettingsSchema({ type: "object", properties: {} } as JsonSchemaNode)).toThrow(
      /x-groups/,
    );
    expect(() =>
      readSettingsSchema({
        type: "object",
        "x-groups": [
          { id: "g", title: "A" },
          { id: "g", title: "B" },
        ],
        properties: {},
      }),
    ).toThrow(/duplicate group id "g"/);
  });

  it("rejects a leaf missing required annotations or pointing at an undeclared group", () => {
    const base = {
      type: "string",
      "x-label": "Label",
      "x-summary": "Summary",
      "x-group": "g",
      "x-control": "text",
    };
    const options = { controls: [] as string[] };
    expect(() =>
      readSettingsSchema(
        {
          type: "object",
          "x-groups": [{ id: "g", title: "G" }],
          properties: { a: { ...base, "x-label": undefined } },
        },
        options,
      ),
    ).toThrow(/x-label/);
    expect(() =>
      readSettingsSchema(
        {
          type: "object",
          "x-groups": [{ id: "g", title: "G" }],
          properties: { a: { ...base, "x-group": "nope" } },
        },
        options,
      ),
    ).toThrow(/x-group "nope"/);
    expect(() =>
      readSettingsSchema(
        {
          type: "object",
          "x-groups": [{ id: "g", title: "G" }],
          properties: { a: { ...base, "x-summary": undefined } },
        },
        options,
      ),
    ).toThrow(/x-summary/);
  });

  it("accepts built-in controls plus registered extra controls and rejects unknown ones", () => {
    expect(BUILTIN_CONTROLS).toEqual(["toggle", "enum", "number", "text"]);
    expect(() => fixtureSchema([])).toThrow(/unknown x-control "shortcut"/);
    expect(() => fixtureSchema(["shortcut"])).not.toThrow();
    const properties = {
      slider: {
        type: "number",
        "x-label": "Slider",
        "x-summary": "A custom control.",
        "x-group": "g",
        "x-control": "slider",
      },
    };
    expect(() =>
      readSettingsSchema({ type: "object", "x-groups": [{ id: "g", title: "G" }], properties }),
    ).toThrow(/unknown x-control "slider"/);
    const schema = readSettingsSchema(
      { type: "object", "x-groups": [{ id: "g", title: "G" }], properties },
      { controls: ["slider"] },
    );
    expect(schema.leaf("slider").control).toBe("slider");
  });

  it("rejects unsupported schema types and non-boolean x-reload", () => {
    expect(() =>
      miniSchema({
        a: {
          type: "function",
          "x-label": "A",
          "x-summary": "",
          "x-group": "g",
          "x-control": "text",
        },
      }),
    ).toThrow(/unsupported schema type "function"/);
    expect(() =>
      miniSchema({
        a: {
          type: "string",
          "x-label": "A",
          "x-summary": "",
          "x-group": "g",
          "x-control": "text",
          "x-reload": "yes",
        },
      }),
    ).toThrow(/x-reload/);
  });

  it("rejects properties pointing at a non-object", () => {
    expect(() =>
      readSettingsSchema({
        type: "object",
        "x-groups": [{ id: "g", title: "G" }],
        properties: { broken: "oops" as unknown as JsonSchemaNode },
      }),
    ).toThrow(/must be an object/);
  });
});

describe("validateSettingValue", () => {
  const schema = miniSchema({
    text: {
      type: "string",
      minLength: 2,
      maxLength: 4,
      "x-label": "Text",
      "x-summary": "",
      "x-group": "g",
      "x-control": "text",
    },
    count: {
      type: "integer",
      minimum: 1,
      maximum: 3,
      "x-label": "Count",
      "x-summary": "",
      "x-group": "g",
      "x-control": "number",
    },
    ratio: {
      type: "number",
      minimum: 0,
      maximum: 1,
      "x-label": "Ratio",
      "x-summary": "",
      "x-group": "g",
      "x-control": "number",
    },
    flag: {
      type: "boolean",
      "x-label": "Flag",
      "x-summary": "",
      "x-group": "g",
      "x-control": "toggle",
    },
    mode: {
      type: "string",
      enum: ["a", "b"],
      "x-label": "Mode",
      "x-summary": "",
      "x-group": "g",
      "x-control": "enum",
    },
  });

  it("checks type, enum and numeric bounds", () => {
    expect(isValidSettingValue(schema.leaf("flag"), true)).toBe(true);
    expect(validateSettingValue(schema.leaf("flag"), "true")).toEqual({
      ok: false,
      reason: "type",
      expected: "boolean",
    });
    expect(isValidSettingValue(schema.leaf("mode"), "a")).toBe(true);
    expect(validateSettingValue(schema.leaf("mode"), "c")).toEqual({
      ok: false,
      reason: "enum",
      allowed: ["a", "b"],
    });
    expect(isValidSettingValue(schema.leaf("count"), 2)).toBe(true);
    expect(validateSettingValue(schema.leaf("count"), 2.5)).toEqual({
      ok: false,
      reason: "type",
      expected: "integer",
    });
    expect(validateSettingValue(schema.leaf("count"), 0)).toEqual({
      ok: false,
      reason: "minimum",
      minimum: 1,
    });
    expect(validateSettingValue(schema.leaf("count"), 4)).toEqual({
      ok: false,
      reason: "maximum",
      maximum: 3,
    });
    expect(isValidSettingValue(schema.leaf("ratio"), 0.5)).toBe(true);
    expect(isValidSettingValue(schema.leaf("ratio"), Number.NaN)).toBe(false);
    expect(validateSettingValue(schema.leaf("ratio"), 2)).toEqual({
      ok: false,
      reason: "maximum",
      maximum: 1,
    });
  });

  it("checks string length bounds", () => {
    expect(isValidSettingValue(schema.leaf("text"), "ab")).toBe(true);
    expect(isValidSettingValue(schema.leaf("text"), "abcd")).toBe(true);
    expect(validateSettingValue(schema.leaf("text"), "a")).toEqual({
      ok: false,
      reason: "minLength",
      minLength: 2,
    });
    expect(validateSettingValue(schema.leaf("text"), "abcde")).toEqual({
      ok: false,
      reason: "maxLength",
      maxLength: 4,
    });
    expect(validateSettingValue(schema.leaf("text"), null)).toMatchObject({
      ok: false,
      reason: "type",
      expected: "string",
    });
  });

  it("accepts fixture leaves with their schema defaults", () => {
    const fixture = fixtureSchema();
    expect(isValidSettingValue(fixture.leaf("outputCapBytes"), 20971520)).toBe(true);
    expect(isValidSettingValue(fixture.leaf("outputCapBytes"), 0)).toBe(false);
    expect(isValidSettingValue(fixture.leaf("maxRunningTasks"), 500)).toBe(true);
    expect(isValidSettingValue(fixture.leaf("panelHeight"), 60)).toBe(true);
    expect(isValidSettingValue(fixture.leaf("panelHeight"), 61)).toBe(false);
    expect(isValidSettingValue(fixture.leaf("notify"), "off")).toBe(true);
    expect(isValidSettingValue(fixture.leaf("notify"), "yes")).toBe(false);
    expect(isValidSettingValue(fixture.leaf("wakebus.enabled"), false)).toBe(true);
  });

  it("keeps the fixture schema example aligned with the annotations it exercises", () => {
    expect(
      (FIXTURE_SCHEMA_JSON.properties as Record<string, unknown>).outputCapBytes,
    ).toBeDefined();
  });
});

describe("leafAppliesToPlatform", () => {
  const schema = fixtureSchema();
  it("matches win32 only on win32 and posix everywhere else", () => {
    expect(leafAppliesToPlatform(schema.leaf("shellPath"), "win32")).toBe(true);
    expect(leafAppliesToPlatform(schema.leaf("shellPath"), "linux")).toBe(false);
    expect(leafAppliesToPlatform(schema.leaf("posixShell"), "win32")).toBe(false);
    expect(leafAppliesToPlatform(schema.leaf("posixShell"), "linux")).toBe(true);
    expect(leafAppliesToPlatform(schema.leaf("posixShell"), "darwin")).toBe(true);
    expect(leafAppliesToPlatform(schema.leaf("notify"), "win32")).toBe(true);
    expect(leafAppliesToPlatform(schema.leaf("notify"), "linux")).toBe(true);
  });

  it("compares any other platform tag literally", () => {
    const schema = miniSchema({
      only: {
        type: "string",
        "x-label": "Only",
        "x-summary": "",
        "x-group": "g",
        "x-control": "text",
        "x-platform": "darwin",
      },
    });
    expect(leafAppliesToPlatform(schema.leaf("only"), "darwin")).toBe(true);
    expect(leafAppliesToPlatform(schema.leaf("only"), "linux")).toBe(false);
  });
});
