<script setup lang="ts">
/**
 * Side Panel 画像块：常驻入口 + 摘要簇/叙事调度 + 批准/忽略。
 * 依赖（t / locale / 会话 turns / stickToBottom 等）经 props / v-model 注入，不用 provide/inject。
 *
 * 禁止在 setup 根作用域缓存 props 回调（会丢响应性）；禁止与 prop 同名的本地函数（vue/no-dupe-keys）。
 * 脚本内一律 props.*；模板仍可用 prop 名（t 等）。
 */
import { ref } from 'vue'

import type { TranslateFn } from '@/core/i18n/translate'
import type { UiLocaleId } from '@/core/i18n/ui-locale'
import type { PortraitNarrativeWireView } from '@/core/messaging/recall-messages'
import {
  collectPendingItemsFromPortraitSummary,
  PORTRAIT_CLUSTER_INPUT_CAP,
  replacePortraitSummaryClusters,
  type PortraitSummary
} from '@/core/portrait/build-portrait-summary'
import {
  applyPortraitApproveClusterToView,
  applyPortraitApproveToView,
  applyPortraitDeclineClusterToView,
  applyPortraitDeclineToView,
  buildPortraitSummaryViewModel,
  type PortraitSummaryViewModel
} from '@/core/portrait/render-portrait-summary'
import { focusOrOpenSettingsTab } from '@/infrastructure/browser/extension-tab'
import { logger } from '@/infrastructure/logging/logger'
import {
  generatePortraitClustersViaBackground,
  generatePortraitNarrativeViaBackground,
  getPortraitSummary,
  portraitApproveFact,
  portraitDeclineFact
} from '@/infrastructure/messaging/background-client'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import {
  portraitActionFailureToastKey,
  selectIdlePortraitFactIds,
  shouldSkipPortraitFactAction
} from '@/pages/sidepanel/portrait-action-busy'
import type { ConversationTurn } from '@/pages/sidepanel/recall-conversation-types'

/** 避免 import 名与 prop 撞 vue/no-dupe-keys；仅作 prop 类型 */
type CreateAssistantTurnFn =
  typeof import('@/pages/sidepanel/build-assistant-turn').createAssistantTurn

defineOptions({ name: 'PortraitPanel' })

const props = defineProps<{
  /** 文案函数（父级注入，禁止本组件直连全局 t） */
  t: TranslateFn
  /** 当前 UI locale getter（父级注入） */
  getLocale: () => UiLocaleId
  /** 下一回合 id */
  nextTurnId: () => string
  /** 构造助手回合 */
  createAssistantTurn: CreateAssistantTurnFn
  /** Toast 错误（父级 useAppToast） */
  showToastError: (message: string) => void
}>()

/** 无向上业务事件；动作经 v-model / expose。显式空 emits 以满足拆分契约。 */
defineEmits<{}>()

/** 与 portrait-facts sources 并集上限对齐；发送前确定性裁剪。 */
const PORTRAIT_WIRE_SOURCE_NOTE_REFS_MAX = 64

/** 叙事消息不传 hiddenPendingItems 全量。 */
function toPortraitNarrativeWireView(view: PortraitSummaryViewModel): PortraitNarrativeWireView {
  const { hiddenPendingItems: _omit, ...wire } = view
  return wire
}

const conversationTurns = defineModel<ConversationTurn[]>('conversationTurns', { required: true })
const stickToBottom = defineModel<boolean>('stickToBottom', { required: true })
/** 父级挂 RecallConversation 用的 busy factId 列表（与内部 Set 同步）。 */
const busyFactIds = defineModel<string[]>('busyFactIds', { required: true })

function getEffectiveUiLocale(): UiLocaleId {
  return props.getLocale()
}

/** 画像批准/忽略进行中的 factId（pending 唯一真相）。 */
const portraitBusyFactIdSet = ref<ReadonlySet<string>>(new Set())
/** 画像常驻入口 pending（busy 唯一真相）。 */
const portraitEntryBusy = ref(false)

function syncBusyFactIdsToModel(): void {
  busyFactIds.value = [...portraitBusyFactIdSet.value]
}

/** Side Panel 常驻入口：本机直达画像摘要（不经意图解析 / Recall）。 */
async function openPortraitSummary(): Promise<void> {
  if (portraitEntryBusy.value) {
    return
  }
  portraitEntryBusy.value = true
  stickToBottom.value = true
  try {
    const response = await getPortraitSummary().catch(() => null)
    if (!response || !response.ok) {
      props.showToastError(props.t('portrait_entry_failed'))
      return
    }
    const portraitView = buildPortraitSummaryViewModel(response.summary, props.t)
    const turnId = props.nextTurnId()
    conversationTurns.value.push(
      props.createAssistantTurn({
        id: turnId,
        tone: 'confident',
        text: portraitView.empty ? portraitView.emptyText : portraitView.introText,
        portraitSummaryView: portraitView,
        allowDismiss: false
      })
    )
    schedulePortraitClusterThenNarrative(turnId, response.summary, portraitView)
  } finally {
    portraitEntryBusy.value = false
  }
}

/**
 * 确定性摘要先上屏；异步语义聚类（失败回退共现）后再跑 LLM 叙事。
 */
function schedulePortraitClusterThenNarrative(
  turnId: string,
  summary: PortraitSummary,
  initialView: PortraitSummaryViewModel
): void {
  const { clusterItems } = collectPendingItemsFromPortraitSummary(summary)
  const locale = getEffectiveUiLocale()
  const requestSignature = initialView.factSignature
  void (async () => {
    let view = initialView
    if (clusterItems.length > 0) {
      const clustered = await generatePortraitClustersViaBackground({
        items: clusterItems.slice(0, PORTRAIT_CLUSTER_INPUT_CAP).map(item => ({
          factId: item.factId,
          value: item.value,
          credibility: item.credibility,
          state: item.state,
          sourceNoteRefs: [...item.sourceNoteRefs].slice(0, PORTRAIT_WIRE_SOURCE_NOTE_REFS_MAX)
        })),
        locale
      }).catch(() => null)
      if (clustered && !clustered.ok) {
        logger.warn('Portrait', '语义聚类消息失败', { errorCode: clustered.errorCode })
      }
      if (clustered?.ok && (clustered.source === 'llm' || clustered.source === 'cache')) {
        const current = conversationTurns.value.find(
          turn => turn.role === 'assistant' && turn.id === turnId
        )
        // 聚类回写前校验 factSignature：用户已批准/忽略则丢弃过期聚类
        if (
          current?.role === 'assistant' &&
          current.portraitSummaryView &&
          current.portraitSummaryView.factSignature === requestSignature
        ) {
          const nextSummary = replacePortraitSummaryClusters(summary, clustered.clusters)
          view = buildPortraitSummaryViewModel(nextSummary, props.t)
          conversationTurns.value = conversationTurns.value.map(turn => {
            if (turn.role !== 'assistant' || turn.id !== turnId || !turn.portraitSummaryView) {
              return turn
            }
            return {
              ...turn,
              text: view.empty ? view.emptyText : turn.text,
              portraitSummaryView: view
            }
          })
        }
      }
    }
    schedulePortraitNarrativeRefresh(turnId, view)
  })()
}

/**
 * 确定性摘要先上屏；异步 LLM 叙事返回后替换 summaryText（失败静默保留兜底）。
 */
function schedulePortraitNarrativeRefresh(turnId: string, view: PortraitSummaryViewModel): void {
  if (view.empty || !view.summaryText) {
    return
  }
  const signature = view.factSignature
  void generatePortraitNarrativeViaBackground({
    view: toPortraitNarrativeWireView(view),
    locale: getEffectiveUiLocale()
  })
    .then(result => {
      if (!result.ok) {
        logger.warn('Portrait', '叙事消息失败', { errorCode: result.errorCode })
        return
      }
      if (result.source === 'deterministic') {
        return
      }
      conversationTurns.value = conversationTurns.value.map(turn => {
        if (turn.role !== 'assistant' || turn.id !== turnId || !turn.portraitSummaryView) {
          return turn
        }
        // 批准/忽略后签名已变 → 丢弃过期 LLM 文案
        if (turn.portraitSummaryView.factSignature !== signature) {
          return turn
        }
        return {
          ...turn,
          portraitSummaryView: {
            ...turn.portraitSummaryView,
            summaryText: result.text
          }
        }
      })
    })
    .catch(() => {
      // 叙事失败静默保留确定性文案
    })
}

function addPortraitBusyFactIds(factIds: readonly string[]): void {
  const next = new Set(portraitBusyFactIdSet.value)
  for (const factId of factIds) {
    next.add(factId)
  }
  portraitBusyFactIdSet.value = next
  syncBusyFactIdsToModel()
}

function removePortraitBusyFactIds(factIds: readonly string[]): void {
  const next = new Set(portraitBusyFactIdSet.value)
  for (const factId of factIds) {
    next.delete(factId)
  }
  portraitBusyFactIdSet.value = next
  syncBusyFactIdsToModel()
}

/** 画像推断项：批准 → 本地视图移出 pending，行文案改 direct 措辞。 */
async function handlePortraitApprove(factId: string): Promise<void> {
  if (shouldSkipPortraitFactAction(portraitBusyFactIdSet.value, factId)) {
    return
  }
  addPortraitBusyFactIds([factId])
  try {
    const response = await portraitApproveFact(factId).catch(() => null)
    if (!response?.ok) {
      props.showToastError(props.t('portrait_action_failed'))
      return
    }
    let targetTurnId: string | null = null
    conversationTurns.value = conversationTurns.value.map(turn => {
      if (turn.role !== 'assistant' || !turn.portraitSummaryView) {
        return turn
      }
      targetTurnId = turn.id
      return {
        ...turn,
        portraitSummaryView: applyPortraitApproveToView(turn.portraitSummaryView, factId, props.t)
      }
    })
    const updated = conversationTurns.value.find(turn => turn.id === targetTurnId)
    if (updated?.role === 'assistant' && updated.portraitSummaryView) {
      schedulePortraitNarrativeRefresh(updated.id, updated.portraitSummaryView)
    }
  } finally {
    removePortraitBusyFactIds([factId])
  }
}

/** 整簇批准：依次写库后一次性更新视图。 */
async function handlePortraitApproveCluster(factIds: string[]): Promise<void> {
  const idleIds = selectIdlePortraitFactIds(portraitBusyFactIdSet.value, factIds)
  if (idleIds.length === 0) {
    return
  }
  addPortraitBusyFactIds(idleIds)
  try {
    const okIds: string[] = []
    let failCount = 0
    for (const factId of idleIds) {
      const response = await portraitApproveFact(factId).catch(() => null)
      if (response?.ok) {
        okIds.push(factId)
      } else {
        failCount += 1
      }
    }
    if (okIds.length > 0) {
      let targetTurnId: string | null = null
      conversationTurns.value = conversationTurns.value.map(turn => {
        if (turn.role !== 'assistant' || !turn.portraitSummaryView) {
          return turn
        }
        targetTurnId = turn.id
        return {
          ...turn,
          portraitSummaryView: applyPortraitApproveClusterToView(
            turn.portraitSummaryView,
            okIds,
            props.t
          )
        }
      })
      const updated = conversationTurns.value.find(turn => turn.id === targetTurnId)
      if (updated?.role === 'assistant' && updated.portraitSummaryView) {
        schedulePortraitNarrativeRefresh(updated.id, updated.portraitSummaryView)
      }
    }
    const toastKey = portraitActionFailureToastKey(okIds.length, failCount)
    if (toastKey) {
      props.showToastError(props.t(toastKey))
    }
  } finally {
    removePortraitBusyFactIds(idleIds)
  }
}

/** 画像推断项：忽略 → 本地视图移除。 */
async function handlePortraitDecline(factId: string): Promise<void> {
  if (shouldSkipPortraitFactAction(portraitBusyFactIdSet.value, factId)) {
    return
  }
  addPortraitBusyFactIds([factId])
  try {
    const response = await portraitDeclineFact(factId).catch(() => null)
    if (!response?.ok) {
      props.showToastError(props.t('portrait_action_failed'))
      return
    }
    let targetTurnId: string | null = null
    conversationTurns.value = conversationTurns.value.map(turn => {
      if (turn.role !== 'assistant' || !turn.portraitSummaryView) {
        return turn
      }
      targetTurnId = turn.id
      const nextView = applyPortraitDeclineToView(turn.portraitSummaryView, factId, props.t)
      return {
        ...turn,
        text: nextView.empty ? props.t('portrait_empty') : turn.text,
        portraitSummaryView: nextView
      }
    })
    const updated = conversationTurns.value.find(turn => turn.id === targetTurnId)
    if (
      updated?.role === 'assistant' &&
      updated.portraitSummaryView &&
      !updated.portraitSummaryView.empty
    ) {
      schedulePortraitNarrativeRefresh(updated.id, updated.portraitSummaryView)
    }
  } finally {
    removePortraitBusyFactIds([factId])
  }
}

/** 整簇忽略。 */
async function handlePortraitDeclineCluster(factIds: string[]): Promise<void> {
  const idleIds = selectIdlePortraitFactIds(portraitBusyFactIdSet.value, factIds)
  if (idleIds.length === 0) {
    return
  }
  addPortraitBusyFactIds(idleIds)
  try {
    const okIds: string[] = []
    let failCount = 0
    for (const factId of idleIds) {
      const response = await portraitDeclineFact(factId).catch(() => null)
      if (response?.ok) {
        okIds.push(factId)
      } else {
        failCount += 1
      }
    }
    if (okIds.length > 0) {
      let targetTurnId: string | null = null
      conversationTurns.value = conversationTurns.value.map(turn => {
        if (turn.role !== 'assistant' || !turn.portraitSummaryView) {
          return turn
        }
        targetTurnId = turn.id
        const nextView = applyPortraitDeclineClusterToView(turn.portraitSummaryView, okIds, props.t)
        return {
          ...turn,
          text: nextView.empty ? props.t('portrait_empty') : turn.text,
          portraitSummaryView: nextView
        }
      })
      const updated = conversationTurns.value.find(turn => turn.id === targetTurnId)
      if (
        updated?.role === 'assistant' &&
        updated.portraitSummaryView &&
        !updated.portraitSummaryView.empty
      ) {
        schedulePortraitNarrativeRefresh(updated.id, updated.portraitSummaryView)
      }
    }
    const toastKey = portraitActionFailureToastKey(okIds.length, failCount)
    if (toastKey) {
      props.showToastError(props.t(toastKey))
    }
  } finally {
    removePortraitBusyFactIds(idleIds)
  }
}

defineExpose({
  schedulePortraitClusterThenNarrative,
  handlePortraitApprove,
  handlePortraitDecline,
  handlePortraitApproveCluster,
  handlePortraitDeclineCluster
})
</script>

<template>
  <div class="portrait-panel-entry">
    <AppButton
      type="button"
      variant="text"
      :busy="portraitEntryBusy"
      :busy-label="t('portrait_entry_busy')"
      @click="openPortraitSummary"
    >
      {{ t('portrait_entry_open') }}
    </AppButton>
    <AppButton
      type="button"
      variant="text"
      :title="t('portrait_manage_personalization')"
      :aria-label="t('portrait_manage_personalization')"
      @click="void focusOrOpenSettingsTab({ section: 'personalization' })"
    >
      {{ t('settings_personalization_manage_link') }}
    </AppButton>
  </div>
</template>

<style scoped>
.portrait-panel-entry {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2xs) var(--space-xs);
}
</style>
