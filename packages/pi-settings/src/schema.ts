/**
 * Reads one JSON Schema fragment into the descriptors a settings host needs:
 * groups, leaves (addressed by dotted key), platform filtering and per-leaf
 * value validation. Unknown `x-` annotations are ignored; annotations this
 * module understands are documented in the package README.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */

/** A JSON Schema object node, plus any `x-` annotations the host puts on it. */
export interface JsonSchemaNode {
  readonly type?: string | readonly string[];
  readonly properties?: Readonly<Record<string, JsonSchemaNode>>;
  readonly enum?: readonly unknown[];
  readonly default?: unknown;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly [key: string]: unknown;
}

/** Built-in controls every host accepts without registering extra names. */
export const BUILTIN_CONTROLS = ["toggle", "enum", "number", "text"] as const;

const SUPPORTED_TYPES = ["boolean", "string", "integer", "number", "array", "object"] as const;

/** One display group: a heading, its tab label and the leaves placed in it. */
export interface SettingGroup {
  readonly id: string;
  readonly title: string;
  readonly tab: string;
}

/** A settable leaf of the settings section, addressed by its dotted key. */
export interface SettingLeaf {
  readonly key: string;
  readonly label: string;
  readonly summary: string;
  readonly group: string;
  readonly control: string;
  /** Allowed values of a `toggle` or `enum`, in cycle order. */
  readonly values?: readonly unknown[];
  /** Frontend platform this leaf applies to (`"win32"` or `"posix"`). */
  readonly platform?: string;
  /** Environment variable that feeds this leaf, when the host reads one. */
  readonly env?: string;
  /** Whether a change takes effect only after a reload. */
  readonly reload: boolean;
  readonly default?: unknown;
  /** The sentence fragment a validation error uses (`must be …`). */
  readonly error?: string;
  /** The original schema node, kept for host-specific introspection. */
  readonly schema: JsonSchemaNode;
}

/** The parsed settings schema. */
export interface SettingsSchema {
  readonly groups: readonly SettingGroup[];
  readonly leaves: readonly SettingLeaf[];
  /** The leaf behind a dotted key; throws for keys the schema lacks. */
  leaf(key: string): SettingLeaf;
  leafOrUndefined(key: string): SettingLeaf | undefined;
}

export interface ReadSettingsSchemaOptions {
  /** Extra `x-control` names the host handles on its own (e.g. `shortcut`). */
  readonly controls?: readonly string[];
}

/** Why a value failed the leaf's schema. */
export type ValidationFailure =
  | { readonly reason: "type"; readonly expected: string }
  | { readonly reason: "enum"; readonly allowed: readonly unknown[] }
  | { readonly reason: "minimum"; readonly minimum: number }
  | { readonly reason: "maximum"; readonly maximum: number }
  | { readonly reason: "minLength"; readonly minLength: number }
  | { readonly reason: "maxLength"; readonly maxLength: number };

export type ValidationResult = { readonly ok: true } | ({ readonly ok: false } & ValidationFailure);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(node: JsonSchemaNode, key: string, context: string): string {
  const value = node[key];
  if (typeof value !== "string") throw new Error(`${context}: "${key}" must be a string`);
  return value;
}

function optionalString(node: JsonSchemaNode, key: string, context: string): string | undefined {
  const value = node[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new Error(`${context}: "${key}" must be a string`);
  return value;
}

function declaredTypes(node: JsonSchemaNode, context: string): readonly string[] {
  const type = node.type;
  if (type === undefined) return [];
  const types = typeof type === "string" ? [type] : Array.isArray(type) ? [...type] : null;
  if (types === null || types.some((entry) => typeof entry !== "string")) {
    throw new Error(`${context}: "type" must be a string or an array of strings`);
  }
  for (const entry of types) {
    if (!(SUPPORTED_TYPES as readonly string[]).includes(entry)) {
      throw new Error(`${context}: unsupported schema type "${entry}"`);
    }
  }
  return types;
}

function readGroups(root: JsonSchemaNode): readonly SettingGroup[] {
  const raw = root["x-groups"];
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('settings schema: root "x-groups" must be a non-empty array');
  }
  const seen = new Set<string>();
  const groups: SettingGroup[] = [];
  for (const entry of raw) {
    if (!isRecord(entry))
      throw new Error('settings schema: every "x-groups" entry must be an object');
    const id = entry.id;
    const title = entry.title;
    const tab = entry.tab ?? title;
    if (typeof id !== "string" || id.length === 0) {
      throw new Error('settings schema: every "x-groups" entry needs a non-empty string "id"');
    }
    if (typeof title !== "string" || title.length === 0) {
      throw new Error(`settings schema: group "${id}" needs a non-empty string "title"`);
    }
    if (typeof tab !== "string" || tab.length === 0) {
      throw new Error(`settings schema: group "${id}" needs a non-empty string "tab"`);
    }
    if (seen.has(id)) throw new Error(`settings schema: duplicate group id "${id}"`);
    seen.add(id);
    groups.push({ id, title, tab });
  }
  return groups;
}

function toLeaf(key: string, node: JsonSchemaNode, groupIds: ReadonlySet<string>): SettingLeaf {
  const context = `settings leaf "${key}"`;
  if (!isRecord(node)) throw new Error(`${context}: schema node must be an object`);
  declaredTypes(node, context);
  const label = requireString(node, "x-label", context);
  const summary = requireString(node, "x-summary", context);
  const group = requireString(node, "x-group", context);
  if (!groupIds.has(group)) {
    throw new Error(`${context}: x-group "${group}" is not declared in "x-groups"`);
  }
  const control = requireString(node, "x-control", context);
  const platform = optionalString(node, "x-platform", context);
  const env = optionalString(node, "x-env", context);
  const error = optionalString(node, "x-error", context);
  const reload = node["x-reload"];
  if (reload !== undefined && typeof reload !== "boolean") {
    throw new Error(`${context}: "x-reload" must be a boolean`);
  }
  let values: readonly unknown[] | undefined;
  if (node.enum !== undefined) {
    if (!Array.isArray(node.enum) || node.enum.length === 0) {
      throw new Error(`${context}: "enum" must be a non-empty array`);
    }
    values = [...node.enum];
  }
  return {
    key,
    label,
    summary,
    group,
    control,
    ...(values !== undefined ? { values } : {}),
    ...(platform !== undefined ? { platform } : {}),
    ...(env !== undefined ? { env } : {}),
    reload: reload === true,
    ...(node.default !== undefined ? { default: node.default } : {}),
    ...(error !== undefined ? { error } : {}),
    schema: node,
  };
}

function collectLeaves(
  properties: Readonly<Record<string, JsonSchemaNode>>,
  prefix: string,
  groupIds: ReadonlySet<string>,
  out: SettingLeaf[],
): void {
  for (const [name, node] of Object.entries(properties)) {
    if (!isRecord(node)) {
      throw new Error(`settings schema: property "${prefix}${name}" must be an object`);
    }
    const key = prefix === "" ? name : `${prefix}.${name}`;
    if (node.properties !== undefined) {
      if (!isRecord(node.properties)) {
        throw new Error(`settings schema: property "${key}" has a non-object "properties"`);
      }
      collectLeaves(node.properties, key, groupIds, out);
      continue;
    }
    out.push(toLeaf(key, node, groupIds));
  }
}

/**
 * Walk a settings section schema once. The schema is the section itself
 * (`properties` lists the settings keys), not the whole config document.
 */
export function readSettingsSchema(
  root: JsonSchemaNode,
  options: ReadSettingsSchemaOptions = {},
): SettingsSchema {
  if (!isRecord(root)) throw new Error("settings schema: root must be an object");
  const groups = readGroups(root);
  const groupIds = new Set(groups.map((group) => group.id));
  const controls = new Set<string>([...BUILTIN_CONTROLS, ...(options.controls ?? [])]);
  const properties = root.properties;
  if (!isRecord(properties)) {
    throw new Error('settings schema: root needs an object "properties"');
  }
  const leaves: SettingLeaf[] = [];
  collectLeaves(properties, "", groupIds, leaves);
  for (const leaf of leaves) {
    if (!controls.has(leaf.control)) {
      throw new Error(
        `settings leaf "${leaf.key}": unknown x-control "${leaf.control}" (register it in options.controls)`,
      );
    }
  }
  const byKey = new Map(leaves.map((leaf) => [leaf.key, leaf]));
  return {
    groups,
    leaves,
    leaf(key: string): SettingLeaf {
      const leaf = byKey.get(key);
      if (leaf === undefined)
        throw new Error(`no setting leaf for "${key}" in the settings schema`);
      return leaf;
    },
    leafOrUndefined(key: string): SettingLeaf | undefined {
      return byKey.get(key);
    },
  };
}

function matchesType(type: string, value: unknown): boolean {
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
    case "object":
      return isRecord(value);
    default:
      return false;
  }
}

/**
 * Check one value against the leaf's own schema constraints: type, enum,
 * minimum/maximum and minLength/maxLength. Cross-key rules stay with the host.
 */
export function validateSettingValue(leaf: SettingLeaf, value: unknown): ValidationResult {
  const schema = leaf.schema;
  if (schema.type !== undefined) {
    const types = typeof schema.type === "string" ? [schema.type] : [...schema.type];
    if (!types.some((type) => matchesType(type, value))) {
      return { ok: false, reason: "type", expected: types.join(" | ") };
    }
  }
  if (schema.enum !== undefined && !schema.enum.includes(value)) {
    return { ok: false, reason: "enum", allowed: [...schema.enum] };
  }
  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) {
      return { ok: false, reason: "minimum", minimum: schema.minimum };
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      return { ok: false, reason: "maximum", maximum: schema.maximum };
    }
  }
  if (typeof value === "string" || Array.isArray(value)) {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      return { ok: false, reason: "minLength", minLength: schema.minLength };
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      return { ok: false, reason: "maxLength", maxLength: schema.maxLength };
    }
  }
  return { ok: true };
}

export function isValidSettingValue(leaf: SettingLeaf, value: unknown): boolean {
  return validateSettingValue(leaf, value).ok;
}

/**
 * Whether a leaf applies to the host platform. `"win32"` matches only
 * `win32`, `"posix"` matches anything else, and any other tag compares equal.
 */
export function leafAppliesToPlatform(leaf: SettingLeaf, platform: string): boolean {
  if (leaf.platform === undefined) return true;
  if (leaf.platform === "win32") return platform === "win32";
  if (leaf.platform === "posix") return platform !== "win32";
  return leaf.platform === platform;
}
