import { describe, expect, it } from "vitest";
import { resolveSettings, type SettingsLayer } from "../src/index.js";
import { fixtureSchema } from "./fixture.js";

describe("resolveSettings", () => {
  const schema = fixtureSchema();

  it("prefers the first layer that supplies a valid value, then the schema default", () => {
    const layers: SettingsLayer[] = [
      { id: "env", values: { notify: "off", outputCapBytes: "123" } },
      { id: "project", values: { notify: "on", maxRunningTasks: 50 } },
    ];
    const resolved = resolveSettings(schema, layers);
    expect(resolved.effective.notify).toBe("off");
    expect(resolved.sources.notify).toBe("env");
    expect(resolved.effective.maxRunningTasks).toBe(50);
    expect(resolved.sources.maxRunningTasks).toBe("project");
    expect(resolved.effective.outputCapBytes).toBe(20971520);
    expect(resolved.sources.outputCapBytes).toBe("default");
    expect(resolved.effective.panelHeight).toBe(20);
    expect(resolved.sources["shortcuts.tasks"]).toBeUndefined();
    expect("shortcuts.tasks" in resolved.effective).toBe(false);
    expect("shellPath" in resolved.effective).toBe(false);
  });

  it("records invalid values as issues instead of accepting them", () => {
    const resolved = resolveSettings(schema, [
      { id: "env", values: { outputCapBytes: "123", panelHeight: 100, notify: "maybe" } },
    ]);
    expect(resolved.issues).toEqual([
      {
        layer: "env",
        key: "outputCapBytes",
        failure: { ok: false, reason: "type", expected: "integer" },
      },
      {
        layer: "env",
        key: "panelHeight",
        failure: { ok: false, reason: "maximum", maximum: 60 },
      },
      {
        layer: "env",
        key: "notify",
        failure: { ok: false, reason: "enum", allowed: ["on", "off"] },
      },
    ]);
    expect(resolved.effective.outputCapBytes).toBe(20971520);
    expect(resolved.effective.panelHeight).toBe(20);
    expect(resolved.effective.notify).toBe("on");
    expect(resolved.layers.env).toEqual({});
  });

  it("skips validation when asked and records unknown keys per layer", () => {
    const resolved = resolveSettings(
      schema,
      [{ id: "env", values: { outputCapBytes: "123", bogus: true } }],
      { validate: false },
    );
    expect(resolved.issues).toEqual([]);
    expect(resolved.unknownKeys).toEqual([{ layer: "env", key: "bogus" }]);
    expect(resolved.effective.outputCapBytes).toBe("123");
    expect(resolved.sources.outputCapBytes).toBe("env");
  });

  it("keeps every supplied layer in order and the default layer last", () => {
    const resolved = resolveSettings(schema, [
      { id: "env", values: { notify: "off" } },
      { id: "project", values: {} },
      { id: "agent", values: { panelHeight: 30 } },
    ]);
    expect(Object.keys(resolved.layers)).toEqual(["env", "project", "agent", "default"]);
    expect(resolved.layers.env).toEqual({ notify: "off" });
    expect(resolved.layers.project).toEqual({});
    expect(resolved.layers.agent).toEqual({ panelHeight: 30 });
    expect(resolved.layers.default).toMatchObject({
      outputCapBytes: 20971520,
      maxRunningTasks: 20,
      notify: "on",
      posixShell: "bash",
      "wakebus.enabled": false,
      panelHeight: 20,
    });
    expect(resolved.defaultLayerId).toBe("default");
  });

  it("treats undefined values as absent and lets a later layer win", () => {
    const resolved = resolveSettings(schema, [
      { id: "env", values: { notify: undefined } },
      { id: "project", values: { notify: "off" } },
    ]);
    expect(resolved.sources.notify).toBe("project");
    expect(resolved.effective.notify).toBe("off");
  });

  it("supports a custom default layer id and enforces unique layer ids", () => {
    const resolved = resolveSettings(schema, [], { defaultLayerId: "schema" });
    expect(resolved.sources.panelHeight).toBe("schema");
    expect(Object.keys(resolved.layers)).toEqual(["schema"]);
    expect(resolved.defaultLayerId).toBe("schema");
    expect(() =>
      resolveSettings(schema, [{ id: "schema", values: {} }], { defaultLayerId: "schema" }),
    ).toThrow(/collides with the default layer id/);
    expect(() =>
      resolveSettings(schema, [
        { id: "env", values: {} },
        { id: "env", values: {} },
      ]),
    ).toThrow(/duplicate settings layer id "env"/);
  });

  it("handles an empty layer list with defaults only", () => {
    const resolved = resolveSettings(schema);
    expect(resolved.effective.notify).toBe("on");
    expect(resolved.sources.notify).toBe("default");
    expect(resolved.issues).toEqual([]);
    expect(resolved.unknownKeys).toEqual([]);
  });
});
