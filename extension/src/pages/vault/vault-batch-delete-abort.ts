/**
 * 金库批删中止：剩余数 / 是否进中止态 / 续删进度叠算（与失败分计）。
 */

/** 剩余未处理条数（分母 − 已完成；已完成含成功+失败）。 */
export function vaultBatchDeleteRemainingCount(done: number, total: number): number {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) {
    return 0
  }
  return Math.max(0, Math.trunc(total) - Math.trunc(Math.max(0, done)))
}

/** 中止且仍有剩余 → 进中止态（不算失败）。 */
export function shouldEnterVaultBatchDeleteAbortedState(input: {
  aborted: boolean
  remaining: number
}): boolean {
  return input.aborted === true && input.remaining > 0
}

/**
 * 续删叠算：本轮 shredder/分块 的 done/fail 叠到中止前基线；分母保持原总数。
 */
export function stackVaultBatchDeleteResumeProgress(input: {
  baseDone: number
  baseFail: number
  originalTotal: number
  runDone: number
  runFail: number
}): { done: number; failCount: number; total: number } {
  const originalTotal = Math.max(0, Math.trunc(input.originalTotal))
  const done = Math.min(
    originalTotal,
    Math.max(0, Math.trunc(input.baseDone)) + Math.max(0, Math.trunc(input.runDone))
  )
  const failCount = Math.max(0, Math.trunc(input.baseFail)) + Math.max(0, Math.trunc(input.runFail))
  return { done, failCount, total: originalTotal }
}

/**
 * 模拟 all-matching 分块删循环（验收用）：块间可中止；中止后可从 done 续。
 * deleteChunk 返回本块 scanned；hasMore 由调用方或 remaining 推导。
 */
export async function runVaultBatchDeleteChunkLoop(input: {
  total: number
  chunkSize: number
  signal: AbortSignal
  startDone?: number
  deleteChunk: (args: { offsetDone: number; limit: number }) => Promise<{ scanned: number }>
}): Promise<{ done: number; aborted: boolean; remaining: number }> {
  const total = Math.max(0, Math.trunc(input.total))
  const chunkSize = Math.max(1, Math.trunc(input.chunkSize))
  let done = Math.max(0, Math.trunc(input.startDone ?? 0))
  while (done < total) {
    if (input.signal.aborted) {
      break
    }
    const limit = Math.min(chunkSize, total - done)
    const page = await input.deleteChunk({ offsetDone: done, limit })
    const scanned = Math.max(0, Math.trunc(page.scanned))
    if (scanned === 0) {
      break
    }
    done = Math.min(total, done + scanned)
  }
  const aborted = input.signal.aborted && done < total
  return {
    done,
    aborted,
    remaining: vaultBatchDeleteRemainingCount(done, total)
  }
}
