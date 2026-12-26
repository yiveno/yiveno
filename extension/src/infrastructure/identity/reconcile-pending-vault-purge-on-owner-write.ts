/**
 * 登录 / 核心资产（见 OWNER_BUCKET_PURGE_TABLE_REGISTRY · core_asset）写入落盘后，
 * 将 owner 从 pending_vault_purge 差集移除。
 */

import { removeOwnersFromPendingVaultPurge } from '@/infrastructure/identity/pending-vault-purge-storage'
import { logger } from '@/infrastructure/logging/logger'

/** best-effort；失败只打 warn，不阻断写入主路径。 */
export function reconcilePendingVaultPurgeAfterOwnerWrite(ownerId: string): void {
  void removeOwnersFromPendingVaultPurge([ownerId]).catch(error => {
    logger.warn('Identity', '核心写入后差集移除 pending_vault_purge 失败', {
      ownerId,
      error: error instanceof Error ? error.message : String(error)
    })
  })
}
