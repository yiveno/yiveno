<script setup lang="ts">
/**
 * Settings 描边分组嵌边框 label（左栏导航组 / 右栏内容分区同源）。
 * 样式见 app-outlined-group.css；容器须带 .app-outlined-group。
 */
defineOptions({ name: 'AppOutlinedGroupLabel' })

withDefaults(
  defineProps<{
    /** 语义标签：右栏分区 h3；语言 fieldset 用 legend */
    tag?: 'h3' | 'div' | 'legend'
  }>(),
  { tag: 'h3' }
)
</script>

<template>
  <component :is="tag" class="app-outlined-group__label">
    <slot />
  </component>
</template>
