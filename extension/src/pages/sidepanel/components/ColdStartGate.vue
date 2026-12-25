<script setup lang="ts">
/**
 * Side Panel 冷启动全屏门禁：原生 `<dialog showModal>` 顶层。
 * 分阶段真实进度（vault align → rules → AI 尽力）。
 * 书签 bulk 用户主进度在 Getting Started / 首存决策卡；本门禁 import 步仅在真实导入时出现。
 * P1-18：停滞可跳过、读失败可重试（不重启 pipeline）。
 * closedby=none：禁 Esc / 光驱退关；仅 stalled 跳过 / 读失败重试出口。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import AppButton from '@/ui/AppButton.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppLinearProgress from '@/ui/AppLinearProgress.vue'
import AppSpinner from '@/ui/AppSpinner.vue'
import {
  resolveCloudPrepFailedCopyKey,
  type CloudPreparationStatus
} from '@/core/identity/turnstile-cloud-prep'
import type { TurnstileCaptchaFailureReason } from '@/core/identity/turnstile-captcha-state'
import type { ColdStartImportStepState } from '@/core/memory/chrome-bookmark-import-decision'
import {
  type ColdStartPipelineState,
  type ColdStartStage
} from '@/core/memory/cold-start-pipeline-state-model'
import { t } from '@/infrastructure/i18n/t'

defineOptions({ name: 'ColdStartGate' })

const props = defineProps<{
  state: ColdStartPipelineState
  /** Gate import 步：hidden 不渲染；active/done 按值标态 */
  importStepState: ColdStartImportStepState
  /** 可见 ≥30s 且无进展 */
  stalled?: boolean
  /** 连续读状态失败 */
  readFailed?: boolean
  /** 云端准备态（内部仍派生 preparing/ready/failed）；仅 failed 渲染文案 */
  cloudStatus?: CloudPreparationStatus | null
  /** 失败原因；旧状态无 reason 按 unreachable */
  cloudFailureReason?: TurnstileCaptchaFailureReason | null
}>()

const emit = defineEmits<{
  skip: []
  retry: []
}>()

/** 仅 failed 出次级文案；preparing/ready 不展示内部进程状态 */
const cloudFailureCopyKey = computed(() => {
  if (props.cloudStatus !== 'failed') {
    return null
  }
  return resolveCloudPrepFailedCopyKey(props.cloudFailureReason)
})

/** 原生 dialog 根（showModal → Top Layer） */
const dialogRef = ref<HTMLDialogElement | null>(null)
/** 面板焦点落点（无可聚焦控件时） */
const panelRef = ref<HTMLElement | null>(null)

async function openGateDialog(): Promise<void> {
  await nextTick()
  const dialog = dialogRef.value
  if (!dialog) {
    return
  }
  if (!dialog.open && typeof dialog.showModal === 'function') {
    dialog.showModal()
  }
  panelRef.value?.focus({ preventScroll: true })
}

function closeGateDialog(): void {
  const dialog = dialogRef.value
  if (dialog?.open) {
    dialog.close()
  }
}

/** 禁 Esc / 光驱退关门（须走 skip / retry）。 */
function onDialogCancel(event: Event): void {
  event.preventDefault()
}

onMounted(() => {
  void openGateDialog()
})

onBeforeUnmount(() => {
  closeGateDialog()
})

const stageTitleKey = computed(() => {
  const stage: ColdStartStage = props.state.stage
  switch (stage) {
    case 'import':
      return 'cold_start_stage_import_title'
    case 'rules':
      return 'cold_start_stage_rules_title'
    case 'ai':
      return 'cold_start_stage_ai_title'
    case 'done':
      return 'cold_start_stage_done_title'
    default:
      return 'cold_start_stage_idle_title'
  }
})

const stageBodyKey = computed(() => {
  const stage: ColdStartStage = props.state.stage
  switch (stage) {
    case 'import':
      return 'cold_start_stage_import_body'
    case 'rules':
      return 'cold_start_stage_rules_body'
    case 'ai':
      return 'cold_start_stage_ai_body'
    case 'done':
      return 'cold_start_stage_done_body'
    default:
      return 'cold_start_stage_idle_body'
  }
})

/** 仅有真实计数源时才出 detail；无计数则空串（不写 indeterminate 假文案）。 */
const detailLine = computed(() => {
  const s = props.state
  if (s.stage === 'import' && s.importTotalCount && s.importTotalCount > 0) {
    return t('cold_start_detail_import', [
      String(s.importImportedCount),
      String(s.importTotalCount)
    ])
  }
  if (s.stage === 'rules' && s.rulesScanned > 0) {
    return t('cold_start_detail_rules', [String(s.rulesScanned), String(s.rulesUpdated)])
  }
  if (s.stage === 'ai') {
    if (s.aiEmbedAttempted > 0) {
      return t('cold_start_detail_ai', [
        String(s.aiEmbedWritten),
        String(s.aiEmbedAttempted),
        String(s.aiLlmEnqueued)
      ])
    }
    if (s.aiLlmEnqueued > 0) {
      return t('cold_start_detail_enrichment', [String(s.aiLlmEnqueued)])
    }
  }
  return ''
})

/** rules 步：pipeline 进入 rules/ai/done 才渲染。 */
const showRulesStep = computed(() => {
  const stage = props.state.stage
  return stage === 'rules' || stage === 'ai' || stage === 'done'
})

/** ai 步：pipeline 进入 ai/done 才渲染。 */
const showAiStep = computed(() => {
  const stage = props.state.stage
  return stage === 'ai' || stage === 'done'
})

/**
 * 仅真分母出条：import = imported/total；ai = written/attempted。
 * 分母≤0 或其它阶段 → null（旁侧 spinner，禁止 0% 占位）。
 */
const progressValue = computed((): number | null => {
  const s = props.state
  if (s.stage === 'import' && s.importTotalCount && s.importTotalCount > 0) {
    return Math.min(1, Math.max(0, s.importImportedCount / s.importTotalCount))
  }
  if (s.stage === 'ai' && s.aiEmbedAttempted > 0) {
    return Math.min(1, Math.max(0, s.aiEmbedWritten / s.aiEmbedAttempted))
  }
  return null
})
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialogRef"
      class="cold-start-gate"
      closedby="none"
      role="status"
      aria-live="polite"
      aria-labelledby="cold-start-gate-title"
      data-testid="cold-start-gate"
      @cancel="onDialogCancel"
    >
      <div ref="panelRef" class="cold-start-gate__panel" tabindex="-1">
        <p class="cold-start-gate__eyebrow">{{ t('cold_start_eyebrow') }}</p>
        <h1 id="cold-start-gate-title" class="cold-start-gate__title">{{ t(stageTitleKey) }}</h1>
        <p class="cold-start-gate__body">{{ t(stageBodyKey) }}</p>
        <div class="cold-start-gate__progress" data-testid="cold-start-gate-progress">
          <AppLinearProgress
            v-if="progressValue !== null"
            class="cold-start-gate__bar"
            :value="progressValue"
            :sheen="true"
            :aria-label="t('cold_start_progress_aria')"
          />
          <AppSpinner
            v-else
            class="cold-start-gate__spinner"
            size="var(--text-body)"
            :aria-label="t('cold_start_progress_aria')"
          />
        </div>
        <!--
        DEF-18：进度区下固定两行状态区——counts / hint / 错误 / 重试在区内切换，
        禁 v-if 增删导致面板高增减居中抖动。
      -->
        <div class="cold-start-gate__status" data-testid="cold-start-gate-status">
          <p class="cold-start-gate__detail" :data-empty="detailLine ? 'false' : 'true'">
            {{ detailLine || '\u00a0' }}
          </p>
          <div class="cold-start-gate__status-row">
            <p
              v-if="cloudFailureCopyKey"
              class="cold-start-gate__cloud-status cold-start-gate__cloud-status--failed"
              role="status"
            >
              {{ t(cloudFailureCopyKey) }}
            </p>
            <p v-else-if="readFailed" class="cold-start-gate__error" role="alert">
              {{ t('cold_start_gate_read_failed') }}
            </p>
            <span v-else class="cold-start-gate__status-spacer" aria-hidden="true" />
            <div class="cold-start-gate__actions">
              <AppIconButton
                v-if="readFailed"
                type="button"
                :title="t('cold_start_gate_retry')"
                :aria-label="t('cold_start_gate_retry')"
                @click="emit('retry')"
              >
                <AppIcon name="refresh" size="18px" />
              </AppIconButton>
              <AppButton
                v-else-if="stalled"
                type="button"
                variant="text"
                :title="t('cold_start_gate_skip')"
                :aria-label="t('cold_start_gate_skip')"
                @click="emit('skip')"
              >
                {{ t('cold_start_gate_skip') }}
              </AppButton>
            </div>
          </div>
        </div>
        <ol
          v-if="importStepState !== 'hidden' || showRulesStep || showAiStep"
          class="cold-start-gate__steps"
          aria-hidden="true"
        >
          <li
            v-if="importStepState !== 'hidden'"
            class="cold-start-gate__step"
            :class="{
              'cold-start-gate__step--active': importStepState === 'active',
              'cold-start-gate__step--done': importStepState === 'done'
            }"
          >
            {{ t('cold_start_step_import') }}
          </li>
          <li
            v-if="showRulesStep"
            class="cold-start-gate__step"
            :class="{
              'cold-start-gate__step--active': state.stage === 'rules',
              'cold-start-gate__step--done': state.stage === 'ai' || state.stage === 'done'
            }"
          >
            {{ t('cold_start_step_rules') }}
          </li>
          <li
            v-if="showAiStep"
            class="cold-start-gate__step"
            :class="{
              'cold-start-gate__step--active': state.stage === 'ai',
              'cold-start-gate__step--done': state.stage === 'done'
            }"
          >
            {{ t('cold_start_step_ai') }}
          </li>
        </ol>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
/*
 * 原生 dialog + showModal：Top Layer；禁基座非 none display（仅 [open] 布局）。
 * closedby=none + cancel preventDefault：无 Esc/光驱退关。
 */
.cold-start-gate {
  inset: 0;
  z-index: var(--z-modal);
  width: 100%;
  max-width: none;
  height: 100%;
  max-height: none;
  margin: 0;
  padding: var(--space-lg);
  border: none;

  /* 模糊门：半透明表面压暗（非压暗 scrim；见设计标准 §6.2.11 同类） */
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  color: inherit;
}

.cold-start-gate[open] {
  display: flex;
  justify-content: center;
  align-items: center;
}

.cold-start-gate::backdrop {
  background: transparent;
}

.cold-start-gate__panel {
  display: grid;
  gap: var(--space-sm);
  width: min(100%, 22rem);
  min-width: 0;
}

/* 程序聚焦落点：保留 tabindex/-focus，不显示浏览器默认蓝框 */
.cold-start-gate__panel:focus {
  outline: none;
}

.cold-start-gate__eyebrow {
  margin: 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--on-surface-muted);
}

.cold-start-gate__title {
  margin: 0;
  font-size: var(--text-title);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-tight);
  color: var(--on-surface);
}

.cold-start-gate__body {
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.cold-start-gate__detail {
  min-height: calc(var(--text-meta) * var(--leading-snug));
  margin: 0;
  font-size: var(--text-meta);
  font-variant-numeric: tabular-nums;
  line-height: var(--leading-snug);
  color: var(--on-surface);
}

.cold-start-gate__detail[data-empty='true'] {
  color: transparent;
}

.cold-start-gate__progress {
  display: flex;
  align-items: center;
  min-height: calc(var(--text-body) * var(--leading-snug));
  margin-top: var(--space-2xs);
}

.cold-start-gate__bar {
  width: 100%;
}

.cold-start-gate__spinner {
  color: var(--accent);
}

/* DEF-18：进度区下固定两行状态区（detail + 错误/动作） */
.cold-start-gate__status {
  display: grid;
  gap: var(--space-2xs);
  min-height: calc((var(--text-meta) * var(--leading-snug)) + var(--space-2xs) + 40px);
}

.cold-start-gate__status-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2xs);
  min-height: 40px;
}

.cold-start-gate__status-spacer {
  flex: 1;
  min-width: 0;
  min-height: calc(var(--text-body) * var(--leading-snug));
}

.cold-start-gate__steps {
  display: grid;
  gap: var(--space-2xs);
  margin: var(--space-sm) 0 0;
  padding: 0;
  list-style: none;
}

.cold-start-gate__step {
  font-size: var(--text-caption);
  color: var(--on-surface-muted);
  opacity: 0.55;
}

.cold-start-gate__step--active {
  font-weight: var(--font-weight-semibold);
  color: var(--accent);
  opacity: 1;
}

.cold-start-gate__step--done {
  color: var(--on-surface);
  opacity: 0.85;
}

.cold-start-gate__cloud-status {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.cold-start-gate__cloud-status--failed {
  color: var(--on-surface);
}

.cold-start-gate__error {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-snug);
  color: var(--danger);
}

.cold-start-gate__actions {
  display: flex;
  flex-wrap: wrap;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-2xs);
  min-height: 40px;
}
</style>
