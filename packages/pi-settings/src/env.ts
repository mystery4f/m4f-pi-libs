/**
 * Schema-driven environment layer: parses raw environment strings for leaves
 * annotated with `x-env` and reports host-ready messages.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */
import type { SettingLeaf, SettingsSchema } from "./schema.js";
import { leafAppliesToPlatform, validateSettingValue } from "./schema.js";

export interface EnvValueIssue {
  readonly key: string;
  readonly env: string;
  readonly raw: string;
  readonly message: string;
}

export type EnvValueResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly message: string };

export interface ReadEnvLayerOptions {
  /** Environment map to read; defaults to `process.env`. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** When set, leaves whose `x-platform` does not match are skipped. */
  readonly platform?: string;
  /** When set, only these leaf keys are read, in schema order. */
  readonly keys?: readonly string[];
}

export interface ParsedEnvLayer {
  /** Accepted values keyed by dotted leaf key. */
  readonly values: Record<string, unknown>;
  readonly issues: EnvValueIssue[];
}

const SCALAR_TYPES: ReadonlySet<string> = new Set(["boolean", "string", "integer", "number"]);

function invalidValueMessage(leaf: SettingLeaf, raw: string): string {
  const label = leaf.env ?? leaf.key;
  return `${label} ${leaf.error ?? "is invalid"}; received ${JSON.stringify(raw)}`;
}

/**
 * Parse one raw environment string for a schema leaf. Never throws; scalar
 * leaves are checked against their type, enum and range constraints, while
 * non-scalar leaves (array, object, null) are refused.
 */
export function parseEnvValue(leaf: SettingLeaf, raw: string): EnvValueResult {
  const label = leaf.env ?? leaf.key;
  const declared = leaf.schema.type;
  const types =
    declared === undefined ? [] : typeof declared === "string" ? [declared] : [...declared];
  if (types.length === 0 || types.some((type) => !SCALAR_TYPES.has(type))) {
    return { ok: false, message: `${label} cannot feed non-scalar setting "${leaf.key}"` };
  }

  if (types.includes("integer") || types.includes("number")) {
    if (raw.trim() === "") return { ok: false, message: invalidValueMessage(leaf, raw) };
    const value = Number(raw);
    const numericOk = types.includes("integer")
      ? Number.isSafeInteger(value)
      : Number.isFinite(value);
    if (!numericOk) return { ok: false, message: invalidValueMessage(leaf, raw) };
    const result = validateSettingValue(leaf, value);
    if (!result.ok) return { ok: false, message: invalidValueMessage(leaf, raw) };
    return { ok: true, value };
  }

  if (types.includes("boolean")) {
    if (raw === "true") return { ok: true, value: true };
    if (raw === "false") return { ok: true, value: false };
    return {
      ok: false,
      message: `${label} must be true or false; received ${JSON.stringify(raw)}`,
    };
  }

  const value = raw;
  const result = validateSettingValue(leaf, value);
  if (!result.ok) {
    if (result.reason === "enum" && leaf.values !== undefined) {
      return {
        ok: false,
        message: `${label} does not accept ${JSON.stringify(raw)}; it is one of: ${leaf.values.map(String).join(", ")}`,
      };
    }
    return { ok: false, message: invalidValueMessage(leaf, raw) };
  }
  return { ok: true, value };
}

/**
 * Read every `x-env` leaf from the environment map in schema order. Missing
 * variables are skipped, accepted values land under their dotted leaf key and
 * rejected values become issues. Bad values never throw.
 */
export function readEnvLayer(
  schema: SettingsSchema,
  options: ReadEnvLayerOptions = {},
): ParsedEnvLayer {
  const env = options.env ?? process.env;
  const keyFilter = options.keys === undefined ? undefined : new Set(options.keys);
  const values: Record<string, unknown> = {};
  const issues: EnvValueIssue[] = [];
  for (const leaf of schema.leaves) {
    if (leaf.env === undefined) continue;
    if (options.platform !== undefined && !leafAppliesToPlatform(leaf, options.platform)) continue;
    if (keyFilter !== undefined && !keyFilter.has(leaf.key)) continue;
    const raw = env[leaf.env];
    if (typeof raw !== "string") continue;
    const result = parseEnvValue(leaf, raw);
    if (result.ok) {
      values[leaf.key] = result.value;
    } else {
      issues.push({ key: leaf.key, env: leaf.env, raw, message: result.message });
    }
  }
  return { values, issues };
}
