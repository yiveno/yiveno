<script setup lang="ts">
/**
 * 过渡路由：扩展侧官网会话探针已拆除（batch2）。
 * 保留页壳避免旧书签 404；打开后立即关闭，不回传任何 auth probe。
 */
import { onMounted, ref } from 'vue'

defineOptions({ name: 'ExtensionSessionProbe' })

const status = ref('Retired.')

onMounted(() => {
  window.setTimeout(() => {
    window.close()
  }, 80)
})
</script>

<template>
  <p class="ui-status">{{ status }}</p>
</template>
