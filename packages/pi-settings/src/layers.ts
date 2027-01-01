/**
 * Resolves one effective value per leaf from an ordered list of layers
 * (first layer wins) and the schema defaults.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */
import type { SettingsSchema, ValidationFailure } from "./schema.js";
import { validateSettingValue } from "./schema.js";

/** One source of setting values; lower index in the list means higher priority. */
export interface SettingsLayer {
  readonly id: string;
  /** Partial values keyed by leaf key; `undefined` counts as absent. */
  readonly values: Readonly<Record<string, unknown>>;
}

export interface LayerIssue {
  readonly layer: string;
  readonly key: string;
  readonly failure: ValidationFailure;
}

export interface UnknownSettingKey {
  readonly layer: string;
  readonly key: string;
}

export interface ResolvedSettings {
  /** Leaf key to its winning value; keys with no value at all are absent. */
  readonly effective: Readonly<Record<string, unknown>>;
  /** Leaf key to the layer id that supplied its value. */
  readonly sources: Readonly<Record<string, string>>;
  /** Every layer's accepted values in resolution order, the default layer last. */
  readonly layers: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  readonly defaultLayerId: string;
  /** Values rejected by leaf validation; they never reach `effective`. */
  readonly issues: readonly LayerIssue[];
  /** Layer keys the schema does not declare; they are ignored. */
  readonly unknownKeys: readonly UnknownSettingKey[];
}

export interface ResolveSettingsOptions {
  /** Layer id reported for schema defaults; matches no supplied layer id. */
  readonly defaultLayerId?: string;
  /** Validate each supplied value before accepting it (default: true). */
  readonly validate?: boolean;
}

/**
 * Pick each leaf's effective value: walk layers in order, take the first
 * accepted value, then fall back to the schema default. The default layer is
 * always present last in `layers`, even when empty.
 */
export function resolveSettings(
  schema: SettingsSchema,
  layers: readonly SettingsLayer[] = [],
  options: ResolveSettingsOptions = {},
): ResolvedSettings {
  const defaultLayerId = options.defaultLayerId ?? "default";
  const validate = options.validate !== false;
  const layerIds = new Set<string>();
  for (const layer of layers) {
    if (layer.id === defaultLayerId) {
      throw new Error(`settings layer id "${layer.id}" collides with the default layer id`);
    }
    if (layerIds.has(layer.id)) throw new Error(`duplicate settings layer id "${layer.id}"`);
    layerIds.add(layer.id);
  }

  const resolvedLayers: Record<string, Record<string, unknown>> = {};
  const effective: Record<string, unknown> = {};
  const sources: Record<string, string> = {};
  const issues: LayerIssue[] = [];
  const unknownKeys: UnknownSettingKey[] = [];

  for (const layer of layers) {
    const accepted: Record<string, unknown> = {};
    resolvedLayers[layer.id] = accepted;
    for (const [key, value] of Object.entries(layer.values)) {
      if (value === undefined) continue;
      const leaf = schema.leafOrUndefined(key);
      if (leaf === undefined) {
        unknownKeys.push({ layer: layer.id, key });
        continue;
      }
      if (validate) {
        const result = validateSettingValue(leaf, value);
        if (!result.ok) {
          issues.push({ layer: layer.id, key, failure: result });
          continue;
        }
      }
      accepted[key] = value;
      if (!(key in effective)) {
        effective[key] = value;
        sources[key] = layer.id;
      }
    }
  }

  const defaults: Record<string, unknown> = {};
  resolvedLayers[defaultLayerId] = defaults;
  for (const leaf of schema.leaves) {
    if (leaf.default === undefined) continue;
    defaults[leaf.key] = leaf.default;
    if (!(leaf.key in effective)) {
      effective[leaf.key] = leaf.default;
      sources[leaf.key] = defaultLayerId;
    }
  }

  return {
    effective,
    sources,
    layers: resolvedLayers,
    defaultLayerId,
    issues,
    unknownKeys,
  };
}
