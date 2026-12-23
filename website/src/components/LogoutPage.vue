<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { getSupabase } from '../services/supabase'
import { t } from '../i18n/t'

defineOptions({ name: 'LogoutPage' })

const status = ref(t('logout.status.signingOut'))

onMounted(async () => {
  try {
    const supabase = await getSupabase()
    // 仅清本页会话；其它设备 / 扩展独立 session 不因本机 /logout 被 global 撤销
    await supabase.auth.signOut({ scope: 'local' })
  } catch (error) {
    console.warn('[LogoutPage] signOut failed', error)
  }
  // 过渡路由保留：扩展触发的后台退出尽量关页；否则回首页（无常驻登录壳）
  const fromExtension = new URLSearchParams(window.location.search).get('from_extension') === '1'
  if (fromExtension) {
    status.value = t('logout.status.signedOut')
    window.setTimeout(() => {
      window.close()
      window.location.replace('/')
    }, 200)
    return
  }
  window.location.replace('/')
})
</script>

<template>
  <p class="ui-status">{{ status }}</p>
</template>
