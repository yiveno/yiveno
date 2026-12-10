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
    propositionFullHash: '2f9d1fc58675663f71d2cf868f89594b6b6c9d9b1bf074a31e5fc3ab9fa0fdb1',
    propositionUnevenHash: '99709db05fde166bae4dd6605f6f0729e0053feb59db8e85d4b7ea6678b79632'
  },
  design: {
    corpusHash: '2e8f83c4e7b81267a97b8f04f4f7529d83b792606b8abc287b6340d5087f4efa'
  }
} as const
