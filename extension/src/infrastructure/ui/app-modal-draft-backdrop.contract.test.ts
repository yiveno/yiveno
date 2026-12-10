/**
 * 契约：带输入草稿的弹窗不得显式放行点遮罩关闭（closeOnBackdrop）。
 * 静态枚举业务层 AppModal 调用点；仅纯只读浏览可 opt-in（须写明理由）。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC_ROOT = join(import.meta.dirname, '../..')

/** 递归收集 extension/src 下 .vue */
function listVueFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      out.push(...listVueFiles(full))
      continue
    }
    if (name.endsWith('.vue')) {
      out.push(full)
    }
  }
  return out
}

/**
 * 带可编辑草稿的 AppModal 宿主（须禁 closeOnBackdrop）。
 * 判定：同文件内 AppModal + AppTextarea/AppInput/原生 input/textarea，或 OTP/表单勾选草稿。
 */
const DRAFT_BEARING_MODAL_HOSTS: ReadonlyArray<{
  rel: string
  reason: string
}> = [
  {
    rel: 'pages/vault/ManualExcerptCaptureModal.vue',
    reason: 'Vault 手动摘录：正文 + 来源草稿'
  },
  {
    rel: 'pages/vault/Vault.vue',
    reason: 'Vault 附注编辑：AppTextarea 草稿'
  },
  {
    rel: 'pages/settings/SettingsPersonalizationPanel.vue',
    reason: '偏好导入 / 重新提炼：粘贴与候选可编辑草稿'
  },
  {
    rel: 'pages/shared/BindOtpModal.vue',
    reason: '绑定 OTP：邮箱与验证码输入草稿'
  },
  {
    rel: 'pages/settings/SettingsPageDialogs.vue',
    reason: '退出登录等：勾选/确认表单态，禁遮罩误关'
  },
  {
    rel: 'pages/shared/LoginMigrationDialog.vue',
    reason: '登录迁移决策门闸：不可逆选项，已禁 Esc，禁遮罩'
  }
]

/** 允许 closeOnBackdrop=true 的只读浏览弹窗白名单（当前无；占位防漏审）。 */
const READONLY_BACKDROP_OPT_IN_ALLOWLIST: ReadonlyArray<{
  rel: string
  reason: string
}> = []

const CLOSE_ON_BACKDROP_TRUE =
  /close-on-backdrop\s*=\s*(?:["']true["']|true)|closeOnBackdrop\s*=\s*(?:["']true["']|true)/

describe('AppModal 草稿弹窗 · 禁点遮罩契约', () => {
  it('枚举表内每个草稿宿主存在且含 AppModal', () => {
    for (const host of DRAFT_BEARING_MODAL_HOSTS) {
      const full = join(SRC_ROOT, host.rel)
      const source = readFileSync(full, 'utf8')
      expect(source, `${host.rel}（${host.reason}）`).toContain('AppModal')
    }
  })

  it('草稿宿主不得显式 closeOnBackdrop/close-on-backdrop=true', () => {
    for (const host of DRAFT_BEARING_MODAL_HOSTS) {
      const source = readFileSync(join(SRC_ROOT, host.rel), 'utf8')
      expect(
        CLOSE_ON_BACKDROP_TRUE.test(source),
        `${host.rel} 不得放行遮罩关闭（${host.reason}）`
      ).toBe(false)
    }
  })

  it('全仓业务 .vue：凡 closeOnBackdrop=true 必须在只读白名单', () => {
    const allow = new Set(READONLY_BACKDROP_OPT_IN_ALLOWLIST.map(item => item.rel))
    const offenders: string[] = []
    for (const full of listVueFiles(SRC_ROOT)) {
      const rel = relative(SRC_ROOT, full).replaceAll('\\', '/')
      // 原语自身定义 prop，不计入业务放行
      if (rel === 'infrastructure/ui/AppModal.vue') {
        continue
      }
      const source = readFileSync(full, 'utf8')
      if (!CLOSE_ON_BACKDROP_TRUE.test(source)) {
        continue
      }
      if (!allow.has(rel)) {
        offenders.push(rel)
      }
    }
    expect(offenders, '未登记的 closeOnBackdrop=true 调用点').toEqual([])
  })
})
