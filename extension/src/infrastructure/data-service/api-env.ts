/**
 * 构建期 API 环境指纹：写入 CacheEnvelope.apiEnv。
 * 无运行时切换；基址变化视为不同环境 → cache miss。
 */

export function getDataServiceApiEnv(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'http://localhost:8787'
}
