# @mystery4f/pi-settings

JSON Schema driven settings for Pi plugins: leaf derivation, zero-dependency validation, layered
resolution, in-place document edits and a host-agnostic settings page model.

The package has no runtime dependencies. Requires Node >= 22.19.

## Entry points

- `@mystery4f/pi-settings` — headless core: schema reading, validation, layered resolution and
  JSON-pointer document editing.
- `@mystery4f/pi-settings/ui` — view models, key reducer, line renderers, text width helpers and
  default themes. The host owns the frame, focus, scheduling and actual file writes.

The library never assumes a top-level key such as `settings`. The caller passes the settings
section schema fragment and, for document edits, the JSON pointer of that section in the config
file. Sibling sections and unknown keys stay untouched.

## Schema annotations

The settings schema is the section schema itself, with a required root `x-groups` array.

| Annotation | Where | Meaning |
| --- | --- | --- |
| `x-groups` | root | Non-empty array of `{ id, title, tab? }`; defines group order, headings and tab labels (`tab` defaults to `title`). |
| `x-label` | leaf | Row label. |
| `x-summary` | leaf | One-line description shown in the detail block. |
| `x-group` | leaf | Group id declared in `x-groups`. |
| `x-control` | leaf | Control kind: built-ins `toggle`, `enum`, `number`, `text`, or a host control registered through `readSettingsSchema(root, { controls })`. |
| `x-env` | leaf | Optional environment variable name shown as provenance. |
| `x-reload` | leaf | Boolean; `true` marks a value that takes effect only after reload. |
| `x-platform` | leaf | Optional frontend platform filter: `"win32"`, `"posix"` or an exact platform string. |
| `x-error` | leaf | Sentence fragment used in validation errors, e.g. `must be a positive whole number of bytes`. |

Nested object properties become dotted leaf keys (for example `shortcuts.tasks`). Standard
validation keywords `type`, `enum`, `default`, `minimum`, `maximum`, `minLength` and `maxLength`
are honored.

## Core usage

```ts
import {
  readSettingsSchema,
  resolveSettings,
  setAtPointer,
  isValidSettingValue,
} from "@mystery4f/pi-settings";

const schema = readSettingsSchema(sectionSchema, { controls: ["shortcut"] });
const resolved = resolveSettings(schema, [
  { id: "project", values: { notify: "off" } },
  { id: "env", values: { maxRunningTasks: 12 } },
]);
// resolved.effective.notify === "off"; resolved.sources.maxRunningTasks === "env"

const next = setAtPointer(configDocument, "/settings", {
  ...(configDocument.settings as object),
  notify: "on",
}, { metaKey: "$schema", metaValue: "https://example.com/settings.schema.json" });
```

- `readSettingsSchema(root, options?)` parses `x-groups` and leaf annotations; unknown
  `x-control` names and undeclared groups throw with the offending key.
- `validateSettingValue(leaf, value)` returns `{ ok: true }` or `{ ok: false, reason, … }`;
  `isValidSettingValue` is the boolean shortcut.
- `leafAppliesToPlatform(leaf, platform)` resolves the `x-platform` filter.
- `resolveSettings(schema, layers, options?)` merges caller-supplied layers first-wins, ignores
  invalid values into `issues`, records undeclared keys in `unknownKeys`, and appends the schema
  defaults as the last layer (`defaultLayerId`, default `"default"`).
- `parseJsonPointer`, `getAtPointer`, `setAtPointer`, `setSettingValue` and `removeSettingValue`
  edit a document immutably, creating intermediate objects as needed and pruning empty groups.
  `setAtPointer` keeps sibling keys and can stamp a root meta key first without duplicating it.

## UI usage

```ts
import {
  ALL_TAB_ID,
  createSettingsPage,
  renderSettingsPage,
  settingsTabsFor,
} from "@mystery4f/pi-settings/ui";

const page = createSettingsPage({ schema, platform: process.platform, extraTabs: [...] });
const state = page.state();
const lines = renderSettingsPage({
  schema,
  platform: process.platform,
  resolved,
  state,
  theme,
  width: 80,
  height: 20,
});
const intent = page.dispatch({ type: "enter" }, { effective: resolved.effective });
// intent: { type: "write", key, value } | { type: "edit", key } | { type: "capture", key }
//       | { type: "unset", key } | { type: "exit" }
```

- `settingsGroupsForPlatform`, `visibleLeaves`, `settingsTabsFor` and `rowsForTab` build the
  view model (groups, tabs, search filtering, tab filtering). `ALL_TAB_ID` is `"all"`.
- `createSettingsPage` is a pure key reducer over `next-tab`, `prev-tab`, `select-tab`, `up`,
  `down`, `home`, `end`, `page-up`, `page-down`, `char`, `backspace`, `clear-query`, `enter`,
  `reset`, `escape` and `finish-capture`. Toggle and enum leaves cycle with `enter`; number and
  text leaves emit `edit`; host-registered capture controls enter recording mode.
- `BUILTIN_CONTROL_INTERACTIONS` maps `toggle`/`enum` to `"cycle"` and `number`/`text` to
  `"edit"`; `createSettingsPage({ controls })` adds interactions for custom controls.
- Renderers `renderSettingsTabs`, `renderSettingsBody` and `renderSettingsPage` return plain
  styled lines; the detail block is fixed to the bottom (`DETAIL_LINES = 3` plus divider) and
  shows the winning layer, env name, reload note and optional annotation.
- Themes implement `SettingsPageTheme` (`fg`, `bold`, `inverse`); `PLAIN_SETTINGS_THEME` emits no
  ANSI. Text helpers `stripAnsi`, `visibleWidth`, `truncateToWidth` and `padEndToWidth` handle
  CJK/emoji widths and preserve ANSI sequences.
