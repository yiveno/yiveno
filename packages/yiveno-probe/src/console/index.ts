/**
 * Probe Console Vue 入口（由 extension DEV 页挂载）。
 */

export { default as ProbeConsole } from './ProbeConsole.vue'
export * from './probe-console-client'
export {
  BRIDGE_CORROBORATION_RING_STORAGE_KEY,
  BRIDGE_CORROBORATION_STORAGE_KEY,
  clearBridgeCorroborationConsoleState,
  readBridgeCorroborationConsoleState,
  readBridgeCorroborationRingConsoleState,
  type BridgeCorroborationCandidateView,
  type BridgeCorroborationConsoleState,
  type BridgeCorroborationDeliveryPath,
  type BridgeCorroborationPoolSourceCounts,
  type BridgeCorroborationRingConsoleState,
  type BridgeCorroborationSemanticCosSummary,
  type BridgeCorroborationSemanticCosTable,
  type HybridQueryEmbedNullDetail,
  type HybridRecallAbortReason
} from './bridge-corroboration-console'
export {
  CLS_PROBE_STORAGE_KEY,
  clearClsProbeConsoleState,
  readClsProbeConsoleState,
  type ClsProbeConsoleEntry,
  type ClsProbeConsoleState
} from './cls-probe-console'
export {
  WARN_ERROR_LOG_RING_STORAGE_KEY,
  clearWarnErrorLogConsole,
  emitProbeTestError,
  emitProbeTestWarn,
  formatWarnErrorLogConsoleLine,
  readWarnErrorLogConsole,
  registerProbeTestLogEmitter,
  type ProbeTestLogEmitter,
  type WarnErrorLogConsoleEntry,
  type WarnErrorLogConsoleLevel
} from './warn-error-log-console'
export {
  registerDevEmbeddingSnapshotExporter,
  runDevEmbeddingSnapshotExport,
  type DevEmbeddingSnapshotExportCounts,
  type DevEmbeddingSnapshotExportResult,
  type DevEmbeddingSnapshotExporter
} from './dev-embedding-snapshot-console'
export {
  BUILTIN_PROBE_DATA_RECIPES,
  compareSeedResultToRecipe,
  createCustomRecipeDraft,
  estimateCuratedCounts,
  estimateNoiseDivLayerCount,
  parseProbeDataRecipeJson,
  recipeToFormState,
  stringifyProbeDataRecipe,
  type ProbeDataRecipe,
  type ProbeRecipeCompareReport
} from '../recipe/index'
export { deleteCustomRecipe, listAllRecipes, upsertCustomRecipe } from '../recipe/recipe-storage'
