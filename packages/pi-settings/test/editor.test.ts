import { describe, expect, it } from "vitest";
import { type JsonSchemaNode, readSettingsSchema } from "../src/index.js";
import {
  appendListValue,
  appendMapEntry,
  deleteListValue,
  deleteMapEntry,
  listDisplayItems,
  mapEntries,
  PLAIN_SETTINGS_THEME,
  renameMapEntry,
  SettingsEditorModel,
  SettingsEditorPanel,
  setListValue,
  setMapEntryValue,
  stripEditorAnsi,
  toggleChecklistValue,
  visibleWidth,
} from "../src/ui/index.js";

const SCHEMA_JSON: JsonSchemaNode = {
  type: "object",
  "x-groups": [{ id: "domains", title: "DOMAINS", tab: "Domains" }],
  properties: {
    active: {
      type: "array",
      items: { type: "string" },
      uniqueItems: true,
      "x-group": "domains",
      "x-label": "Active domains",
      "x-summary": "Domains active for this user.",
      "x-control": "list",
      "x-order": 0,
      "x-item-validator": "domainName",
    },
    definitions: {
      type: "object",
      additionalProperties: { type: "string", minLength: 1 },
      "x-group": "domains",
      "x-label": "Domain definitions",
      "x-summary": "Shared domains with one-sentence descriptions.",
      "x-control": "map",
      "x-order": 1,
      "x-item-noun": "domain",
      "x-key-validator": "domainName",
      "x-value-validator": "nonEmpty",
    },
    detectors: {
      type: "object",
      additionalProperties: {
        type: "object",
        additionalProperties: false,
        required: ["description"],
        properties: {
          description: {
            type: "string",
            minLength: 1,
            "x-label": "Description",
            "x-control": "text",
            "x-order": 0,
            "x-validate": "nonEmpty",
          },
          os: {
            type: "array",
            items: { enum: ["linux", "macos"] },
            "x-label": "OS",
            "x-control": "checklist",
            "x-order": 1,
          },
          hostname: {
            type: "array",
            items: { type: "string", minLength: 1 },
            "x-label": "Hostnames",
            "x-control": "list",
            "x-order": 2,
            "x-item-validator": "hostname",
            "x-remove-when-empty": true,
          },
        },
      },
      "x-group": "domains",
      "x-label": "Domain detectors",
      "x-summary": "Zero-code auto-detection rules.",
      "x-control": "map",
      "x-order": 2,
      "x-item-noun": "detector",
      "x-key-validator": "domainName",
      "x-add-template": {},
    },
  },
};

const KEY_BINDINGS: Record<string, readonly string[]> = {
  "tui.select.up": ["up"],
  "tui.select.down": ["down"],
  "tui.select.confirm": ["enter"],
  "tui.select.cancel": ["escape"],
  "tui.select.back": ["escape"],
};

const keybindings = {
  matches: (data: string, binding: string) => (KEY_BINDINGS[binding] ?? []).includes(data),
};

function domainName(value: string): string | undefined {
  return /^[a-z][a-z0-9-]*$/.test(value) ? undefined : "Use a lowercase domain name.";
}

function nonEmpty(value: string): string | undefined {
  return value.trim().length > 0 ? undefined : "Value must not be empty.";
}

function hostname(value: string): string | undefined {
  return /^[a-z0-9.-]+$/.test(value) ? undefined : "Invalid hostname.";
}

function makeSchema() {
  return readSettingsSchema(SCHEMA_JSON, {
    validators: { domainName, nonEmpty, hostname },
  });
}

describe("editor document helpers", () => {
  it("edits lists, maps and checklists in place", () => {
    const document: Record<string, unknown> = {
      active: ["alpha"],
      definitions: { alpha: "Alpha" },
      detectors: { rust: { description: "Rust", os: ["linux"], hostname: [] } },
    };
    appendListValue(document, "active", "beta", false);
    setListValue(document, "active", 0, "gamma", false);
    deleteListValue(document, "active", 1, false);
    expect(document.active).toEqual(["gamma"]);
    expect(listDisplayItems(document, "active")).toEqual(["gamma"]);

    appendMapEntry(document, "definitions", "beta", "Beta");
    setMapEntryValue(document, "definitions", 1, "Beta domain");
    renameMapEntry(document, "definitions", 1, "delta");
    expect(mapEntries(document, "definitions")).toEqual([
      ["alpha", "Alpha"],
      ["delta", "Beta domain"],
    ]);
    deleteMapEntry(document, "definitions", 0);
    expect(document.definitions).toEqual({ delta: "Beta domain" });

    toggleChecklistValue(document, "detectors.rust.os", ["linux", "macos"], "macos", false);
    expect(document.detectors).toEqual({
      rust: { description: "Rust", os: ["linux", "macos"], hostname: [] },
    });
    toggleChecklistValue(document, "detectors.rust.os", ["linux", "macos"], "linux", false);
    expect((document.detectors as { rust: { os: string[] } }).rust.os).toEqual(["macos"]);
  });
});

describe("schema-driven editor model", () => {
  it("navigates collections, validates edits, saves and discards dirty drafts", async () => {
    const saved: Record<string, unknown>[] = [];
    const document: Record<string, unknown> = {};
    const model = new SettingsEditorModel({
      document,
      schema: makeSchema(),
      platform: "linux",
      keybindings,
      save: async (next) => {
        saved.push(next);
        return { ok: true, value: { changed: true } };
      },
    });

    // Root entries: active, definitions, detectors.
    model.move(1);
    model.handleInput("enter");
    expect(model.snapshot().page).toMatchObject({ kind: "map", key: "definitions" });
    model.handleInput("a");
    model.handleInput("Bad Name");
    model.handleInput("enter");
    expect(model.snapshot().status?.text).toContain("lowercase domain name");
    model.handleInput("\x15");
    model.handleInput("alpha");
    model.handleInput("enter");
    model.handleInput("Alpha domain");
    model.handleInput("enter");
    expect(document.definitions).toEqual({ alpha: "Alpha domain" });

    model.handleInput("a");
    model.handleInput("alpha");
    model.handleInput("enter");
    expect(model.snapshot().status?.text).toContain("already exists");
    model.handleInput("escape");
    model.handleInput("enter");
    model.handleInput("\x15");
    model.handleInput("Alpha domain!");
    model.handleInput("enter");
    expect(document.definitions).toEqual({ alpha: "Alpha domain!" });

    model.handleInput("s");
    await Promise.resolve();
    expect(saved).toHaveLength(1);
    expect(model.isDirty).toBe(false);

    model.handleInput("escape");
    model.handleInput("escape");
    expect(model.isFinished).toBe(true);
  });

  it("edits detector fields, toggles checklists and prunes empty hostnames", () => {
    const document: Record<string, unknown> = {};
    const model = new SettingsEditorModel({
      document,
      schema: makeSchema(),
      platform: "linux",
      keybindings,
      save: async () => ({ ok: true, value: { changed: false } }),
    });

    // Root entry 2 = detectors.
    model.move(2);
    model.handleInput("enter");
    model.handleInput("a");
    model.handleInput("rust");
    model.handleInput("enter");
    expect(model.snapshot().page).toMatchObject({
      kind: "fields",
      key: "detectors",
      title: "Domain detectors / rust",
    });
    model.handleInput("enter");
    model.handleInput("Rust projects");
    model.handleInput("enter");
    model.move(1);
    model.handleInput("enter");
    expect(model.snapshot().page).toMatchObject({ kind: "checklist", title: "OS" });
    model.handleInput(" ");
    model.move(1);
    model.handleInput(" ");
    model.handleInput("escape");
    model.move(1);
    model.handleInput("enter");
    model.handleInput("a");
    model.handleInput("devbox");
    model.handleInput("enter");
    expect(document.detectors).toEqual({
      rust: { description: "Rust projects", os: ["linux", "macos"], hostname: ["devbox"] },
    });
    model.handleInput("d");
    expect((document.detectors as { rust: { hostname?: string[] } }).rust.hostname).toBeUndefined();
    model.handleInput("escape");
    model.handleInput("escape");
    expect(document.detectors).toEqual({
      rust: { description: "Rust projects", os: ["linux", "macos"] },
    });
  });

  it("renders non-root body rows, banners and hooks", () => {
    const document: Record<string, unknown> = {};
    const model = new SettingsEditorModel({
      document,
      schema: makeSchema(),
      platform: "linux",
      keybindings,
      save: async () => ({ ok: true, value: { changed: false } }),
    });
    model.move(2);
    model.handleInput("enter");
    model.handleInput("a");
    model.handleInput("rust");
    model.handleInput("enter");
    const panel = new SettingsEditorPanel({
      theme: PLAIN_SETTINGS_THEME,
      model,
      configPath: "/tmp/settings.json",
      visibleRows: 12,
      hooks: {
        banner: () => "Set a description and at least one OS or hostname.",
        fieldValue: (row) => (row.display === undefined ? "(unset)" : row.display),
      },
    });
    const text = stripEditorAnsi(panel.render(120)).join("\n");
    expect(text).toContain("Config (unsaved) · Domain detectors / rust");
    expect(text).toContain("Set a description and at least one OS or hostname.");
    expect(text).toContain("▎Description");
    expect(text).toContain("OS");
    expect(text).toContain("Hostnames");
    expect(text).toContain("Enter edit/open");
  });

  it("matches the pretty-task settings visual shell", () => {
    const document: Record<string, unknown> = { active: ["alpha"] };
    const model = new SettingsEditorModel({
      document,
      schema: makeSchema(),
      platform: "linux",
      keybindings,
      save: async () => ({ ok: true, value: { changed: false } }),
    });
    const panel = new SettingsEditorPanel({
      theme: PLAIN_SETTINGS_THEME,
      model,
      configPath: "/tmp/settings.json",
      visibleRows: 12,
    });
    const lines = stripEditorAnsi(panel.render(120));
    expect(lines[0]).toBe("▍ Config");
    expect(lines[1]).toBe("  /tmp/settings.json");
    expect(lines[2]).toBe("");
    const tabs = lines[3] ?? "";
    expect(tabs).toContain(" All ");
    expect(tabs).toContain(" Domains ");
    expect(lines).toContain(" DOMAINS");
    expect(lines.some((line) => line.startsWith("▎Active domains"))).toBe(true);
    expect(lines.some((line) => line.includes("Domains active for this user."))).toBe(true);
    expect(lines.some((line) => line.includes("key: active"))).toBe(true);
    expect(lines.some((line) => line.trimStart().startsWith("─"))).toBe(true);
    expect(lines.join("\n")).not.toMatch(/[╭╰│]/u);
    for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(120);
    expect(lines.length).toBe(14);

    panel.handleInput("\t");
    const domains = stripEditorAnsi(panel.render(120));
    expect(domains.length).toBe(lines.length);
    expect(domains.join("\n")).not.toContain(" DOMAINS");
    expect(domains[0]).toBe("▍ Config");
  });
});
