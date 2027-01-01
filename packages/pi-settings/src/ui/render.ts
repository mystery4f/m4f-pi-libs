/**
 * Renders the settings page body from the view model: tab bar with inline
 * search, group headings and rows, a fixed bottom detail block, every line
 * clipped to the inner width.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */

import type { ResolvedSettings } from "../layers.js";
import type { SettingLeaf, SettingsSchema } from "../schema.js";
import type { SettingsPageState } from "./page.js";
import { padEndToWidth, truncateToWidth, visibleWidth } from "./text.js";
import type { PageThemeToken, SettingsPageTheme } from "./theme.js";
import type { SettingsTabSpec, ValueFormatter } from "./view.js";
import {
  ALL_TAB_ID,
  defaultFormatValue,
  rowsForTab,
  settingsGroupsForPlatform,
  settingsTabsFor,
  visibleLeaves,
} from "./view.js";

/** Fixed bottom detail block content lines: summary, provenance, annotation. */
export const DETAIL_LINES = 3;

export interface SettingsPageAnnotation {
  readonly text: string;
  readonly token?: PageThemeToken;
}

export type SettingsPageAnnotations = (
  leaf: SettingLeaf,
  resolved: ResolvedSettings,
) => readonly SettingsPageAnnotation[];

export interface SettingsPageRenderOptions {
  readonly schema: SettingsSchema;
  readonly platform: string;
  readonly resolved: ResolvedSettings;
  readonly state: SettingsPageState;
  readonly theme: SettingsPageTheme;
  /** Inner width in terminal columns. */
  readonly width: number;
  readonly height: number;
  readonly extraTabs?: readonly SettingsTabSpec[];
  readonly formatValue?: ValueFormatter;
  /** Fixed label column width; computed from visible labels when omitted. */
  readonly labelWidth?: number;
  readonly annotations?: SettingsPageAnnotations;
}

export interface SettingsTabsRenderOptions {
  readonly schema: SettingsSchema;
  readonly platform: string;
  readonly state: SettingsPageState;
  readonly theme: SettingsPageTheme;
  readonly width: number;
  readonly extraTabs?: readonly SettingsTabSpec[];
}

function joinLeftRight(left: string, right: string, width: number): string {
  const rightWidth = visibleWidth(right);
  const room = width - rightWidth - 1;
  if (room <= 0) return truncateToWidth(right, width);
  const clippedLeft = visibleWidth(left) <= room ? left : truncateToWidth(left, room);
  const gap = Math.max(1, width - visibleWidth(clippedLeft) - rightWidth);
  return truncateToWidth(`${clippedLeft}${" ".repeat(gap)}${right}`, width);
}

/** The first page line: tab pills on the left, the search prompt on the right. */
export function renderSettingsTabs(options: SettingsTabsRenderOptions): string {
  const { schema, platform, state, theme, width } = options;
  if (width <= 0) return "";
  const tabs = settingsTabsFor(schema, platform, options.extraTabs ?? []);
  const search = `${theme.fg("muted", ` > ${state.query}`)}${theme.inverse(" ")}`;
  const pill = (tab: SettingsTabSpec, active: boolean): string =>
    active ? theme.inverse(` ${tab.label} `) : theme.fg("muted", ` ${tab.label} `);
  const full = tabs.map((tab) => pill(tab, tab.id === state.tab)).join(" ");
  if (visibleWidth(full) + 1 + visibleWidth(search) <= width) {
    return joinLeftRight(full, search, width);
  }
  const active = tabs.find((tab) => tab.id === state.tab) ?? tabs[0];
  const focused =
    active === undefined
      ? ""
      : `${theme.fg("muted", "‹ ")}${pill(active, true)}${theme.fg("muted", " ›")}`;
  const room = width - visibleWidth(search) - 1;
  const clipped =
    room > 0 && visibleWidth(focused) > room ? truncateToWidth(focused, room) : focused;
  return joinLeftRight(clipped, search, width);
}

function defaultLabelWidth(schema: SettingsSchema, platform: string): number {
  let widest = 0;
  for (const leaf of visibleLeaves(schema, platform)) {
    widest = Math.max(widest, visibleWidth(leaf.label));
  }
  return Math.max(16, widest + 2);
}

interface RowItem {
  readonly kind: "heading";
  readonly title: string;
}
interface LeafItem {
  readonly kind: "leaf";
  readonly leaf: SettingLeaf;
  readonly leafIndex: number;
}
type PageItem = RowItem | LeafItem;

function formatRawLayerValue(value: unknown): string {
  if (value === undefined) return "—";
  if (typeof value === "string") return JSON.stringify(value);
  return String(value);
}

function detailLinesFor(options: SettingsPageRenderOptions, leaf: SettingLeaf): readonly string[] {
  const { resolved, theme, width } = options;
  const source = resolved.sources[leaf.key];
  const sourceLabel = source === undefined ? "unset" : source;
  const env = leaf.env !== undefined ? ` (${leaf.env})` : "";
  const reload = leaf.reload ? "applies after /reload" : "applies immediately";
  const layerParts = Object.entries(resolved.layers).map(
    ([id, values]) => `${id}=${formatRawLayerValue(values[leaf.key])}`,
  );
  const summary = truncateToWidth(leaf.summary, Math.max(0, width - 4));
  const provenance = truncateToWidth(
    `from ${sourceLabel}${env} · ${reload} · ${layerParts.join(" · ")}`,
    Math.max(0, width - 4),
  );
  const lines: string[] = [
    ` ${theme.fg("muted", "─".repeat(Math.max(1, width - 1)))}`,
    `   ${theme.fg("muted", summary)}`,
    `   ${theme.fg("muted", provenance)}`,
  ];
  const notes = options.annotations?.(leaf, resolved) ?? [];
  if (notes.length === 0) {
    lines.push("");
  } else {
    const styled = notes.map((note) => theme.fg(note.token ?? "warning", note.text)).join("  ");
    lines.push(truncateToWidth(`   ${styled}`, width));
  }
  return lines;
}

/**
 * Body lines only (no tab bar). Useful when a host draws its own body for an
 * extra tab. Returns exactly `height` lines for a schema tab, and an empty
 * list for a host extra tab (`renderSettingsTabs` still shows its pill).
 */
export function renderSettingsBody(options: SettingsPageRenderOptions): readonly string[] {
  const { schema, platform, state, theme, width, height } = options;
  if (height <= 0) return [];
  if (width <= 0) return Array.from({ length: height }, () => "");
  const groups = settingsGroupsForPlatform(schema, platform);
  const isSchemaTab = state.tab === ALL_TAB_ID || groups.some((group) => group.id === state.tab);
  if (!isSchemaTab) return [];

  const formatValue = options.formatValue ?? defaultFormatValue;
  const rows = rowsForTab(schema, platform, state.tab, state.query, {
    effective: options.resolved.effective,
    formatValue,
  });
  if (rows.length === 0) {
    const message = ` ${theme.fg("muted", "No matching settings.")}`;
    const lines: string[] = [truncateToWidth(message, width)];
    while (lines.length < height) lines.push("");
    return lines;
  }

  const selected = Math.min(Math.max(state.index, 0), rows.length - 1);
  const items: PageItem[] = [];
  const rowKeys = new Set(rows.map((leaf) => leaf.key));
  let leafIndex = 0;
  for (const group of groups) {
    const groupLeaves = group.leaves.filter((leaf) => rowKeys.has(leaf.key));
    if (groupLeaves.length === 0) continue;
    if (state.tab === ALL_TAB_ID) items.push({ kind: "heading", title: group.title });
    for (const leaf of groupLeaves) {
      items.push({ kind: "leaf", leaf, leafIndex });
      leafIndex += 1;
    }
  }

  const detailBlock = DETAIL_LINES + 1;
  const listRoom = Math.max(1, height - detailBlock);
  const selectedItem = items.findIndex(
    (item) => item.kind === "leaf" && item.leafIndex === selected,
  );
  const start = Math.min(
    Math.max(0, selectedItem - Math.floor(listRoom / 2)),
    Math.max(0, items.length - listRoom),
  );
  const visibleItems = items.slice(start, start + listRoom);
  const labelWidth = options.labelWidth ?? defaultLabelWidth(schema, platform);

  const listLines: string[] = [];
  for (const item of visibleItems) {
    if (item.kind === "heading") {
      listLines.push(truncateToWidth(` ${theme.fg("accent", theme.bold(item.title))}`, width));
      continue;
    }
    const leaf = item.leaf;
    const isSelected = item.leafIndex === selected;
    const effective = options.resolved.effective[leaf.key];
    const source = options.resolved.sources[leaf.key];
    const valueText = effective === undefined ? "—" : formatValue(leaf, effective);
    const customized = effective !== undefined && source !== options.resolved.defaultLayerId;
    const bar = isSelected ? theme.fg("accent", "▎") : " ";
    const label = isSelected ? theme.bold(leaf.label) : leaf.label;
    const styledValue = isSelected
      ? theme.fg("text", valueText)
      : theme.fg(customized ? "success" : "muted", valueText);
    const line = `${bar} ${padEndToWidth(label, labelWidth)}${styledValue}`;
    listLines.push(truncateToWidth(line, width));
  }
  while (listLines.length < listRoom) listLines.push("");

  const detailLeaf = rows[selected];
  const detail = detailLeaf === undefined ? [] : detailLinesFor(options, detailLeaf);
  const lines = [...listLines, ...detail].map((line) => truncateToWidth(line, width));
  while (lines.length < height) lines.push("");
  return lines.slice(0, height);
}

/**
 * Full page block: the tab bar plus the body, exactly `height` lines.
 * For a host extra tab the body comes back blank; call `renderSettingsTabs`
 * and draw the host body yourself instead.
 */
export function renderSettingsPage(options: SettingsPageRenderOptions): readonly string[] {
  if (options.height <= 0) return [];
  if (options.width <= 0) return Array.from({ length: options.height }, () => "");
  const tabsLine = renderSettingsTabs(options);
  const body = renderSettingsBody({ ...options, height: options.height - 1 });
  const lines = [tabsLine, ...body];
  while (lines.length < options.height) lines.push("");
  return lines.slice(0, options.height);
}
