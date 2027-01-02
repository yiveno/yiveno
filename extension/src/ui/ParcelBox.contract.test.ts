/**
 * ParcelBox 共享箱体契约：两仪式同组件、mark 两态、data-part 钩子齐全。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { PARCEL_BOX_DATA_PARTS } from '@/ui/parcel-box'

const box = readFileSync(resolve(import.meta.dirname, 'ParcelBox.vue'), 'utf8')
const types = readFileSync(resolve(import.meta.dirname, 'parcel-box.ts'), 'utf8')
const exportVue = readFileSync(resolve(import.meta.dirname, 'ExportParcelRitual.vue'), 'utf8')
const importVue = readFileSync(resolve(import.meta.dirname, 'ImportUnboxRitual.vue'), 'utf8')

describe('ParcelBox 契约', () => {
  it('两仪式渲染同一 ParcelBox', () => {
    expect(exportVue).toContain("import ParcelBox from '@/ui/ParcelBox.vue'")
    expect(importVue).toContain("import ParcelBox from '@/ui/ParcelBox.vue'")
    expect(exportVue).toContain('<ParcelBox')
    expect(importVue).toContain('<ParcelBox')
    expect(exportVue).toContain('size="export"')
    expect(importVue).toContain('size="import"')
    // 仪式内不再内嵌重复箱身路径（盖翼外轮廓）
    expect(exportVue).not.toContain('M 0 0 L -74 37 L -86.21 6.17 L -12.21 -30.83 Z')
    expect(importVue).not.toContain('M 0 0 L -74 37 L -86.21 6.17 L -12.21 -30.83 Z')
    expect(box).toContain('M 0 0 L -74 37 L -86.21 6.17 L -12.21 -30.83 Z')
  })

  it('mark 两态：正面 brand=logo+YIVENO / owner=头像/首字+用户名；侧面两态统一棱钻+贵重印', () => {
    expect(types).toContain("kind: 'brand'")
    expect(types).toContain("kind: 'owner'")
    expect(exportVue).toContain("kind: 'brand'")
    expect(importVue).toContain("kind: 'owner'")
    expect(importVue).toContain("valuableLabel: t('export_parcel_ritual_valuable_tag')")
    expect(box).toContain('data-testid="parcel-box-brand-mark"')
    expect(box).toContain('data-testid="import-unbox-owner-mark"')
    expect(box).toContain('parcel-box__logo')
    expect(box).toContain('parcel-box__owner-avatar')
    expect(box).toContain('parcel-box__owner-initial')
    expect(box).toMatch(/>\s*YIVENO\s*</)
    expect(box).not.toContain('INBOUND')
    expect(box).not.toContain('print-code--inbound')
    expect(box).toContain('data-testid="parcel-box-valuable-mark"')
    expect(box).toContain('valuableLabel')
    expect(box).not.toContain('brandValuableLabel')
    expect(box).not.toContain('LOT 26-B')
    // 侧面不按 mark.kind 分叉：单一 valuable-mark，无 v-if="isBrand" 包侧面
    expect(box).toContain('brand/owner 统一')
    const valuableCount = box.split('data-testid="parcel-box-valuable-mark"').length - 1
    expect(valuableCount).toBe(1)
    expect(box).toContain('M 36.2 26.5 L 46.6 26.5 L 49.8 32 L 41.4 43 L 33 32 Z')
    expect(box).toContain('parcel-box__print-code--valuable')
    const brandBlock = box.match(/data-testid="parcel-box-brand-mark"[\s\S]*?<\/g>/)?.[0]
    expect(brandBlock).toBeTruthy()
    expect(brandBlock!).toContain('brandLogoLightUrl')
    expect(brandBlock!).toContain('brandLogoDarkUrl')
    const ownerBlock = box.match(/data-testid="import-unbox-owner-mark"[\s\S]*?<\/g>/)?.[0]
    expect(ownerBlock).toBeTruthy()
    expect(ownerBlock!).not.toContain('YIVENO')
    expect(ownerBlock!).toContain('ownerMark.printLabel')
  })

  it('data-part 钩子齐全；state/size 暴露 data-*', () => {
    for (const part of PARCEL_BOX_DATA_PARTS) {
      expect(box).toContain(`data-part="${part}"`)
    }
    expect(types).toContain('PARCEL_BOX_DATA_PARTS')
    expect(box).toContain(':data-state="state"')
    expect(box).toContain(':data-size="size"')
    expect(box).toContain(':data-mark="markKind"')
    expect(types).toContain("'sealed'")
    expect(types).toContain("'opening'")
    expect(types).toContain("'open'")
    expect(types).toContain("'closing'")
    expect(types).toContain("'export'")
    expect(types).toContain("'import'")
  })

  it('token 仅 --epr-* / 设计字号；无 hex 字面量', () => {
    const style = box.match(/<style scoped>([\s\S]*?)<\/style>/)?.[1] ?? ''
    expect(style).toContain('var(--epr-')
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(box).toContain('var(--epr-kraft-')
    expect(box).toContain('var(--epr-tape')
  })
})
