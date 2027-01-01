/**
 * Reads one JSON Schema fragment into the descriptors a settings host needs:
 * groups, root entries (leaves and collections), leaves (addressed by dotted
 * key), platform filtering and per-leaf value validation. Unknown `x-`
 * annotations are ignored; annotations this module understands are documented
 * in the package README.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */

/** A JSON Schema object node, plus any `x-` annotations the host puts on it. */
export interface JsonSchemaNode {
  readonly type?: string | readonly string[];
  readonly properties?: Readonly<Record<string, JsonSchemaNode>>;
  readonly additionalProperties?: JsonSchemaNode | boolean;
  readonly items?: JsonSchemaNode;
  readonly oneOf?: readonly JsonSchemaNode[];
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

/** Container controls the schema reader recognises itself. */
export const CONTAINER_CONTROLS = ["list", "map", "object", "checklist"] as const;
export type ContainerControl = (typeof CONTAINER_CONTROLS)[number];

const SUPPORTED_TYPES = [
  "boolean",
  "string",
  "integer",
  "number",
  "array",
  "object",
  "null",
] as const;

/** Validates a raw edit string; returns an error sentence or `undefined`. */
export type SettingValidator = (value: string) => string | undefined;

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
  /** Display position among its siblings; undefined keeps schema order. */
  readonly order?: number;
  /** Whether an empty text value removes the key instead of failing. */
  readonly optional?: boolean;
  /** Host-supplied edit validator resolved from `x-validate`. */
  readonly validate?: SettingValidator;
  /** Message shown when an enum edit needs the parent value first. */
  readonly requiresParentMessage?: string;
  /** The original schema node, kept for host-specific introspection. */
  readonly schema: JsonSchemaNode;
}

/** A collection leaf: list, keyed map, nullable/nested object or checklist. */
export interface SettingCollection {
  readonly kind: "collection";
  readonly key: string;
  readonly label: string;
  readonly summary: string;
  readonly group: string;
  readonly control: ContainerControl;
  readonly title: string;
  readonly order?: number;
  readonly schema: JsonSchemaNode;
  readonly optional: boolean;
  readonly nullable: boolean;
  readonly removeWhenEmpty: boolean;
  readonly fieldSummary: "join" | "count";
  readonly values?: readonly unknown[];
  readonly itemValidator?: SettingValidator;
  readonly keyValidator?: SettingValidator;
  readonly valueValidator?: SettingValidator;
  readonly itemNoun?: string;
  readonly entrySummaryField?: string;
  readonly addTemplate?: unknown;
  readonly fields?: readonly SettingNode[];
}

export type SettingNode = SettingLeaf | SettingCollection;

export function isSettingCollection(node: SettingNode): node is SettingCollection {
  return (node as SettingCollection).kind === "collection";
}

/** The parsed settings schema. */
export interface SettingsSchema {
  readonly groups: readonly SettingGroup[];
  /** Root panel entries: flattened leaves and collections in display order. */
  readonly entries: readonly SettingNode[];
  readonly leaves: readonly SettingLeaf[];
  /** The leaf behind a dotted key; throws for keys the schema lacks. */
  leaf(key: string): SettingLeaf;
  leafOrUndefined(key: string): SettingLeaf | undefined;
  /** Any descriptor by key, including nested object and collection children. */
  node(key: string): SettingNode;
  nodeOrUndefined(key: string): SettingNode | undefined;
}

export interface ReadSettingsSchemaOptions {
  /** Extra `x-control` names the host handles on its own (e.g. `shortcut`). */
  readonly controls?: readonly string[];
  /** Validator functions named by `x-validate`, `x-item-validator`, etc. */
  readonly validators?: Readonly<Record<string, SettingValidator>>;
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

interface ParseContext {
  readonly groupIds: ReadonlySet<string>;
  readonly controls: ReadonlySet<string>;
  readonly options: ReadSettingsSchemaOptions;
}

interface InheritedAnnotations {
  readonly group: string;
  readonly summary: string;
}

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

function optionalBoolean(node: JsonSchemaNode, key: string, context: string): boolean | undefined {
  const value = node[key];
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new Error(`${context}: "${key}" must be a boolean`);
  return value;
}

function optionalNumber(node: JsonSchemaNode, key: string, context: string): number | undefined {
  const value = node[key];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${context}: "${key}" must be a number`);
  }
  return value;
}

function readValidator(
  node: JsonSchemaNode,
  key: string,
  context: string,
  validators: Readonly<Record<string, SettingValidator>> | undefined,
): SettingValidator | undefined {
  const name = optionalString(node, key, context);
  if (name === undefined) return undefined;
  const validator = validators?.[name];
  if (typeof validator !== "function") {
    throw new Error(`${context}: unknown validator "${name}" (register it in options.validators)`);
  }
  return validator;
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

function sortByOrder<T extends { readonly order?: number }>(items: readonly T[]): T[] {
  if (!items.some((item) => item.order !== undefined)) return [...items];
  return [...items].sort(
    (left, right) =>
      (left.order ?? Number.MAX_SAFE_INTEGER) - (right.order ?? Number.MAX_SAFE_INTEGER),
  );
}

function groupAnnotation(
  node: JsonSchemaNode,
  groupIds: ReadonlySet<string>,
  context: string,
  inherited: InheritedAnnotations | undefined,
): string {
  const group = optionalString(node, "x-group", context) ?? inherited?.group;
  if (group === undefined) throw new Error(`${context}: "x-group" must be a string`);
  if (!groupIds.has(group)) {
    throw new Error(`${context}: x-group "${group}" is not declared in "x-groups"`);
  }
  return group;
}

function summaryAnnotation(
  node: JsonSchemaNode,
  context: string,
  inherited: InheritedAnnotations | undefined,
): string {
  const summary = optionalString(node, "x-summary", context) ?? inherited?.summary;
  if (summary === undefined) throw new Error(`${context}: "x-summary" must be a string`);
  return summary;
}

function toLeaf(
  key: string,
  node: JsonSchemaNode,
  contextInfo: ParseContext,
  inherited: InheritedAnnotations | undefined,
): SettingLeaf {
  const context = `settings leaf "${key}"`;
  if (!isRecord(node)) throw new Error(`${context}: schema node must be an object`);
  declaredTypes(node, context);
  const label = requireString(node, "x-label", context);
  const summary = summaryAnnotation(node, context, inherited);
  const group = groupAnnotation(node, contextInfo.groupIds, context, inherited);
  const control = requireString(node, "x-control", context);
  const platform = optionalString(node, "x-platform", context);
  const env = optionalString(node, "x-env", context);
  const error = optionalString(node, "x-error", context);
  const order = optionalNumber(node, "x-order", context);
  const optional = optionalBoolean(node, "x-optional", context);
  const requiresParentMessage = optionalString(node, "x-needs-parent", context);
  const validate = readValidator(node, "x-validate", context, contextInfo.options.validators);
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
    ...(order !== undefined ? { order } : {}),
    ...(optional !== undefined ? { optional } : {}),
    ...(validate !== undefined ? { validate } : {}),
    ...(requiresParentMessage !== undefined ? { requiresParentMessage } : {}),
    schema: node,
  };
}

function collectionBase(
  key: string,
  node: JsonSchemaNode,
  control: ContainerControl,
  contextInfo: ParseContext,
  inherited: InheritedAnnotations | undefined,
): SettingCollection {
  const context = `settings collection "${key}"`;
  declaredTypes(node, context);
  const label = requireString(node, "x-label", context);
  const summary = summaryAnnotation(node, context, inherited);
  const group = groupAnnotation(node, contextInfo.groupIds, context, inherited);
  const title = optionalString(node, "x-title", context) ?? label;
  const order = optionalNumber(node, "x-order", context);
  const optional = optionalBoolean(node, "x-optional", context) ?? false;
  const removeWhenEmpty = optionalBoolean(node, "x-remove-when-empty", context) ?? false;
  const fieldSummaryRaw = optionalString(node, "x-field-summary", context);
  if (fieldSummaryRaw !== undefined && fieldSummaryRaw !== "join" && fieldSummaryRaw !== "count") {
    throw new Error(`${context}: "x-field-summary" must be "join" or "count"`);
  }
  return {
    kind: "collection",
    key,
    label,
    summary,
    group,
    control,
    title,
    ...(order !== undefined ? { order } : {}),
    schema: node,
    optional,
    nullable: false,
    removeWhenEmpty,
    fieldSummary: fieldSummaryRaw ?? "join",
  };
}

function parseListItem(
  key: string,
  node: JsonSchemaNode,
  contextInfo: ParseContext,
  inherited: InheritedAnnotations | undefined,
): SettingCollection {
  const context = `settings collection "${key}"`;
  if (!isRecord(node.items)) throw new Error(`${context}: list needs an "items" schema`);
  declaredTypes(node.items, `${context} items`);
  const base = collectionBase(key, node, "list", contextInfo, inherited);
  const itemValidator = readValidator(
    node,
    "x-item-validator",
    context,
    contextInfo.options.validators,
  );
  return {
    ...base,
    ...(itemValidator !== undefined ? { itemValidator } : {}),
  };
}

function parseChecklistItem(
  key: string,
  node: JsonSchemaNode,
  contextInfo: ParseContext,
  inherited: InheritedAnnotations | undefined,
): SettingCollection {
  const context = `settings collection "${key}"`;
  if (!isRecord(node.items)) throw new Error(`${context}: checklist needs an "items" schema`);
  declaredTypes(node.items, `${context} items`);
  const raw = node.items.enum;
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(`${context}: checklist needs a non-empty "items.enum" array`);
  }
  const base = collectionBase(key, node, "checklist", contextInfo, inherited);
  return { ...base, values: [...raw] };
}

function parseObjectBranch(
  key: string,
  node: JsonSchemaNode,
): { branch: JsonSchemaNode; nullable: boolean } {
  const context = `settings collection "${key}"`;
  let nullable = false;
  let branch: JsonSchemaNode | undefined;
  if (Array.isArray(node.oneOf)) {
    for (const candidate of node.oneOf) {
      if (!isRecord(candidate)) continue;
      const types = declaredTypes(candidate, context);
      if (types.includes("null")) nullable = true;
      if (types.includes("object") || candidate.properties !== undefined) branch = candidate;
    }
    if (branch === undefined) throw new Error(`${context}: object oneOf has no object branch`);
  } else {
    branch = node;
  }
  return { branch, nullable };
}

function parseObjectFields(
  key: string,
  properties: Readonly<Record<string, JsonSchemaNode>>,
  contextInfo: ParseContext,
  inherited: InheritedAnnotations,
): readonly SettingNode[] {
  const fields: SettingNode[] = [];
  for (const [name, child] of Object.entries(properties)) {
    if (!isRecord(child)) {
      throw new Error(`settings schema: property "${key}.${name}" must be an object`);
    }
    if (child["x-hidden"] === true) continue;
    fields.push(parseNode(`${key}.${name}`, child, contextInfo, inherited));
  }
  return sortByOrder(fields);
}

function parseObjectItem(
  key: string,
  node: JsonSchemaNode,
  contextInfo: ParseContext,
  inherited: InheritedAnnotations | undefined,
): SettingCollection {
  const context = `settings collection "${key}"`;
  const { branch, nullable } = parseObjectBranch(key, node);
  if (!isRecord(branch.properties)) {
    throw new Error(`${context}: object needs a "properties" object`);
  }
  const base = collectionBase(key, node, "object", contextInfo, inherited);
  const fields = parseObjectFields(key, branch.properties, contextInfo, {
    group: base.group,
    summary: base.summary,
  });
  return { ...base, nullable, fields };
}

function parseMapItem(
  key: string,
  node: JsonSchemaNode,
  contextInfo: ParseContext,
  inherited: InheritedAnnotations | undefined,
): SettingCollection {
  const context = `settings collection "${key}"`;
  const additional = node.additionalProperties;
  if (!isRecord(additional)) {
    throw new Error(`${context}: map needs an object "additionalProperties" schema`);
  }
  const declared = declaredTypes(additional, `${context} value`);
  const base = collectionBase(key, node, "map", contextInfo, inherited);
  const keyValidator = readValidator(
    node,
    "x-key-validator",
    context,
    contextInfo.options.validators,
  );
  const valueValidator = readValidator(
    node,
    "x-value-validator",
    context,
    contextInfo.options.validators,
  );
  const itemNoun = optionalString(node, "x-item-noun", context);
  const entrySummaryField = optionalString(node, "x-entry-summary-field", context);
  const addTemplate = node["x-add-template"];
  if (addTemplate !== undefined && !isRecord(addTemplate)) {
    throw new Error(`${context}: "x-add-template" must be an object`);
  }
  let fields: readonly SettingNode[] | undefined;
  if (additional.properties !== undefined) {
    if (!isRecord(additional.properties)) {
      throw new Error(`${context}: map entry "properties" must be an object`);
    }
    fields = parseObjectFields(`${key}.*`, additional.properties, contextInfo, {
      group: base.group,
      summary: base.summary,
    });
  } else if (declared.length === 0) {
    throw new Error(`${context}: map value schema needs a "type" or "properties"`);
  }
  return {
    ...base,
    ...(keyValidator !== undefined ? { keyValidator } : {}),
    ...(valueValidator !== undefined ? { valueValidator } : {}),
    ...(itemNoun !== undefined ? { itemNoun } : {}),
    ...(entrySummaryField !== undefined ? { entrySummaryField } : {}),
    ...(addTemplate !== undefined ? { addTemplate } : {}),
    ...(fields !== undefined ? { fields } : {}),
  };
}

function parseNode(
  key: string,
  node: JsonSchemaNode,
  contextInfo: ParseContext,
  inherited: InheritedAnnotations | undefined,
): SettingNode {
  const context = `settings leaf "${key}"`;
  if (!isRecord(node)) throw new Error(`${context}: schema node must be an object`);
  const control = requireString(node, "x-control", context);
  switch (control) {
    case "list":
      return parseListItem(key, node, contextInfo, inherited);
    case "map":
      return parseMapItem(key, node, contextInfo, inherited);
    case "object":
      return parseObjectItem(key, node, contextInfo, inherited);
    case "checklist":
      return parseChecklistItem(key, node, contextInfo, inherited);
    default:
      return toLeaf(key, node, contextInfo, inherited);
  }
}

function collectRootProperties(
  properties: Readonly<Record<string, JsonSchemaNode>>,
  prefix: string,
  contextInfo: ParseContext,
  entries: SettingNode[],
): void {
  for (const [name, node] of Object.entries(properties)) {
    if (!isRecord(node)) {
      throw new Error(`settings schema: property "${prefix}${name}" must be an object`);
    }
    if (node["x-hidden"] === true) continue;
    const key = prefix === "" ? name : `${prefix}.${name}`;
    if (node["x-control"] === undefined && node.properties !== undefined) {
      if (!isRecord(node.properties)) {
        throw new Error(`settings schema: property "${key}" has a non-object "properties"`);
      }
      collectRootProperties(node.properties, key, contextInfo, entries);
      continue;
    }
    entries.push(parseNode(key, node, contextInfo, undefined));
  }
}

function registerNodes(node: SettingNode, nodes: Map<string, SettingNode>): void {
  nodes.set(node.key, node);
  if (isSettingCollection(node) && node.fields !== undefined) {
    for (const child of node.fields) registerNodes(child, nodes);
  }
}

function collectLeavesFromNode(node: SettingNode, out: SettingLeaf[]): void {
  if (!isSettingCollection(node)) {
    out.push(node);
    return;
  }
  // Map entries are keyed at runtime; their template leaves are not fixed keys.
  if (node.control === "map") return;
  for (const child of node.fields ?? []) collectLeavesFromNode(child, out);
}

function validateControls(node: SettingNode, controls: ReadonlySet<string>): void {
  if (isSettingCollection(node)) {
    if (!(CONTAINER_CONTROLS as readonly string[]).includes(node.control)) {
      throw new Error(`settings collection "${node.key}": unknown x-control "${node.control}"`);
    }
    for (const child of node.fields ?? []) validateControls(child, controls);
    return;
  }
  if (!controls.has(node.control)) {
    throw new Error(
      `settings leaf "${node.key}": unknown x-control "${node.control}" (register it in options.controls)`,
    );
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
  const contextInfo: ParseContext = { groupIds, controls, options };
  const entries: SettingNode[] = [];
  collectRootProperties(properties, "", contextInfo, entries);
  const orderedEntries = sortByOrder(entries);
  const nodes = new Map<string, SettingNode>();
  for (const entry of orderedEntries) {
    registerNodes(entry, nodes);
    validateControls(entry, controls);
  }
  const leaves: SettingLeaf[] = [];
  for (const entry of orderedEntries) collectLeavesFromNode(entry, leaves);
  const byKey = new Map(leaves.map((leaf) => [leaf.key, leaf]));
  return {
    groups,
    entries: orderedEntries,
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
    node(key: string): SettingNode {
      const node = nodes.get(key);
      if (node === undefined)
        throw new Error(`no setting node for "${key}" in the settings schema`);
      return node;
    },
    nodeOrUndefined(key: string): SettingNode | undefined {
      return nodes.get(key);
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
    case "null":
      return value === null;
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
