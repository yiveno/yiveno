/**
 * 构建注入的 buildId（git HEAD short SHA）。
 * watch 重打包不改 HEAD → 不重置。
 */

declare const __YIVENO_PROBE_BUILD_ID__: string | undefined

/** 读取构建期注入的 short SHA；测试可注入 override。 */
export function getProbeBuildId(override?: string): string {
  if (typeof override === 'string' && override.length > 0) {
    return override
  }
  if (typeof __YIVENO_PROBE_BUILD_ID__ === 'string' && __YIVENO_PROBE_BUILD_ID__.length > 0) {
    return __YIVENO_PROBE_BUILD_ID__
  }
  return 'dev-unknown'
}
