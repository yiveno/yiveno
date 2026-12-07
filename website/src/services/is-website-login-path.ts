/**
 * 是否官网登录壳路径（顶栏不展示 Sign in）。
 * 供 AuthNav SSR/CSR 共用，避免依赖 window 造成 hydration 不一致。
 */

/** pathname 为 /login 或其子路径时视为登录壳。 */
export function isWebsiteLoginPath(pathname: string): boolean {
  const normalized = pathname.trim()
  return normalized === '/login' || normalized.startsWith('/login/')
}
