/**
 * Terminal renderer and thin panel wrapper for the schema-driven settings
 * editor. All editor state lives in `SettingsEditorModel`; this module only
 * turns a snapshot plus rows into lines and forwards keypresses.
 *
 * The page follows the reference panel (pi-pretty-task settings) visual
 * language: an unboxed accent-bar header, a muted subtitle line, inverse tab
 * pills, bar-marked rows with a fixed description block, and a fitted key
 * guide footer. No outer border or title band.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */
import { isSettingCollection, type SettingGroup } from "../schema.js";
import { isRecord } from "./editor-document.js";
import type {
  EditorEditView,
  EditorPage,
  EditorRow,
  EditorSnapshot,
  EditorStatus,
  SettingsEditorModel,
} from "./editor-model.js";
import { padEndToWidth, stripAnsi, truncateToWidth, visibleWidth } from "./text.js";
import type { SettingsPageTheme } from "./theme.js";
import { ALL_TAB_ID } from "./view.js";

export interface EditorRenderHooks {
  title?(snapshot: EditorSnapshot, defaultTitle: string, rows: readonly EditorRow[]): string;
  hint?(snapshot: EditorSnapshot, defaultHint: string, rows: readonly EditorRow[]): string;
  banner?(snapshot: EditorSnapshot, rows: readonly EditorRow[]): string | undefined;
  mapEntryText?(row: EditorRow, snapshot: EditorSnapshot): string | undefined;
  rootValue?(row: EditorRow, snapshot: EditorSnapshot): string | undefined;
  fieldLabel?(row: EditorRow, snapshot: EditorSnapshot): string | undefined;
  fieldValue?(row: EditorRow, snapshot: EditorSnapshot): string | undefined;
  fieldLabelWidth?(snapshot: EditorSnapshot): number | undefined;
  groupTitle?(group: string, snapshot: EditorSnapshot): string | undefined;
}

export interface SettingsEditorPanelOptions {
  readonly theme: SettingsPageTheme;
  readonly model: SettingsEditorModel;
  readonly configPath?: string;
  readonly visibleRows?: number;
  readonly hooks?: EditorRenderHooks;
}

interface LayoutLine {
  readonly text: string;
  readonly row?: number;
}

const ROOT_LABEL_WIDTH = 35;
const DETAIL_LINES = 3;
const DETAIL_BLOCK_LINES = DETAIL_LINES + 1;
const ANSI_AT_START = new RegExp(`^${String.fromCharCode(0x1b)}\\[[0-9;]*m`);

function tokenize(text: string): Array<{ value: string; width: number }> {
  const tokens: Array<{ value: string; width: number }> = [];
  let index = 0;
  while (index < text.length) {
    const rest = text.slice(index);
    const ansi = ANSI_AT_START.exec(rest);
    if (ansi !== null) {
      tokens.push({ value: ansi[0], width: 0 });
      index += ansi[0].length;
      continue;
    }
    const codePoint = text.codePointAt(index) ?? 0;
    const ch = String.fromCodePoint(codePoint);
    tokens.push({ value: ch, width: visibleWidth(ch) });
    index += ch.length;
  }
  return tokens;
}

function wrapLine(text: string, width: number): string[] {
  if (width <= 0) return [""];
  const tokens = tokenize(text);
  const lines: string[] = [];
  let line = "";
  let lineWidth = 0;
  for (const token of tokens) {
    if (token.width === 0) {
      line += token.value;
      continue;
    }
    if (lineWidth + token.width > width) {
      lines.push(line);
      line = "";
      lineWidth = 0;
    }
    line += token.value;
    lineWidth += token.width;
  }
  lines.push(line);
  return lines;
}

function wrapText(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) lines.push(...wrapLine(paragraph, width));
  return lines.length === 0 ? [""] : lines;
}

function tailToWidth(text: string, width: number): string {
  if (width <= 0) return "";
  if (visibleWidth(text) <= width) return text;
  let tail = "";
  for (const char of Array.from(text).reverse()) {
    const next = char + tail;
    if (visibleWidth(next) + 1 > width) break;
    tail = next;
  }
  return `…${tail}`;
}

function padToHeight(lines: readonly string[], height: number): string[] {
  const padded = lines.slice(0, height);
  while (padded.length < Math.max(1, height)) padded.push("");
  return padded;
}

function buildHeader(
  theme: SettingsPageTheme,
  titleText: string,
  subtitleText: string,
  width: number,
): string[] {
  const title = truncateToWidth(titleText, Math.max(1, width - 2));
  const subtitle = truncateToWidth(subtitleText, Math.max(1, width - 2));
  return [
    `${theme.fg("accent", "▍")} ${theme.bold(theme.fg("text", title))}`,
    `  ${theme.fg("muted", subtitle)}`,
    "",
  ];
}

function tabPill(theme: SettingsPageTheme, label: string, active: boolean): string {
  return active
    ? theme.fg("accent", theme.inverse(theme.bold(` ${label} `)))
    : theme.fg("muted", ` ${label} `);
}

/** Draw the tab bar, expanding around the active tab so narrow terminals keep it visible. */
function buildTabs(
  theme: SettingsPageTheme,
  tabs: readonly { id: string; label: string }[],
  activeIndex: number,
  width: number,
): string[] {
  if (tabs.length === 0) return [];
  const labels = tabs.map((tab) => ` ${tab.label} `);
  const widths = labels.map((label) => visibleWidth(label));
  const active = Math.max(0, Math.min(tabs.length - 1, activeIndex));
  const total = (start: number, end: number): number => {
    let sum = 0;
    for (let i = start; i < end; i += 1) sum += widths[i] ?? 0;
    sum += Math.max(0, end - start - 1);
    sum += start > 0 ? 2 : 0;
    sum += end < tabs.length ? 2 : 0;
    return sum;
  };
  let start = active;
  let end = active + 1;
  let preferRight = true;
  while (start > 0 || end < tabs.length) {
    let progressed = false;
    const tryRight = (): boolean => {
      if (end < tabs.length && total(start, end + 1) <= width) {
        end += 1;
        return true;
      }
      return false;
    };
    const tryLeft = (): boolean => {
      if (start > 0 && total(start - 1, end) <= width) {
        start -= 1;
        return true;
      }
      return false;
    };
    if (preferRight) {
      if (tryRight()) progressed = true;
      if (tryLeft()) progressed = true;
    } else {
      if (tryLeft()) progressed = true;
      if (tryRight()) progressed = true;
    }
    if (!progressed) break;
    preferRight = !preferRight;
  }
  const cells = tabs
    .slice(start, end)
    .map((tab, index) => tabPill(theme, tab.label, start + index === active));
  if (start > 0) cells.unshift(theme.fg("muted", "‹"));
  if (end < tabs.length) cells.push(theme.fg("muted", "›"));
  return [truncateToWidth(cells.join(" "), width)];
}

function displayScalar(value: unknown): string {
  if (value === undefined) return "(unset)";
  if (value === null) return "null";
  if (typeof value === "string") return value === "" ? '""' : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function isUnsetText(text: string): boolean {
  return (
    text === "(unset)" ||
    text === "(not set)" ||
    text === "disabled" ||
    text === "none" ||
    text === "(missing description)"
  );
}

export class SettingsEditorPanel {
  readonly capturesViewportInput = true;
  private readonly options: SettingsEditorPanelOptions;
  private readonly theme: SettingsPageTheme;
  private readonly model: SettingsEditorModel;
  private readonly visibleRows: number;
  private readonly hooks: EditorRenderHooks;

  constructor(options: SettingsEditorPanelOptions) {
    this.options = options;
    this.theme = options.theme;
    this.model = options.model;
    this.visibleRows = Math.max(1, Math.floor(options.visibleRows ?? 12));
    this.hooks = options.hooks ?? {};
  }

  get isFinished(): boolean {
    return this.model.isFinished;
  }

  get dirty(): boolean {
    return this.model.isDirty;
  }

  get modelRef(): SettingsEditorModel {
    return this.model;
  }

  invalidate(): void {}

  handleInput(data: string): void {
    this.model.handleInput(data);
  }

  render(width: number): readonly string[] {
    const safeWidth = Math.max(24, Math.floor(width));
    const snapshot = this.model.snapshot();
    const page = snapshot.page;
    const rows = this.model.rows();
    const layout = this.buildLayout(snapshot, rows, safeWidth);
    const contentHeight = this.contentHeight(snapshot, rows, safeWidth);
    const listHeight =
      page.kind === "root" ? Math.max(1, contentHeight - DETAIL_BLOCK_LINES) : contentHeight;
    const scroll = this.model.ensureVisible(
      layout.map((entry) => entry.row),
      listHeight,
    );
    const defaultTitle = this.defaultTitle(snapshot, rows);
    const title = this.hooks.title?.(snapshot, defaultTitle, rows) ?? defaultTitle;
    const header = buildHeader(this.theme, title, this.options.configPath ?? "", safeWidth);
    const tabs =
      page.kind === "root" ? buildTabs(this.theme, this.model.tabsRef, page.tab, safeWidth) : [];
    const body = this.buildBody(snapshot, rows, layout, scroll, contentHeight, safeWidth);
    const status = this.buildStatus(snapshot.status, safeWidth);
    const defaultHint = this.defaultHint(page, rows);
    const hint = this.hooks.hint?.(snapshot, defaultHint, rows) ?? defaultHint;
    const footer = this.buildFooter(snapshot.edit, safeWidth, hint);
    return [...header, ...tabs, ...body, ...status, ...footer].map((line) =>
      truncateToWidth(line, safeWidth),
    );
  }

  private toneFor(row: EditorRow, focused: boolean, text: string): "text" | "success" | "muted" {
    if (focused) return "text";
    if (isUnsetText(text)) return "muted";
    const node = row.node;
    if (node !== undefined && "default" in node && node.default !== undefined) {
      try {
        if (JSON.stringify(row.value) !== JSON.stringify(node.default)) return "success";
      } catch {
        return "muted";
      }
    }
    return "muted";
  }

  private buildRootLayout(
    snapshot: EditorSnapshot,
    rows: readonly EditorRow[],
    cursor: number,
    width: number,
    tabIndex: number,
  ): LayoutLine[] {
    const lines: LayoutLine[] = [];
    const theme = this.theme;
    const activeTab = this.model.tabsRef[tabIndex];
    const showHeadings = activeTab === undefined || activeTab.id === ALL_TAB_ID;
    const groups = new Map<string, SettingGroup>(
      this.model.schemaRef.groups.map((group): [string, SettingGroup] => [group.id, group]),
    );
    const labelWidth = Math.min(ROOT_LABEL_WIDTH, Math.max(16, width - 12));
    let lastGroup = "";
    let firstGroup = true;
    rows.forEach((row, index) => {
      const groupId = row.node?.group ?? "";
      if (showHeadings && groupId !== lastGroup) {
        if (groupId !== "") {
          if (!firstGroup) lines.push({ text: "" });
          firstGroup = false;
          const group = groups.get(groupId);
          const title = this.hooks.groupTitle?.(groupId, snapshot) ?? group?.title ?? groupId;
          lines.push({ text: ` ${theme.fg("accent", theme.bold(title))}` });
        }
        lastGroup = groupId;
      }
      const focused = index === cursor;
      const marker = focused ? theme.fg("accent", "▎") : " ";
      const label = focused ? theme.bold(row.label) : row.label;
      const value =
        this.hooks.rootValue?.(row, snapshot) ?? row.summary ?? row.display ?? "(unset)";
      const tone = this.toneFor(row, focused, value);
      lines.push({
        text: `${marker}${padEndToWidth(label, labelWidth)}${theme.fg(tone, value)}`,
        row: index,
      });
    });
    return lines;
  }

  private buildLayout(
    snapshot: EditorSnapshot,
    rows: readonly EditorRow[],
    width: number,
  ): LayoutLine[] {
    const page = snapshot.page;
    const theme = this.theme;
    switch (page.kind) {
      case "root":
        return this.buildRootLayout(snapshot, rows, page.cursor, width, page.tab);
      case "list": {
        if (rows.length === 0)
          return [{ text: ` ${theme.fg("muted", "(empty — press a to add)")}` }];
        return rows.map((row, index) => {
          const focused = index === page.cursor;
          const marker = focused ? theme.fg("accent", "▎") : " ";
          const label = focused ? theme.bold(row.label) : row.label;
          return { text: `${marker}${label}`, row: index };
        });
      }
      case "map": {
        if (rows.length === 0)
          return [{ text: ` ${theme.fg("muted", "(none defined — press a to add)")}` }];
        return rows.map((row, index) => {
          const focused = index === page.cursor;
          const marker = focused ? theme.fg("accent", "▎") : " ";
          const custom = this.hooks.mapEntryText?.(row, snapshot);
          const raw =
            custom ??
            (isRecord(row.value) && row.summary !== undefined
              ? `${row.key} — ${row.summary}`
              : `${row.key} → ${displayScalar(row.value)}`);
          return {
            text: `${marker}${focused ? theme.bold(raw) : raw}`,
            row: index,
          };
        });
      }
      case "fields": {
        const lines: LayoutLine[] = [];
        const banner = this.hooks.banner?.(snapshot, rows);
        if (banner !== undefined) lines.push({ text: ` ${theme.fg("muted", banner)}` });
        const labels = rows.map((row) => this.hooks.fieldLabel?.(row, snapshot) ?? row.label);
        const widest = labels.reduce((max, label) => Math.max(max, visibleWidth(label)), 0);
        const labelWidth = this.hooks.fieldLabelWidth?.(snapshot) ?? Math.max(14, widest + 2);
        rows.forEach((row, index) => {
          const focused = index === page.cursor;
          const marker = focused ? theme.fg("accent", "▎") : " ";
          const label = labels[index] ?? row.label;
          const rawValue =
            this.hooks.fieldValue?.(row, snapshot) ?? row.display ?? row.summary ?? "(unset)";
          const styledLabel = focused ? theme.bold(label) : label;
          const tone = this.toneFor(row, focused, rawValue);
          lines.push({
            text: `${marker}${padEndToWidth(styledLabel, labelWidth)}${theme.fg(tone, rawValue)}`,
            row: index,
          });
        });
        return lines;
      }
      case "checklist": {
        return rows.map((row, index) => {
          const focused = index === page.cursor;
          const marker = focused ? theme.fg("accent", "▎") : " ";
          const checkbox = theme.fg(
            row.checked === true ? "success" : "muted",
            row.checked === true ? "[x]" : "[ ]",
          );
          const label = focused ? theme.bold(row.label) : row.label;
          return { text: `${marker}${checkbox} ${label}`, row: index };
        });
      }
    }
  }

  private buildBody(
    snapshot: EditorSnapshot,
    rows: readonly EditorRow[],
    layout: readonly LayoutLine[],
    scroll: number,
    contentHeight: number,
    width: number,
  ): string[] {
    const page = snapshot.page;
    const listHeight =
      page.kind === "root" ? Math.max(1, contentHeight - DETAIL_BLOCK_LINES) : contentHeight;
    const visible = layout
      .slice(scroll, scroll + listHeight)
      .map((entry) => truncateToWidth(entry.text, width));
    const body = padToHeight(visible, listHeight);
    if (page.kind === "root") body.push(...this.buildDetail(snapshot, rows, width));
    return body.slice(0, contentHeight);
  }

  private buildDetail(
    snapshot: EditorSnapshot,
    rows: readonly EditorRow[],
    width: number,
  ): string[] {
    const page = snapshot.page;
    const row = page.kind === "root" ? rows[page.cursor] : undefined;
    const summary = row?.node?.summary ?? "";
    const defaultText =
      row?.node !== undefined && "default" in row.node && row.node.default !== undefined
        ? ` · default: ${displayScalar(row.node.default)}`
        : "";
    const provenance = row === undefined ? "" : `key: ${row.path}${defaultText}`;
    return [
      ` ${this.theme.fg("muted", "─".repeat(Math.max(1, width - 1)))}`,
      `    ${this.theme.fg("muted", truncateToWidth(summary, Math.max(1, width - 4)))}`,
      `    ${this.theme.fg("muted", truncateToWidth(provenance, Math.max(1, width - 4)))}`,
      "",
    ];
  }

  private buildStatus(status: EditorStatus | undefined, width: number): string[] {
    if (status === undefined) return [];
    const token =
      status.tone === "error" ? "error" : status.tone === "success" ? "success" : "muted";
    return wrapText(status.text, Math.max(1, width - 1))
      .slice(0, 4)
      .map((line) => ` ${this.theme.fg(token, line)}`);
  }

  private buildFooter(edit: EditorEditView | undefined, width: number, hintText: string): string[] {
    if (edit !== undefined) {
      const prefix = `Edit ${edit.title}: `;
      const available = Math.max(1, width - 1 - visibleWidth(prefix) - 1);
      return [
        "",
        ` ${this.theme.fg("accent", prefix)}${tailToWidth(edit.buffer, available)}▏`,
        ` ${this.theme.fg("muted", truncateToWidth("Enter confirm · Esc cancel · Ctrl+U clear", Math.max(1, width - 1)))}`,
      ];
    }
    return ["", ` ${this.theme.fg("muted", truncateToWidth(hintText, Math.max(1, width - 1)))}`];
  }

  private contentHeight(
    snapshot: EditorSnapshot,
    currentRows: readonly EditorRow[],
    width: number,
  ): number {
    const page = snapshot.page;
    if (page.kind !== "root") return this.visibleRows;
    void currentRows;
    const layouts = this.model.tabsRef.map((_, tabIndex) =>
      this.buildRootLayout(snapshot, this.model.rootRowsForTab(tabIndex), -1, width, tabIndex),
    );
    const tallest = layouts.reduce((max, layout) => Math.max(max, layout.length), 0);
    const listHeight = Math.max(
      1,
      Math.min(Math.max(1, this.visibleRows - DETAIL_BLOCK_LINES), tallest),
    );
    return listHeight + DETAIL_BLOCK_LINES;
  }

  private defaultTitle(snapshot: EditorSnapshot, rows: readonly EditorRow[]): string {
    const page = snapshot.page;
    const dirty = snapshot.dirty ? " (unsaved)" : "";
    switch (page.kind) {
      case "root":
        return `Config${dirty}`;
      case "list":
      case "map":
        return `Config${dirty} · ${page.title} (${rows.length})`;
      case "fields":
      case "checklist":
        return `Config${dirty} · ${page.title}`;
    }
  }

  private defaultHint(page: EditorPage, rows: readonly EditorRow[]): string {
    void rows;
    switch (page.kind) {
      case "root":
        return "↑↓ move · Tab group · Enter edit/open · Space toggle · s save · Esc close";
      case "list":
        return "↑↓ move · Enter edit · a add · d delete · s save · Esc back";
      case "map": {
        const node = this.model.schemaRef.nodeOrUndefined(page.key);
        const hasFields =
          node !== undefined && isSettingCollection(node) && node.fields !== undefined;
        return hasFields
          ? "↑↓ move · Enter open · a add · d delete · s save · Esc back"
          : "↑↓ move · Enter edit · k rename · a add · d delete · s save · Esc back";
      }
      case "fields":
        return "↑↓ move · Enter edit/open · d delete · s save · Esc back";
      case "checklist":
        return "↑↓ move · Space/Enter toggle · s save · Esc back";
    }
  }
}

/** Plain text rendering helper for tests and non-interactive previews. */
export function stripEditorAnsi(lines: readonly string[]): string[] {
  return lines.map((line) => stripAnsi(line));
}
