/**
 * 扩展直传 R2：零自定义头 PUT；失败解析 S3 XML Code（不记录 URL 签名段）。
 */

/** R2 PUT 失败（可归因探针 / 退避 lastErrorCode）。 */
export class R2PresignPutFailure extends Error {
  readonly httpStatus: number
  readonly s3ErrorCode: string | null
  readonly reasonCode: string

  constructor(httpStatus: number, s3ErrorCode: string | null) {
    const reasonCode = buildR2PutReasonCode(httpStatus, s3ErrorCode)
    super(reasonCode)
    this.name = 'R2PresignPutFailure'
    this.httpStatus = httpStatus
    this.s3ErrorCode = s3ErrorCode
    this.reasonCode = reasonCode
  }
}

/** 从 S3 兼容 XML 错误体抽取 <Code>（不含 URL / 签名）。 */
export function parseS3XmlErrorCode(body: string): string | null {
  const trimmed = body.trim()
  if (!trimmed.includes('<Code>')) {
    return null
  }
  const match = /<Code>\s*([^<]+?)\s*<\/Code>/i.exec(trimmed)
  return match?.[1]?.trim() ?? null
}

/** 稳定错误码：优先 S3 Code，否则 HTTP 状态。 */
export function buildR2PutReasonCode(httpStatus: number, s3ErrorCode: string | null): string {
  if (s3ErrorCode) {
    return `r2_put_${s3ErrorCode}`
  }
  return `r2_put_failed_${httpStatus}`
}

/**
 * 浏览器 fetch PUT：默认零自定义头（仅 method + body）。
 * 若 Worker 未来下发额外已签 header，原样透传（剥 host / content-length）。
 */
export function buildR2PresignPutFetchInit(
  presignedHeaders: Record<string, string> | undefined,
  body: ArrayBuffer
): RequestInit {
  const src = presignedHeaders ?? {}
  const headers = new Headers()
  for (const [key, value] of Object.entries(src)) {
    const lower = key.toLowerCase()
    if (lower === 'content-length' || lower === 'host') {
      continue
    }
    headers.set(key, value)
  }
  if ([...headers.keys()].length === 0) {
    return { method: 'PUT', body }
  }
  return { method: 'PUT', headers, body }
}

/** 执行 R2 PUT；失败抛出 R2PresignPutFailure（含 httpStatus + s3ErrorCode）。 */
export async function putMediaBytesToR2PresignedUrl(
  presigned: { url: string; headers?: Record<string, string> },
  body: ArrayBuffer,
  /** 注入 fetch，避免 core 纯度扫到全局 fetch( */
  fetchImpl: typeof fetch
): Promise<void> {
  let response: Response
  try {
    response = await fetchImpl(presigned.url, buildR2PresignPutFetchInit(presigned.headers, body))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`r2_put_network_${message}`)
  }
  if (response.ok) {
    return
  }
  const text = await response.text().catch(() => '')
  const s3ErrorCode = text ? parseS3XmlErrorCode(text) : null
  throw new R2PresignPutFailure(response.status, s3ErrorCode)
}
