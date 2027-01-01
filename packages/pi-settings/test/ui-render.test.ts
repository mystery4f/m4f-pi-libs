import { describe, expect, it } from "vitest";
import { type ResolvedSettings, resolveSettings } from "../src/index.js";
import {
  DETAIL_LINES,
  PLAIN_SETTINGS_THEME,
  renderSettingsBody,
  renderSettingsPage,
  renderSettingsTabs,
  type SettingsPageRenderOptions,
  type SettingsPageTheme,
  visibleWidth,
} from "../src/ui/index.js";
import { fixtureSchema } from "./fixture.js";

const schema = fixtureSchema();

function formatValue(_leaf: unknown, value: unknown): string {
  if (value === 20971520) return "20.0 MiB";
  return String(value);
}

function resolvedWith(layers: Parameters<typeof resolveSettings>[1] = []): ResolvedSettings {
  return resolveSettings(schema, layers);
}

function renderOptions(
  overrides: Partial<SettingsPageRenderOptions> = {},
): SettingsPageRenderOptions {
  return {
    schema,
    platform: "linux",
    resolved: resolvedWith(),
    state: { tab: "all", query: "", index: 0, capturing: undefined },
    theme: PLAIN_SETTINGS_THEME,
    width: 120,
    height: 12,
    formatValue,
    ...overrides,
  };
}

function markerTheme(): SettingsPageTheme {
  return {
    fg: (token, text) => `<${token}>${text}</${token}>`,
    bold: (text) => `*${text}*`,
    inverse: (text) => `[${text}]`,
  };
}

describe("renderSettingsPage", () => {
  it("renders the tab line, group headings, rows and the fixed detail block", () => {
    const lines = renderSettingsPage(renderOptions());
    expect(lines).toHaveLength(12);
    for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(120);
    const tabs = lines[0] ?? "";
    expect(tabs).toContain("All");
    expect(tabs).toContain("Process");
    expect(tabs).toContain("Panel");
    expect(tabs).toContain(" > ");
    expect(visibleWidth(tabs)).toBe(120);
    expect(lines).toContain(" PROCESS");
    expect(lines).toContain(" SHELL");
    const selected = lines.find((line) => line.includes("Output cap")) ?? "";
    expect(selected.startsWith("▎ ")).toBe(true);
    expect(selected).toContain("20.0 MiB");
    const divider = lines[12 - DETAIL_LINES - 1] ?? "";
    expect(divider.trimStart().startsWith("─")).toBe(true);
    const summary = lines[12 - DETAIL_LINES] ?? "";
    expect(summary).toContain("Largest output file kept per task.");
    const provenance = lines[12 - DETAIL_LINES + 1] ?? "";
    expect(provenance).toContain("from default");
    expect(provenance).toContain("PI_PRETTY_TASK_OUTPUT_CAP_BYTES");
    expect(provenance).toContain("applies immediately");
    expect(provenance).toContain("default=20971520");
    expect(lines[12 - 1]).toBe("");
  });

  it("keeps the detail block at the same line indexes regardless of the cursor", () => {
    const options = renderOptions();
    const first = renderSettingsPage({ ...options, state: { ...options.state, index: 0 } });
    const last = renderSettingsPage({ ...options, state: { ...options.state, index: 7 } });
    expect(first).toHaveLength(last.length);
    const dividerIndex = 12 - DETAIL_LINES - 1;
    const summaryIndex = 12 - DETAIL_LINES;
    for (const lines of [first, last]) {
      expect((lines[dividerIndex] ?? "").trimStart().startsWith("─")).toBe(true);
    }
    expect(first[summaryIndex]).toContain("Largest output file kept per task.");
    expect(last[summaryIndex]).toContain("Rows the task panel overlay occupies.");
    expect(last.some((line) => line.startsWith("▎ Panel height"))).toBe(true);
  });

  it("shows the winning layer in the detail block and marks active tabs and rows", () => {
    const options = renderOptions({
      resolved: resolvedWith([{ id: "project", values: { maxRunningTasks: 50 } }]),
      state: { tab: "all", query: "", index: 1, capturing: undefined },
    });
    const lines = renderSettingsPage({ ...options, theme: markerTheme() });
    expect(lines[0]).toContain("[ All ]");
    const selected = lines.find((line) => line.includes("<text>50"));
    expect(selected).toBeDefined();
    expect(selected).toContain("▎");
    expect(selected).toContain("Max running tasks");
    const provenance = lines[12 - DETAIL_LINES + 1] ?? "";
    expect(provenance).toContain("from project");
    expect(provenance).toContain("project=50");
    expect(provenance).toContain("applies immediately");
  });

  it("renders a group tab without headings and applies the search filter", () => {
    const options = renderOptions({
      state: { tab: "shortcuts", query: "", index: 0, capturing: undefined },
    });
    const lines = renderSettingsPage(options);
    expect(lines.some((line) => line.includes("SHORTCUTS"))).toBe(false);
    expect(lines[1]).toContain("Tasks shortcut");
    expect(lines[2]).toContain("Release shortcut");
    const search = renderSettingsPage(
      renderOptions({
        state: { tab: "shortcuts", query: "release", index: 0, capturing: undefined },
      }),
    );
    expect(search.some((line) => line.includes("Release shortcut"))).toBe(true);
    expect(search.some((line) => line.includes("Tasks shortcut"))).toBe(false);
    const none = renderSettingsPage(
      renderOptions({ state: { tab: "all", query: "zzz", index: 0, capturing: undefined } }),
    );
    expect(none[1]).toContain("No matching settings.");
  });

  it("renders annotations as the third detail line and leaves it blank otherwise", () => {
    const options = renderOptions({
      annotations: () => [{ text: "set by env", token: "warning" }],
    });
    const lines = renderSettingsPage({ ...options, theme: markerTheme() });
    expect(lines[11]).toContain("<warning>set by env</warning>");
    const plain = renderSettingsPage(renderOptions());
    expect(plain[11]).toBe("");
  });

  it("draws host extra tabs as pills while the body stays empty for the host", () => {
    const options = renderOptions({
      extraTabs: [{ id: "templates", label: "Templates" }],
      state: { tab: "templates", query: "", index: 0, capturing: undefined },
      width: 120,
    });
    expect(renderSettingsTabs(options)).toContain("Templates");
    expect(renderSettingsBody(options)).toEqual([]);
    const page = renderSettingsPage(options);
    expect(page).toHaveLength(12);
    expect(page[0]).toContain("Templates");
    expect(page.slice(1).every((line) => line === "")).toBe(true);
  });

  it("clips a crowded tab bar to the active pill without overflowing", () => {
    const options = renderOptions({
      extraTabs: [
        { id: "g", label: "Group" },
        { id: "templates", label: "Templates" },
      ],
      state: { tab: "templates", query: "x", index: 0, capturing: undefined },
      width: 36,
      height: 6,
    });
    const line = renderSettingsTabs(options);
    expect(visibleWidth(line)).toBeLessThanOrEqual(36);
    expect(line).toContain("Templates");
    expect(line).toContain(" > x");
    expect(line).not.toContain("Panel");
  });

  it("clips every line in narrow widths and tiny heights", () => {
    const narrow = renderSettingsPage(renderOptions({ width: 20, height: 8 }));
    expect(narrow).toHaveLength(8);
    for (const line of narrow) expect(visibleWidth(line)).toBeLessThanOrEqual(20);
    const tiny = renderSettingsPage(renderOptions({ height: 3 }));
    expect(tiny).toHaveLength(3);
    const zero = renderSettingsPage(renderOptions({ height: 0 }));
    expect(zero).toEqual([]);
    const zeroWidth = renderSettingsPage(renderOptions({ width: 0, height: 4 }));
    expect(zeroWidth).toEqual(["", "", "", ""]);
  });

  it("honours an explicit label column width", () => {
    const options = renderOptions({ labelWidth: 30 });
    const lines = renderSettingsPage(options);
    const row = lines.find((line) => line.includes("Output cap")) ?? "";
    expect(row.indexOf("20.0 MiB")).toBe(2 + 30);
  });
});
