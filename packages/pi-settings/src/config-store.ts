/**
 * Schema-driven storage for JSON configuration files: schema defaults, missing
 * default filling, full document validation, lock/backup/atomic writes and
 * draft load/save helpers. Business rules stay with the host.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */
import { readFileSync } from "node:fs";
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { JsonObject } from "./document.js";
import { atomicWrite, type FileLockOptions, withFileLock } from "./file-lock.js";
import type { JsonSchemaNode } from "./schema.js";

function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isMissingError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as NodeJS.ErrnoException).code === "ENOENT"
  );
}

function cloneJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneJson);
  if (isPlainObject(value)) {
    const copy: JsonObject = {};
    for (const [key, entry] of Object.entries(value)) copy[key] = cloneJson(entry);
    return copy;
  }
  return value;
}

function cloneObject(value: Readonly<JsonObject>): JsonObject {
  return cloneJson(value) as JsonObject;
}

function childPath(path: string, key: string): string {
  return path === "" ? key : `${path}.${key}`;
}

function itemPath(path: string, index: number): string {
  return path === "" ? `[${index}]` : `${path}[${index}]`;
}

function setDotted(target: JsonObject, dottedPath: string, value: unknown): void {
  const parts = dottedPath.split(".");
  let current = target;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const part = parts[index] as string;
    const existing = current[part];
    if (!isPlainObject(existing)) current[part] = {};
    current = current[part] as JsonObject;
  }
  current[parts[parts.length - 1] as string] = value;
}

export interface SchemaDefaultsOptions {
  /** Runtime-computed values by dot path; they replace schema defaults. */
  readonly overrides?: Readonly<Record<string, unknown>>;
}

function collectDefaults(schema: JsonSchemaNode): unknown {
  const hasDefault = Object.hasOwn(schema, "default");
  const base = hasDefault ? cloneJson(schema.default) : undefined;
  const properties = schema.properties;
  if (properties === undefined) return base;
  if (hasDefault && !isPlainObject(base)) return base;
  const result: JsonObject = isPlainObject(base) ? base : {};
  let hasValue = isPlainObject(base);
  for (const [key, child] of Object.entries(properties)) {
    if (Object.hasOwn(result, key)) continue;
    const value = collectDefaults(child);
    if (value !== undefined) {
      result[key] = value;
      hasValue = true;
    }
  }
  return hasValue ? result : undefined;
}

/** Collect schema defaults into a fresh document; `overrides` win by dot path. */
export function buildSchemaDefaults(
  schema: JsonSchemaNode,
  options: SchemaDefaultsOptions = {},
): JsonObject {
  const collected = collectDefaults(schema);
  const defaults = isPlainObject(collected) ? collected : {};
  for (const [path, value] of Object.entries(options.overrides ?? {})) {
    if (value !== undefined) setDotted(defaults, path, cloneJson(value));
  }
  return defaults;
}

export interface MergedDefaults {
  readonly document: JsonObject;
  /** Top-level keys added, or nested paths when an existing group gained keys. */
  readonly addedKeys: readonly string[];
}

function mergeDefaultsInto(
  target: Readonly<JsonObject>,
  defaults: Readonly<JsonObject>,
  prefix: string,
  added: string[],
): JsonObject {
  const result: JsonObject = {};
  for (const [key, value] of Object.entries(target)) result[key] = value;
  for (const [key, defaultValue] of Object.entries(defaults)) {
    const path = prefix === "" ? key : `${prefix}.${key}`;
    if (!Object.hasOwn(target, key)) {
      result[key] = cloneJson(defaultValue);
      added.push(path);
      continue;
    }
    const current = target[key];
    if (isPlainObject(current) && isPlainObject(defaultValue)) {
      result[key] = mergeDefaultsInto(current, defaultValue, path, added);
    }
  }
  return result;
}

/** Fill absent defaults without touching existing values, unknown keys or order. */
export function mergeMissingDefaults(
  document: Readonly<JsonObject>,
  defaults: Readonly<JsonObject>,
): MergedDefaults {
  const added: string[] = [];
  const merged = mergeDefaultsInto(document, defaults, "", added);
  return { document: merged, addedKeys: added };
}

export interface LeadingMetaResult {
  readonly document: JsonObject;
  readonly added: boolean;
}

/** Put one metadata key (such as `$schema`) first, keeping or replacing it. */
export function withLeadingMeta(
  document: Readonly<JsonObject>,
  metaKey: string,
  metaValue: unknown,
): LeadingMetaResult {
  const existing = document[metaKey];
  const added = typeof existing !== "string";
  const ordered: JsonObject = { [metaKey]: added ? metaValue : existing };
  for (const [key, value] of Object.entries(document)) {
    if (key !== metaKey) ordered[key] = value;
  }
  return { document: ordered, added };
}

export interface ConfigSchemaIssue {
  readonly path: string;
  readonly keyword: string;
  readonly message: string;
}

function schemaNode(value: unknown): JsonSchemaNode | undefined {
  return isPlainObject(value) ? (value as unknown as JsonSchemaNode) : undefined;
}

function matchesJsonType(type: string, value: unknown): boolean {
  switch (type) {
    case "boolean":
      return typeof value === "boolean";
    case "string":
      return typeof value === "string";
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "array":
      return Array.isArray(value);
    case "null":
      return value === null;
    case "object":
      return isPlainObject(value);
    default:
      return false;
  }
}

function jsonEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length && left.every((item, index) => jsonEqual(item, right[index]))
    );
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    return (
      leftKeys.length === rightKeys.length &&
      leftKeys.every((key) => Object.hasOwn(right, key) && jsonEqual(left[key], right[key]))
    );
  }
  return false;
}

function branchMatchesType(schema: JsonSchemaNode, value: unknown): boolean {
  const type = schema.type;
  if (type === undefined) return true;
  const types = typeof type === "string" ? [type] : [...type];
  return types.some((entry) => matchesJsonType(entry, value));
}

function validateSchemaNode(
  schema: JsonSchemaNode,
  value: unknown,
  path: string,
  issues: ConfigSchemaIssue[],
): void {
  const schemaType = schema.type;
  if (schemaType !== undefined) {
    const types = typeof schemaType === "string" ? [schemaType] : [...schemaType];
    if (!types.some((type) => matchesJsonType(type, value))) {
      issues.push({
        path,
        keyword: "type",
        message: `must be ${types.join(" | ")}`,
      });
      return;
    }
  }

  const oneOf = Array.isArray(schema.oneOf) ? schema.oneOf : undefined;
  if (oneOf !== undefined) {
    const results = oneOf.map((branch) => {
      const branchIssues: ConfigSchemaIssue[] = [];
      validateSchemaNode(branch, value, path, branchIssues);
      return branchIssues;
    });
    const validBranches = results.filter((entry) => entry.length === 0).length;
    if (validBranches === 0) {
      const preferred = oneOf.findIndex((branch) => branchMatchesType(branch, value));
      const selected = results[Math.max(preferred, 0)] ?? [];
      if (selected.length > 0) issues.push(...selected);
      else issues.push({ path, keyword: "oneOf", message: "must match exactly one schema" });
      return;
    }
    if (validBranches > 1) {
      issues.push({ path, keyword: "oneOf", message: "must match only one schema" });
      return;
    }
  }

  const anyOf = Array.isArray(schema.anyOf) ? schema.anyOf : undefined;
  if (anyOf !== undefined) {
    const valid = anyOf.some((branch) => {
      const branchIssues: ConfigSchemaIssue[] = [];
      validateSchemaNode(branch, value, path, branchIssues);
      return branchIssues.length === 0;
    });
    if (!valid) {
      issues.push({ path, keyword: "anyOf", message: "must match at least one schema" });
      return;
    }
  }

  const notSchema = schemaNode(schema.not);
  if (notSchema !== undefined) {
    const notIssues: ConfigSchemaIssue[] = [];
    validateSchemaNode(notSchema, value, path, notIssues);
    if (notIssues.length === 0) {
      issues.push({ path, keyword: "not", message: "must not match the excluded schema" });
    }
  }

  if (schema.enum !== undefined && !schema.enum.some((entry) => jsonEqual(entry, value))) {
    issues.push({
      path,
      keyword: "enum",
      message: `must be one of ${schema.enum.map((entry) => JSON.stringify(entry)).join(", ")}`,
    });
  }
  if (Object.hasOwn(schema, "const") && !jsonEqual(schema.const, value)) {
    issues.push({ path, keyword: "const", message: `must be ${JSON.stringify(schema.const)}` });
  }

  if (typeof value === "number") {
    const minimum = typeof schema.minimum === "number" ? schema.minimum : undefined;
    const maximum = typeof schema.maximum === "number" ? schema.maximum : undefined;
    if (minimum !== undefined && value < minimum) {
      issues.push({ path, keyword: "minimum", message: `must be >= ${minimum}` });
    }
    if (maximum !== undefined && value > maximum) {
      issues.push({ path, keyword: "maximum", message: `must be <= ${maximum}` });
    }
  }

  if (typeof value === "string" || Array.isArray(value)) {
    const minLength = typeof schema.minLength === "number" ? schema.minLength : undefined;
    const maxLength = typeof schema.maxLength === "number" ? schema.maxLength : undefined;
    if (minLength !== undefined && value.length < minLength) {
      issues.push({ path, keyword: "minLength", message: `must have at least ${minLength} items` });
    }
    if (maxLength !== undefined && value.length > maxLength) {
      issues.push({ path, keyword: "maxLength", message: `must have at most ${maxLength} items` });
    }
  }

  if (typeof value === "string") {
    const pattern = typeof schema.pattern === "string" ? schema.pattern : undefined;
    if (pattern !== undefined && !new RegExp(pattern).test(value)) {
      issues.push({ path, keyword: "pattern", message: `must match ${pattern}` });
    }
  }

  if (Array.isArray(value)) {
    const minItems = typeof schema.minItems === "number" ? schema.minItems : undefined;
    const maxItems = typeof schema.maxItems === "number" ? schema.maxItems : undefined;
    if (minItems !== undefined && value.length < minItems) {
      issues.push({ path, keyword: "minItems", message: `must have at least ${minItems} items` });
    }
    if (maxItems !== undefined && value.length > maxItems) {
      issues.push({ path, keyword: "maxItems", message: `must have at most ${maxItems} items` });
    }
    if (schema.uniqueItems === true) {
      for (let index = 0; index < value.length; index += 1) {
        for (let other = index + 1; other < value.length; other += 1) {
          if (jsonEqual(value[index], value[other])) {
            issues.push({
              path: itemPath(path, other),
              keyword: "uniqueItems",
              message: "must not repeat another item",
            });
            break;
          }
        }
      }
    }
    const items = schemaNode(schema.items);
    if (items !== undefined) {
      for (let index = 0; index < value.length; index += 1) {
        validateSchemaNode(items, value[index], itemPath(path, index), issues);
      }
    }
  }

  if (isPlainObject(value)) {
    const required = Array.isArray(schema.required)
      ? schema.required.filter((entry): entry is string => typeof entry === "string")
      : [];
    for (const key of required) {
      if (!Object.hasOwn(value, key)) {
        issues.push({
          path: childPath(path, key),
          keyword: "required",
          message: "is required",
        });
      }
    }
    const properties = isPlainObject(schema.properties)
      ? (schema.properties as Readonly<Record<string, JsonSchemaNode>>)
      : {};
    for (const [key, childSchema] of Object.entries(properties)) {
      if (Object.hasOwn(value, key)) {
        validateSchemaNode(childSchema, value[key], childPath(path, key), issues);
      }
    }
    const additional = schema.additionalProperties;
    if (additional === false || isPlainObject(additional)) {
      const additionalSchema = schemaNode(additional);
      for (const [key, entry] of Object.entries(value)) {
        if (Object.hasOwn(properties, key)) continue;
        const entryPath = childPath(path, key);
        if (additional === false) {
          issues.push({
            path: entryPath,
            keyword: "additionalProperties",
            message: "is not allowed",
          });
        } else if (additionalSchema !== undefined) {
          validateSchemaNode(additionalSchema, entry, entryPath, issues);
        }
      }
    }
    const propertyNames = schemaNode(schema.propertyNames);
    if (propertyNames !== undefined) {
      for (const key of Object.keys(value)) {
        validateSchemaNode(propertyNames, key, childPath(path, key), issues);
      }
    }
  }
}

/** Validate a JSON value against a schema node and return every known issue. */
export function validateSchemaDocument(
  schema: JsonSchemaNode,
  value: unknown,
): readonly ConfigSchemaIssue[] {
  const issues: ConfigSchemaIssue[] = [];
  validateSchemaNode(schema, value, "", issues);
  return issues;
}

export type ConfigFileFailureKind = "read" | "parse" | "shape";

export interface ConfigFileError {
  readonly kind: ConfigFileFailureKind;
  readonly message: string;
}

export interface LoadedConfigFile {
  readonly raw: string | undefined;
  readonly document: JsonObject;
  readonly state: "missing" | "empty" | "ok";
}

export type ConfigFileLoadResult =
  | { readonly ok: true; readonly value: LoadedConfigFile }
  | { readonly ok: false; readonly error: ConfigFileError };

function shapeError(parsed: unknown): ConfigFileError {
  const kind = Array.isArray(parsed) ? "array" : parsed === null ? "null" : typeof parsed;
  return { kind: "shape", message: `expected a JSON object, got ${kind}` };
}

function parseLoadedText(raw: string): ConfigFileLoadResult {
  if (raw.trim() === "") {
    return { ok: true, value: { raw, document: {}, state: "empty" } };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return { ok: false, error: { kind: "parse", message: errorMessage(error) } };
  }
  if (!isPlainObject(parsed)) {
    return { ok: false, error: shapeError(parsed) };
  }
  return { ok: true, value: { raw, document: parsed, state: "ok" } };
}

/** Read and parse a JSON object file without throwing. */
export async function loadConfigFile(configPath: string): Promise<ConfigFileLoadResult> {
  let raw: string;
  try {
    raw = await readFile(configPath, "utf8");
  } catch (error) {
    if (isMissingError(error)) {
      return { ok: true, value: { raw: undefined, document: {}, state: "missing" } };
    }
    return { ok: false, error: { kind: "read", message: errorMessage(error) } };
  }
  return parseLoadedText(raw);
}

/** Synchronous variant of `loadConfigFile`. */
export function loadConfigFileSync(configPath: string): ConfigFileLoadResult {
  let raw: string;
  try {
    raw = readFileSync(configPath, "utf8");
  } catch (error) {
    if (isMissingError(error)) {
      return { ok: true, value: { raw: undefined, document: {}, state: "missing" } };
    }
    return { ok: false, error: { kind: "read", message: errorMessage(error) } };
  }
  return parseLoadedText(raw);
}

export interface ConfigDraftOptions {
  readonly defaults?: Readonly<JsonObject>;
  readonly metaKey?: string;
  readonly metaValue?: unknown;
}

export interface ConfigDraft {
  readonly configPath: string;
  readonly document: JsonObject;
}

export type ConfigDraftLoadResult =
  | { readonly ok: true; readonly value: ConfigDraft }
  | { readonly ok: false; readonly error: ConfigFileError };

/** Load a draft with metadata first and missing schema defaults filled in memory. */
export async function loadConfigDraft(
  configPath: string,
  options: ConfigDraftOptions = {},
): Promise<ConfigDraftLoadResult> {
  const loaded = await loadConfigFile(configPath);
  if (!loaded.ok) return loaded;
  let document = cloneObject(loaded.value.document);
  if (options.metaKey !== undefined) {
    document = withLeadingMeta(document, options.metaKey, options.metaValue).document;
  }
  if (options.defaults !== undefined) {
    document = mergeMissingDefaults(document, options.defaults).document;
  }
  return { ok: true, value: { configPath, document } };
}

export interface ConfigWriteOutcomeValue {
  readonly backupPath?: string;
}

export type ConfigWriteOutcome =
  | { readonly ok: true; readonly value: ConfigWriteOutcomeValue }
  | {
      readonly ok: false;
      readonly error: ConfigFileError | { readonly kind: "write"; readonly message: string };
    };

export interface WriteConfigDocumentOptions {
  readonly raw?: string | undefined;
  readonly refusalSuffix?: string;
}

/** Back up an existing file and atomically write a new JSON object document. */
export async function writeConfigDocument(
  configPath: string,
  document: Readonly<JsonObject>,
  options: WriteConfigDocumentOptions = {},
): Promise<ConfigWriteOutcome> {
  const suffix = options.refusalSuffix ?? "The config file was not changed.";
  try {
    await mkdir(dirname(configPath), { recursive: true });
    let backupPath: string | undefined;
    if (options.raw !== undefined) {
      backupPath = `${configPath}.bak`;
      await copyFile(configPath, backupPath);
    }
    await atomicWrite(configPath, `${JSON.stringify(document, null, 2)}\n`);
    return {
      ok: true,
      value: backupPath === undefined ? {} : { backupPath },
    };
  } catch (error) {
    return {
      ok: false,
      error: {
        kind: "write",
        message: `Could not write ${configPath} (${errorMessage(error)}). ${suffix}`,
      },
    };
  }
}

function nothingWrittenMessage(configPath: string, error: ConfigFileError): string {
  if (error.kind === "read") {
    return `${configPath} could not be read (${error.message}). Nothing was written.`;
  }
  return `${configPath} is not a JSON object (${error.message}). Nothing was written.`;
}

export interface ConfigLockFunctions {
  readonly configLockPath: (configPath: string) => string;
  readonly withConfigLock: <T>(
    configPath: string,
    work: () => Promise<T>,
    options?: FileLockOptions,
  ) => Promise<T>;
}

/** Shared lock path for read-modify-write cycles on one config file. */
export function configLockPath(configPath: string): string {
  return `${resolve(configPath)}.lock`;
}

/** Run one config write while holding the config file's lock. */
export function withConfigLock<T>(
  configPath: string,
  work: () => Promise<T>,
  options?: FileLockOptions,
): Promise<T> {
  return withFileLock(configLockPath(configPath), work, {
    ...options,
    kind: "file",
    staleMs: options?.staleMs ?? 10_000,
  });
}

export interface FillConfigDefaultsOptions extends ConfigDraftOptions {
  readonly configPath: string;
  readonly defaults: Readonly<JsonObject>;
  readonly lockOptions?: FileLockOptions;
}

export interface FillConfigDefaultsResult {
  readonly configPath: string;
  readonly addedKeys: readonly string[];
  readonly backupPath?: string;
}

export type FillConfigDefaultsOutcome =
  | { readonly ok: true; readonly value: FillConfigDefaultsResult }
  | {
      readonly ok: false;
      readonly error: ConfigFileError | { readonly kind: "write"; readonly message: string };
    };

/** Add missing defaults to a config file under lock, preserving unknown content. */
export async function fillConfigFileDefaults(
  options: FillConfigDefaultsOptions,
): Promise<FillConfigDefaultsOutcome> {
  try {
    return await withConfigLock(
      options.configPath,
      async () => {
        const loaded = await loadConfigFile(options.configPath);
        if (!loaded.ok) {
          return {
            ok: false,
            error: {
              ...loaded.error,
              message: nothingWrittenMessage(options.configPath, loaded.error),
            },
          } as const;
        }
        let document = cloneObject(loaded.value.document);
        const addedKeys: string[] = [];
        if (options.metaKey !== undefined) {
          const meta = withLeadingMeta(document, options.metaKey, options.metaValue);
          document = meta.document;
          if (meta.added) addedKeys.push(options.metaKey);
        }
        const merged = mergeMissingDefaults(document, options.defaults);
        document = merged.document;
        addedKeys.push(...merged.addedKeys);
        if (addedKeys.length === 0) {
          return {
            ok: true,
            value: { configPath: options.configPath, addedKeys: [] },
          } as const;
        }
        const written = await writeConfigDocument(options.configPath, document, {
          raw: loaded.value.raw,
        });
        if (!written.ok) return written;
        return {
          ok: true,
          value: {
            configPath: options.configPath,
            addedKeys,
            ...(written.value.backupPath === undefined
              ? {}
              : { backupPath: written.value.backupPath }),
          },
        } as const;
      },
      options.lockOptions,
    );
  } catch (error) {
    return {
      ok: false,
      error: {
        kind: "write",
        message: `Could not write ${options.configPath} (${errorMessage(error)}). The config file was not changed.`,
      },
    };
  }
}

export interface SaveConfigFileOptions extends ConfigDraftOptions {
  readonly configPath: string;
  readonly document: Readonly<JsonObject>;
  /** Validation issues that block the write; empty means valid. */
  readonly validate?: (document: JsonObject) => readonly string[];
  readonly refusalSuffix?: string;
  readonly lockOptions?: FileLockOptions;
}

export interface SaveConfigFileResult {
  readonly changed: boolean;
  readonly backupPath?: string;
}

export type SaveConfigFileOutcome =
  | { readonly ok: true; readonly value: SaveConfigFileResult }
  | {
      readonly ok: false;
      readonly error:
        | ConfigFileError
        | {
            readonly kind: "validate";
            readonly message: string;
            readonly issues: readonly string[];
          }
        | { readonly kind: "write"; readonly message: string };
    };

/** Save one draft under lock with validation, byte comparison and backup. */
export async function saveConfigFile(
  options: SaveConfigFileOptions,
): Promise<SaveConfigFileOutcome> {
  const suffix = options.refusalSuffix ?? "The config file was not changed.";
  try {
    return await withConfigLock(
      options.configPath,
      async () => {
        const loaded = await loadConfigFile(options.configPath);
        if (!loaded.ok) {
          return {
            ok: false,
            error: {
              ...loaded.error,
              message: nothingWrittenMessage(options.configPath, loaded.error),
            },
          } as const;
        }
        let document = cloneObject(options.document);
        if (options.metaKey !== undefined) {
          document = withLeadingMeta(document, options.metaKey, options.metaValue).document;
        }
        const issues = options.validate?.(document) ?? [];
        if (issues.length > 0) {
          return {
            ok: false,
            error: {
              kind: "validate",
              issues,
              message: `Config validation failed:\n${issues.map((issue) => `- ${issue}`).join("\n")}\nNothing was written.`,
            },
          } as const;
        }
        const serialized = `${JSON.stringify(document, null, 2)}\n`;
        if (loaded.value.raw === serialized) {
          return { ok: true, value: { changed: false } } as const;
        }
        const written = await writeConfigDocument(options.configPath, document, {
          raw: loaded.value.raw,
          refusalSuffix: suffix,
        });
        if (!written.ok) return written;
        return {
          ok: true,
          value: {
            changed: true,
            ...(written.value.backupPath === undefined
              ? {}
              : { backupPath: written.value.backupPath }),
          },
        } as const;
      },
      options.lockOptions,
    );
  } catch (error) {
    return {
      ok: false,
      error: {
        kind: "write",
        message: `Could not write ${options.configPath} (${errorMessage(error)}). ${suffix}`,
      },
    };
  }
}
