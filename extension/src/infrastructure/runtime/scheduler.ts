/**
 * 主线程协作让出：Chrome 129+ `scheduler.yield()`；
 * Node/Vitest 无 scheduler 时回退 `setTimeout(0)`。
 */

type SchedulerWithYield = {
  yield: () => Promise<void>
}

/** 让出事件循环，避免大库同步循环饿死 Recall / Capture 消息。 */
export function yieldMain(): Promise<void> {
  const sch = (globalThis as { scheduler?: SchedulerWithYield }).scheduler
  if (sch && typeof sch.yield === 'function') {
    return sch.yield()
  }
  return new Promise(resolve => {
    setTimeout(resolve, 0)
  })
}
