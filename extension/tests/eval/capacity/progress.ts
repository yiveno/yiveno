/**
 * 容量 harness 阶段进度：写 stdout 并 flush，禁止静默长跑。
 */

export function capacityLog(message: string, extra?: Record<string, unknown>): void {
  const stamp = new Date().toISOString().slice(11, 23)
  const suffix = extra && Object.keys(extra).length > 0 ? ` ${JSON.stringify(extra)}` : ''
  const line = `[capacity ${stamp}] ${message}${suffix}\n`
  if (typeof process !== 'undefined' && process.stdout) {
    process.stdout.write(line)
  } else {
    console.log(line.trimEnd())
  }
}

export function capacityStageStart(name: string): number {
  capacityLog(`STAGE start · ${name}`)
  return Date.now()
}

export function capacityStageEnd(
  name: string,
  startedAt: number,
  extra?: Record<string, unknown>
): void {
  capacityLog(`STAGE end   · ${name}`, {
    elapsedMs: Date.now() - startedAt,
    ...extra
  })
}
