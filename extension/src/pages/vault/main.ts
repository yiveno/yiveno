import { createApp } from 'vue'
import VaultPage from './Vault.vue'
import { bootExtensionPage } from '@/infrastructure/i18n/extension-i18n-boot'
import '@/styles/bootstrap-extension-ui'

void bootExtensionPage('vault').then(() => {
  createApp(VaultPage).mount('#app')
})
