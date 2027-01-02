/**
 * Tests for schema-driven config storage: defaults, merging, document
 * validation, corrupt-file tolerance, backups, atomic writes and draft flow.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildSchemaDefaults,
  configLockPath,
  fillConfigFileDefaults,
  loadConfigDraft,
  loadConfigFile,
  loadConfigFileSync,
  mergeMissingDefaults,
  saveConfigFile,
  validateSchemaDocument,
  withConfigLock,
  withLeadingMeta,
  writeConfigDocument,
} from "../src/config-store.js";
import type { JsonSchemaNode } from "../src/schema.js";

const SCHEMA: JsonSchemaNode = {
  type: "object",
  additionalProperties: false,
  properties: {
    $schema: { type: "string" },
    enabled: { type: "boolean", default: false },
    limits: {
      type: "object",
      additionalProperties: false,
      default: {},
      properties: {
        count: { type: "integer", minimum: 1, maximum: 10, default: 5 },
        mode: { type: "string", enum: ["auto", "off"], default: "auto" },
      },
    },
    names: {
      type: "array",
      items: { type: "string", minLength: 2 },
      uniqueItems: true,
      default: [],
    },
    project: {
      type: "object",
      additionalProperties: false,
      properties: {
        key: { type: "string" },
        aliases: {
          type: "object",
          additionalProperties: { type: "string", minLength: 1 },
          propertyNames: { not: { enum: ["global", "self"] } },
          default: {},
        },
      },
    },
    provider: {
      oneOf: [
        { type: "null" },
        {
          type: "object",
          additionalProperties: false,
          required: ["command"],
          properties: {
            command: { type: "string", minLength: 1 },
            args: { type: "array", items: { type: "string" } },
          },
        },
      ],
      default: null,
    },
  },
};

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pi-settings-store-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function file(name = "settings.json"): string {
  return join(root, name);
}

describe("schema defaults", () => {
  it("collects defaults and applies dot-path overrides without sharing objects", () => {
    const defaults = buildSchemaDefaults(SCHEMA, { overrides: { "project.aliases.demo": "x" } });
    expect(defaults).toEqual({
      enabled: false,
      limits: { count: 5, mode: "auto" },
      names: [],
      project: { aliases: { demo: "x" } },
      provider: null,
    });
    const second = buildSchemaDefaults(SCHEMA);
    expect(second).not.toBe(defaults);
    expect(second.project).toEqual({ aliases: {} });
    (second.names as unknown[]).push("mutated");
    expect(buildSchemaDefaults(SCHEMA).names).toEqual([]);
  });

  it("fills only missing defaults while preserving existing values, unknown keys and order", () => {
    const input = {
      custom: true,
      limits: { mode: "off", unknown: 1 },
      enabled: true,
    };
    const result = mergeMissingDefaults(input, {
      enabled: false,
      limits: { count: 5, mode: "auto" },
      names: [],
    });
    expect(result.document).toEqual({
      custom: true,
      limits: { mode: "off", unknown: 1, count: 5 },
      enabled: true,
      names: [],
    });
    expect(Object.keys(result.document)).toEqual(["custom", "limits", "enabled", "names"]);
    expect(result.addedKeys).toEqual(["limits.count", "names"]);
    expect(input).toEqual({ custom: true, limits: { mode: "off", unknown: 1 }, enabled: true });
  });

  it("reports top-level added keys when a group is absent", () => {
    const result = mergeMissingDefaults({}, { limits: { count: 5 }, enabled: false });
    expect(result.addedKeys).toEqual(["limits", "enabled"]);
  });

  it("orders metadata first and replaces non-string metadata", () => {
    expect(withLeadingMeta({ a: 1, $schema: "custom" }, "$schema", "default")).toEqual({
      document: { $schema: "custom", a: 1 },
      added: false,
    });
    expect(withLeadingMeta({ a: 1, $schema: 5 }, "$schema", "default")).toEqual({
      document: { $schema: "default", a: 1 },
      added: true,
    });
  });
});

describe("schema document validation", () => {
  it("accepts defaults and reports dotted nested issues", () => {
    expect(validateSchemaDocument(SCHEMA, buildSchemaDefaults(SCHEMA))).toEqual([]);
    const issues = validateSchemaDocument(SCHEMA, {
      enabled: "yes",
      limits: { count: 0, mode: "sometimes" },
      names: ["ok", "ok", "x"],
      project: { aliases: { global: "bad", ok: "" } },
      provider: { command: "", args: [1] },
    });
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "enabled", keyword: "type" }),
        expect.objectContaining({ path: "limits.count", keyword: "minimum" }),
        expect.objectContaining({ path: "limits.mode", keyword: "enum" }),
        expect.objectContaining({ path: "names[1]", keyword: "uniqueItems" }),
        expect.objectContaining({ path: "names[2]", keyword: "minLength" }),
        expect.objectContaining({ path: "project.aliases.global", keyword: "not" }),
        expect.objectContaining({ path: "project.aliases.ok", keyword: "minLength" }),
        expect.objectContaining({ path: "provider.command", keyword: "minLength" }),
        expect.objectContaining({ path: "provider.args[0]", keyword: "type" }),
      ]),
    );
  });

  it("checks required keys, additional properties and nullable oneOf", () => {
    expect(validateSchemaDocument(SCHEMA, { provider: null })).toEqual([]);
    expect(validateSchemaDocument(SCHEMA, { provider: {} })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "provider.command", keyword: "required" }),
      ]),
    );
    expect(validateSchemaDocument(SCHEMA, { enabled: true, nope: 1 })).toEqual([
      expect.objectContaining({ path: "nope", keyword: "additionalProperties" }),
    ]);
    expect(validateSchemaDocument(SCHEMA, { limits: [] })).toEqual([
      expect.objectContaining({ path: "limits", keyword: "type" }),
    ]);
  });
});

describe("loading config files", () => {
  it("returns structured states for missing, empty, valid and broken files", async () => {
    expect(await loadConfigFile(file())).toEqual({
      ok: true,
      value: { raw: undefined, document: {}, state: "missing" },
    });
    await writeFile(file(), "  \n", "utf8");
    expect(loadConfigFileSync(file())).toEqual({
      ok: true,
      value: { raw: "  \n", document: {}, state: "empty" },
    });
    await writeFile(file(), '{"enabled":true}', "utf8");
    const loaded = await loadConfigFile(file());
    expect(loaded).toMatchObject({
      ok: true,
      value: { document: { enabled: true }, state: "ok" },
    });
    await writeFile(file(), "{ broken", "utf8");
    expect(loadConfigFileSync(file())).toMatchObject({
      ok: false,
      error: { kind: "parse" },
    });
    await writeFile(file(), "[]", "utf8");
    expect(await loadConfigFile(file())).toMatchObject({
      ok: false,
      error: { kind: "shape" },
    });
  });

  it("returns a read error instead of throwing when the path is a directory", async () => {
    const directory = join(root, "dir.json");
    await mkdir(directory);
    expect(await loadConfigFile(directory)).toMatchObject({
      ok: false,
      error: { kind: "read" },
    });
    expect(loadConfigFileSync(directory)).toMatchObject({
      ok: false,
      error: { kind: "read" },
    });
  });

  it("loads a draft with metadata first and defaults filled in memory", async () => {
    await writeFile(file(), '{"custom":1,"limits":{"mode":"off"}}', "utf8");
    const result = await loadConfigDraft(file(), {
      metaKey: "$schema",
      metaValue: "https://example/schema.json",
      defaults: buildSchemaDefaults(SCHEMA),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.value.document)[0]).toBe("$schema");
    expect(result.value.document).toMatchObject({
      $schema: "https://example/schema.json",
      custom: 1,
      limits: { count: 5, mode: "off" },
      enabled: false,
    });
    expect(await readFile(file(), "utf8")).toBe('{"custom":1,"limits":{"mode":"off"}}');
  });
});

describe("writing config files", () => {
  it("fills defaults, adds metadata first and writes no backup for a missing file", async () => {
    const result = await fillConfigFileDefaults({
      configPath: file(),
      defaults: buildSchemaDefaults(SCHEMA),
      metaKey: "$schema",
      metaValue: "schema-v1",
    });
    expect(result).toEqual({
      ok: true,
      value: {
        configPath: file(),
        addedKeys: ["$schema", "enabled", "limits", "names", "project", "provider"],
      },
    });
    const written = JSON.parse(await readFile(file(), "utf8"));
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written.provider).toBeNull();
  });

  it("backs up an existing file, preserves unknown content and is a no-op when complete", async () => {
    const before = '{\n  "limits": {"mode": "off"},\n  "custom": true\n}\n';
    await writeFile(file(), before, "utf8");
    const first = await fillConfigFileDefaults({
      configPath: file(),
      defaults: buildSchemaDefaults(SCHEMA),
      metaKey: "$schema",
      metaValue: "schema-v1",
    });
    expect(first).toMatchObject({
      ok: true,
      value: { configPath: file(), backupPath: `${file()}.bak` },
    });
    expect(await readFile(`${file()}.bak`, "utf8")).toBe(before);
    const afterFirst = await readFile(file(), "utf8");
    expect(afterFirst).toContain('"custom": true');
    expect(afterFirst).toContain('"mode": "off"');

    const second = await fillConfigFileDefaults({
      configPath: file(),
      defaults: buildSchemaDefaults(SCHEMA),
      metaKey: "$schema",
      metaValue: "schema-v1",
    });
    expect(second).toEqual({
      ok: true,
      value: { configPath: file(), addedKeys: [] },
    });
    expect(await readFile(file(), "utf8")).toBe(afterFirst);
  });

  it("refuses broken files without touching bytes or writing a backup", async () => {
    await writeFile(file(), "not json", "utf8");
    const result = await fillConfigFileDefaults({
      configPath: file(),
      defaults: buildSchemaDefaults(SCHEMA),
    });
    expect(result).toMatchObject({ ok: false, error: { kind: "parse" } });
    if (!result.ok) expect(result.error.message).toContain("Nothing was written.");
    expect(await readFile(file(), "utf8")).toBe("not json");
  });

  it("saves a draft atomically, skips unchanged bytes and refuses validation failures", async () => {
    const before = '{"custom":true}\n';
    await writeFile(file(), before, "utf8");
    const validated = await saveConfigFile({
      configPath: file(),
      document: { custom: true, limits: { count: 0 } },
      metaKey: "$schema",
      metaValue: "schema-v1",
      validate: (document) => {
        const issues = validateSchemaDocument(SCHEMA, document);
        return issues.map((issue) =>
          issue.path === "" ? issue.message : `${issue.path} ${issue.message}`,
        );
      },
    });
    expect(validated).toMatchObject({ ok: false, error: { kind: "validate" } });
    if (!validated.ok) expect(validated.error.message).toContain("limits.count must be >= 1");
    expect(await readFile(file(), "utf8")).toBe(before);

    const saved = await saveConfigFile({
      configPath: file(),
      document: { custom: true, limits: { count: 2 } },
      metaKey: "$schema",
      metaValue: "schema-v1",
    });
    expect(saved).toEqual({
      ok: true,
      value: { changed: true, backupPath: `${file()}.bak` },
    });
    expect(await readFile(`${file()}.bak`, "utf8")).toBe(before);

    const unchanged = await saveConfigFile({
      configPath: file(),
      document: { custom: true, limits: { count: 2 } },
      metaKey: "$schema",
      metaValue: "schema-v1",
    });
    expect(unchanged).toEqual({ ok: true, value: { changed: false } });
  });

  it("refuses saving over a corrupt existing file", async () => {
    await writeFile(file(), "[]", "utf8");
    const result = await saveConfigFile({ configPath: file(), document: {} });
    expect(result).toMatchObject({ ok: false, error: { kind: "shape" } });
    expect(await readFile(file(), "utf8")).toBe("[]");
  });

  it("reports write failures with the caller's refusal suffix", async () => {
    await writeFile(join(root, "blocker"), "file", "utf8");
    const result = await writeConfigDocument(
      join(root, "blocker", "cfg.json"),
      {},
      {
        refusalSuffix: "Business state unchanged.",
      },
    );
    expect(result).toMatchObject({ ok: false, error: { kind: "write" } });
    if (!result.ok) expect(result.error.message).toContain("Business state unchanged.");
  });
});

describe("config locks", () => {
  it("uses an absolute sibling lock path and releases it after the task", async () => {
    expect(configLockPath("relative.json")).toBe(`${join(process.cwd(), "relative.json")}.lock`);
    await expect(withConfigLock(file(), async () => "done")).resolves.toBe("done");
  });
});
