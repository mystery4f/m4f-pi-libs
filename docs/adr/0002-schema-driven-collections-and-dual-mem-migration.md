# ADR 0002: Schema-driven collections and dual-mem migration

- Status: accepted
- Date: 2027-01-02

## Context

ADR 0001 gave `@mystery4f/pi-settings` a flat leaf model and a stateless page reducer. `pi-dual-mem` needs more: ordered domain lists, keyed maps, string lists, enum checklists, nullable object groups and per-field validation, plus a full draft editor with nested pages, validation messages, dirty tracking, save/discard and list/map/object rendering.

Keeping that editor in `pi-dual-mem` leaves two schema-driven settings panels with different behaviour and puts a generic schema parser and state machine in one consumer.

## Decision

Extend `@mystery4f/pi-settings` with container nodes and a generic draft editor:

- **Schema vocabulary.** Root `x-groups` and `x-hidden`; every node accepts `x label`, `x-summary`, `x-group`, `x-control`, `x-title`, `x-order`. Container controls are `list`, `map`, `object` and `checklist`; they are recognised by the schema reader separately from `BUILTIN_CONTROLS` and do not need caller registration. Leaves gain `x-optional`, `x-validate` (resolved through `options.validators`) and `x-needs-parent` (message shown when an enum cannot cycle without its parent).
- **Collection descriptors.** `SettingsSchema.entries` carries root leaf and collection descriptors in display order; `schema.leaves` keeps every dotted leaf for validation, layers and compatibility. List nodes declare item validation, `x-remove-when-empty` and `x-field-summary` (`join` or `count`). Checklist nodes take ordered values from `items.enum`. Map nodes accept scalar values or object entry fields, with optional key/value validators, entry noun, entry summary field and add template. Object nodes accept a nullable `oneOf` branch and child fields of the same descriptor shapes.
- **Document editing.** The library owns dotted-path reads and in-place edits over the caller's draft document: leaf writes, list items, map keys/values/entries, checklist toggles and object clears. Save, backup and file I/O stay with the host.
- **Editor model.** `SettingsEditorModel` is the draft editor behind the panel: a root tab page plus list, map, object and checklist pages, inline edit buffers and validation messages, explicit save, dirty baselines and second-cancel discard. It has no dependency on `pi-tui` or a host theme; a host wraps it in its overlay component and supplies `save` and `done` callbacks.
- **Rendering.** The library exposes pure view/format helpers and a line renderer for the editor pages. A host may use the renderer or render the same state itself; the dual-mem adapter keeps only the PanelComponent shell, theme adapter, config path and save/backup callback.
- **Consumer migration.** `pi-dual-mem` adds editor annotations to its existing `pi-dual-mem.schema.json`, reads it through `@mystery4f/pi-settings`, deletes its local draft helpers (`src/ui/config-document.ts`), and replaces its config panel model and renderer with thin adapters that keep the existing `config-panel` behaviour and tests as the acceptance contract. The dependency is pinned to `@mystery4f/pi-settings` `0.1.0`; the consumer keeps its config path, save callback and display hooks.

## Consequences

- A second consumer can describe lists, maps, objects and checklists in JSON Schema and get the same editor behaviour without copying `pi-dual-mem` code.
- `@mystery4f/pi-settings` grows a stateful editor and renderer; the package remains dependency-free and host-theme agnostic.
- `pi-dual-mem` keeps its file-level policy: config path, schema URL, backup atomic write and project-layer merge stay in the host adapter.
