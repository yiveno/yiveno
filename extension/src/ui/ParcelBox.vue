<script setup lang="ts">
/**
 * 导出/导入共享牛皮纸箱：箱身·四盖·胶带·阴影·正面标记·侧面标识。
 * 姿态由宿主仪式经 data-part WAAPI 编排；本组件只渲染同构几何与 mark/size 差异。
 */
import { computed, useId } from 'vue'

import type { ParcelBoxMark, ParcelBoxSize, ParcelBoxState } from '@/ui/parcel-box'

defineOptions({ name: 'ParcelBox' })

const props = withDefaults(
  defineProps<{
    /** 正面标记：品牌 logo+YIVENO 或 用户头像/首字+名 */
    mark: ParcelBoxMark
    /** 盖/胶带语义态（data-state）；矩阵仍由编排写 data-part */
    state: ParcelBoxState
    /** export=原生坐标（面板 zoom 2×）；import=舞台 0.8 落位 */
    size: ParcelBoxSize
    /** 品牌标深浅：auto 跟 :root；light/dark 显式覆写（导出面板用） */
    colorScheme?: 'auto' | 'light' | 'dark'
  }>(),
  {
    colorScheme: 'auto'
  }
)

const emit = defineEmits<{
  /** 用户头像加载失败 → 宿主可置 avatarBroken */
  avatarError: []
}>()

const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
const idKraftNoise = `pb-kraft-noise-${uid}`
const idKraftFlute = `pb-kraft-flute-${uid}`
const idGradLeft = `pb-grad-left-${uid}`
const idGradRight = `pb-grad-right-${uid}`
const idGradTop = `pb-grad-top-${uid}`
const idGradTopShade = `pb-grad-top-shade-${uid}`
const idGradCavity = `pb-grad-cavity-${uid}`
const idTapeSheen = `pb-tape-sheen-${uid}`
const idGroundGrad = `pb-ground-grad-${uid}`

function resolveExtensionAssetUrl(assetPath: string, fallbackUrl: string): string {
  const runtime = (globalThis as { chrome?: { runtime?: { getURL?: (path: string) => string } } })
    .chrome?.runtime
  if (runtime && typeof runtime.getURL === 'function') {
    return runtime.getURL(assetPath)
  }
  return fallbackUrl
}

const brandLogoLightUrl = resolveExtensionAssetUrl('images/logo-mark.svg', '/images/logo-mark.svg')
const brandLogoDarkUrl = resolveExtensionAssetUrl(
  'images/logo-mark-mono-dark.svg',
  '/images/logo-mark-mono-dark.svg'
)

const markKind = computed(() => props.mark.kind)
const isBrand = computed(() => props.mark.kind === 'brand')
const brandValuableLabel = computed(() =>
  props.mark.kind === 'brand' && props.mark.valuableLabel?.trim()
    ? props.mark.valuableLabel.trim()
    : 'VALUABLE'
)
const isImportSize = computed(() => props.size === 'import')

const ownerMark = computed(() => (props.mark.kind === 'owner' ? props.mark : null))
const showOwnerAvatar = computed(
  () => Boolean(ownerMark.value?.avatarUrl) && !ownerMark.value?.avatarBroken
)

/** 导入舞台：原生 154 心 → (126,136)×0.8；导出无内层缩放 */
const assemblyInnerTransform = computed(() =>
  isImportSize.value ? 'translate(126, 136) scale(0.8) translate(-154, -123)' : undefined
)

const colorSchemeAttr = computed(() =>
  props.colorScheme === 'auto' ? undefined : props.colorScheme
)

/** 胶带不透明度：与整合前两仪式各自定稿一致 */
const tapeTopOpacity = computed(() => (isBrand.value ? 0.76 : 0.78))
const tapeTongueOpacity = computed(() => (isBrand.value ? 0.8 : 0.82))

function onAvatarError(): void {
  emit('avatarError')
}
</script>

<template>
  <g
    class="parcel-box"
    :data-state="state"
    :data-size="size"
    :data-mark="markKind"
    :data-color-scheme="colorSchemeAttr"
    data-testid="parcel-box"
  >
    <defs>
      <filter :id="idKraftNoise" x="0%" y="0%" width="100%" height="100%">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.82"
          numOctaves="2"
          seed="11"
          result="grain"
        />
        <feColorMatrix type="saturate" values="0" in="grain" result="mono" />
        <feComponentTransfer in="mono">
          <feFuncA type="linear" slope="0.09" />
        </feComponentTransfer>
      </filter>

      <pattern :id="idKraftFlute" width="14" height="14" patternUnits="userSpaceOnUse">
        <path
          d="M 0 3.5 L 14 3.5 M 0 10.5 L 14 10.5"
          stroke="var(--epr-kraft-fiber)"
          stroke-width="0.6"
          opacity="0.22"
        />
        <circle cx="3" cy="2" r="0.55" fill="var(--epr-kraft-speck)" opacity="0.24" />
        <circle cx="10.5" cy="6.5" r="0.45" fill="var(--epr-kraft-speck)" opacity="0.18" />
        <circle cx="6.5" cy="12" r="0.5" fill="var(--epr-kraft-fiber)" opacity="0.2" />
        <path
          d="M 9 1.5 L 11.5 2.1 M 1.5 8.8 L 3.8 9.2"
          stroke="var(--epr-kraft-speck)"
          stroke-width="0.45"
          opacity="0.2"
        />
      </pattern>

      <linearGradient :id="idGradLeft" x1="0" y1="0" x2="0.85" y2="1">
        <stop offset="0%" stop-color="var(--epr-kraft-left-hi)" />
        <stop offset="100%" stop-color="var(--epr-kraft-left-lo)" />
      </linearGradient>
      <linearGradient :id="idGradRight" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="var(--epr-kraft-right-hi)" />
        <stop offset="100%" stop-color="var(--epr-kraft-right-lo)" />
      </linearGradient>
      <linearGradient :id="idGradTop" x1="0" y1="0" x2="1" y2="0.9">
        <stop offset="0%" stop-color="var(--epr-kraft-top-hi)" />
        <stop offset="100%" stop-color="var(--epr-kraft-top-lo)" />
      </linearGradient>
      <linearGradient :id="idGradTopShade" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="var(--epr-kraft-top-lo)" />
        <stop offset="100%" stop-color="var(--epr-kraft-left-lo)" />
      </linearGradient>
      <linearGradient :id="idGradCavity" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="var(--epr-cavity-top)" />
        <stop offset="100%" stop-color="var(--epr-cavity-deep)" />
      </linearGradient>

      <linearGradient :id="idTapeSheen" x1="0" y1="0" x2="1" y2="0.4">
        <stop offset="0%" stop-color="var(--epr-tape-glint)" stop-opacity="0" />
        <stop offset="34%" stop-color="var(--epr-tape-glint)" stop-opacity="0.34" />
        <stop offset="46%" stop-color="var(--epr-tape-glint)" stop-opacity="0.06" />
        <stop offset="72%" stop-color="var(--epr-tape-glint)" stop-opacity="0.22" />
        <stop offset="100%" stop-color="var(--epr-tape-glint)" stop-opacity="0" />
      </linearGradient>

      <radialGradient :id="idGroundGrad" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="var(--epr-shadow-core)" stop-opacity="0.92" />
        <stop offset="68%" stop-color="var(--epr-shadow-soft)" stop-opacity="0.45" />
        <stop offset="100%" stop-color="var(--epr-shadow-soft)" stop-opacity="0" />
      </radialGradient>
    </defs>

    <!-- 落地阴影：export / import 几何各自定稿 -->
    <g
      v-if="!isImportSize"
      data-part="ground-shadow"
      class="parcel-box__shadow parcel-box__anim parcel-box__shadow--export"
    >
      <ellipse cx="154" cy="186" rx="82" ry="19" :fill="`url(#${idGroundGrad})`" />
      <path
        d="M 154 166 L 228 164 L 154 201 L 80 164 Z"
        fill="var(--epr-shadow-core)"
        opacity="0.55"
      />
    </g>
    <g
      v-else
      data-part="ground-shadow"
      class="parcel-box__shadow parcel-box__anim parcel-box__shadow--import"
    >
      <ellipse cx="126" cy="191" rx="68" ry="15" :fill="`url(#${idGroundGrad})`" />
      <path
        d="M 126 174 L 185 172 L 126 202 L 67 172 Z"
        fill="var(--epr-shadow-core)"
        opacity="0.46"
      />
    </g>

    <!-- 阴影与箱体之间（导出散花层等，保 SVG 叠序） -->
    <slot name="mid" />

    <g
      data-part="parcel-assembly"
      class="parcel-box__assembly parcel-box__anim"
      :class="isImportSize ? 'parcel-box__assembly--import' : 'parcel-box__assembly--export'"
    >
      <g :transform="assemblyInnerTransform">
        <!-- 后侧开盖内面 -->
        <g transform="translate(154, 49)">
          <g data-part="flap-bl-in" class="parcel-box__hinge parcel-box__anim">
            <path
              d="M 0 0 L -74 37 L -86.21 6.17 L -12.21 -30.83 Z"
              fill="var(--epr-kraft-inner-shade)"
              stroke="var(--epr-kraft-stroke)"
              stroke-width="1.2"
              stroke-linejoin="round"
            />
            <path
              d="M 0 0 L -74 37 L -86.21 6.17 L -12.21 -30.83 Z"
              :fill="`url(#${idKraftFlute})`"
            />
          </g>
          <g data-part="flap-br-in" class="parcel-box__hinge parcel-box__anim">
            <path
              d="M 0 0 L 74 37 L 93.61 -6.73 L 19.61 -43.73 Z"
              fill="var(--epr-kraft-inner)"
              stroke="var(--epr-kraft-stroke)"
              stroke-width="1.2"
              stroke-linejoin="round"
            />
            <path
              d="M 0 0 L 74 37 L 93.61 -6.73 L 19.61 -43.73 Z"
              :fill="`url(#${idKraftFlute})`"
            />
          </g>
        </g>

        <!-- 箱内暗腔 + 腔内容（导入 inner-stack 等） -->
        <g data-part="cavity" class="parcel-box__layer parcel-box__anim">
          <path d="M 154 49 L 80 86 L 154 123 L 228 86 Z" :fill="`url(#${idGradCavity})`" />
          <path d="M 154 49 L 80 86 L 80 100 L 154 81 Z" fill="var(--epr-cavity-left)" />
          <path d="M 154 49 L 228 86 L 228 100 L 154 81 Z" fill="var(--epr-cavity-right)" />
          <path
            d="M 154 49 L 154 81"
            fill="none"
            stroke="var(--epr-kraft-stroke)"
            stroke-width="1"
            opacity="0.55"
          />
          <slot name="cavity" />
        </g>

        <!-- 腔口与箱身之间（导出划重点卡片 clip 层） -->
        <slot name="mouth" />

        <!-- 箱体前侧外壁 + 正面标记 + 侧面标识 -->
        <g class="parcel-box__body">
          <path
            d="M 80 86 L 154 123 L 154 197 L 80 160 Z"
            :fill="`url(#${idGradLeft})`"
            stroke="var(--epr-kraft-stroke)"
            stroke-width="1.2"
            stroke-linejoin="round"
          />
          <path d="M 80 86 L 154 123 L 154 197 L 80 160 Z" :fill="`url(#${idKraftFlute})`" />
          <path
            d="M 154 123 L 228 86 L 228 160 L 154 197 Z"
            :fill="`url(#${idGradRight})`"
            stroke="var(--epr-kraft-stroke)"
            stroke-width="1.2"
            stroke-linejoin="round"
          />
          <path d="M 154 123 L 228 86 L 228 160 L 154 197 Z" :fill="`url(#${idKraftFlute})`" />
          <path
            d="M 80 86 L 154 123 L 228 86 L 228 160 L 154 197 L 80 160 Z"
            fill="var(--epr-kraft-speck)"
            :filter="`url(#${idKraftNoise})`"
            opacity="0.55"
          />
          <path
            d="M 154 124 L 154 195.5"
            fill="none"
            stroke="var(--epr-kraft-highlight)"
            stroke-width="1.1"
            opacity="0.55"
          />
          <path
            d="M 81.5 159.5 L 154 196 L 226.5 159.5"
            fill="none"
            stroke="var(--epr-kraft-edge-shadow)"
            stroke-width="1.5"
            opacity="0.35"
          />
          <path
            d="M 81 88.5 L 154 125 L 227 88.5"
            fill="none"
            stroke="var(--epr-kraft-edge-shadow)"
            stroke-width="0.9"
            opacity="0.28"
          />

          <!-- 正面标记位：品牌 -->
          <g
            v-if="isBrand"
            transform="matrix(0.8944, 0.4472, 0, 1, 80, 86)"
            class="parcel-box__print"
            data-testid="parcel-box-brand-mark"
          >
            <foreignObject x="22" y="14" width="30" height="30" class="parcel-box__logo-fo">
              <span
                xmlns="http://www.w3.org/1999/xhtml"
                class="parcel-box__logo"
                aria-hidden="true"
              >
                <img
                  class="parcel-box__logo-img parcel-box__logo-img--light"
                  :src="brandLogoLightUrl"
                  alt=""
                  width="30"
                  height="30"
                  decoding="async"
                />
                <img
                  class="parcel-box__logo-img parcel-box__logo-img--dark"
                  :src="brandLogoDarkUrl"
                  alt=""
                  width="30"
                  height="30"
                  decoding="async"
                />
              </span>
            </foreignObject>
            <text x="37" y="54.5" text-anchor="middle" class="parcel-box__print-wordmark">
              YIVENO
            </text>
          </g>

          <!-- 正面标记位：用户 -->
          <g
            v-else-if="ownerMark"
            transform="matrix(0.8944, 0.4472, 0, 1, 80, 86)"
            class="parcel-box__print"
            data-testid="import-unbox-owner-mark"
          >
            <foreignObject x="18" y="10" width="36" height="36" class="parcel-box__owner-fo">
              <span
                xmlns="http://www.w3.org/1999/xhtml"
                class="parcel-box__owner"
                aria-hidden="true"
              >
                <img
                  v-if="showOwnerAvatar"
                  class="parcel-box__owner-avatar"
                  :src="ownerMark.avatarUrl"
                  alt=""
                  width="36"
                  height="36"
                  decoding="async"
                  @error="onAvatarError"
                />
                <span v-else class="parcel-box__owner-initial">{{ ownerMark.initial }}</span>
              </span>
            </foreignObject>
            <text
              x="36"
              y="58"
              text-anchor="middle"
              class="parcel-box__print-owner-name"
              :aria-label="ownerMark.label"
            >
              {{ ownerMark.printLabel }}
            </text>
          </g>

          <!-- 侧面标识：品牌 = 居中几何棱钻 + 贵重物品；用户 = 向上箭头 + 箱标 + INBOUND -->
          <g
            v-if="isBrand"
            transform="matrix(0.8944, -0.4472, 0, 1, 154, 123)"
            class="parcel-box__print"
            data-testid="parcel-box-valuable-mark"
          >
            <!-- 居中几何棱钻轮廓（珍贵资产标识，单色油墨镂空风，对齐胶带垂边中轴 x=41.4） -->
            <g
              stroke="var(--epr-ink-print)"
              stroke-width="1.2"
              stroke-linecap="round"
              stroke-linejoin="round"
              fill="none"
              opacity="0.52"
            >
              <path d="M 36.2 26.5 L 46.6 26.5 L 49.8 32 L 41.4 43 L 33 32 Z" />
              <path d="M 33.5 32 L 49.3 32" stroke-width="0.95" />
              <path
                d="M 36.2 26.5 L 38.7 32 L 41.4 43 L 44.1 32 L 46.6 26.5"
                stroke-width="0.9"
                opacity="0.82"
              />
            </g>
            <!-- 贵重物品镂空印框 -->
            <rect
              x="22.4"
              y="50.5"
              width="38"
              height="10.5"
              fill="none"
              stroke="var(--epr-ink-print)"
              stroke-width="0.85"
              stroke-dasharray="12 1 18 0.9 14 1"
              opacity="0.38"
            />
            <text
              x="41.4"
              y="57.9"
              text-anchor="middle"
              class="parcel-box__print-code parcel-box__print-code--valuable"
            >
              {{ brandValuableLabel }}
            </text>
          </g>
          <g v-else transform="matrix(0.8944, -0.4472, 0, 1, 154, 123)" class="parcel-box__print">
            <g
              stroke="var(--epr-ink-print)"
              stroke-width="1.25"
              stroke-linecap="round"
              stroke-linejoin="round"
              fill="none"
              opacity="0.5"
            >
              <path d="M 31 39 L 31 28 M 28 31.2 L 31 28 L 34 31.2" />
              <path d="M 38 39 L 38 28 M 35 31.2 L 38 28 L 41 31.2" />
              <path d="M 27.5 42 L 41.5 42" stroke-dasharray="6 0.8 7" />
            </g>
            <g
              stroke="var(--epr-ink-print)"
              stroke-width="1.15"
              stroke-linecap="round"
              stroke-linejoin="round"
              fill="none"
              opacity="0.48"
            >
              <rect x="49" y="28" width="11" height="14" rx="1.4" />
              <path d="M 52 32.5 H 57 M 52 36 H 56" />
            </g>
            <rect
              x="24"
              y="52"
              width="38"
              height="9.5"
              fill="none"
              stroke="var(--epr-ink-print)"
              stroke-width="0.8"
              stroke-dasharray="11 1 16 0.8"
              opacity="0.36"
            />
            <text x="27.5" y="58.8" class="parcel-box__print-code parcel-box__print-code--inbound">
              INBOUND
            </text>
          </g>
        </g>

        <!-- 防尘翼外侧面 -->
        <g transform="translate(154, 49)">
          <g data-part="flap-bl-out" class="parcel-box__hinge parcel-box__anim">
            <path
              d="M 0 0 L -74 37 L -48 50 L 26 13 Z"
              fill="var(--epr-kraft-dust)"
              stroke="var(--epr-kraft-stroke)"
              stroke-width="1.2"
              stroke-linejoin="round"
            />
            <path d="M 0 0 L -74 37 L -48 50 L 26 13 Z" :fill="`url(#${idKraftFlute})`" />
          </g>
        </g>
        <g transform="translate(228, 86)">
          <g data-part="flap-fr-out" class="parcel-box__hinge parcel-box__anim">
            <path
              d="M 0 0 L -74 37 L -100 24 L -26 -13 Z"
              fill="var(--epr-kraft-dust)"
              stroke="var(--epr-kraft-stroke)"
              stroke-width="1.2"
              stroke-linejoin="round"
            />
            <path d="M 0 0 L -74 37 L -100 24 L -26 -13 Z" :fill="`url(#${idKraftFlute})`" />
          </g>
        </g>

        <!-- 主箱盖外侧面 -->
        <g transform="translate(154, 49)">
          <g data-part="flap-br-out" class="parcel-box__hinge parcel-box__anim">
            <path
              d="M 0 0 L 74 37 L 37 55.5 L -37 18.5 Z"
              :fill="`url(#${idGradTop})`"
              stroke="var(--epr-kraft-stroke)"
              stroke-width="1.2"
              stroke-linejoin="round"
            />
            <path d="M 0 0 L 74 37 L 37 55.5 L -37 18.5 Z" :fill="`url(#${idKraftFlute})`" />
            <path
              d="M 2 2.4 L 71 36.9"
              stroke="var(--epr-kraft-highlight)"
              stroke-width="0.9"
              opacity="0.5"
            />
          </g>
        </g>
        <g transform="translate(80, 86)">
          <g data-part="flap-fl-out" class="parcel-box__hinge parcel-box__anim">
            <path
              d="M 0 0 L 74 37 L 111 18.5 L 37 -18.5 Z"
              :fill="`url(#${idGradTopShade})`"
              stroke="var(--epr-kraft-stroke)"
              stroke-width="1.2"
              stroke-linejoin="round"
            />
            <path d="M 0 0 L 74 37 L 111 18.5 L 37 -18.5 Z" :fill="`url(#${idKraftFlute})`" />
            <path
              d="M 2.5 2.4 L 72 37.2"
              stroke="var(--epr-kraft-edge-shadow)"
              stroke-width="0.9"
              opacity="0.3"
            />
          </g>
        </g>

        <!-- 横向闭合中缝 -->
        <g transform="matrix(0.8944, 0.4472, -0.8944, 0.4472, 117, 67.5)">
          <g data-part="seam-crease" class="parcel-box__hinge parcel-box__anim">
            <rect
              x="0"
              y="-0.8"
              width="82.73"
              height="1.6"
              fill="var(--epr-kraft-stroke)"
              opacity="0.65"
            />
          </g>
        </g>

        <!-- 封箱胶带 -->
        <g transform="matrix(0.8944, 0.4472, -0.8944, 0.4472, 117, 67.5)">
          <g data-part="tape-top" class="parcel-box__hinge parcel-box__anim">
            <path
              d="M 1.4 -7.6 L 0 -5.2 L 1.6 -2.8 L 0.2 -0.3 L 1.7 2.2 L 0.1 4.8 L 1.5 7.6 L 82.73 7.6 L 82.73 -7.6 Z"
              fill="var(--epr-tape)"
              :fill-opacity="tapeTopOpacity"
              stroke="var(--epr-tape-border)"
              stroke-width="0.6"
            />
            <path
              d="M 1.4 -7.6 L 0 -5.2 L 1.6 -2.8 L 0.2 -0.3 L 1.7 2.2 L 0.1 4.8 L 1.5 7.6 L 82.73 7.6 L 82.73 -7.6 Z"
              :fill="`url(#${idTapeSheen})`"
            />
            <line
              x1="1.6"
              y1="-6.6"
              x2="82.2"
              y2="-6.6"
              stroke="var(--epr-tape-glint)"
              stroke-width="0.85"
              opacity="0.45"
            />
            <text x="42" y="1.9" text-anchor="middle" class="parcel-box__tape-print">
              YIVENO · YIVENO · YIVENO
            </text>
          </g>
        </g>
        <g transform="matrix(0.8944, -0.4472, 0, 1, 191, 104.5)">
          <g data-part="tape-tongue" class="parcel-box__hinge parcel-box__anim">
            <path
              d="M -7.6 0 L 7.6 0 L 7.6 15.6 L 5.1 17.4 L 2.7 15.5 L 0.3 17.2 L -2.1 15.7 L -4.7 17.5 L -7.6 15.8 Z"
              fill="var(--epr-tape-dark)"
              :fill-opacity="tapeTongueOpacity"
              stroke="var(--epr-tape-border)"
              stroke-width="0.55"
            />
            <rect
              x="-7"
              y="0.5"
              width="14"
              height="2.2"
              fill="var(--epr-tape-glint)"
              opacity="0.24"
            />
            <text x="0" y="10.2" text-anchor="middle" class="parcel-box__tape-print-sm">
              YIVENO
            </text>
          </g>
        </g>

        <!-- 撕起卷曲胶带（导入拆箱用；默认隐，导出编排不碰） -->
        <g transform="translate(191, 104.5)">
          <g data-part="tape-curl" class="parcel-box__hinge parcel-box__anim" style="opacity: 0">
            <path
              d="M -6 -5 C -2 -18, 12 -24, 24 -18 L 28 -10 C 15 -14, 4 -9, 1 3 Z"
              fill="var(--epr-tape)"
              fill-opacity="0.84"
              stroke="var(--epr-tape-border)"
              stroke-width="0.65"
            />
            <path
              d="M -4 -6 C 1 -15, 11 -19, 22 -15"
              fill="none"
              stroke="var(--epr-tape-glint)"
              stroke-width="1.1"
              opacity="0.5"
            />
          </g>
        </g>
      </g>
    </g>
  </g>
</template>

<style scoped>
.parcel-box__shadow--export {
  transform-box: view-box;
  transform-origin: 154px 184px;
}

.parcel-box__shadow--import {
  transform-box: view-box;
  transform-origin: 126px 190px;
}

.parcel-box__assembly--export {
  transform-box: view-box;
  transform-origin: 154px 197px;
}

.parcel-box__assembly--import {
  transform-box: view-box;
  transform-origin: 126px 186px;
}

.parcel-box__hinge {
  transform-origin: 0 0;
}

.parcel-box__logo-fo {
  overflow: visible;
  pointer-events: none;
}

.parcel-box__logo {
  display: block;
  width: 30px;
  height: 30px;
  line-height: 0;
}

.parcel-box__logo-img {
  display: block;
  width: 30px;
  height: 30px;
  object-fit: contain;
  filter: saturate(0.32) contrast(0.95);
  opacity: 0.72;
  mix-blend-mode: multiply;
}

.parcel-box__logo-img--dark {
  display: none;
}

:global(:root[data-color-scheme='dark']) .parcel-box__logo-img--light {
  display: none;
}

:global(:root[data-color-scheme='dark']) .parcel-box__logo-img--dark {
  display: block;
  filter: saturate(0.28) brightness(0.92);
  opacity: 0.66;
  mix-blend-mode: screen;
}

.parcel-box[data-color-scheme='dark'] .parcel-box__logo-img--light {
  display: none;
}

.parcel-box[data-color-scheme='dark'] .parcel-box__logo-img--dark {
  display: block;
  filter: saturate(0.28) brightness(0.92);
  opacity: 0.66;
  mix-blend-mode: screen;
}

.parcel-box[data-color-scheme='light'] .parcel-box__logo-img--dark {
  display: none;
}

.parcel-box[data-color-scheme='light'] .parcel-box__logo-img--light {
  display: block;
  filter: saturate(0.32) contrast(0.95);
  opacity: 0.72;
  mix-blend-mode: multiply;
}

.parcel-box__print-wordmark {
  fill: var(--epr-ink-print);
  opacity: 0.6;
  font-size: var(--text-parcel-print-lg);
  font-weight: 700;
  letter-spacing: 0.2em;
}

.parcel-box__print-code {
  fill: var(--epr-ink-print);
  opacity: 0.36;
  font-family: var(--font-mono);
  font-size: var(--text-parcel-print-sm);
  letter-spacing: 0.06em;
}

.parcel-box__print-code--valuable {
  opacity: 0.48;
  font-weight: 600;
  letter-spacing: 0.12em;
}

.parcel-box__print-code--inbound {
  opacity: 0.42;
}

.parcel-box__print-owner-name {
  fill: var(--epr-ink-print);
  opacity: 0.88;
  font-size: var(--text-parcel-wb-party);
  font-weight: 700;
  letter-spacing: 0.02em;
}

.parcel-box__tape-print {
  fill: var(--epr-tape-ink);
  opacity: 0.52;
  font-size: var(--text-parcel-tape);
  font-weight: 700;
  letter-spacing: 0.14em;
}

.parcel-box[data-mark='owner'] .parcel-box__tape-print {
  opacity: 0.56;
}

.parcel-box__tape-print-sm {
  fill: var(--epr-tape-ink);
  opacity: 0.44;
  font-size: var(--text-parcel-tape-sm);
  font-weight: 700;
  letter-spacing: 0.06em;
}

.parcel-box[data-mark='owner'] .parcel-box__tape-print-sm {
  opacity: 0.48;
}

.parcel-box__owner-fo {
  overflow: visible;
  pointer-events: none;
}

.parcel-box__owner {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: var(--radius-full);
  overflow: hidden;
  background: color-mix(in srgb, var(--epr-ink-print) 14%, transparent);
  line-height: 0;
}

.parcel-box__owner-avatar {
  display: block;
  width: 36px;
  height: 36px;
  object-fit: cover;
  opacity: 0.92;
  mix-blend-mode: multiply;
}

.parcel-box__owner-initial {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  font-size: var(--text-parcel-wb-val-strong);
  font-weight: 700;
  line-height: 1;
  color: var(--epr-ink-print);
  opacity: 0.78;
  text-transform: uppercase;
}

:global(:root[data-color-scheme='dark']) .parcel-box__owner-avatar {
  mix-blend-mode: screen;
  opacity: 0.82;
}
</style>
