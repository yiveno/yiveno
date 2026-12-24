/**
 * 扩展直传 R2：header 与预签响应一致；失败解析 S3 XML Code（不记录 URL 签名段）。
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

const FORBIDDEN_FETCH_HEADER_NAMES = new Set(['content-length', 'host'])

/**
 * 组装浏览器 fetch PUT headers：与 Worker 下发的预签 header 一致。
 * Content-Length 由运行时按 body 填充，勿手写。
 */
export function buildR2PresignPutHeaders(
  presignedHeaders: Record<string, string> | undefined
): Headers {
  const headers = new Headers()
  const src = presignedHeaders ?? {}
  let hasChecksum = false
  for (const [key, value] of Object.entries(src)) {
    const lower = key.toLowerCase()
    if (FORBIDDEN_FETCH_HEADER_NAMES.has(lower)) {
      continue
    }
    if (lower === 'x-amz-checksum-sha256') {
      hasChecksum = true
    }
    headers.set(key, value)
  }
  if (!hasChecksum) {
    throw new Error('r2_put_missing_checksum_header')
  }
  return headers
}

/** 执行 R2 PUT；失败抛出 R2PresignPutFailure（含 httpStatus + s3ErrorCode）。 */
export async function putMediaBytesToR2PresignedUrl(
  presigned: { url: string; headers?: Record<string, string> },
  body: ArrayBuffer
): Promise<void> {
  const headers = buildR2PresignPutHeaders(presigned.headers)
  let response: Response
  try {
    response = await fetch(presigned.url, {
      method: 'PUT',
      headers,
      body
    })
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
