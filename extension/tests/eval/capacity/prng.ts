/**
 * 容量 harness PRNG：复用 @yiveno/probe corpus/prng（mulberry32 + mixSeed）。
 */

import { createSeededRng, mixSeed, pickZipfWeighted } from '@yiveno/probe'

export { createSeededRng, mixSeed, pickZipfWeighted }

export type SeededRng = ReturnType<typeof createSeededRng>

/** 为子流派生独立 rng。 */
export function capacityRng(seed: number, ...parts: Array<string | number>): SeededRng {
  return createSeededRng(mixSeed(seed, ...parts))
}

/** Zipf 抽样别名（复用 probe pickZipfWeighted）。 */
export const zipfPick = pickZipfWeighted

/** 对数正态抽样：median=exp(mu)；返回正实数。 */
export function sampleLogNormal(rng: SeededRng, mu: number, sigma: number): number {
  // Box-Muller
  const u1 = Math.max(1e-12, rng.next())
  const u2 = rng.next()
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
  return Math.exp(mu + sigma * z)
}

/** 稳定 UUID v4 形态（从 seed 串派生；非加密）。 */
export function uuidFromSeed(seedStr: string): string {
  const h = [0, 1, 2, 3].map(i => {
    const x = mixSeed(0xc0ffee, seedStr, i)
    return x.toString(16).padStart(8, '0')
  })
  const raw = h.join('')
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-4${raw.slice(13, 16)}-a${raw.slice(17, 20)}-${raw.slice(20, 32)}`
}
