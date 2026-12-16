/**
 * asset 切片 push / 批量写盘前代际失效。
 * 调用方映射为 ASSET_GENERATION_INVALIDATED（不推进水位）。
 */
export class AssetGenerationInvalidatedError extends Error {
  readonly errorCode = 'ASSET_GENERATION_INVALIDATED' as const
  constructor() {
    super('ASSET_GENERATION_INVALIDATED')
    this.name = 'AssetGenerationInvalidatedError'
  }
}
