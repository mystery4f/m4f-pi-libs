# @mystery4f/pi-settings

JSON Schema driven settings for Pi plugins: leaf derivation, zero-dependency validation, layered
resolution, in-place document edits and a host-agnostic settings page model.

The package has no runtime dependencies. Requires Node >= 22.19.

## Entry points

- `@mystery4f/pi-settings` — headless core: schema reading, validation, config-file loading and defaults, locks, backup/atomic writes, layered resolution and JSON-pointer document editing.
- `@mystery4f/pi-settings/ui` — view models, key reducer, line renderers, text width helpers and default themes. The host owns the frame, focus, scheduling and business-specific semantics.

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
| `x-env` | leaf | Optional environment variable name; feeds the environment layer and is shown as provenance. |
| `x-reload` | leaf | Boolean; `true` marks a value that takes effect only after reload. |
| `x-platform` | leaf | Optional frontend platform filter: `"win32"`, `"posix"` or an exact platform string. |
| `x-error` | leaf | Sentence fragment used in validation errors, e.g. `must be a positive whole number of bytes`. |

Nested object properties become dotted leaf keys (for example `shortcuts.tasks`). Standard
validation keywords `type`, `enum`, `default`, `minimum`, `maximum`, `minLength` and `maxLength`
are honored.



Collections use the same annotation vocabulary plus container-specific keys:

| Annotation | Where | Meaning |
| --- | --- | --- |
| `x-control` | container | `list`, `map`, `object` or `checklist`; recognized directly by the schema reader. |
| `x-item-noun` | list/map | Noun used in add prompts and rows (for example `domain`). |
| `x-remove-when-empty` | list/checklist | Remove the parent key when the last value is removed. |
| `x-item-validator`, `x-key-validator`, `x-value-validator` | list/map | Named validator resolved through `readSettingsSchema(root, { validators })`. |
| `x-add-template` | map | Initial object stored when a map entry is created. |
| `x-entry-summary-field` | map | Entry field used as the map row summary. |
| `x-optional`, `x-validate`, `x-needs-parent` | leaf | Optional-empty handling, named validator and enum dependency note. |
| `x-title` | collection | Grid title override when the default title differs from `x-label`. |

Nullable `object` collections accept a `oneOf` with a `{"type":"null"}` branch; the editor can clear them with `c`.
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

## Environment layers

Leaves annotated with `x-env` can be read from an environment map through the schema-driven
environment layer:

```ts
import { parseEnvValue, readEnvLayer } from "@mystery4f/pi-settings";

const parsed = readEnvLayer(schema, {
  env: process.env,
  platform: process.platform,
  keys: ["outputCapBytes", "notify"],
});
// parsed.values: accepted values keyed by dotted leaf key
// parsed.issues: [{ key, env, raw, message }] for rejected values
```

- `parseEnvValue(leaf, raw)` parses one raw environment string for a scalar leaf (integer/number,
  string with enum or length limits, boolean `true`/`false`), using `x-error` when declared and
  listing allowed enum values on rejection; it never throws.
- `readEnvLayer(schema, options?)` walks leaves with `x-env` in schema order, honoring optional
  `env`, `platform` and `keys` filters; accepted values go to `values` and rejected values become
  `issues` instead of throwing.
- Hosts still own unknown-key policy (for example a variable prefix), cross-key rules (shell/path
  pairing, platform exclusivity, path probing) and whether to throw or warn.

## Config files

The core module also owns the schema-driven config file layer used by plugins. Hosts keep business
validation and warning wording; the library supplies file handling and schema-derived defaults:

```ts
import {
  buildSchemaDefaults,
  loadConfigDraft,
  mergeMissingDefaults,
  saveConfigFile,
  validateSchemaDocument,
  withConfigLock,
  writeConfigDocument,
} from "@mystery4f/pi-settings";
```

- `buildSchemaDefaults(schema, { overrides })` collects JSON Schema `default` values and applies
  dot-path overrides; `mergeMissingDefaults(document, defaults)` preserves existing values, unknown
  keys and key order while adding missing defaults.
- `validateSchemaDocument(schema, value)` validates types, enums, bounds, string/array limits,
  object `required`/`properties`/`additionalProperties`/`propertyNames` and `oneOf`/`anyOf`/`not`,
  returning structured issues with dotted paths.
- `loadConfigFile` / `loadConfigFileSync` return structured missing/empty/parse/shape/read failures
  without throwing; `loadConfigDraft` merges schema defaults into a loaded document for editing.
- `writeConfigDocument`, `fillConfigFileDefaults` and `saveConfigFile` handle `$schema` meta-key
  ordering, byte comparison, backups, atomic replacement and validation refusal.
- `withFileLock`, `withConfigLock`, `configLockPath` and `atomicWrite` provide reentrant-safe file
  locks and atomic persistence shared by stores and settings writers.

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


## Collections and editor usage

`readSettingsSchema` also parses collection controls into `schema.entries` and
`schema.node(key)`. Schema-driven draft editing lives in `@mystery4f/pi-settings/ui`:

```ts
import { SettingsEditorModel, SettingsEditorPanel } from "@mystery4f/pi-settings/ui";

const model = new SettingsEditorModel({
  document: draftDocument,
  schema,
  keybindings,
  save: async (next) => ({ ok: true, value: { changed: next !== document } }),
  requestRender,
});
const panel = new SettingsEditorPanel({ theme, model, configPath: "/path/config.json", hooks });
```

- `SettingsEditorModel` owns the page stack (root tabs, list/map/fields/checklist pages), inline edit
  buffers, validation messages, dirty tracking, save and second-cancel discard.
- `SettingsEditorPanel.render(width)` renders the unboxed editor with an accent-bar title, config-path subtitle, tab pills, bar-marked rows, a fixed detail block, status and an edit footer;
  hosts may pass `EditorRenderHooks` to customize titles, hints, banners, map/root row text and field
  labels/values without forking the state machine.
- Low-level helpers in `@mystery4f/pi-settings/ui` edit draft documents in place (`setPath`,
  `getPath`, `deletePath`, `appendListValue`, `setListValue`, `deleteListValue`, `appendMapEntry`,
  `setMapEntryValue`, `renameMapEntry`, `deleteMapEntry`, `toggleChecklistValue`).
