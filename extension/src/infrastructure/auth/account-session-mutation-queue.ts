/**
 * 账号会话入口串行队列：handoff / 退出 / device_invalid / legacy 匿名清理共用。
 * 后到调用等待先到完成，再按最新状态判定，避免双 bump 或二次清库。
 *
 * Chrome 148 评估（审计 4.5）：不叠加 Web Locks。
 * 写路径单向经 SW（UI → background-client → handler），进程内 Promise 链已够用；
 * happy-dom 缺 `navigator.locks`，切 Locks 无跨上下文收益却抬测试成本。
 */

let accountSessionMutationTail: Promise<unknown> = Promise.resolve()

/**
 * 将任务挂到会话变更串行链上。
 * 前一任务失败不阻断后一任务；本任务的 reject 仍传给调用方。
 */
export function enqueueAccountSessionMutation<T>(task: () => Promise<T>): Promise<T> {
  const run = accountSessionMutationTail.then(task, task)
  accountSessionMutationTail = run.then(
    () => undefined,
    () => undefined
  )
  return run
}

/** 测试用：复位串行链（勿用于生产路径）。 */
export function resetAccountSessionMutationQueueForTests(): void {
  accountSessionMutationTail = Promise.resolve()
}
