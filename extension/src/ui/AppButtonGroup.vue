<script setup lang="ts">
/**
 * 相邻按钮唯一排布容器：flex + 标准间距 `--space-xs`。
 * 业务页禁止手写 gap 排布 AppButton / AppIconButton；弹窗页脚由 AppModal 内嵌本原语。
 */
defineOptions({ name: 'AppButtonGroup' })

withDefaults(
  defineProps<{
    /** 交叉轴对齐（align-items） */
    align?: 'start' | 'center' | 'end'
    /** 主轴对齐（justify-content） */
    justify?: 'start' | 'center' | 'end'
    /** 是否允许换行；默认开 */
    wrap?: boolean
  }>(),
  {
    align: 'center',
    justify: 'start',
    wrap: true
  }
)
</script>

<template>
  <div
    class="app-button-group"
    :class="[
      `app-button-group--align-${align}`,
      `app-button-group--justify-${justify}`,
      { 'app-button-group--nowrap': !wrap }
    ]"
    role="group"
  >
    <slot />
  </div>
</template>

<style scoped>
.app-button-group {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
  min-width: 0;
}

.app-button-group--nowrap {
  flex-wrap: nowrap;
}

.app-button-group--align-start {
  align-items: flex-start;
}

.app-button-group--align-center {
  align-items: center;
}

.app-button-group--align-end {
  align-items: flex-end;
}

.app-button-group--justify-start {
  justify-content: flex-start;
}

.app-button-group--justify-center {
  justify-content: center;
}

.app-button-group--justify-end {
  justify-content: flex-end;
}
</style>
