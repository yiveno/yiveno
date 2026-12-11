/**
 * 容量 harness 哈希冻结清单（seed=20261210）。
 * 跑完禁止改种子/生成器迁就结果；变更生成器须显式 bump 并重冻。
 */

import { CAPACITY_SEED } from './constants'

export const CAPACITY_FROZEN = {
  seed: CAPACITY_SEED,
  /** 跨阶梯共用线索计划 */
  cluePlanHash: '4d52a0f8705d805b493806e448e895e06109291910d92ce2e6f96f943001ea81',
  baseline_1k: {
    corpusHash: '97adab2ca723e5904a6f0a9d37c38784d15c25f20692d89166c02bbfb396c712',
    propositionFullHash: '99f32aea0662c714d5c58be90d2d63ee49c472e7249b00d9ff55fbaef5d30ae9',
    propositionUnevenHash: '3299356dba6b924d48eaee8759a12966e3db0e2a4312cd826caac4bd316f19d7'
  },
  design: {
    corpusHash: '2e8f83c4e7b81267a97b8f04f4f7529d83b792606b8abc287b6340d5087f4efa'
  }
} as const
