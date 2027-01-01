/**
 * Terminal renderer and thin panel wrapper for the schema-driven settings
 * editor. All editor state lives in `SettingsEditorModel`; this module only
 * turns a snapshot plus rows into framed lines and forwards keypresses.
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

function fixedContentHeight(tabLayouts: readonly LayoutLine[][], maxRows: number): number {
  const tallest = tabLayouts.reduce((max, layout) => Math.max(max, layout.length), 0);
  return Math.max(1, Math.min(maxRows, tallest));
}

function rowLines(theme: SettingsPageTheme, text: string, contentWidth: number): string[] {
  return wrapText(text, contentWidth).map(
    (wrapped) =>
      `${theme.fg("border", "│")} ${padEndToWidth(wrapped, contentWidth)} ${theme.fg("border", "│")}`,
  );
}

function buildHeader(theme: SettingsPageTheme, titleText: string, safeWidth: number): string[] {
  const title = theme.fg("title", titleText);
  const titleWidth = Math.max(1, safeWidth - 6);
  const fitted = truncateToWidth(title, titleWidth);
  const filler = "─".repeat(Math.max(1, safeWidth - 5 - visibleWidth(fitted)));
  return [`${theme.fg("border", "╭─ ")}${fitted}${theme.fg("border", ` ${filler}╮`)}`];
}

function buildTabs(
  theme: SettingsPageTheme,
  tabs: readonly { id: string; label: string }[],
  activeIndex: number,
  contentWidth: number,
): string[] {
  const text = tabs
    .map((tab, index) =>
      index === activeIndex ? theme.fg("accent", `[${tab.label}]`) : theme.fg("muted", tab.label),
    )
    .join("  ");
  return rowLines(theme, text, contentWidth);
}

function buildBody(
  theme: SettingsPageTheme,
  page: EditorPage,
  layout: readonly LayoutLine[],
  scroll: number,
  contentHeight: number,
  contentWidth: number,
): string[] {
  const visible = layout
    .slice(scroll, scroll + contentHeight)
    .map((entry) => truncateToWidth(entry.text, contentWidth));
  const body = padToHeight(
    visible,
    page.kind === "root" ? contentHeight : Math.max(1, visible.length),
  );
  return body.flatMap((line) => rowLines(theme, line, contentWidth));
}

function buildStatus(
  theme: SettingsPageTheme,
  status: EditorStatus | undefined,
  contentWidth: number,
): string[] {
  if (status === undefined) return [];
  const token = status.tone === "error" ? "error" : status.tone === "success" ? "success" : "muted";
  return wrapText(theme.fg(token, status.text), contentWidth)
    .slice(0, 4)
    .flatMap((line) => rowLines(theme, line, contentWidth));
}

function buildFooter(
  theme: SettingsPageTheme,
  edit: EditorEditView | undefined,
  contentWidth: number,
  safeWidth: number,
  hintText: string,
): string[] {
  const lines: string[] = [];
  if (edit !== undefined) {
    const prefix = `Edit ${edit.title}: `;
    const available = Math.max(1, contentWidth - visibleWidth(prefix) - 1);
    lines.push(
      ...rowLines(
        theme,
        `${theme.fg("accent", prefix)}${tailToWidth(edit.buffer, available)}▏`,
        contentWidth,
      ),
      ...rowLines(
        theme,
        theme.fg("muted", "Enter confirm · Esc cancel · Ctrl+U clear"),
        contentWidth,
      ),
    );
  } else {
    lines.push(...rowLines(theme, theme.fg("muted", hintText), contentWidth));
  }
  lines.push(theme.fg("border", `╰${"─".repeat(Math.max(1, safeWidth - 2))}╯`));
  return lines;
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
    const contentWidth = Math.max(1, safeWidth - 4);
    const snapshot = this.model.snapshot();
    const page = snapshot.page;
    const rows = this.model.rows();
    const layout = this.buildLayout(snapshot, rows);
    const contentHeight = this.contentHeight(page, rows);
    const scroll = this.model.ensureVisible(
      layout.map((entry) => entry.row),
      contentHeight,
    );
    const defaultTitle = this.defaultTitle(snapshot, rows);
    const title = this.hooks.title?.(snapshot, defaultTitle, rows) ?? defaultTitle;
    const header = buildHeader(this.theme, title, safeWidth);
    const tabs =
      page.kind === "root" ? buildTabs(this.theme, this.model.tabsRef, page.tab, contentWidth) : [];
    const body = buildBody(this.theme, page, layout, scroll, contentHeight, contentWidth);
    const status = buildStatus(this.theme, snapshot.status, contentWidth);
    const defaultHint = this.defaultHint(page, rows);
    const hint = this.hooks.hint?.(snapshot, defaultHint, rows) ?? defaultHint;
    const footer = buildFooter(this.theme, snapshot.edit, contentWidth, safeWidth, hint);
    return [...header, ...tabs, ...body, ...status, ...footer];
  }

  private buildRootLayout(
    snapshot: EditorSnapshot,
    rows: readonly EditorRow[],
    cursor: number,
  ): LayoutLine[] {
    const lines: LayoutLine[] = [{ text: this.theme.fg("muted", this.options.configPath ?? "") }];
    const groups = new Map<string, SettingGroup>(
      this.model.schemaRef.groups.map((group): [string, SettingGroup] => [group.id, group]),
    );
    let lastGroup = "";
    rows.forEach((row, index) => {
      const groupId = row.node?.group ?? "";
      if (groupId !== lastGroup) {
        const group = groups.get(groupId);
        const title = this.hooks.groupTitle?.(groupId, snapshot) ?? group?.title ?? groupId;
        lines.push({ text: this.theme.fg("accent", title) });
        lastGroup = groupId;
      }
      const focused = index === cursor;
      const cursorText = focused ? this.theme.fg("accent", "❯") : " ";
      const label = row.label.padEnd(30);
      const labelText = focused ? this.theme.fg("accent", label) : label;
      const value =
        this.hooks.rootValue?.(row, snapshot) ?? row.summary ?? row.display ?? "(unset)";
      const colored =
        value === "(unset)" || value === "disabled" ? this.theme.fg("muted", value) : value;
      lines.push({ text: `${cursorText} ${labelText} ${colored}`, row: index });
    });
    return lines;
  }

  private buildLayout(snapshot: EditorSnapshot, rows: readonly EditorRow[]): LayoutLine[] {
    const page = snapshot.page;
    const theme = this.theme;
    switch (page.kind) {
      case "root":
        return this.buildRootLayout(snapshot, rows, page.cursor);
      case "list": {
        if (rows.length === 0) return [{ text: theme.fg("muted", "(empty — press a to add)") }];
        return rows.map((row, index) => {
          const focused = index === page.cursor;
          const cursorText = focused ? theme.fg("accent", "❯") : " ";
          return {
            text: `${cursorText} ${focused ? theme.fg("accent", row.label) : row.label}`,
            row: index,
          };
        });
      }
      case "map": {
        if (rows.length === 0)
          return [{ text: theme.fg("muted", "(none defined — press a to add)") }];
        return rows.map((row, index) => {
          const focused = index === page.cursor;
          const cursorText = focused ? theme.fg("accent", "❯") : " ";
          const custom = this.hooks.mapEntryText?.(row, snapshot);
          const text =
            custom ??
            (isRecord(row.value) && row.summary !== undefined
              ? `${row.key} — ${row.summary}`
              : `${row.key} → ${displayScalar(row.value)}`);
          return {
            text: `${cursorText} ${focused ? theme.fg("accent", text) : text}`,
            row: index,
          };
        });
      }
      case "fields": {
        const lines: LayoutLine[] = [];
        const banner = this.hooks.banner?.(snapshot, rows);
        if (banner !== undefined) lines.push({ text: theme.fg("muted", banner) });
        const labelWidth = this.hooks.fieldLabelWidth?.(snapshot) ?? 14;
        rows.forEach((row, index) => {
          const focused = index === page.cursor;
          const cursorText = focused ? theme.fg("accent", "❯") : " ";
          const label = this.hooks.fieldLabel?.(row, snapshot) ?? row.label;
          const rawValue =
            this.hooks.fieldValue?.(row, snapshot) ?? row.display ?? row.summary ?? "(unset)";
          const value =
            rawValue === "(unset)" || rawValue === "disabled"
              ? theme.fg("muted", rawValue)
              : rawValue;
          const text = `${label.padEnd(labelWidth)} ${value}`;
          lines.push({
            text: `${cursorText} ${focused ? theme.fg("accent", text) : text}`,
            row: index,
          });
        });
        return lines;
      }
      case "checklist": {
        return rows.map((row, index) => {
          const focused = index === page.cursor;
          const cursorText = focused ? theme.fg("accent", "❯") : " ";
          const checkbox = theme.fg(
            row.checked === true ? "success" : "muted",
            row.checked === true ? "[x]" : "[ ]",
          );
          const text = `${checkbox} ${row.label}`;
          return {
            text: `${cursorText} ${focused ? theme.fg("accent", text) : text}`,
            row: index,
          };
        });
      }
    }
  }

  private contentHeight(page: EditorPage, currentRows: readonly EditorRow[]): number {
    if (page.kind !== "root") return this.visibleRows;
    const snapshot = this.model.snapshot();
    const layouts = this.model.tabsRef
      .slice(1)
      .map((_, offset) =>
        this.buildRootLayout(snapshot, this.model.rootRowsForTab(offset + 1), -1),
      );
    if (layouts.length === 0)
      return Math.min(
        this.visibleRows,
        Math.max(1, this.buildLayout(snapshot, currentRows).length),
      );
    return fixedContentHeight(layouts, this.visibleRows);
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
