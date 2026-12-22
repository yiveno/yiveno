<script setup lang="ts">
/**
 * DEV-only：理解拆解探针节。
 * 输入自然语言 → 并列跑本机规则 / 云端 LLM；chip 复用 RecallUnderstandingEcho 形态。
 * 只读：不写库、不触发检索。
 */
import { computed, ref, watch } from 'vue'

import type { DevProbeUnderstandDecomposePathDto } from '@/core/messaging/debug-messages'
import {
  formatRecallUnderstandingEchoChips,
  type RecallUnderstandingEchoChip
} from '@/core/recall/format-recall-understanding-echo'
import type { RecallBehaviorHint, RecallObjectType } from '@/core/recall/parse-recall-clue-types'
import RecallUnderstandingEcho from '@/pages/sidepanel/components/RecallUnderstandingEcho.vue'
import { t } from '@/infrastructure/i18n/t'

defineOptions({ name: 'UnderstandDecomposeProbe' })

const clue = ref('我加了附注的那篇逻辑学文章')
const busy = ref(false)
const errorText = ref<string | null>(null)
const pathResults = ref<DevProbeUnderstandDecomposePathDto[]>([])
/** both | rules | llm */
const mode = ref<'both' | 'rules' | 'llm'>('both')

let debounceTimer: ReturnType<typeof setTimeout> | null = null

type PathView = {
  dto: DevProbeUnderstandDecomposePathDto
  chips: RecallUnderstandingEchoChip[]
}

function pathsPayload(): Array<'rules' | 'llm'> | undefined {
  if (mode.value === 'both') return undefined
  return [mode.value]
}

async function runDecompose(): Promise<void> {
  const trimmed = clue.value.trim()
  if (!trimmed) {
    pathResults.value = []
    errorText.value = null
    return
  }
  if (!import.meta.env.DEV) {
    errorText.value = '仅开发构建可用'
    return
  }
  busy.value = true
  errorText.value = null
  try {
    const response = (await chrome.runtime.sendMessage({
      scope: 'background',
      type: 'DEV_PROBE_UNDERSTAND_DECOMPOSE',
      payload: {
        clue: trimmed,
        ...(pathsPayload() ? { paths: pathsPayload() } : {})
      }
    })) as
      | { ok: true; clue: string; paths: DevProbeUnderstandDecomposePathDto[] }
      | { ok: false; errorCode?: string; error?: string }
      | undefined
    if (!response || response.ok !== true) {
      errorText.value =
        response && 'error' in response && response.error
          ? response.error
          : response && 'errorCode' in response
            ? String(response.errorCode)
            : 'Background 无响应'
      pathResults.value = []
      return
    }
    pathResults.value = response.paths
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : '发送失败'
    pathResults.value = []
  } finally {
    busy.value = false
  }
}

function scheduleRun(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
  }
  debounceTimer = setTimeout(() => {
    void runDecompose()
  }, 320)
}

watch([clue, mode], () => {
  scheduleRun()
})

const pathViews = computed((): PathView[] =>
  pathResults.value.map(dto => {
    const objectTypes = dto.objectTypes.filter((v): v is RecallObjectType =>
      [
        'poem',
        'article',
        'song',
        'video',
        'code',
        'command',
        'page',
        'password',
        'quote',
        'bookmark'
      ].includes(v)
    )
    const behaviorHints = dto.behaviorHints.filter((v): v is RecallBehaviorHint =>
      ['half_read', 'often_opened', 'recently_saved'].includes(v)
    )
    const chips = formatRecallUnderstandingEchoChips(
      {
        objectTypes,
        contentTerms: dto.contentTerms,
        behaviorHints,
        noteHint: dto.noteHint,
        ...(dto.timeLabel ? { timeLabel: dto.timeLabel } : {})
      },
      t
    )
    return { dto, chips }
  })
)

function pathTitle(path: 'rules' | 'llm'): string {
  return path === 'rules' ? '本机规则' : '云端 LLM'
}

// 挂载后跑一次默认线索
void runDecompose()
</script>

<template>
  <section class="udp-card" aria-labelledby="udp-title">
    <h2 id="udp-title">理解拆解（DEV）</h2>
    <p class="udp-hint">
      随意输入自然语言，对照本机规则 / 云端 LLM 槽位与耗时。chip
      与理解行同形态；只读展示，不写库、不检索。生产包不含本面。
    </p>
    <label class="udp-label" for="udp-clue">线索</label>
    <textarea
      id="udp-clue"
      v-model="clue"
      class="udp-textarea"
      rows="2"
      spellcheck="false"
      placeholder="例如：我加了附注的那篇逻辑学文章"
    />
    <div class="udp-modes" role="group" aria-label="对照路径">
      <button
        type="button"
        class="udp-mode"
        :class="{ 'udp-mode--on': mode === 'both' }"
        @click="mode = 'both'"
      >
        并列对照
      </button>
      <button
        type="button"
        class="udp-mode"
        :class="{ 'udp-mode--on': mode === 'rules' }"
        @click="mode = 'rules'"
      >
        仅本机
      </button>
      <button
        type="button"
        class="udp-mode"
        :class="{ 'udp-mode--on': mode === 'llm' }"
        @click="mode = 'llm'"
      >
        仅云端
      </button>
      <button type="button" class="udp-run" :disabled="busy" @click="runDecompose">
        {{ busy ? '解析中…' : '立即跑' }}
      </button>
    </div>
    <p v-if="errorText" class="udp-error">{{ errorText }}</p>
    <div v-for="view in pathViews" :key="view.dto.path" class="udp-path">
      <header class="udp-path-head">
        <strong>{{ pathTitle(view.dto.path) }}</strong>
        <span class="udp-meta">
          source={{ view.dto.source }} · {{ view.dto.elapsedMs }}ms
          <template v-if="view.dto.degraded"> · 降级</template>
          <template v-if="view.dto.understandErrorKind">
            · err={{ view.dto.understandErrorKind }}
          </template>
        </span>
      </header>
      <p class="udp-slots">
        noteHint={{ view.dto.noteHint }} · objectTypes={{
          view.dto.objectTypes.length ? view.dto.objectTypes.join(',') : '∅'
        }}
        · contentTerms={{ view.dto.contentTerms.length ? view.dto.contentTerms.join(' · ') : '∅' }}
        <template v-if="view.dto.grainDroppedContentTerms.length">
          · grainDropped={{ view.dto.grainDroppedContentTerms.join(' · ') }}
        </template>
        · bridge={{ view.dto.bridgeTerms.length ? view.dto.bridgeTerms.join(' · ') : '∅' }} ·
        conf={{ view.dto.confidence }}
      </p>
      <RecallUnderstandingEcho
        v-if="view.chips.length > 0"
        :turn-id="`udp-${view.dto.path}`"
        :chips="view.chips"
        variant="block"
      />
      <p v-else class="udp-hint">无可展示 chip（无槽或仅骨架被护栏挡掉）</p>
    </div>
  </section>
</template>

<style scoped>
.udp-card {
  box-sizing: border-box;
  margin: 0 auto 0;
  padding: 16px 16px 18px;
  border: 1px solid #e5e7eb;
  border-radius: 10px;
  background: #fff;
}

.udp-card h2 {
  margin: 0 0 8px;
  font-size: 15px;
}

.udp-hint {
  margin: 0 0 10px;
  font-size: 12px;
  line-height: 1.45;
  color: #6b7280;
}

.udp-label {
  display: block;
  margin-bottom: 4px;
  font-size: 12px;
  color: #6b7280;
}

.udp-textarea {
  box-sizing: border-box;
  width: 100%;
  min-height: 56px;
  margin-bottom: 10px;
  padding: 8px 10px;
  border: 1px solid #d1d5db;
  border-radius: 8px;
  font: inherit;
  font-size: 13px;
  resize: vertical;
}

.udp-modes {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}

.udp-mode,
.udp-run {
  padding: 6px 10px;
  border: 1px solid #d1d5db;
  border-radius: 8px;
  font: inherit;
  font-size: 12px;
  background: #fff;
  cursor: pointer;
}

.udp-mode--on {
  border-color: #111;
  background: #f3f4f6;
}

.udp-run:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.udp-error {
  margin: 0 0 10px;
  font-size: 12px;
  color: #b91c1c;
}

.udp-path {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid #e5e7eb;
}

.udp-path-head {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: baseline;
  margin-bottom: 6px;
  font-size: 13px;
}

.udp-meta {
  font-family: ui-monospace, monospace;
  font-size: 11px;
  color: #6b7280;
}

.udp-slots {
  margin: 0 0 8px;
  font-family: ui-monospace, monospace;
  font-size: 11px;
  line-height: 1.4;
  color: #374151;
  word-break: break-word;
}
</style>
