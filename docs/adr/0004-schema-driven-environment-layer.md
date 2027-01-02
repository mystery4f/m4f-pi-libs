# ADR 0004: Schema-driven environment layer

- Status: accepted
- Date: 2027-01-02
- Extends ADR 0003. Supersedes nothing.

## Context

Hosts such as `pi-pretty-task` map environment variables to schema leaves by hand: parse an integer or boolean, reject blank or misspelled values, apply the leaf's bounds, and craft an error message for each variable. That code duplicates the schema's types, enums and ranges and drifts whenever a leaf changes. The schema already declares which variable feeds a leaf through `x-env`, so the generic parsing and message shaping can live in the library.

## Decision

Extend `@mystery4f/pi-settings` with a schema-driven environment layer:

- **Declaration.** `x-env` on a schema leaf names its environment variable; `leaf.env` carries it. A leaf without `x-env` never reads the environment.
- **Value parsing.** `parseEnvValue(leaf, raw)` parses one raw string by the leaf's scalar type and constraints: blank or non-numeric input fails instead of becoming `0`, integers must be safe integers, numbers must be finite, booleans accept exactly `true` and `false`, strings pass through and are checked against enum and length limits. Non-scalar leaves (array, object, null) are refused because one environment string cannot carry them.
- **Messages.** Failures carry host-ready sentences labelled by the environment variable name (or the leaf key when no `x-env` is present), using `x-error` when declared and listing allowed enum values on an enum mismatch.
- **Layer reading.** `readEnvLayer(schema, options)` walks schema leaves in schema order, reads each declared variable, stores accepted values under dotted leaf keys and collects failures as `EnvValueIssue` entries. It never throws for bad values. Callers may pass their own `env` map, filter by `platform` through `x-platform`, or restrict reading to a `keys` list so platform-specific and cross-key leaves stay on host code.
- **Boundary.** The library owns raw string parsing, single-leaf constraints and default messages. The host still owns which keys exist, unknown-key policy (for example a prefix), cross-key rules (shell/path pairing, platform exclusivity, path probing) and whether to throw or warn.

## Consequences

- Hosts replace hand-written environment parsing and bounds checks with one `readEnvLayer` call plus host-specific rules.
- Environment messages stay consistent with schema constraints and `x-error` fragments without a per-host catalog.
- The package stays host-agnostic and dependency-free; the environment map defaults to `process.env`.
