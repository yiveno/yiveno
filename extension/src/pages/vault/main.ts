import { createApp } from 'vue'
import VaultPage from './Vault.vue'
import { bootExtensionPage } from '@/infrastructure/i18n/extension-i18n-boot'
import '@/pages/shared/bootstrap-extension-ui'

void bootExtensionPage('vault').then(() => {
  createApp(VaultPage).mount('#app')
})
