/**
 * Dotted-path document reads and in-place edits used by the draft editor. The
 * document object identity never changes; callers hold the same draft until
 * save or discard.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getPath(document: Record<string, unknown>, path: string): unknown {
  let current: unknown = document;
  for (const part of path.split(".")) {
    if (!isRecord(current)) return undefined;
    current = current[part];
  }
  return current;
}

export function setPath(document: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split(".");
  let current = document;
  for (const part of parts.slice(0, -1)) {
    if (!isRecord(current[part])) current[part] = {};
    current = current[part] as Record<string, unknown>;
  }
  const last = parts.at(-1);
  if (last !== undefined) current[last] = value;
}

export function deletePath(document: Record<string, unknown>, path: string): void {
  const parts = path.split(".");
  let current: unknown = document;
  for (const part of parts.slice(0, -1)) {
    if (!isRecord(current)) return;
    current = current[part];
  }
  if (isRecord(current)) {
    const last = parts.at(-1);
    if (last !== undefined) delete current[last];
  }
}

export function displayScalar(value: unknown): string {
  if (value === undefined) return "(unset)";
  if (value === null) return "null";
  if (typeof value === "string") return value === "" ? '""' : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

export function listRaw(document: Record<string, unknown>, path: string): unknown[] {
  const raw = getPath(document, path);
  return Array.isArray(raw) ? raw : [];
}

export function listDisplayItems(document: Record<string, unknown>, path: string): string[] {
  return listRaw(document, path).map((entry) =>
    typeof entry === "string" ? entry : displayScalar(entry),
  );
}

function writeList(
  document: Record<string, unknown>,
  path: string,
  items: unknown[],
  removeWhenEmpty: boolean,
): void {
  if (items.length === 0 && removeWhenEmpty) deletePath(document, path);
  else setPath(document, path, items);
}

export function appendListValue(
  document: Record<string, unknown>,
  path: string,
  value: unknown,
  removeWhenEmpty: boolean,
): void {
  writeList(document, path, [...listRaw(document, path), value], removeWhenEmpty);
}

export function setListValue(
  document: Record<string, unknown>,
  path: string,
  index: number,
  value: unknown,
  removeWhenEmpty: boolean,
): void {
  const next = [...listRaw(document, path)];
  next[index] = value;
  writeList(document, path, next, removeWhenEmpty);
}

export function deleteListValue(
  document: Record<string, unknown>,
  path: string,
  index: number,
  removeWhenEmpty: boolean,
): void {
  const next = [...listRaw(document, path)];
  if (index < 0 || index >= next.length) return;
  next.splice(index, 1);
  writeList(document, path, next, removeWhenEmpty);
}

export function mapEntries(
  document: Record<string, unknown>,
  path: string,
): Array<[string, unknown]> {
  const raw = getPath(document, path);
  return isRecord(raw) ? Object.entries(raw) : [];
}

function writeMapEntries(
  document: Record<string, unknown>,
  path: string,
  entries: Array<[string, unknown]>,
): void {
  const next: Record<string, unknown> = {};
  for (const [key, value] of entries) next[key] = value;
  setPath(document, path, next);
}

export function appendMapEntry(
  document: Record<string, unknown>,
  path: string,
  key: string,
  value: unknown,
): void {
  writeMapEntries(document, path, [...mapEntries(document, path), [key, value]]);
}

export function setMapEntryValue(
  document: Record<string, unknown>,
  path: string,
  index: number,
  value: unknown,
): void {
  const entries = mapEntries(document, path);
  const entry = entries[index];
  if (entry === undefined) return;
  const [key] = entry;
  const next = [...entries];
  next[index] = [key, value];
  writeMapEntries(document, path, next);
}

export function renameMapEntry(
  document: Record<string, unknown>,
  path: string,
  index: number,
  newKey: string,
): void {
  const entries = mapEntries(document, path);
  const entry = entries[index];
  if (entry === undefined) return;
  const [oldKey] = entry;
  if (newKey === oldKey) return;
  const next = entries.map(([key, value]) =>
    key === oldKey ? ([newKey, value] as [string, unknown]) : ([key, value] as [string, unknown]),
  );
  writeMapEntries(document, path, next);
}

export function deleteMapEntry(
  document: Record<string, unknown>,
  path: string,
  index: number,
): void {
  const entries = mapEntries(document, path);
  if (index < 0 || index >= entries.length) return;
  writeMapEntries(
    document,
    path,
    entries.filter((_entry, current) => current !== index),
  );
}

export function checklistSelected(
  document: Record<string, unknown>,
  path: string,
  values: readonly unknown[],
): string[] {
  const raw = getPath(document, path);
  if (!Array.isArray(raw)) return [];
  const allowed = values.filter((entry): entry is string => typeof entry === "string");
  const selected = raw.filter(
    (entry): entry is string => typeof entry === "string" && allowed.includes(entry),
  );
  return allowed.filter((value) => selected.includes(value));
}

export function toggleChecklistValue(
  document: Record<string, unknown>,
  path: string,
  values: readonly unknown[],
  value: string,
  removeWhenEmpty: boolean,
): void {
  const allowed = values.filter((entry): entry is string => typeof entry === "string");
  const current = checklistSelected(document, path, allowed);
  const next = current.includes(value)
    ? current.filter((entry) => entry !== value)
    : [...current, value];
  const ordered = allowed.filter((entry) => next.includes(entry));
  if (ordered.length === 0 && removeWhenEmpty) deletePath(document, path);
  else setPath(document, path, ordered);
}
