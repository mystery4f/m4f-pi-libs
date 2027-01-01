/**
 * JSON document helpers for a settings file: read and replace one section by
 * RFC 6901 JSON Pointer while keeping sibling keys, and set or remove one
 * dotted leaf inside a section object.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */

export type JsonObject = Record<string, unknown>;

function isRecord(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Split a JSON Pointer into unescaped reference tokens. */
export function parseJsonPointer(pointer: string): readonly string[] {
  if (pointer === "") return [];
  if (!pointer.startsWith("/")) {
    throw new Error(`invalid JSON pointer "${pointer}": must be empty or start with "/"`);
  }
  return pointer
    .slice(1)
    .split("/")
    .map((token) => token.replaceAll("~1", "/").replaceAll("~0", "~"));
}

/** Read the value at a JSON Pointer; `undefined` when any step is missing. */
export function getAtPointer(document: unknown, pointer = ""): unknown {
  let current: unknown = document;
  for (const token of parseJsonPointer(pointer)) {
    if (!isRecord(current) || !Object.hasOwn(current, token)) return undefined;
    current = current[token];
  }
  return current;
}

export interface SetAtPointerOptions {
  /** Root key placed first, e.g. `"$schema"` for a settings file. */
  readonly metaKey?: string;
  readonly metaValue?: unknown;
}

function withMetaFirst(object: JsonObject, metaKey: string, metaValue: unknown): JsonObject {
  const rest: JsonObject = {};
  for (const [key, value] of Object.entries(object)) {
    if (key !== metaKey) rest[key] = value;
  }
  return { [metaKey]: metaValue, ...rest };
}

/**
 * Return a copy of `document` with the value at `pointer` replaced (or
 * created). Sibling keys and their order survive. When `metaKey` is given it
 * is written as the first root key.
 */
export function setAtPointer(
  document: Readonly<JsonObject>,
  pointer: string,
  value: unknown,
  options: SetAtPointerOptions = {},
): JsonObject {
  if (!isRecord(document)) throw new Error("settings document must be an object");
  const tokens = parseJsonPointer(pointer);
  let result: JsonObject;
  if (tokens.length === 0) {
    if (!isRecord(value)) throw new Error("a root section value must be an object");
    result = { ...value };
  } else {
    const root: JsonObject = { ...document };
    let cursor = root;
    for (let index = 0; index < tokens.length - 1; index += 1) {
      const token = tokens[index] ?? "";
      const existing = cursor[token];
      if (existing === undefined) {
        const created: JsonObject = {};
        cursor[token] = created;
        cursor = created;
      } else if (isRecord(existing)) {
        const cloned: JsonObject = { ...existing };
        cursor[token] = cloned;
        cursor = cloned;
      } else {
        throw new Error(`cannot descend ${pointer}: "${token}" is not an object`);
      }
    }
    cursor[tokens[tokens.length - 1] ?? ""] = value;
    result = root;
  }
  if (options.metaKey !== undefined) {
    result = withMetaFirst(result, options.metaKey, options.metaValue);
  }
  return result;
}

/**
 * Set one dotted leaf (`"shortcuts.tasks"`) in a section object, creating
 * intermediate group objects as needed. Returns a new section object.
 */
export function setSettingValue(
  section: Readonly<JsonObject>,
  key: string,
  value: unknown,
): JsonObject {
  const segments = key.split(".");
  const head = segments[0] ?? "";
  const result: JsonObject = { ...section };
  if (segments.length === 1) {
    result[head] = value;
    return result;
  }
  let cursor: JsonObject = result;
  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index] ?? "";
    const existing = cursor[segment];
    if (!isRecord(existing)) {
      if (existing !== undefined) {
        throw new Error(`cannot set "${key}": "${segment}" is not an object`);
      }
      const created: JsonObject = {};
      cursor[segment] = created;
      cursor = created;
      continue;
    }
    const cloned: JsonObject = { ...existing };
    cursor[segment] = cloned;
    cursor = cloned;
  }
  cursor[segments[segments.length - 1] ?? ""] = value;
  return result;
}

/**
 * Remove one dotted leaf from a section object. Missing paths are a no-op and
 * a group object left empty by the removal is pruned. Returns a new object.
 */
export function removeSettingValue(section: Readonly<JsonObject>, key: string): JsonObject {
  const segments = key.split(".");
  const result: JsonObject = { ...section };
  if (segments.length === 1) {
    delete result[segments[0] ?? ""];
    return result;
  }
  const parents: Array<{ parent: JsonObject; token: string }> = [];
  let cursor: JsonObject = result;
  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index] ?? "";
    const existing = cursor[segment];
    if (!isRecord(existing)) return result;
    const cloned: JsonObject = { ...existing };
    cursor[segment] = cloned;
    parents.push({ parent: cursor, token: segment });
    cursor = cloned;
  }
  delete cursor[segments[segments.length - 1] ?? ""];
  for (let index = parents.length - 1; index >= 0; index -= 1) {
    const entry = parents[index];
    if (entry === undefined) continue;
    const node = entry.parent[entry.token];
    if (isRecord(node) && Object.keys(node).length === 0) delete entry.parent[entry.token];
    else break;
  }
  return result;
}
