/**
 * 扩展安装级稳定 id（同安装重复 Connect 幂等；签出不清）。
 */

import { z } from 'zod'

import { STORAGE_KEYS } from '@yiveno/types'
import {
  readChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'

/** chrome.storage.local：本机扩展安装 id（与 device session 解耦） */
export const EXTENSION_INSTALL_ID_STORAGE_KEY = STORAGE_KEYS.EXTENSION_INSTALL_ID

const ExtensionInstallIdRecordSchema = z.object({
  installId: z.string().uuid() // 本机安装 uuid
})

/** 模块级单飞：并发首调共用同一 promise，避免读-改-写双 id */
let inflightGetOrCreate: Promise<string> | null = null

/**
 * 读取或生成扩展 installId（持久；签出路径不得清除此键）。
 * 并发调用共用单飞 promise；生成后重读 storage 收敛跨上下文 last-writer。
 */
export async function getOrCreateExtensionInstallId(): Promise<string> {
  if (!inflightGetOrCreate) {
    inflightGetOrCreate = (async () => {
      const existing = await readChromeStorageLocal(
        EXTENSION_INSTALL_ID_STORAGE_KEY,
        ExtensionInstallIdRecordSchema
      )
      if (existing?.installId) {
        return existing.installId
      }
      const generated = crypto.randomUUID()
      await writeChromeStorageLocal(EXTENSION_INSTALL_ID_STORAGE_KEY, { installId: generated })
      // 跨上下文 last-writer：写后再读，合法则用重读值
      const reread = await readChromeStorageLocal(
        EXTENSION_INSTALL_ID_STORAGE_KEY,
        ExtensionInstallIdRecordSchema
      )
      if (reread?.installId) {
        return reread.installId
      }
      return generated
    })().finally(() => {
      inflightGetOrCreate = null
    })
  }
  return inflightGetOrCreate
}
