/**
 * DEV-only Probe Console 入口。生产构建不包含本页。
 * UI / 语料在 `@yiveno/probe`；本页仅挂载 + 扩展样式 + 测试日志注入。
 */

import { createApp, type Component } from 'vue'
import { ProbeConsole, registerProbeTestLogEmitter } from '@yiveno/probe/console'
import { logger } from '@/infrastructure/logging/logger'
import { awaitWarnErrorLogRingIdle } from '@/infrastructure/logging/warn-error-log-ring'
import '@/pages/shared/bootstrap-extension-ui'

/** 可识别标记：真机验收 / 巡检冒烟搜此字面 */
const PROBE_TEST_WARN_MARKER = '[probe-console] TEST_WARN ring-buffer smoke'
const PROBE_TEST_ERROR_MARKER = '[probe-console] TEST_ERROR ring-buffer smoke'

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

createApp(ProbeConsole as Component).mount('#app')
