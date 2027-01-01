/**
 * Key-driven settings page state: cursor, search query, tab and the editing
 * interaction attached to each control kind. The reducer is pure enough for a
 * host loop to dispatch actions and run the returned intent.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */
import type { SettingLeaf, SettingsSchema } from "../schema.js";
import type { SettingsTabSpec, ValueFormatter } from "./view.js";
import { ALL_TAB_ID, rowsForTab, settingsGroupsForPlatform, settingsTabsFor } from "./view.js";

export type ControlInteraction = "cycle" | "edit" | "capture";

/** Default interaction each built-in control kind gets. */
export const BUILTIN_CONTROL_INTERACTIONS: Readonly<Record<string, ControlInteraction>> = {
  toggle: "cycle",
  enum: "cycle",
  number: "edit",
  text: "edit",
};

export interface SettingsPageOptions {
  readonly schema: SettingsSchema;
  readonly platform: string;
  /** Host tabs appended after the group tabs (e.g. `Templates`). */
  readonly extraTabs?: readonly SettingsTabSpec[];
  /** Interaction overrides or registrations for host-defined controls. */
  readonly controls?: Readonly<Record<string, ControlInteraction>>;
  readonly formatValue?: ValueFormatter;
}

export interface SettingsPageState {
  readonly tab: string;
  readonly query: string;
  /** Cursor position among the tab's filtered rows. */
  readonly index: number;
  /** Leaf key whose shortcut capture is in progress, if any. */
  readonly capturing: string | undefined;
}

export type SettingsPageAction =
  | { readonly type: "next-tab" }
  | { readonly type: "prev-tab" }
  | { readonly type: "select-tab"; readonly tab: string }
  | { readonly type: "up" }
  | { readonly type: "down" }
  | { readonly type: "home" }
  | { readonly type: "end" }
  | { readonly type: "page-up"; readonly amount?: number }
  | { readonly type: "page-down"; readonly amount?: number }
  | { readonly type: "char"; readonly char: string }
  | { readonly type: "backspace" }
  | { readonly type: "clear-query" }
  | { readonly type: "enter" }
  | { readonly type: "reset" }
  | { readonly type: "escape" }
  | { readonly type: "finish-capture" };

/** What the host must do after a dispatch; `undefined` when the page handled it itself. */
export type SettingsPageIntent =
  | { readonly type: "write"; readonly key: string; readonly value: unknown }
  | { readonly type: "edit"; readonly key: string }
  | { readonly type: "capture"; readonly key: string }
  | { readonly type: "unset"; readonly key: string }
  | { readonly type: "exit" };

export interface SettingsPageContext {
  /** Effective values used for search and for cycling the current value. */
  readonly effective?: Readonly<Record<string, unknown>>;
}

export interface SettingsPage {
  readonly options: SettingsPageOptions;
  state(): SettingsPageState;
  dispatch(
    action: SettingsPageAction,
    context?: SettingsPageContext,
  ): SettingsPageIntent | undefined;
  groups(): ReturnType<typeof settingsGroupsForPlatform>;
  tabs(): readonly SettingsTabSpec[];
  rows(context?: SettingsPageContext): readonly SettingLeaf[];
}

function clampIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return Math.min(Math.max(index, 0), length - 1);
}

function nextCycleValue(leaf: SettingLeaf, current: unknown): unknown {
  if (leaf.values !== undefined && leaf.values.length > 0) {
    const values = leaf.values;
    const at = values.indexOf(current);
    return values[(at + 1) % values.length];
  }
  const base =
    typeof current === "boolean"
      ? current
      : typeof leaf.default === "boolean"
        ? leaf.default
        : false;
  return !base;
}

/** Create one settings page controller over a schema. */
export function createSettingsPage(options: SettingsPageOptions): SettingsPage {
  const { schema, platform } = options;
  const interactions: Record<string, ControlInteraction> = {
    ...BUILTIN_CONTROL_INTERACTIONS,
    ...(options.controls ?? {}),
  };
  for (const leaf of schema.leaves) {
    const interaction = interactions[leaf.control];
    if (interaction === undefined) {
      throw new Error(
        `no interaction registered for control "${leaf.control}" (leaf "${leaf.key}")`,
      );
    }
    if (interaction === "cycle") {
      const booleanType =
        leaf.schema.type === "boolean" ||
        (Array.isArray(leaf.schema.type) && leaf.schema.type.includes("boolean"));
      if ((leaf.values === undefined || leaf.values.length === 0) && !booleanType) {
        throw new Error(
          `control "${leaf.control}" uses cycle but leaf "${leaf.key}" has neither enum values nor a boolean type`,
        );
      }
    }
  }
  const tabs = settingsTabsFor(schema, platform, options.extraTabs ?? []);
  let current: SettingsPageState = {
    tab: ALL_TAB_ID,
    query: "",
    index: 0,
    capturing: undefined,
  };
  const rowsFor = (
    state: SettingsPageState,
    context: SettingsPageContext = {},
  ): readonly SettingLeaf[] =>
    rowsForTab(schema, platform, state.tab, state.query, {
      ...(context.effective !== undefined ? { effective: context.effective } : {}),
      ...(options.formatValue !== undefined ? { formatValue: options.formatValue } : {}),
    });
  const leafAtCursor = (
    state: SettingsPageState,
    context: SettingsPageContext = {},
  ): { leaf: SettingLeaf | undefined; count: number } => {
    const rows = rowsFor(state, context);
    if (rows.length === 0) return { leaf: undefined, count: 0 };
    const index = clampIndex(state.index, rows.length);
    return { leaf: rows[index], count: rows.length };
  };

  return {
    options,
    state: () => current,
    groups: () => settingsGroupsForPlatform(schema, platform),
    tabs: () => tabs,
    rows: (context = {}) => rowsFor(current, context),
    dispatch(action, context = {}) {
      if (current.capturing !== undefined) {
        if (action.type === "escape" || action.type === "finish-capture") {
          current = { ...current, capturing: undefined };
        }
        return undefined;
      }
      switch (action.type) {
        case "next-tab":
        case "prev-tab": {
          const at = tabs.findIndex((tab) => tab.id === current.tab);
          const delta = action.type === "next-tab" ? 1 : -1;
          const next = at === -1 ? 0 : (at + delta + tabs.length) % tabs.length;
          const target = tabs[next];
          if (target !== undefined) current = { ...current, tab: target.id, index: 0 };
          return undefined;
        }
        case "select-tab": {
          if (!tabs.some((tab) => tab.id === action.tab) || current.tab === action.tab) {
            return undefined;
          }
          current = { ...current, tab: action.tab, index: 0 };
          return undefined;
        }
        case "up":
        case "down": {
          const count = rowsFor(current, context).length;
          if (count === 0) {
            current = { ...current, index: 0 };
            return undefined;
          }
          const delta = action.type === "down" ? 1 : -1;
          current = {
            ...current,
            index: (((clampIndex(current.index, count) + delta) % count) + count) % count,
          };
          return undefined;
        }
        case "home": {
          current = { ...current, index: 0 };
          return undefined;
        }
        case "end": {
          const count = rowsFor(current, context).length;
          current = { ...current, index: Math.max(0, count - 1) };
          return undefined;
        }
        case "page-up":
        case "page-down": {
          const count = rowsFor(current, context).length;
          if (count === 0) return undefined;
          const amount = action.amount ?? 10;
          const delta = action.type === "page-down" ? amount : -amount;
          current = {
            ...current,
            index: clampIndex(clampIndex(current.index, count) + delta, count),
          };
          return undefined;
        }
        case "char": {
          current = { ...current, query: current.query + action.char, index: 0 };
          return undefined;
        }
        case "backspace": {
          const chars = Array.from(current.query);
          chars.pop();
          current = { ...current, query: chars.join(""), index: 0 };
          return undefined;
        }
        case "clear-query": {
          current = { ...current, query: "", index: 0 };
          return undefined;
        }
        case "enter": {
          const { leaf } = leafAtCursor(current, context);
          if (leaf === undefined) return undefined;
          const interaction = interactions[leaf.control];
          if (interaction === "cycle") {
            const next = nextCycleValue(leaf, context.effective?.[leaf.key]);
            return { type: "write", key: leaf.key, value: next };
          }
          if (interaction === "capture") {
            current = { ...current, capturing: leaf.key };
            return { type: "capture", key: leaf.key };
          }
          return { type: "edit", key: leaf.key };
        }
        case "reset": {
          const { leaf } = leafAtCursor(current, context);
          if (leaf === undefined) return undefined;
          return { type: "unset", key: leaf.key };
        }
        case "escape": {
          if (current.query !== "") {
            current = { ...current, query: "", index: 0 };
            return undefined;
          }
          return { type: "exit" };
        }
        case "finish-capture": {
          return undefined;
        }
      }
    },
  };
}
