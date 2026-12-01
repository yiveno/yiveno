/**
 * 扩展安装级稳定 id（同安装重复 Connect 幂等；签出不清）。
 */

import { z } from 'zod'

import {
  readChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'

/** chrome.storage.local：本机扩展安装 id（与 device session 解耦） */
export const EXTENSION_INSTALL_ID_STORAGE_KEY = 'yiveno:extension_install_id' as const

const ExtensionInstallIdRecordSchema = z.object({
  installId: z.string().uuid() // 本机安装 uuid
})

/**
 * 读取或生成扩展 installId（持久；签出路径不得清除此键）。
 */
export async function getOrCreateExtensionInstallId(): Promise<string> {
  const existing = await readChromeStorageLocal(
    EXTENSION_INSTALL_ID_STORAGE_KEY,
    ExtensionInstallIdRecordSchema
  )
  if (existing?.installId) {
    return existing.installId
  }
  const installId = crypto.randomUUID()
  await writeChromeStorageLocal(EXTENSION_INSTALL_ID_STORAGE_KEY, { installId })
  return installId
}
