export type {
  ConfigDraft,
  ConfigDraftLoadResult,
  ConfigDraftOptions,
  ConfigFileError,
  ConfigFileFailureKind,
  ConfigFileLoadResult,
  ConfigLockFunctions,
  ConfigSchemaIssue,
  ConfigWriteOutcome,
  ConfigWriteOutcomeValue,
  FillConfigDefaultsOptions,
  FillConfigDefaultsOutcome,
  FillConfigDefaultsResult,
  LeadingMetaResult,
  LoadedConfigFile,
  MergedDefaults,
  SaveConfigFileOptions,
  SaveConfigFileOutcome,
  SaveConfigFileResult,
  SchemaDefaultsOptions,
  WriteConfigDocumentOptions,
} from "./config-store.js";
export {
  buildSchemaDefaults,
  configLockPath,
  fillConfigFileDefaults,
  loadConfigDraft,
  loadConfigFile,
  loadConfigFileSync,
  mergeMissingDefaults,
  saveConfigFile,
  validateSchemaDocument,
  withConfigLock,
  withLeadingMeta,
  writeConfigDocument,
} from "./config-store.js";
export type { JsonObject, SetAtPointerOptions } from "./document.js";
export {
  getAtPointer,
  parseJsonPointer,
  removeSettingValue,
  setAtPointer,
  setSettingValue,
} from "./document.js";
export type {
  EnvValueIssue,
  EnvValueResult,
  ParsedEnvLayer,
  ReadEnvLayerOptions,
} from "./env.js";
export { parseEnvValue, readEnvLayer } from "./env.js";
export type {
  AcquireOwnerLockOptions,
  AtomicWriteOptions,
  FileLockOptions,
  OwnerLockHandle,
  OwnerLockKind,
  RenameWithRetryOptions,
} from "./file-lock.js";
export {
  acquireOwnerLock,
  atomicWrite,
  reclaimStaleLock,
  renameWithRetry,
  withFileLock,
  withOwnerTokenLock,
} from "./file-lock.js";
export type {
  LayerIssue,
  ResolvedSettings,
  ResolveSettingsOptions,
  SettingsLayer,
  UnknownSettingKey,
} from "./layers.js";
export { resolveSettings } from "./layers.js";
export type {
  JsonSchemaNode,
  ReadSettingsSchemaOptions,
  SettingCollection,
  SettingGroup,
  SettingLeaf,
  SettingNode,
  SettingsSchema,
  ValidationFailure,
  ValidationResult,
} from "./schema.js";
export {
  BUILTIN_CONTROLS,
  isSettingCollection,
  isValidSettingValue,
  leafAppliesToPlatform,
  readSettingsSchema,
  validateSettingValue,
} from "./schema.js";
