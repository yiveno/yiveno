/**
 * 扩展 UI 通识图标：Lucide 线框按需内联（离线、控体积；ISC License）。
 * 增补：从 https://lucide.dev 取图标节点写入下表；禁止图标字体 / CDN / 第二套图标库。
 *
 * **库内条目类型示意（type-icon-system · 定版）：**
 * - 全部混排 → `layers`（Lucide Layers）
 * - 划重点 → `highlighter`（Lucide Highlighter）
 * - 书签 → `bookmark`（Lucide Bookmark）
 * 登记名与解析见 `memory-type-icons.ts`。
 */

/** Lucide 风格 SVG 子节点：[标签名, 属性表] */
export type AppIconNode = readonly [tag: string, attrs: Readonly<Record<string, string>>]

export const APP_ICON_NAMES = [
  'account_circle',
  'arrow_downward',
  'arrow_left',
  'arrow_up_right',
  'arrow_upward',
  'ban',
  'bell',
  'bookmark',
  'bookmark_add',
  'brush_cleaning',
  'calendar_plus',
  'celebration',
  'check',
  'check_circle',
  'close',
  'clock',
  'chevron_right',
  'chevron_up',
  'chevrons_down',
  'chevrons_up',
  'circle_alert',
  'clipboard_paste',
  'cloud',
  'cloud_check',
  'cloud_off',
  'code',
  'content_copy',
  'contrast',
  'database',
  'delete',
  'delete_key',
  'download',
  'edit_note',
  'eraser',
  'expand_more',
  'eye',
  'file_input',
  'flip_vertical',
  'fold_vertical',
  'folder',
  'folder_open',
  'format_quote',
  'funnel',
  'gauge',
  'globe',
  'highlighter',
  'history',
  'image',
  'inbox',
  'info',
  'keyboard',
  'layers',
  'library_books',
  'list_checks',
  'list_x',
  'loader_circle',
  'locate_fixed',
  'logout',
  'looks_one',
  'looks_two',
  'message_circle_plus',
  'message_square_plus',
  'mic',
  'more_horiz',
  'note',
  'open_in_new',
  'package',
  'plus',
  'radio_unchecked',
  'refresh',
  'refresh_off',
  'search',
  'search_x',
  'shuffle',
  'settings',
  'shield',
  'shield_user',
  'sliders_horizontal',
  'smartphone',
  'sparkles',
  'square',
  'square_pen',
  'stacks',
  'triangle_alert',
  'undo',
  'unfold_vertical',
  'upload',
  'user',
  'wifi_off'
] as const

export type AppIconName = (typeof APP_ICON_NAMES)[number]

/** Lucide 默认画布。 */
export const APP_ICON_VIEW_BOX = '0 0 24 24'

/** 登记名 → Lucide 源图标名（custom-* 为步骤序号自研线框）。 */
export const APP_ICON_LUCIDE_SOURCE: Record<AppIconName, string> = {
  account_circle: 'CircleUser',
  arrow_downward: 'ArrowDown',
  arrow_left: 'ArrowLeft',
  arrow_up_right: 'ArrowUpRight',
  arrow_upward: 'ArrowUp',
  ban: 'Ban',
  bell: 'Bell',
  bookmark: 'Bookmark',
  bookmark_add: 'BookmarkPlus',
  brush_cleaning: 'BrushCleaning',
  calendar_plus: 'CalendarPlus',
  celebration: 'PartyPopper',
  check: 'Check',
  check_circle: 'CircleCheck',
  close: 'X',
  clock: 'Clock',
  chevron_right: 'ChevronRight',
  chevron_up: 'ChevronUp',
  chevrons_down: 'ChevronsDown',
  chevrons_up: 'ChevronsUp',
  circle_alert: 'CircleAlert',
  clipboard_paste: 'ClipboardPaste',
  cloud: 'Cloud',
  cloud_check: 'CloudCheck',
  cloud_off: 'CloudOff',
  code: 'Code',
  content_copy: 'Copy',
  contrast: 'Contrast',
  database: 'Database',
  delete: 'Trash2',
  delete_key: 'Delete',
  download: 'Download',
  edit_note: 'Pen',
  eraser: 'Eraser',
  expand_more: 'ChevronDown',
  eye: 'Eye',
  file_input: 'FileInput',
  flip_vertical: 'FlipVertical2',
  fold_vertical: 'FoldVertical',
  folder: 'Folder',
  folder_open: 'FolderOpen',
  format_quote: 'Quote',
  funnel: 'Funnel',
  gauge: 'Gauge',
  globe: 'Globe',
  highlighter: 'Highlighter',
  history: 'History',
  image: 'Image',
  inbox: 'Inbox',
  info: 'Info',
  keyboard: 'Keyboard',
  layers: 'Layers',
  library_books: 'Library',
  list_checks: 'ListChecks',
  list_x: 'ListX',
  loader_circle: 'LoaderCircle',
  locate_fixed: 'LocateFixed',
  logout: 'LogOut',
  looks_one: 'custom-step-1',
  looks_two: 'custom-step-2',
  message_circle_plus: 'MessageCirclePlus',
  message_square_plus: 'MessageSquarePlus',
  mic: 'Mic',
  more_horiz: 'MoreHorizontal',
  note: 'Notebook',
  open_in_new: 'ExternalLink',
  package: 'Package',
  plus: 'Plus',
  radio_unchecked: 'Circle',
  refresh: 'RefreshCw',
  refresh_off: 'RefreshCwOff',
  search: 'Search',
  search_x: 'SearchX',
  shuffle: 'Shuffle',
  settings: 'Settings',
  shield: 'Shield',
  shield_user: 'ShieldUser',
  sliders_horizontal: 'SlidersHorizontal',
  smartphone: 'Smartphone',
  sparkles: 'Sparkles',
  square: 'Square',
  square_pen: 'SquarePen',
  stacks: 'Layers',
  triangle_alert: 'TriangleAlert',
  undo: 'Undo2',
  unfold_vertical: 'UnfoldVertical',
  upload: 'Upload',
  user: 'User',
  wifi_off: 'WifiOff'
}

/**
 * 子节点表。渲染时统一 fill=none + stroke=currentColor + stroke-width=2
 * （与 Lucide 默认一致；见 AppIcon / selection-toolbar）。
 */
export const APP_ICON_NODES: Record<AppIconName, readonly AppIconNode[]> = {
  account_circle: [
    ['circle', { cx: '12', cy: '12', r: '10' }],
    ['circle', { cx: '12', cy: '10', r: '3' }],
    ['path', { d: 'M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662' }]
  ] as const,
  arrow_downward: [
    ['path', { d: 'm19 12-7 7-7-7' }],
    ['path', { d: 'M12 5v14' }]
  ] as const,
  /** Lucide ArrowLeft：回退通识箭头 */
  arrow_left: [
    ['path', { d: 'm12 19-7-7 7-7' }],
    ['path', { d: 'M19 12H5' }]
  ] as const,
  /** Lucide ArrowUpRight：外链 / 新开页通识箭头（非 ExternalLink 方框款） */
  arrow_up_right: [
    ['path', { d: 'M7 7h10v10' }],
    ['path', { d: 'M7 17 17 7' }]
  ] as const,
  arrow_upward: [
    ['path', { d: 'm5 12 7-7 7 7' }],
    ['path', { d: 'M12 19V5' }]
  ] as const,
  /** Lucide Bell：设置「提醒」左栏 */
  // Lucide Ban：忽略/拒绝（与关闭 close 语义隔离）
  ban: [
    ['circle', { cx: '12', cy: '12', r: '10' }],
    ['path', { d: 'm4.9 4.9 14.2 14.2' }]
  ] as const,
  bell: [
    ['path', { d: 'M10.268 21a2 2 0 0 0 3.464 0' }],
    [
      'path',
      {
        d: 'M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326'
      }
    ]
  ] as const,
  bookmark: [
    [
      'path',
      {
        d: 'M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z'
      }
    ]
  ] as const,
  bookmark_add: [
    ['path', { d: 'M12 7v6' }],
    ['path', { d: 'M15 10H9' }],
    [
      'path',
      {
        d: 'M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z'
      }
    ]
  ] as const,
  // Lucide BrushCleaning：可重建缓存清理（中性，非永久删除）
  brush_cleaning: [
    ['path', { d: 'm16 22-1-4' }],
    [
      'path',
      {
        d: 'M19 14a1 1 0 0 0 1-1v-1a2 2 0 0 0-2-2h-3a1 1 0 0 1-1-1V4a2 2 0 0 0-4 0v5a1 1 0 0 1-1 1H6a2 2 0 0 0-2 2v1a1 1 0 0 0 1 1'
      }
    ],
    [
      'path',
      {
        d: 'M19 14H5l-1.973 6.767A1 1 0 0 0 4 22h16a1 1 0 0 0 .973-1.233z'
      }
    ],
    ['path', { d: 'm8 22 1-4' }]
  ] as const,
  celebration: [
    ['path', { d: 'M5.8 11.3 2 22l10.7-3.79' }],
    ['path', { d: 'M4 3h.01' }],
    ['path', { d: 'M22 8h.01' }],
    ['path', { d: 'M15 2h.01' }],
    ['path', { d: 'M22 20h.01' }],
    [
      'path',
      {
        d: 'm22 2-2.24.75a2.9 2.9 0 0 0-1.96 3.12c.1.86-.57 1.63-1.45 1.63h-.38c-.86 0-1.6.6-1.76 1.44L14 10'
      }
    ],
    ['path', { d: 'm22 13-.82-.33c-.86-.34-1.82.2-1.98 1.11c-.11.7-.72 1.22-1.43 1.22H17' }],
    ['path', { d: 'm11 2 .33.82c.34.86-.2 1.82-1.11 1.98C9.52 4.9 9 5.52 9 6.23V7' }],
    [
      'path',
      {
        d: 'M11 13c1.93 1.93 2.83 4.17 2 5-.83.83-3.07-.07-5-2-1.93-1.93-2.83-4.17-2-5 .83-.83 3.07.07 5 2Z'
      }
    ]
  ] as const,
  check: [['path', { d: 'M20 6 9 17l-5-5' }]] as const,
  check_circle: [
    ['circle', { cx: '12', cy: '12', r: '10' }],
    ['path', { d: 'm9 12 2 2 4-4' }]
  ] as const,
  close: [
    ['path', { d: 'M18 6 6 18' }],
    ['path', { d: 'm6 6 12 12' }]
  ] as const,
  // Lucide CalendarPlus：详情元信息创建时间
  calendar_plus: [
    ['path', { d: 'M8 2v4' }],
    ['path', { d: 'M16 2v4' }],
    ['path', { d: 'M21 13V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8' }],
    ['path', { d: 'M3 10h18' }],
    ['path', { d: 'M16 19h6' }],
    ['path', { d: 'M19 16v6' }]
  ] as const,
  // Lucide Clock：理解回声时间槽扫读锚点
  clock: [
    ['circle', { cx: '12', cy: '12', r: '10' }],
    ['polyline', { points: '12 6 12 12 16 14' }]
  ] as const,
  chevron_right: [['path', { d: 'm9 18 6-6-6-6' }]] as const,
  chevron_up: [['path', { d: 'm18 15-6-6-6 6' }]] as const,
  chevrons_down: [
    ['path', { d: 'm7 6 5 5 5-5' }],
    ['path', { d: 'm7 13 5 5 5-5' }]
  ] as const,
  chevrons_up: [
    ['path', { d: 'm17 11-5-5-5 5' }],
    ['path', { d: 'm17 18-5-5-5 5' }]
  ] as const,
  circle_alert: [
    ['circle', { cx: '12', cy: '12', r: '10' }],
    ['line', { x1: '12', x2: '12', y1: '8', y2: '12' }],
    ['line', { x1: '12', x2: '12.01', y1: '16', y2: '16' }]
  ] as const,
  // Lucide ClipboardPaste：从 AI 粘贴导入等
  clipboard_paste: [
    ['path', { d: 'M12 14h8' }],
    ['path', { d: 'M16 4h2a2 2 0 0 1 2 2v2.37' }],
    ['path', { d: 'm17 17 3-3-3-3' }],
    ['path', { d: 'M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-.37' }],
    ['rect', { x: '8', y: '2', width: '8', height: '4', rx: '1' }]
  ] as const,
  cloud: [['path', { d: 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9' }]] as const,
  // Lucide CloudCheck：条目已同步
  cloud_check: [
    ['path', { d: 'm17 15-5.5 5.5L9 18' }],
    ['path', { d: 'M5.516 16.07A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 3.501 7.327' }]
  ] as const,
  // Lucide CloudOff：条目未同步（云 + 斜杠）
  cloud_off: [
    ['path', { d: 'M10.94 5.274A7 7 0 0 1 15.71 10h1.79a4.5 4.5 0 0 1 4.222 6.057' }],
    ['path', { d: 'M18.796 18.81A4.5 4.5 0 0 1 17.5 19H9A7 7 0 0 1 5.79 5.78' }],
    ['path', { d: 'm2 2 20 20' }]
  ] as const,
  // Lucide Code：Markdown 原文视图切换
  code: [
    ['path', { d: 'm16 18 6-6-6-6' }],
    ['path', { d: 'm8 6-6 6 6 6' }]
  ] as const,
  content_copy: [
    ['rect', { width: '8', height: '4', x: '8', y: '2', rx: '1', ry: '1' }],
    ['path', { d: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2' }]
  ] as const,
  /** Lucide Contrast：外观 / 颜色模式 */
  contrast: [
    ['circle', { cx: '12', cy: '12', r: '10' }],
    ['path', { d: 'M12 18a6 6 0 0 0 0-12v12z' }]
  ] as const,
  // Lucide Database：设置 · 数据管理
  database: [
    ['ellipse', { cx: '12', cy: '5', rx: '9', ry: '3' }],
    ['path', { d: 'M3 5v14a9 3 0 0 0 18 0V5' }],
    ['path', { d: 'M3 12a9 3 0 0 0 18 0' }]
  ] as const,
  delete: [
    ['path', { d: 'M10 11v6' }],
    ['path', { d: 'M14 11v6' }],
    ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6' }],
    ['path', { d: 'M3 6h18' }],
    ['path', { d: 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }]
  ] as const,
  // Lucide Delete：退格键形（批注行删；与 trash `delete` 区分）
  delete_key: [
    [
      'path',
      {
        d: 'M10 5a2 2 0 0 0-1.344.519l-6.328 5.74a1 1 0 0 0 0 1.481l6.328 5.741A2 2 0 0 0 10 19h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2z'
      }
    ],
    ['path', { d: 'm12 9 6 6' }],
    ['path', { d: 'm18 9-6 6' }]
  ] as const,
  // Lucide Eraser：抹学习/信号/行为等记录（非删资产；配 danger tone）
  eraser: [
    [
      'path',
      {
        d: 'M21 21H8a2 2 0 0 1-1.42-.587l-3.994-3.999a2 2 0 0 1 0-2.828l10-10a2 2 0 0 1 2.829 0l5.999 6a2 2 0 0 1 0 2.828L12.834 21'
      }
    ],
    ['path', { d: 'm5.082 11.09 8.828 8.828' }]
  ] as const,
  download: [
    ['path', { d: 'M12 15V3' }],
    ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
    ['path', { d: 'm7 10 5 5 5-5' }]
  ] as const,
  // Lucide Pen：附注编辑 / 添加附注入口（登记名仍 edit_note）
  edit_note: [
    [
      'path',
      {
        d: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z'
      }
    ]
  ] as const,
  expand_more: [['path', { d: 'm6 9 6 6 6-6' }]] as const,
  // Lucide Eye：Markdown 排版阅读视图切换
  eye: [
    [
      'path',
      {
        d: 'M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0'
      }
    ],
    ['circle', { cx: '12', cy: '12', r: '3' }]
  ] as const,
  // Lucide FileInput：Vault 导入划重点（消除 upload 云上传歧义）
  file_input: [
    ['path', { d: 'M4 22h14a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v4' }],
    ['path', { d: 'M14 2v4a2 2 0 0 0 2 2h4' }],
    ['path', { d: 'M2 15h10' }],
    ['path', { d: 'm9 18 3-3-3-3' }]
  ] as const,
  flip_vertical: [
    ['path', { d: 'M12 3v18' }],
    ['path', { d: 'm16 7-4-4-4 4' }],
    ['path', { d: 'M8 17l4 4 4-4' }]
  ] as const,
  // Lucide FoldVertical：书签树全部收起
  fold_vertical: [
    ['path', { d: 'M12 22v-6' }],
    ['path', { d: 'M12 8V2' }],
    ['path', { d: 'M4 12H2' }],
    ['path', { d: 'M10 12H8' }],
    ['path', { d: 'M16 12h-2' }],
    ['path', { d: 'M22 12h-2' }],
    ['path', { d: 'm15 19-3-3-3 3' }],
    ['path', { d: 'm15 5-3 3-3-3' }]
  ] as const,
  folder: [
    [
      'path',
      {
        d: 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z'
      }
    ]
  ] as const,
  folder_open: [
    [
      'path',
      {
        d: 'm6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2'
      }
    ]
  ] as const,
  format_quote: [
    [
      'path',
      {
        d: 'M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z'
      }
    ],
    [
      'path',
      {
        d: 'M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z'
      }
    ]
  ] as const,
  // Lucide Funnel：仅此站 / 收窄来源
  funnel: [
    [
      'path',
      {
        d: 'M10 20a1 1 0 0 0 .553.895l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .517-1.341L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.742 1.67l7.225 7.989A2 2 0 0 1 10 14z'
      }
    ]
  ] as const,
  // Lucide Gauge：设置 · 使用情况
  gauge: [
    ['path', { d: 'm12 14 4-4' }],
    ['path', { d: 'M3.34 19a10 10 0 1 1 17.32 0' }]
  ] as const,
  // Lucide Globe：结合当前页
  globe: [
    ['circle', { cx: '12', cy: '12', r: '10' }],
    ['path', { d: 'M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20' }],
    ['path', { d: 'M2 12h20' }]
  ] as const,
  // Lucide Highlighter：库内「划重点」类型示意（type-icon-system 定版）
  highlighter: [
    ['path', { d: 'm9 11-6 6v3h9l3-3' }],
    ['path', { d: 'm22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4' }]
  ] as const,
  // Lucide History：详情元信息最后编辑（无 pencil-clock）
  history: [
    ['path', { d: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8' }],
    ['path', { d: 'M3 3v5h5' }],
    ['path', { d: 'M12 7v5l4 2' }]
  ] as const,
  // Lucide Inbox：空库 / 空列表通识
  inbox: [
    ['polyline', { points: '22 12 16 12 14 15 10 15 8 12 2 12' }],
    [
      'path',
      {
        d: 'M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z'
      }
    ]
  ] as const,
  info: [
    ['circle', { cx: '12', cy: '12', r: '10' }],
    ['path', { d: 'M12 16v-4' }],
    ['path', { d: 'M12 8h.01' }]
  ] as const,
  // Lucide Keyboard：设置 · 快捷键
  keyboard: [
    ['path', { d: 'M10 8h.01' }],
    ['path', { d: 'M12 12h.01' }],
    ['path', { d: 'M14 8h.01' }],
    ['path', { d: 'M16 12h.01' }],
    ['path', { d: 'M18 8h.01' }],
    ['path', { d: 'M6 8h.01' }],
    ['path', { d: 'M7 16h10' }],
    ['path', { d: 'M8 12h.01' }],
    ['rect', { width: '20', height: '16', x: '2', y: '4', rx: '2' }]
  ] as const,
  library_books: [
    ['path', { d: 'm16 6 4 14' }],
    ['path', { d: 'M12 6v14' }],
    ['path', { d: 'M8 8v12' }],
    ['path', { d: 'M4 4v16' }]
  ] as const,
  list_checks: [
    ['path', { d: 'M11 18H3' }],
    ['path', { d: 'M11 12H3' }],
    ['path', { d: 'M11 6H3' }],
    ['path', { d: 'm15 18 2 2 4-4' }],
    ['path', { d: 'm15 12 2 2 4-4' }],
    ['path', { d: 'm15 6 2 2 4-4' }]
  ] as const,
  // Lucide ListX：Vault 编辑态「取消全选」（与 list_checks 成对）
  list_x: [
    ['path', { d: 'M16 5H3' }],
    ['path', { d: 'M11 12H3' }],
    ['path', { d: 'M16 19H3' }],
    ['path', { d: 'm15.5 9.5 5 5' }],
    ['path', { d: 'm20.5 9.5-5 5' }]
  ] as const,
  // Lucide Image：摘录远程图片未入库占位
  image: [
    ['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2', ry: '2' }],
    ['circle', { cx: '9', cy: '9', r: '2' }],
    ['path', { d: 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21' }]
  ] as const,
  // Lucide LoaderCircle：内容刷新等待（模糊遮罩中心）
  loader_circle: [['path', { d: 'M21 12a9 9 0 1 1-6.219-8.56' }]] as const,
  locate_fixed: [
    ['line', { x1: '2', x2: '5', y1: '12', y2: '12' }],
    ['line', { x1: '19', x2: '22', y1: '12', y2: '12' }],
    ['line', { x1: '12', x2: '12', y1: '2', y2: '5' }],
    ['line', { x1: '12', x2: '12', y1: '19', y2: '22' }],
    ['circle', { cx: '12', cy: '12', r: '7' }],
    ['circle', { cx: '12', cy: '12', r: '3' }]
  ] as const,
  /** Lucide LogOut：账号区退出登录 */
  logout: [
    ['path', { d: 'm16 17 5-5-5-5' }],
    ['path', { d: 'M21 12H9' }],
    ['path', { d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' }]
  ] as const,
  looks_one: [
    ['circle', { cx: '12', cy: '12', r: '10' }],
    ['path', { d: 'M10 16V8h2' }],
    ['path', { d: 'M9 16h4' }]
  ] as const,
  looks_two: [
    ['circle', { cx: '12', cy: '12', r: '10' }],
    ['path', { d: 'M9 9a2 2 0 0 1 2-2h1.5a2 2 0 0 1 0 4H11a2 2 0 0 0 0 4h1.5a2 2 0 0 0 2-2' }]
  ] as const,
  message_circle_plus: [
    [
      'path',
      {
        d: 'M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719'
      }
    ],
    ['path', { d: 'M8 12h8' }],
    ['path', { d: 'M12 8v8' }]
  ] as const,
  // Lucide MessageSquarePlus：详情批注轴新增入口
  message_square_plus: [
    ['path', { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }],
    ['path', { d: 'M12 7v6' }],
    ['path', { d: 'M9 10h6' }]
  ] as const,
  open_in_new: [
    ['path', { d: 'M15 3h6v6' }],
    ['path', { d: 'M10 14 21 3' }],
    ['path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }]
  ] as const,
  package: [
    [
      'path',
      {
        d: 'M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z'
      }
    ],
    ['path', { d: 'M12 22V12' }],
    ['path', { d: 'm3.3 7 8.7 5 8.7-5' }],
    ['path', { d: 'M7.5 4.27 16.5 9.63' }]
  ] as const,
  // Lucide Plus：金库摘录 Tab 手动新增入口（圆圈描边由按钮提供）
  plus: [
    ['path', { d: 'M5 12h14' }],
    ['path', { d: 'M12 5v14' }]
  ] as const,
  // Lucide Circle：未选中勾选态
  radio_unchecked: [['circle', { cx: '12', cy: '12', r: '10' }]] as const,
  refresh: [
    ['path', { d: 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8' }],
    ['path', { d: 'M21 3v5h-5' }],
    ['path', { d: 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16' }],
    ['path', { d: 'M8 16H3v5' }]
  ] as const,
  // Lucide RefreshCwOff：书签自动收录关闭态胶囊
  refresh_off: [
    ['path', { d: 'M21 8L18.74 5.74A9.75 9.75 0 0 0 12 3C11 3 10.03 3.16 9.13 3.47' }],
    ['path', { d: 'M8 16H3v5' }],
    ['path', { d: 'M3 12C3 9.51 4 7.26 5.64 5.64' }],
    ['path', { d: 'm3 16 2.26 2.26A9.75 9.75 0 0 0 12 21c2.49 0 4.74-1 6.36-2.64' }],
    ['path', { d: 'M21 12c0 1-.16 1.97-.47 2.87' }],
    ['path', { d: 'M21 3v5h-5' }],
    ['path', { d: 'M22 22 2 2' }]
  ] as const,
  // Lucide Search：金库工具栏查找入口
  search: [
    ['circle', { cx: '11', cy: '11', r: '8' }],
    ['path', { d: 'm21 21-4.3-4.3' }]
  ] as const,
  // Lucide SearchX：搜索无结果
  search_x: [
    ['path', { d: 'm13.5 8.5-5 5' }],
    ['path', { d: 'm8.5 8.5 5 5' }],
    ['circle', { cx: '11', cy: '11', r: '8' }],
    ['path', { d: 'm21 21-4.3-4.3' }]
  ] as const,
  shuffle: [
    ['path', { d: 'm18 14 4 4-4 4' }],
    ['path', { d: 'm18 2 4 4-4 4' }],
    ['path', { d: 'M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22' }],
    ['path', { d: 'M2 6h1.9c1.5 0 2.9.9 3.6 2.2' }],
    ['path', { d: 'M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8' }]
  ] as const,
  // Lucide Mic：composer 语音录入
  mic: [
    ['path', { d: 'M12 19v3' }],
    ['path', { d: 'M19 10v2a7 7 0 0 1-14 0v-2' }],
    ['rect', { x: '9', y: '2', width: '6', height: '13', rx: '3' }]
  ] as const,
  // Lucide MoreHorizontal：附注时间轴折叠入口（还有更多）
  more_horiz: [
    ['circle', { cx: '12', cy: '12', r: '1' }],
    ['circle', { cx: '19', cy: '12', r: '1' }],
    ['circle', { cx: '5', cy: '12', r: '1' }]
  ] as const,
  note: [
    ['path', { d: 'M2 6h4' }],
    ['path', { d: 'M2 10h4' }],
    ['path', { d: 'M2 14h4' }],
    ['path', { d: 'M2 18h4' }],
    ['rect', { width: '16', height: '20', x: '4', y: '2', rx: '2' }],
    ['path', { d: 'M16 2v20' }]
  ] as const,
  settings: [
    [
      'path',
      {
        d: 'M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915'
      }
    ],
    ['circle', { cx: '12', cy: '12', r: '3' }]
  ] as const,
  /** Lucide SlidersHorizontal：composer 检索偏好（页上下文 / 来源），与顶栏设置齿轮异形 */
  sliders_horizontal: [
    ['line', { x1: '21', x2: '14', y1: '4', y2: '4' }],
    ['line', { x1: '10', x2: '3', y1: '4', y2: '4' }],
    ['line', { x1: '21', x2: '12', y1: '12', y2: '12' }],
    ['line', { x1: '8', x2: '3', y1: '12', y2: '12' }],
    ['line', { x1: '21', x2: '16', y1: '20', y2: '20' }],
    ['line', { x1: '12', x2: '3', y1: '20', y2: '20' }],
    ['line', { x1: '14', x2: '14', y1: '2', y2: '6' }],
    ['line', { x1: '8', x2: '8', y1: '10', y2: '14' }],
    ['line', { x1: '16', x2: '16', y1: '18', y2: '22' }]
  ] as const,
  // Lucide Shield：设置 · 隐私与学习
  shield: [
    [
      'path',
      {
        d: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z'
      }
    ]
  ] as const,
  // Lucide ShieldUser：Settings 隐私顶栏说明卡
  shield_user: [
    [
      'path',
      {
        d: 'M20 13c0 5-3.5 7.5-7.55 8.95a1 1 0 0 1-.9 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z'
      }
    ],
    ['path', { d: 'M6.376 18.91a6 6 0 0 1 11.249.003' }],
    ['circle', { cx: '12', cy: '11', r: '4' }]
  ] as const,
  smartphone: [
    ['rect', { x: '6', y: '2', width: '12', height: '20', rx: '2', ry: '2' }],
    ['path', { d: 'M12 18h.01' }]
  ] as const,
  // Lucide Sparkles：设置 · AI
  sparkles: [
    [
      'path',
      {
        d: 'M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z'
      }
    ],
    ['path', { d: 'M20 2v4' }],
    ['path', { d: 'M22 4h-4' }],
    ['circle', { cx: '4', cy: '20', r: '2' }]
  ] as const,
  // Lucide Square 实心：终止生成等「停」态（fill 覆盖 AppIcon 默认 fill=none）
  square: [
    [
      'rect',
      {
        width: '14',
        height: '14',
        x: '5',
        y: '5',
        rx: '1',
        fill: 'currentColor',
        stroke: 'none'
      }
    ]
  ] as const,
  // Lucide SquarePen：Vault 进入编辑/操作模式（非多选 list_checks）
  square_pen: [
    ['path', { d: 'M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7' }],
    [
      'path',
      {
        d: 'M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z'
      }
    ]
  ] as const,
  // Lucide Layers：库内「全部」类型示意（type-icon-system）；`stacks` 同源路径供格式化视图等复用
  layers: [
    [
      'path',
      {
        d: 'M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z'
      }
    ],
    ['path', { d: 'M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12' }],
    ['path', { d: 'M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17' }]
  ] as const,
  stacks: [
    [
      'path',
      {
        d: 'M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z'
      }
    ],
    ['path', { d: 'M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12' }],
    ['path', { d: 'M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17' }]
  ] as const,
  triangle_alert: [
    ['path', { d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3' }],
    ['path', { d: 'M12 9v4' }],
    ['path', { d: 'M12 17h.01' }]
  ] as const,
  // Lucide Undo2：撤销（如了解事实软删回退）
  undo: [
    ['path', { d: 'M9 14 4 9l5-5' }],
    ['path', { d: 'M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11' }]
  ] as const,
  // Lucide UnfoldVertical：书签树全部展开
  unfold_vertical: [
    ['path', { d: 'M12 22v-6' }],
    ['path', { d: 'M12 8V2' }],
    ['path', { d: 'M4 12H2' }],
    ['path', { d: 'M10 12H8' }],
    ['path', { d: 'M16 12h-2' }],
    ['path', { d: 'M22 12h-2' }],
    ['path', { d: 'm15 19-3 3-3-3' }],
    ['path', { d: 'm15 5-3-3-3 3' }]
  ] as const,
  // Lucide Upload：从备份恢复
  upload: [
    ['path', { d: 'M12 3v12' }],
    ['path', { d: 'm17 8-5-5-5 5' }],
    ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }]
  ] as const,
  user: [
    ['path', { d: 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2' }],
    ['circle', { cx: '12', cy: '7', r: '4' }]
  ] as const,
  // Lucide WifiOff：断网薄适配条披露（ADR-021；非离线产品）
  wifi_off: [
    ['path', { d: 'M12 20h.01' }],
    ['path', { d: 'M8.5 16.429a5 5 0 0 1 7 0' }],
    ['path', { d: 'M5 12.859a10 10 0 0 1 5.17-2.69' }],
    ['path', { d: 'M19 12.859a10 10 0 0 0-2.007-1.523' }],
    ['path', { d: 'M2 8.82a15 15 0 0 1 4.177-2.643' }],
    ['path', { d: 'M22 8.82a15 15 0 0 0-11.288-3.764' }],
    ['path', { d: 'm2 2 20 20' }]
  ] as const
}

/** 读取已登记图标的 SVG 子节点。 */
export function getAppIconNodes(name: AppIconName): readonly AppIconNode[] {
  return APP_ICON_NODES[name]
}

/** Lucide 统一 viewBox（参数保留：调用方按图标名查询，便于以后按名差异化）。 */
export function getAppIconViewBox(name?: AppIconName): string {
  void name
  return APP_ICON_VIEW_BOX
}
