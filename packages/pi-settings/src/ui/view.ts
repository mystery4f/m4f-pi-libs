/**
 * View model for a settings page: groups, tabs and the rows a tab shows after
 * filtering for platform, tab and search query.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */
import type { SettingLeaf, SettingsSchema } from "../schema.js";
import { leafAppliesToPlatform } from "../schema.js";

export interface SettingsTabSpec {
  readonly id: string;
  readonly label: string;
}

export interface SettingGroupView {
  readonly id: string;
  readonly title: string;
  readonly tab: string;
  readonly leaves: readonly SettingLeaf[];
}

export type ValueFormatter = (leaf: SettingLeaf, value: unknown) => string;

export const defaultFormatValue: ValueFormatter = (_leaf, value) => String(value);

/** The tab every settings page starts with: every group in one list. */
export const ALL_TAB_ID = "all";

/** Leaves visible on the given platform, in schema order. */
export function visibleLeaves(schema: SettingsSchema, platform: string): readonly SettingLeaf[] {
  return schema.leaves.filter((leaf) => leafAppliesToPlatform(leaf, platform));
}

/** Groups applicable on the platform; groups with no visible leaf are dropped. */
export function settingsGroupsForPlatform(
  schema: SettingsSchema,
  platform: string,
): readonly SettingGroupView[] {
  const visible = visibleLeaves(schema, platform);
  const groups: SettingGroupView[] = [];
  for (const group of schema.groups) {
    const leaves = visible.filter((leaf) => leaf.group === group.id);
    if (leaves.length > 0) groups.push({ ...group, leaves });
  }
  return groups;
}

/** Tab bar: `all`, one tab per non-empty group, then any host extra tabs. */
export function settingsTabsFor(
  schema: SettingsSchema,
  platform: string,
  extraTabs: readonly SettingsTabSpec[] = [],
): readonly SettingsTabSpec[] {
  return [
    { id: ALL_TAB_ID, label: "All" },
    ...settingsGroupsForPlatform(schema, platform).map((group: SettingGroupView) => ({
      id: group.id,
      label: group.tab,
    })),
    ...extraTabs,
  ];
}

/** Everything a search query matches on one row. */
export function searchTextFor(
  leaf: SettingLeaf,
  effectiveValue: unknown,
  formatValue: ValueFormatter = defaultFormatValue,
): string {
  const fields = [
    leaf.key,
    leaf.label,
    leaf.summary,
    leaf.control,
    ...(leaf.values ?? []).map((value) => String(value)),
  ];
  if (effectiveValue !== undefined) fields.push(formatValue(leaf, effectiveValue));
  return fields.join("\n").toLowerCase();
}

/**
 * Rows a tab shows, in cursor order, after the search filter. A host extra tab
 * (one not derived from a group) has no schema leaves and returns an empty
 * list; the host renders its body itself.
 */
export function rowsForTab(
  schema: SettingsSchema,
  platform: string,
  tab: string,
  query = "",
  options: {
    readonly effective?: Readonly<Record<string, unknown>>;
    readonly formatValue?: ValueFormatter;
  } = {},
): readonly SettingLeaf[] {
  const groups = settingsGroupsForPlatform(schema, platform);
  let candidates: readonly SettingLeaf[];
  if (tab === ALL_TAB_ID) {
    candidates = groups.flatMap((group) => group.leaves);
  } else {
    const group = groups.find((entry) => entry.id === tab);
    if (group === undefined) return [];
    candidates = group.leaves;
  }
  const needle = query.trim().toLowerCase();
  if (needle === "") return candidates;
  const formatValue = options.formatValue ?? defaultFormatValue;
  return candidates.filter((leaf) =>
    searchTextFor(leaf, options.effective?.[leaf.key], formatValue).includes(needle),
  );
}
