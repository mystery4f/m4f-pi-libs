# ADR 0003: Schema-driven config files, defaults and validation

- Status: accepted
- Date: 2027-01-02
- Supersedes part of ADR 0002: generic JSON config file loading, default filling, validation and atomic persistence now live in the library; the host keeps only business rules.

## Context

`pi-dual-mem` still owned a hand-written field catalog (`config-catalog.ts`), a 1000-line resolver, and a 500-line writer duplicating generic JSON config behavior already described by `pi-dual-mem.schema.json`. Another settings consumer would copy the same lock, corrupt-file fallback, schema-default filling, backup and atomic-write code.

## Decision

Extend `@mystery4f/pi-settings` with a schema-driven storage layer:

- **Defaults.** `buildSchemaDefaults(schema, { overrides })` collects JSON Schema `default` values and applies dot-path overrides for values a host computes at runtime. `mergeMissingDefaults(document, defaults)` returns a cloned document plus the added top-level paths, preserving existing values, unknown keys and order.
- **Validation.** `validateSchemaDocument(schema, value)` checks type, enum, bounds, string/array limits, objects (`required`, `properties`, `additionalProperties`, `propertyNames`) and combinators (`oneOf`, `anyOf`, `not`), returning structured issues with dotted paths.
- **Config files.** `loadConfigFile` / `loadConfigFileSync` return structured missing/empty/parse/shape/read failures without throwing. `loadConfigDraft`, `fillConfigFileDefaults`, `saveConfigFile` and `writeConfigDocument` own meta-key ordering, default filling, byte comparison, backup, atomic replace and validation refusal. Locks and temp-file writes move from hosts to `file-lock.ts` (`withFileLock`, `withConfigLock`, `configLockPath`, `atomicWrite`).
- **Boundary.** Generic file format, schema metadata and persistence rules belong to the library. Business operations (domain CRUD, project-layer key restrictions, detector and alias semantics, warning text and settings panel hooks) stay in the host. A host's schema is the single source for defaults, enums and ranges; a hand-maintained parallel catalog is removed.

## Consequences

- Config file behavior is tested once in the library and reused by every settings consumer.
- `pi-dual-mem` keeps its compatibility contract (messages, warnings, backup location, `$schema` ordering) as a thin adapter over the library.
- The package stays host-agnostic and dependency-free; file I/O is Node 22 standard library.
