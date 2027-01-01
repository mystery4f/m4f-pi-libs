/**
 * Schema-driven settings editor state machine: page stack, edits, dirty
 * tracking, validation and save/close transitions. The host maps keypresses
 * to `handleInput` and renders `snapshot()` plus `rows()`.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */
import {
  isSettingCollection,
  leafAppliesToPlatform,
  type SettingCollection,
  type SettingLeaf,
  type SettingNode,
  type SettingsSchema,
  validateSettingValue,
} from "../schema.js";
import {
  appendListValue,
  appendMapEntry,
  checklistSelected,
  deleteListValue,
  deleteMapEntry,
  deletePath,
  displayScalar,
  getPath,
  isRecord,
  listRaw,
  mapEntries,
  renameMapEntry,
  setListValue,
  setMapEntryValue,
  setPath,
  toggleChecklistValue,
} from "./editor-document.js";
import { ALL_TAB_ID, type SettingsTabSpec } from "./view.js";

export interface EditorKeybindings {
  matches(data: string, binding: string): boolean;
}

export interface EditorSaveResult {
  readonly changed: boolean;
  readonly backupPath?: string;
}

export type EditorSaveOutcome =
  | { readonly ok: true; readonly value: EditorSaveResult }
  | { readonly ok: false; readonly message: string };

export interface EditorFinishResult {
  readonly saved: boolean;
  readonly changed: boolean;
  readonly discarded: boolean;
  readonly backupPath?: string;
}

export interface SettingsEditorFormatContext {
  readonly path: string;
  readonly page?: EditorPage;
}

export type EditorValueFormatter = (node: SettingNode, value: unknown) => string;
export type EditorSummaryFormatter = (
  node: SettingCollection,
  value: unknown,
  context: SettingsEditorFormatContext,
) => string;

export interface SettingsEditorModelOptions {
  readonly document: Record<string, unknown>;
  readonly schema: SettingsSchema;
  readonly platform?: string;
  readonly tabs?: readonly SettingsTabSpec[];
  readonly keybindings: EditorKeybindings;
  readonly save: (document: Record<string, unknown>) => Promise<EditorSaveOutcome>;
  readonly done?: (result: EditorFinishResult) => void;
  readonly requestRender?: () => void;
  readonly formatValue?: EditorValueFormatter;
  readonly formatSummary?: EditorSummaryFormatter;
  readonly saveErrorPrefix?: string;
}

export interface EditorEditView {
  readonly title: string;
  readonly buffer: string;
}

export interface EditorStatus {
  readonly text: string;
  readonly tone: "info" | "success" | "error";
}

export type EditorPage =
  | {
      readonly kind: "root";
      readonly tab: number;
      readonly cursor: number;
      readonly scroll: number;
    }
  | {
      readonly kind: "list";
      readonly key: string;
      readonly path: string;
      readonly title: string;
      readonly entryKey?: string;
      readonly cursor: number;
      readonly scroll: number;
    }
  | {
      readonly kind: "map";
      readonly key: string;
      readonly path: string;
      readonly title: string;
      readonly cursor: number;
      readonly scroll: number;
    }
  | {
      readonly kind: "fields";
      readonly key: string;
      readonly path: string;
      readonly title: string;
      readonly entryKey?: string;
      readonly cursor: number;
      readonly scroll: number;
    }
  | {
      readonly kind: "checklist";
      readonly key: string;
      readonly path: string;
      readonly title: string;
      readonly entryKey?: string;
      readonly cursor: number;
      readonly scroll: number;
    };

export interface EditorSnapshot {
  readonly page: EditorPage;
  readonly edit?: EditorEditView;
  readonly status?: EditorStatus;
  readonly dirty: boolean;
  readonly finished: boolean;
}

export interface EditorRow {
  readonly kind: "node" | "item" | "entry" | "checklist";
  readonly key: string;
  readonly label: string;
  readonly path: string;
  readonly node?: SettingNode;
  readonly value?: unknown;
  readonly display?: string;
  readonly summary?: string;
  readonly checked?: boolean;
}

type MutablePageUnion =
  | { kind: "root"; tab: number; cursor: number; scroll: number }
  | {
      kind: "list";
      key: string;
      path: string;
      title: string;
      entryKey?: string;
      cursor: number;
      scroll: number;
    }
  | {
      kind: "map";
      key: string;
      path: string;
      title: string;
      cursor: number;
      scroll: number;
    }
  | {
      kind: "fields";
      key: string;
      path: string;
      title: string;
      entryKey?: string;
      cursor: number;
      scroll: number;
    }
  | {
      kind: "checklist";
      key: string;
      path: string;
      title: string;
      entryKey?: string;
      cursor: number;
      scroll: number;
    };
interface EditState {
  readonly title: string;
  buffer: string;
  readonly commit: (value: string) => string | undefined;
}

const UNSET = Symbol("unset");

function copyPage(page: MutablePageUnion): EditorPage {
  return { ...page };
}

function capitalize(text: string): string {
  return text.length === 0 ? text : `${text[0]?.toUpperCase() ?? ""}${text.slice(1)}`;
}

/** Tabs for the editor: All followed by groups that own a visible root entry. */
export function editorTabsFor(
  schema: SettingsSchema,
  platform: string,
): readonly SettingsTabSpec[] {
  const tabs: SettingsTabSpec[] = [{ id: ALL_TAB_ID, label: "All" }];
  for (const group of schema.groups) {
    const hasEntry = schema.entries.some(
      (entry) =>
        entry.group === group.id &&
        (isSettingCollection(entry) ||
          entry.platform === undefined ||
          leafAppliesToPlatform(entry as SettingLeaf, platform)),
    );
    if (hasEntry) tabs.push({ id: group.id, label: group.tab });
  }
  return tabs;
}

function nodeApplies(node: SettingNode, platform: string): boolean {
  if (isSettingCollection(node)) return true;
  return leafAppliesToPlatform(node, platform);
}

function leafDisplay(
  leaf: SettingLeaf,
  value: unknown,
  formatValue?: EditorValueFormatter,
): string {
  if (formatValue !== undefined) return formatValue(leaf, value);
  if (value === undefined) {
    if (leaf.control === "enum" && !leaf.optional && leaf.default !== undefined)
      return `${displayScalar(leaf.default)} (default)`;
    return leaf.optional ? "(unset)" : "(unset)";
  }
  if (value === null) return "null";
  return displayScalar(value);
}

function defaultSummary(node: SettingCollection, value: unknown): string {
  if (node.control === "object") {
    if (node.nullable && (value === undefined || value === null)) return "disabled";
    if (!isRecord(value)) return displayScalar(value);
    if (node.fields === undefined) return displayScalar(value);
    const parts: string[] = [];
    for (const field of node.fields) {
      if (isSettingCollection(field)) continue;
      const fieldValue = getPath(value, field.key);
      if (fieldValue === undefined) continue;
      parts.push(displayScalar(fieldValue));
    }
    return parts.length === 0 ? "disabled" : parts.join(" / ");
  }
  if (node.control === "list") {
    if (!Array.isArray(value) || value.length === 0) return "none";
    const preview = value.slice(0, 3).map(displayScalar).join(", ");
    return `${value.length}: ${preview}${value.length > 3 ? " …" : ""}`;
  }
  if (node.control === "map") {
    const entries = isRecord(value) ? Object.entries(value) : [];
    if (entries.length === 0) return "none";
    const preview = entries
      .slice(0, 3)
      .map(([key, entryValue]) => {
        if (node.entrySummaryField !== undefined && isRecord(entryValue)) {
          const summary = entryValue[node.entrySummaryField];
          if (summary !== undefined) return displayScalar(summary);
        }
        return key;
      })
      .join(", ");
    return `${entries.length}: ${preview}${entries.length > 3 ? " …" : ""}`;
  }
  const selected = Array.isArray(value) ? value : [];
  if (selected.length === 0) return "none";
  const preview = selected.slice(0, 3).map(displayScalar).join(", ");
  return `${selected.length}: ${preview}${selected.length > 3 ? " …" : ""}`;
}

function isIntegerLeaf(leaf: SettingLeaf): boolean {
  const type = leaf.schema.type;
  return type === "integer" || (Array.isArray(type) && type.includes("integer"));
}

function scalarForList(collection: SettingCollection, value: string): unknown {
  const declared = collection.schema.items?.type;
  const types = typeof declared === "string" ? [declared] : Array.isArray(declared) ? declared : [];
  if (types.includes("integer") || types.includes("number")) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : value;
  }
  if (types.includes("boolean")) {
    if (value === "true") return true;
    if (value === "false") return false;
  }
  return value;
}

/** Create the generic editor state machine over a parsed settings schema. */
export class SettingsEditorModel {
  private readonly options: SettingsEditorModelOptions;
  private readonly schema: SettingsSchema;
  private readonly document: Record<string, unknown>;
  private readonly platform: string;
  private readonly tabs: readonly SettingsTabSpec[];
  private readonly keybindings: EditorKeybindings;
  private readonly rootPage: {
    kind: "root";
    tab: number;
    cursor: number;
    scroll: number;
  } = { kind: "root", tab: 0, cursor: 0, scroll: 0 };
  private readonly pages: MutablePageUnion[] = [this.rootPage];
  private edit?: EditState;
  private status?: EditorStatus;
  private savedJson: string;
  private savedOnce = false;
  private lastChanged = false;
  private lastBackupPath?: string;
  private saveInFlight = false;
  private discardArmed = false;
  private finished = false;

  constructor(options: SettingsEditorModelOptions) {
    this.options = options;
    this.schema = options.schema;
    this.document = options.document;
    this.platform = options.platform ?? process.platform;
    this.tabs = options.tabs ?? editorTabsFor(this.schema, this.platform);
    this.keybindings = options.keybindings;
    this.savedJson = JSON.stringify(this.document);
  }

  get isFinished(): boolean {
    return this.finished;
  }

  get isDirty(): boolean {
    return JSON.stringify(this.document) !== this.savedJson;
  }

  get schemaRef(): SettingsSchema {
    return this.schema;
  }

  get documentRef(): Record<string, unknown> {
    return this.document;
  }

  get tabsRef(): readonly SettingsTabSpec[] {
    return this.tabs;
  }

  get platformRef(): string {
    return this.platform;
  }

  snapshot(): EditorSnapshot {
    return {
      page: copyPage(this.currentPage()),
      ...(this.edit === undefined
        ? {}
        : { edit: { title: this.edit.title, buffer: this.edit.buffer } }),
      ...(this.status === undefined ? {} : { status: this.status }),
      dirty: this.isDirty,
      finished: this.finished,
    };
  }

  /** Rows of the current page in cursor order. */
  /** Root rows of one tab, without moving the cursor. */
  rootRowsForTab(tab: number): readonly EditorRow[] {
    return this.rootEntries(tab).map((node) => this.nodeRow(node, node.key));
  }

  /** Rows of the current page in cursor order. */
  rows(): readonly EditorRow[] {
    const page = this.currentPage();
    switch (page.kind) {
      case "root": {
        const entries = this.rootEntries(page.tab);
        return entries.map((node) => this.nodeRow(node, node.key));
      }
      case "list": {
        return listRaw(this.document, page.path).map((value, index) => ({
          kind: "item" as const,
          key: `${page.path}.${index}`,
          label: displayScalar(value),
          path: page.path,
          value,
          display: displayScalar(value),
        }));
      }
      case "map": {
        return mapEntries(this.document, page.path).map(([key, value]) => ({
          kind: "entry" as const,
          key,
          label: key,
          path: `${page.path}.${key}`,
          value,
          display: key,
          summary:
            this.options.formatSummary?.(this.requireCollection(page.key), value, {
              path: `${page.path}.${key}`,
              page,
            }) ?? defaultSummary(this.requireCollection(page.key), value),
        }));
      }
      case "fields": {
        const collection = this.requireCollection(page.key);
        const fields = collection.fields ?? [];
        return fields.map((field) => {
          const path = this.resolveFieldPath(page, field);
          return this.nodeRow(field, path);
        });
      }
      case "checklist": {
        const collection = this.requireCollection(page.key);
        const selected = checklistSelected(this.document, page.path, collection.values ?? []);
        return (collection.values ?? []).map((value) => {
          const text = displayScalar(value);
          return {
            kind: "checklist" as const,
            key: text,
            label: text,
            path: page.path,
            value,
            display: text,
            checked: selected.includes(text),
          };
        });
      }
    }
  }

  handleInput(data: string): void {
    if (this.finished || this.saveInFlight) return;
    if (this.edit !== undefined) {
      this.handleEditInput(data);
      return;
    }
    if (this.isCancel(data)) {
      this.cancel();
      return;
    }
    this.discardArmed = false;
    if (this.handleRootTabInput(data)) return;
    if (data === "s" || data === "S") {
      void this.save();
      return;
    }
    if (this.isUp(data)) {
      this.move(-1);
      return;
    }
    if (this.isDown(data)) {
      this.move(1);
      return;
    }
    this.handlePageInput(this.currentPage(), data);
  }

  move(delta: number): void {
    if (this.finished || this.saveInFlight) return;
    if (this.edit !== undefined) return;
    this.discardArmed = false;
    this.moveCursor(delta);
  }

  confirm(): void {
    if (this.finished || this.saveInFlight) return;
    if (this.edit !== undefined) {
      this.confirmEdit();
      return;
    }
    this.discardArmed = false;
    this.handlePageInput(this.currentPage(), "\r");
  }

  cancel(): void {
    if (this.finished || this.saveInFlight) return;
    if (this.edit !== undefined) {
      this.edit = undefined;
      this.status = undefined;
      this.requestRender();
      return;
    }
    this.handleCancel();
  }

  async save(): Promise<void> {
    if (this.saveInFlight) return;
    const snapshot = JSON.stringify(this.document);
    this.saveInFlight = true;
    this.setStatus("Saving…", "info");
    this.requestRender();
    let result: EditorSaveOutcome;
    try {
      result = await this.options.save(this.document);
    } catch (error) {
      const prefix = this.options.saveErrorPrefix ?? "Could not save: ";
      result = {
        ok: false,
        message: `${prefix}${error instanceof Error ? error.message : String(error)}`,
      };
    }
    this.saveState(snapshot, result);
    this.requestRender();
  }

  saveState(snapshot: string, result: EditorSaveOutcome): void {
    this.saveInFlight = false;
    if (result.ok) {
      this.savedOnce = true;
      this.lastChanged = result.value.changed;
      this.lastBackupPath = result.value.backupPath;
      this.savedJson = snapshot;
      this.setStatus(
        result.value.changed
          ? result.value.backupPath === undefined
            ? "Saved."
            : `Saved. Backup: ${result.value.backupPath}`
          : "No changes to save.",
        "success",
      );
    } else {
      this.setStatus(result.message, "error");
    }
  }

  ensureVisible(rows: readonly (number | undefined)[], visibleRows: number): number {
    const page = this.currentPage();
    const selected = rows.findIndex((row) => row !== undefined && row === page.cursor);
    if (selected >= 0) {
      if (selected < page.scroll) page.scroll = selected;
      else if (selected >= page.scroll + visibleRows) page.scroll = selected - visibleRows + 1;
    }
    const maxScroll = Math.max(0, rows.length - visibleRows);
    if (page.scroll > maxScroll) page.scroll = maxScroll;
    if (page.scroll < 0) page.scroll = 0;
    return page.scroll;
  }

  private isUp(data: string): boolean {
    return data === "\x1b[A" || this.keybindings.matches(data, "tui.select.up");
  }

  private isDown(data: string): boolean {
    return data === "\x1b[B" || this.keybindings.matches(data, "tui.select.down");
  }

  private isConfirm(data: string): boolean {
    return data === "\r" || data === "\n" || this.keybindings.matches(data, "tui.select.confirm");
  }

  private isCancel(data: string): boolean {
    return (
      data === "\x1b" || data === "\x03" || this.keybindings.matches(data, "tui.select.cancel")
    );
  }

  private handleRootTabInput(data: string): boolean {
    if (this.currentPage().kind !== "root") return false;
    if (data === "\x1b[Z") {
      this.switchRootTab(-1);
      return true;
    }
    if (data === "\t" || this.keybindings.matches(data, "tui.input.tab")) {
      this.switchRootTab(1);
      return true;
    }
    return false;
  }

  private switchRootTab(delta: number): void {
    if (this.tabs.length <= 1) return;
    this.rootPage.tab = (this.rootPage.tab + delta + this.tabs.length) % this.tabs.length;
    this.rootPage.cursor = 0;
    this.rootPage.scroll = 0;
    this.status = undefined;
    this.requestRender();
  }

  private currentPage(): MutablePageUnion {
    return this.pages.at(-1) ?? this.rootPage;
  }

  private activeTabId(tab: number): string {
    return this.tabs[tab]?.id ?? ALL_TAB_ID;
  }

  private rootEntries(tab: number): readonly SettingNode[] {
    const active = this.activeTabId(tab);
    return this.schema.entries.filter((entry) => {
      if (!nodeApplies(entry, this.platform)) return false;
      return active === ALL_TAB_ID || entry.group === active;
    });
  }

  private requireCollection(key: string): SettingCollection {
    const node = this.schema.node(key);
    if (!isSettingCollection(node)) {
      throw new Error(`settings node "${key}" is not a collection`);
    }
    return node;
  }

  private resolveFieldPath(
    page: Extract<EditorPage, { kind: "fields" }>,
    field: SettingNode,
  ): string {
    if (page.entryKey === undefined) return field.key;
    const marker = `${page.key}.*`;
    if (field.key === marker) return `${page.key}.${page.entryKey}`;
    if (field.key.startsWith(`${marker}.`)) {
      return `${page.key}.${page.entryKey}.${field.key.slice(marker.length + 1)}`;
    }
    return field.key;
  }

  private nodeRow(node: SettingNode, path: string): EditorRow {
    const value = getPath(this.document, path);
    if (isSettingCollection(node)) {
      const summary =
        this.options.formatSummary?.(node, value, { path, page: this.currentPage() }) ??
        defaultSummary(node, value);
      return {
        kind: "node",
        key: node.key,
        label: node.label,
        path,
        node,
        value,
        summary,
      };
    }
    const display = leafDisplay(node, value, this.options.formatValue);
    return {
      kind: "node",
      key: node.key,
      label: node.label,
      path,
      node,
      value,
      display,
    };
  }

  private setStatus(text: string | undefined, tone: EditorStatus["tone"] = "info"): void {
    this.status = text === undefined ? undefined : { text, tone };
  }

  private handleEditInput(data: string): void {
    const edit = this.edit;
    if (edit === undefined) return;
    if (this.isCancel(data)) {
      this.edit = undefined;
      this.status = undefined;
      this.requestRender();
      return;
    }
    if (this.isConfirm(data)) {
      this.confirmEdit();
      return;
    }
    if (data === "\x15") {
      edit.buffer = "";
      this.requestRender();
      return;
    }
    if (data === "\x7f" || data === "\b") {
      edit.buffer = Array.from(edit.buffer).slice(0, -1).join("");
      this.requestRender();
      return;
    }
    if (data.startsWith("\x1b")) return;
    const cleaned = Array.from(data)
      .filter((char) => {
        const code = char.codePointAt(0) ?? 0;
        return code >= 32 && code !== 127;
      })
      .join("");
    if (cleaned === "") return;
    edit.buffer += cleaned;
    this.requestRender();
  }

  private confirmEdit(): void {
    const edit = this.edit;
    if (edit === undefined) return;
    this.edit = undefined;
    const error = edit.commit(edit.buffer.trim());
    if (error !== undefined) {
      this.edit = edit;
      this.setStatus(error, "error");
      this.requestRender();
      return;
    }
    if (this.edit === undefined) this.setStatus(undefined);
    this.requestRender();
  }

  private startEdit(
    title: string,
    initial: string,
    commit: (value: string) => string | undefined,
  ): void {
    this.edit = { title, buffer: initial, commit };
    this.status = undefined;
    this.requestRender();
  }

  private requestRender(): void {
    this.options.requestRender?.();
  }

  private handleCancel(): void {
    if (this.pages.length > 1) {
      this.pages.pop();
      this.status = undefined;
      this.requestRender();
      return;
    }
    if (this.isDirty && !this.discardArmed) {
      this.discardArmed = true;
      this.setStatus("Unsaved changes: press Esc again to discard, or s to save.", "info");
      this.requestRender();
      return;
    }
    this.finish();
  }

  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.options.done?.({
      saved: this.savedOnce,
      changed: this.lastChanged,
      discarded: this.isDirty,
      ...(this.lastBackupPath === undefined ? {} : { backupPath: this.lastBackupPath }),
    });
  }

  private moveCursor(delta: number): void {
    const page = this.currentPage();
    const count = this.pageRowCount(page);
    if (count <= 0) return;
    const next = Math.max(0, Math.min(count - 1, page.cursor + delta));
    if (next !== page.cursor) {
      page.cursor = next;
      this.status = undefined;
    }
    this.requestRender();
  }

  private pageRowCount(page: MutablePageUnion): number {
    switch (page.kind) {
      case "root":
        return this.rootEntries(page.tab).length;
      case "list":
        return listRaw(this.document, page.path).length;
      case "map":
        return mapEntries(this.document, page.path).length;
      case "fields":
        return this.requireCollection(page.key).fields?.length ?? 0;
      case "checklist":
        return this.requireCollection(page.key).values?.length ?? 0;
    }
  }

  private clampCursor(page: MutablePageUnion): void {
    const count = this.pageRowCount(page);
    page.cursor = count <= 0 ? 0 : Math.max(0, Math.min(count - 1, page.cursor));
  }

  private push(page: MutablePageUnion): void {
    this.pages.push(page);
    this.status = undefined;
    this.requestRender();
  }

  private handlePageInput(page: MutablePageUnion, data: string): void {
    const confirm = this.isConfirm(data);
    const space = data === " ";
    switch (page.kind) {
      case "root": {
        const entry = this.rootEntries(page.tab)[page.cursor];
        if (entry === undefined) return;
        if (isSettingCollection(entry)) {
          if (confirm) this.openCollection(entry, entry.key);
          return;
        }
        this.handleLeafInput(entry, entry.key, confirm, space, undefined);
        return;
      }
      case "list": {
        const collection = this.requireCollection(page.key);
        const items = listRaw(this.document, page.path);
        if (data === "a" || data === "A") {
          this.addListItem(page, collection);
          return;
        }
        if ((data === "d" || data === "D") && items.length > 0) {
          deleteListValue(this.document, page.path, page.cursor, collection.removeWhenEmpty);
          this.clampCursor(page);
          this.setStatus("Removed item (draft).", "info");
          this.requestRender();
          return;
        }
        if (confirm && items.length > 0) this.editListItem(page, collection, page.cursor);
        return;
      }
      case "map": {
        const collection = this.requireCollection(page.key);
        const entries = mapEntries(this.document, page.path);
        if (data === "a" || data === "A") {
          this.addMapEntry(page, collection);
          return;
        }
        if ((data === "d" || data === "D") && entries.length > 0) {
          deleteMapEntry(this.document, page.path, page.cursor);
          this.clampCursor(page);
          const noun = collection.itemNoun;
          this.setStatus(`Removed ${noun ?? "entry"} (draft).`, "info");
          this.requestRender();
          return;
        }
        if ((data === "k" || data === "K") && entries.length > 0) {
          this.renameMapEntry(page, collection, page.cursor);
          return;
        }
        if (confirm && entries.length > 0) this.editMapValue(page, collection, page.cursor);
        return;
      }
      case "fields": {
        const collection = this.requireCollection(page.key);
        const fields = collection.fields ?? [];
        if (
          (data === "c" || data === "C") &&
          collection.control === "object" &&
          collection.nullable
        ) {
          setPath(this.document, page.path, null);
          this.setStatus(`Cleared ${page.path} (draft).`, "info");
          this.requestRender();
          return;
        }
        if (
          (data === "d" || data === "D") &&
          page.entryKey !== undefined &&
          collection.control === "map"
        ) {
          deleteMapEntry(this.document, page.path, this.findMapIndex(page.path, page.entryKey));
          this.pages.pop();
          this.clampCursor(this.currentPage());
          const noun = collection.itemNoun ?? "entry";
          this.setStatus(`Removed ${noun} "${page.entryKey}" (draft).`, "info");
          this.requestRender();
          return;
        }
        const field = fields[page.cursor];
        if (field === undefined) return;
        const path = this.resolveFieldPath(page, field);
        if (isSettingCollection(field)) {
          if (!confirm) return;
          this.openCollection(field, path, page.entryKey);
          return;
        }
        this.handleLeafInput(field, path, confirm, space, collection);
        return;
      }
      case "checklist": {
        if (!confirm && !space) return;
        const collection = this.requireCollection(page.key);
        const value = collection.values?.[page.cursor];
        if (value === undefined) return;
        toggleChecklistValue(
          this.document,
          page.path,
          collection.values ?? [],
          displayScalar(value),
          collection.removeWhenEmpty,
        );
        this.status = undefined;
        this.requestRender();
        return;
      }
    }
  }

  private handleLeafInput(
    leaf: SettingLeaf,
    path: string,
    confirm: boolean,
    space: boolean,
    parent: SettingCollection | undefined,
  ): void {
    if (leaf.requiresParentMessage !== undefined) {
      const parentPath = path.includes(".") ? path.slice(0, path.lastIndexOf(".")) : parent?.key;
      const parentValue = parentPath === undefined ? undefined : getPath(this.document, parentPath);
      if (!isRecord(parentValue)) {
        this.setStatus(leaf.requiresParentMessage, "info");
        this.requestRender();
        return;
      }
    }
    if (leaf.control === "toggle") {
      if (!confirm && !space) return;
      this.toggleLeaf(leaf, path);
      return;
    }
    if (leaf.control === "enum") {
      if (!confirm && !space) return;
      this.cycleLeafEnum(leaf, path);
      return;
    }
    if (confirm) this.editLeaf(leaf, path);
  }

  private toggleLeaf(leaf: SettingLeaf, path: string): void {
    const raw = getPath(this.document, path);
    const fallback = typeof leaf.default === "boolean" ? leaf.default : false;
    const current = typeof raw === "boolean" ? raw : fallback;
    setPath(this.document, path, !current);
    this.status = undefined;
    this.requestRender();
  }

  private cycleLeafEnum(leaf: SettingLeaf, path: string): void {
    const values = leaf.values ?? [];
    if (values.length === 0) return;
    const options: readonly unknown[] = leaf.optional ? [UNSET, ...values] : values;
    const raw = getPath(this.document, path);
    let current: unknown;
    if (raw !== undefined && raw !== null && options.includes(raw)) current = raw;
    else if (leaf.optional) current = UNSET;
    else if (leaf.default !== undefined && options.includes(leaf.default)) current = leaf.default;
    else current = values[0];
    const index = options.indexOf(current);
    const next = options[(index + 1) % options.length];
    if (next === UNSET) deletePath(this.document, path);
    else if (next !== undefined) setPath(this.document, path, next);
    this.status = undefined;
    this.requestRender();
  }

  private editLeaf(leaf: SettingLeaf, path: string): void {
    const raw = getPath(this.document, path);
    const initial =
      typeof raw === "string"
        ? raw
        : typeof raw === "number"
          ? String(raw)
          : raw === undefined && leaf.default !== undefined
            ? String(leaf.default)
            : "";
    this.startEdit(leaf.label, initial, (value) => {
      if (leaf.control !== "number" && leaf.optional === true && value === "") {
        deletePath(this.document, path);
        return undefined;
      }
      const customError = leaf.validate?.(value);
      if (customError !== undefined) return customError;
      if (leaf.control === "number") {
        const parsed = Number(value);
        if (value.trim() === "" || !Number.isFinite(parsed)) {
          return leaf.error !== undefined
            ? `${leaf.label} ${leaf.error}.`
            : "Enter a whole number.";
        }
        if (isIntegerLeaf(leaf) && !Number.isInteger(parsed)) {
          return leaf.error !== undefined
            ? `${leaf.label} ${leaf.error}.`
            : "Enter a whole number.";
        }
        const validation = validateSettingValue(leaf, parsed);
        if (!validation.ok) {
          return leaf.error !== undefined
            ? `${leaf.label} ${leaf.error}.`
            : `Invalid value for ${leaf.label}.`;
        }
        setPath(this.document, path, parsed);
        return undefined;
      }
      if (value === "") return "Value cannot be empty.";
      const validation = validateSettingValue(leaf, value);
      if (!validation.ok) {
        return leaf.error !== undefined
          ? `${leaf.label} ${leaf.error}.`
          : `Invalid value for ${leaf.label}.`;
      }
      setPath(this.document, path, value);
      return undefined;
    });
  }

  private pageTitle(page: MutablePageUnion): string {
    if (page.kind === "root") return "";
    const collection = this.requireCollection(page.key);
    if (page.kind === "list" || page.kind === "checklist") {
      return page.entryKey === undefined
        ? collection.title
        : `${collection.title} — ${page.entryKey}`;
    }
    return collection.title;
  }

  private openCollection(collection: SettingCollection, path: string, entryKey?: string): void {
    const base = { cursor: 0, scroll: 0 };
    switch (collection.control) {
      case "list": {
        const title =
          entryKey === undefined ? collection.title : `${collection.title} — ${entryKey}`;
        this.push({
          kind: "list",
          key: collection.key,
          path,
          title,
          ...(entryKey === undefined ? {} : { entryKey }),
          ...base,
        });
        return;
      }
      case "map":
        this.push({
          kind: "map",
          key: collection.key,
          path,
          title: collection.title,
          ...base,
        });
        return;
      case "checklist":
        this.push({
          kind: "checklist",
          key: collection.key,
          path,
          title: collection.title,
          ...(entryKey === undefined ? {} : { entryKey }),
          ...base,
        });
        return;
      case "object":
        this.push({
          kind: "fields",
          key: collection.key,
          path,
          title: collection.title,
          ...base,
        });
        return;
    }
  }

  private validateListItem(collection: SettingCollection, value: string): string | undefined {
    if (collection.itemValidator !== undefined) return collection.itemValidator(value);
    if (value === "") return "Value cannot be empty.";
    return undefined;
  }

  private addListItem(
    page: Extract<MutablePageUnion, { kind: "list" }>,
    collection: SettingCollection,
  ): void {
    const title = this.pageTitle(page);
    this.startEdit(`${title} — new item`, "", (value) => {
      const error = this.validateListItem(collection, value);
      if (error !== undefined) return error;
      appendListValue(
        this.document,
        page.path,
        scalarForList(collection, value),
        collection.removeWhenEmpty,
      );
      this.clampCursor(page);
      return undefined;
    });
  }

  private editListItem(
    page: Extract<MutablePageUnion, { kind: "list" }>,
    collection: SettingCollection,
    index: number,
  ): void {
    const items = listRaw(this.document, page.path);
    const current = items[index];
    if (current === undefined && index >= items.length) return;
    const title = this.pageTitle(page);
    const initial = typeof current === "string" ? current : displayScalar(current);
    this.startEdit(`${title} — item ${index + 1}`, initial, (value) => {
      const error = this.validateListItem(collection, value);
      if (error !== undefined) return error;
      setListValue(
        this.document,
        page.path,
        index,
        scalarForList(collection, value),
        collection.removeWhenEmpty,
      );
      return undefined;
    });
  }

  private validateMapKey(collection: SettingCollection, value: string): string | undefined {
    if (value === "") return "Key cannot be empty.";
    if (collection.keyValidator !== undefined) return collection.keyValidator(value);
    return undefined;
  }

  private validateMapValue(collection: SettingCollection, value: string): string | undefined {
    if (collection.valueValidator !== undefined) return collection.valueValidator(value);
    if (value === "") return "Value cannot be empty.";
    return undefined;
  }

  private addMapEntry(
    page: Extract<MutablePageUnion, { kind: "map" }>,
    collection: SettingCollection,
  ): void {
    const title = collection.itemNoun === undefined ? "New key" : `New ${collection.itemNoun} name`;
    this.startEdit(title, "", (key) => {
      const keyError = this.validateMapKey(collection, key);
      if (keyError !== undefined) return keyError;
      if (mapEntries(this.document, page.path).some(([existing]) => existing === key)) {
        return `${capitalize(collection.itemNoun ?? "key")} already exists.`;
      }
      if (collection.fields !== undefined) {
        const template = collection.addTemplate ?? {};
        appendMapEntry(this.document, page.path, key, template);
        this.pages.push({
          kind: "fields",
          key: collection.key,
          path: page.path,
          title: `${collection.title} / ${key}`,
          entryKey: key,
          cursor: 0,
          scroll: 0,
        });
        this.status = undefined;
        this.requestRender();
        return undefined;
      }
      this.startEdit(`Value for ${key}`, "", (value) => {
        const valueError = this.validateMapValue(collection, value);
        if (valueError !== undefined) return valueError;
        appendMapEntry(this.document, page.path, key, value);
        this.clampCursor(page);
        return undefined;
      });
      return undefined;
    });
  }

  private editMapValue(
    page: Extract<MutablePageUnion, { kind: "map" }>,
    collection: SettingCollection,
    index: number,
  ): void {
    const entries = mapEntries(this.document, page.path);
    const entry = entries[index];
    if (entry === undefined) return;
    const [key, current] = entry;
    if (collection.fields !== undefined) {
      this.push({
        kind: "fields",
        key: collection.key,
        path: page.path,
        title: `${collection.title} / ${key}`,
        entryKey: key,
        cursor: 0,
        scroll: 0,
      });
      return;
    }
    const initial = typeof current === "string" ? current : displayScalar(current);
    this.startEdit(`Value for ${key}`, initial, (value) => {
      const error = this.validateMapValue(collection, value);
      if (error !== undefined) return error;
      setMapEntryValue(this.document, page.path, index, value);
      return undefined;
    });
  }

  private renameMapEntry(
    page: Extract<MutablePageUnion, { kind: "map" }>,
    collection: SettingCollection,
    index: number,
  ): void {
    const entries = mapEntries(this.document, page.path);
    const entry = entries[index];
    if (entry === undefined) return;
    const [oldKey] = entry;
    this.startEdit("Rename key", oldKey, (newKey) => {
      const keyError = this.validateMapKey(collection, newKey);
      if (keyError !== undefined) return keyError;
      if (newKey === oldKey) return undefined;
      if (mapEntries(this.document, page.path).some(([existing]) => existing === newKey)) {
        return `${capitalize(collection.itemNoun ?? "key")} already exists.`;
      }
      renameMapEntry(this.document, page.path, index, newKey);
      return undefined;
    });
  }

  private findMapIndex(path: string, key: string): number {
    return mapEntries(this.document, path).findIndex(([entryKey]) => entryKey === key);
  }
}
