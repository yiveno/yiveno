/**
 * 生产 DEV 空桩单清单：vite alias / knip entry / 契约测共读。
 * 新增 stub 只改本文件。
 */

export type ProdDevStubExclude = 'vite-alias'

export type ProdDevStubEntry = {
  /** 被替换的 @ 模块（无后缀） */
  alias: string
  /** 相对 SRC_DIR 的 stub 路径 */
  stubRel: string
  /** knip extension workspace entry（相对 extension/） */
  knipEntry: string
  /** 生产排除方式 */
  exclude: ProdDevStubExclude
}

export const PROD_DEV_STUBS: readonly ProdDevStubEntry[] = [
  {
    alias: '@/infrastructure/debug/probe/debug-dev-handler',
    stubRel: 'infrastructure/debug/probe/debug-dev-handler.prod-stub.ts',
    knipEntry: 'src/infrastructure/debug/probe/debug-dev-handler.prod-stub.ts',
    exclude: 'vite-alias'
  },
  {
    alias: '@/infrastructure/debug/probe/expose-recall-probe-seed-debug',
    stubRel: 'infrastructure/debug/probe/expose-recall-probe-seed-debug.prod-stub.ts',
    knipEntry: 'src/infrastructure/debug/probe/expose-recall-probe-seed-debug.prod-stub.ts',
    exclude: 'vite-alias'
  },
  {
    alias: '@/infrastructure/debug/metric-probe/runtime',
    stubRel: 'infrastructure/debug/metric-probe/runtime.prod-stub.ts',
    knipEntry: 'src/infrastructure/debug/metric-probe/runtime.prod-stub.ts',
    exclude: 'vite-alias'
  },
  {
    alias: '@/infrastructure/debug/metric-probe/handler',
    stubRel: 'infrastructure/debug/metric-probe/handler.prod-stub.ts',
    knipEntry: 'src/infrastructure/debug/metric-probe/handler.prod-stub.ts',
    exclude: 'vite-alias'
  },
  {
    alias: '@/infrastructure/debug/expose-clue-gateway-debug',
    stubRel: 'infrastructure/debug/expose-clue-gateway-debug.prod-stub.ts',
    knipEntry: 'src/infrastructure/debug/expose-clue-gateway-debug.prod-stub.ts',
    exclude: 'vite-alias'
  },
  {
    alias: '@/infrastructure/debug/expose-memory-dev-debug',
    stubRel: 'infrastructure/debug/expose-memory-dev-debug.prod-stub.ts',
    knipEntry: 'src/infrastructure/debug/expose-memory-dev-debug.prod-stub.ts',
    exclude: 'vite-alias'
  },
  {
    alias: '@/infrastructure/debug/expose-recall-telemetry-debug',
    stubRel: 'infrastructure/debug/expose-recall-telemetry-debug.prod-stub.ts',
    knipEntry: 'src/infrastructure/debug/expose-recall-telemetry-debug.prod-stub.ts',
    exclude: 'vite-alias'
  },
  {
    alias: '@/infrastructure/debug/expose-dual-thread-debug',
    stubRel: 'infrastructure/debug/expose-dual-thread-debug.prod-stub.ts',
    knipEntry: 'src/infrastructure/debug/expose-dual-thread-debug.prod-stub.ts',
    exclude: 'vite-alias'
  }
] as const

/** 相对 SRC_DIR 的 stub 路径集合（契约对拍用）。 */
export function prodDevStubRelSet(): Set<string> {
  return new Set(PROD_DEV_STUBS.map(s => s.stubRel))
}
