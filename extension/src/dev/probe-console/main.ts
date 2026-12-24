/**
 * DEV-only Probe Console 入口。生产构建不包含本页。
 * UI / 语料在 `@yiveno/probe`；本页挂载壳 + 扩展样式 + 测试日志注入 + embedding 快照导出接线。
 */

import { createApp, type Component } from 'vue'
import {
  registerDevEmbeddingSnapshotExporter,
  registerProbeTestLogEmitter
} from '@yiveno/probe/console'
import ProbeConsoleShell from '@/dev/probe-console/ProbeConsoleShell.vue'
import { exportDevEmbeddingSnapshot } from '@/infrastructure/debug/probe/export-dev-embedding-snapshot'
import { logger } from '@/infrastructure/logging/logger'
import { awaitWarnErrorLogRingIdle } from '@/infrastructure/logging/warn-error-log-ring'
import '@/pages/shared/bootstrap-extension-ui'

/** 可识别标记：真机验收 / 巡检冒烟搜此字面 */
const PROBE_TEST_WARN_MARKER = '[probe-console] TEST_WARN ring-buffer smoke'
const PROBE_TEST_ERROR_MARKER = '[probe-console] TEST_ERROR ring-buffer smoke'

if (!import.meta.env.DEV) {
  throw new Error('Probe Console 仅开发构建可用')
}

registerProbeTestLogEmitter({
  emitWarn: async () => {
    logger.warn('DevProbe', PROBE_TEST_WARN_MARKER)
    await awaitWarnErrorLogRingIdle()
  },
  emitError: async () => {
    logger.error('DevProbe', PROBE_TEST_ERROR_MARKER)
    await awaitWarnErrorLogRingIdle()
  }
})

registerDevEmbeddingSnapshotExporter({
  exportSnapshot: () => exportDevEmbeddingSnapshot()
})

createApp(ProbeConsoleShell as Component).mount('#app')
