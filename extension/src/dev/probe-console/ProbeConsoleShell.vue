<script setup lang="ts">
/**
 * DEV Probe Console 挂载壳：理解拆解节（扩展侧）+ 原 ProbeConsole（@yiveno/probe）。
 * 生产构建不包含本入口。
 */
import { ProbeConsole } from '@yiveno/probe/console'
import type { Component } from 'vue'

import UnderstandDecomposeProbe from '@/dev/probe-console/UnderstandDecomposeProbe.vue'

defineOptions({ name: 'ProbeConsoleShell' })

const ProbeConsoleComp = ProbeConsole as Component
</script>

<template>
  <div class="probe-console-shell">
    <UnderstandDecomposeProbe />
    <component :is="ProbeConsoleComp" />
  </div>
</template>

<style scoped>
/* 布局跟 ProbeConsole `.pc` 对齐；诊断页不套 CLS 几何标准 */
.probe-console-shell :deep(.udp-card) {
  box-sizing: border-box;
  max-width: 920px;
  margin: 16px auto 0;
  padding-right: 16px;
  padding-left: 16px;
}
</style>
