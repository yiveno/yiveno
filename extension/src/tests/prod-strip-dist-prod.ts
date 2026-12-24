/**
 * prod-strip 契约共用：仓库根 dist-prod + CI 强制存在（禁 skipIf 假绿）。
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

/** vite production OUT_DIR（仓库根 dist-prod/） */
export const DIST_PROD_ROOT = resolve(import.meta.dirname, '../../../dist-prod')

export const requireDistProd = process.env.YIVENO_REQUIRE_DIST_PROD === '1'

export function hasDistProd(): boolean {
  return existsSync(DIST_PROD_ROOT)
}

/** CI 设 YIVENO_REQUIRE_DIST_PROD=1 时无产物即抛（须先 build:prod / build:prod:compile）。 */
export function assertDistProdPresentWhenRequired(): void {
  if (requireDistProd && !hasDistProd()) {
    throw new Error(
      'YIVENO_REQUIRE_DIST_PROD=1 但 dist-prod 缺失（CI 须先 bun run --cwd extension build:prod:compile）'
    )
  }
}
