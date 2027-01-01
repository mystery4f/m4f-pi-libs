# ADR 0001: JSON Schema driven settings library

- Status: accepted
- Date: 2027-01-02

## Context

`pi-pretty-task` drove its settings page from a hand-written spec table and then moved to one JSON
Schema (`pretty-task.schema.json`) as the single source of truth (ADR-0079 in that repository).
That schema, its validation, layered resolution over env/project/agent/default and the document
editor are generic, while the rendering and key loop were still welded to the pretty-task panel.
Other Pi plugins (`pi-dual-mem` was inspected as a second shape: one file, flat keys, no env
layers, no JSON Schema) need the same settings plumbing without adopting pretty-task's layout.

## Decision

Create a standalone package `@mystery4f/pi-settings` in this repository. It carries the generic
parts and never leaks pretty-task concepts.

- **Package and entries.** `@mystery4f/pi-settings` exports the headless core; the subpath
  `@mystery4f/pi-settings/ui` exports the settings page view model, key reducer, line renderers,
  text helpers and theme contract. The UI entry does not depend on pretty-task's `PanelView`.
- **Settings section is caller-owned.** The schema passed in is the settings section fragment;
  document helpers take a JSON pointer (for example `/settings`, or `/` for root). The library
  must not assume a top-level `settings` key, so sibling sections such as `templates` and meta
  keys such as `$schema` survive writes.
- **Layers are caller-composed.** The caller supplies ordered layers (`env`, `project`, `agent`,
  or a single file layer). The library validates each value and appends schema defaults as the
  last layer. `x-env` is an optional annotation shown as provenance; nothing reads the
  environment itself.
- **Schema vocabulary.** Reuse the existing `x-` annotation names: `x-groups` at the root
  (`{ id, title, tab? }`), and `x-label`, `x-summary`, `x-group`, `x-control`, `x-env`,
  `x-reload`, `x-platform`, `x-error` on leaves. Nested properties flatten to dotted keys.
  Group order, headings and tab labels live in the schema so a settings page can be generated
  without a second table.
- **Validation.** Zero runtime dependencies; the package implements its own validator for the
  supported JSON Schema subset (`type`, `enum`, `default`, `minimum`, `maximum`, `minLength`,
  `maxLength`) instead of adding a TypeBox peer dependency.
- **Controls.** Built-in controls are `toggle`, `enum`, `number` and `text`. Host-specific
  controls such as `shortcut` are registered by the caller via `options.controls` and
  interaction maps. Pretty-specific semantics (shell pairing platform rules, env shadowing
  warnings, shortcut recording key handling) stay in the consumer adapter.
- **UI boundary.** The library provides a stateless view model, a pure key reducer and line
  renderers. The host owns the overlay frame, focus, scheduling, theme injection and actual file
  writes; reducer outputs are intents (`write`, `edit`, `capture`, `unset`, `exit`).
- **Scope of this round.** Only the library package, its tests, README and this ADR land here.
  Migrating `pi-pretty-task` to depend on the published package is a separate change after the
  first manual staged publish. `pi-dual-mem` is a design constraint only and is not modified.

## Consequences

- Any Pi plugin can describe settings in self-contained JSON Schema and get validation, layered
  provenance and a reusable TUI page without depending on pretty-task.
- The library stays dependency-free, at the cost of maintaining a small validator and renderer.
- First publish of a new scoped package needs manual staged publish approval; until then
  consumers keep their local code.
