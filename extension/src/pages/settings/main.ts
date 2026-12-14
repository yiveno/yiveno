import { createApp } from 'vue'
import SettingsPage from './Settings.vue'
import { bootExtensionPage } from '@/infrastructure/i18n/extension-i18n-boot'
import '@/styles/bootstrap-extension-ui'
import '@/infrastructure/ui/app-outlined-group.css'
import './settings-panel.css'

void bootExtensionPage('settings').then(() => {
  createApp(SettingsPage).mount('#app')
})
