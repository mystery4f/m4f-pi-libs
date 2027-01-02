import { describe, expect, it } from "vitest";
import { parseEnvValue, readEnvLayer, readSettingsSchema } from "../src/index.js";
import { fixtureSchema } from "./fixture.js";

function customSchema() {
  return readSettingsSchema({
    type: "object",
    "x-groups": [{ id: "g", title: "GROUP", tab: "Group" }],
    properties: {
      maxPanel: {
        type: "integer",
        maximum: 60,
        "x-label": "Max panel",
        "x-summary": "Largest panel height.",
        "x-group": "g",
        "x-control": "number",
        "x-env": "TEST_MAX_PANEL",
      },
      labelText: {
        type: "string",
        minLength: 2,
        "x-label": "Label text",
        "x-summary": "Short text label.",
        "x-group": "g",
        "x-control": "text",
        "x-env": "TEST_LABEL",
      },
      wake: {
        type: "boolean",
        "x-label": "Wake",
        "x-summary": "Wake bus switch.",
        "x-group": "g",
        "x-control": "toggle",
        "x-env": "TEST_WAKE",
      },
      nested: {
        type: "object",
        properties: {
          flag: {
            type: "boolean",
            "x-label": "Flag",
            "x-summary": "Nested flag.",
            "x-group": "g",
            "x-control": "toggle",
            "x-env": "TEST_FLAG",
          },
        },
      },
    },
  });
}

describe("parseEnvValue", () => {
  it("accepts an integer inside its bounds", () => {
    const leaf = fixtureSchema().leaf("outputCapBytes");
    expect(parseEnvValue(leaf, "1024")).toEqual({ ok: true, value: 1024 });
  });

  it("rejects blank, fractional and non-numeric integer input with x-error wording", () => {
    const leaf = fixtureSchema().leaf("outputCapBytes");
    const label = "PI_PRETTY_TASK_OUTPUT_CAP_BYTES";
    const expected = (raw: string) => ({
      ok: false,
      message: `${label} must be a positive whole number of bytes; received ${JSON.stringify(raw)}`,
    });
    expect(parseEnvValue(leaf, "")).toEqual(expected(""));
    expect(parseEnvValue(leaf, "   ")).toEqual(expected("   "));
    expect(parseEnvValue(leaf, "1.5")).toEqual(expected("1.5"));
    expect(parseEnvValue(leaf, "abc")).toEqual(expected("abc"));
  });

  it("rejects an integer below minimum and above maximum", () => {
    const minLeaf = fixtureSchema().leaf("outputCapBytes");
    expect(parseEnvValue(minLeaf, "0")).toEqual({
      ok: false,
      message:
        'PI_PRETTY_TASK_OUTPUT_CAP_BYTES must be a positive whole number of bytes; received "0"',
    });
    const maxLeaf = customSchema().leaf("maxPanel");
    expect(parseEnvValue(maxLeaf, "60")).toEqual({ ok: true, value: 60 });
    expect(parseEnvValue(maxLeaf, "61")).toEqual({
      ok: false,
      message: 'TEST_MAX_PANEL is invalid; received "61"',
    });
  });

  it("accepts and rejects enum string values with the allowed list", () => {
    const leaf = fixtureSchema().leaf("notify");
    expect(parseEnvValue(leaf, "on")).toEqual({ ok: true, value: "on" });
    expect(parseEnvValue(leaf, "off")).toEqual({ ok: true, value: "off" });
    expect(parseEnvValue(leaf, "yes")).toEqual({
      ok: false,
      message: 'PI_PRETTY_TASK_NOTIFY does not accept "yes"; it is one of: on, off',
    });
  });

  it("checks string length constraints with the default invalid wording", () => {
    const leaf = customSchema().leaf("labelText");
    expect(parseEnvValue(leaf, "ok")).toEqual({ ok: true, value: "ok" });
    expect(parseEnvValue(leaf, "a")).toEqual({
      ok: false,
      message: 'TEST_LABEL is invalid; received "a"',
    });
  });

  it("accepts exactly true and false for boolean leaves", () => {
    const leaf = customSchema().leaf("wake");
    expect(parseEnvValue(leaf, "true")).toEqual({ ok: true, value: true });
    expect(parseEnvValue(leaf, "false")).toEqual({ ok: true, value: false });
    expect(parseEnvValue(leaf, "1")).toEqual({
      ok: false,
      message: 'TEST_WAKE must be true or false; received "1"',
    });
    expect(parseEnvValue(leaf, "TRUE")).toEqual({
      ok: false,
      message: 'TEST_WAKE must be true or false; received "TRUE"',
    });
  });
});

describe("readEnvLayer", () => {
  it("returns empty values and issues when no variables are present", () => {
    expect(readEnvLayer(fixtureSchema(), { env: {} })).toEqual({ values: {}, issues: [] });
  });

  it("filters leaves by platform", () => {
    const schema = fixtureSchema();
    const env = {
      PI_PRETTY_TASK_SHELL_PATH: "C:\\Windows\\cmd.exe",
      PI_PRETTY_TASK_POSIX_SHELL: "bash",
    };
    expect(readEnvLayer(schema, { env, platform: "win32" })).toEqual({
      values: { shellPath: "C:\\Windows\\cmd.exe" },
      issues: [],
    });
    expect(readEnvLayer(schema, { env, platform: "linux" })).toEqual({
      values: { posixShell: "bash" },
      issues: [],
    });
  });

  it("reads only the requested keys in schema order", () => {
    const schema = fixtureSchema();
    const env = {
      PI_PRETTY_TASK_NOTIFY: "on",
      PI_PRETTY_TASK_OUTPUT_CAP_BYTES: "2048",
      PI_PRETTY_TASK_POSIX_SHELL: "bash",
    };
    const parsed = readEnvLayer(schema, { env, keys: ["notify", "outputCapBytes"] });
    expect(parsed).toEqual({
      values: { outputCapBytes: 2048, notify: "on" },
      issues: [],
    });
    expect(Object.keys(parsed.values)).toEqual(["outputCapBytes", "notify"]);
    expect(readEnvLayer(schema, { env, keys: ["notify"] })).toEqual({
      values: { notify: "on" },
      issues: [],
    });
  });

  it("collects multiple issues in schema order without throwing", () => {
    const schema = fixtureSchema();
    const parsed = readEnvLayer(schema, {
      env: {
        PI_PRETTY_TASK_NOTIFY: "yes",
        PI_PRETTY_TASK_OUTPUT_CAP_BYTES: "0",
      },
    });
    expect(parsed.values).toEqual({});
    expect(parsed.issues).toEqual([
      {
        key: "outputCapBytes",
        env: "PI_PRETTY_TASK_OUTPUT_CAP_BYTES",
        raw: "0",
        message:
          'PI_PRETTY_TASK_OUTPUT_CAP_BYTES must be a positive whole number of bytes; received "0"',
      },
      {
        key: "notify",
        env: "PI_PRETTY_TASK_NOTIFY",
        raw: "yes",
        message: 'PI_PRETTY_TASK_NOTIFY does not accept "yes"; it is one of: on, off',
      },
    ]);
  });

  it("stores nested leaves under their dotted key", () => {
    const parsed = readEnvLayer(customSchema(), {
      env: { TEST_FLAG: "true", TEST_WAKE: "false" },
    });
    expect(parsed).toEqual({
      values: { wake: false, "nested.flag": true },
      issues: [],
    });
  });
});
