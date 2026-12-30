/**
 * 摘录 Markdown AST（仅 detail 入口使用；禁止 sidepanel/content/background import）。
 */

/** 表格列对齐。 */
export type MdAlign = 'left' | 'center' | 'right' | null

/** 内联节点。 */
export type MdInline =
  | { type: 'text'; value: string } // 纯文本
  | { type: 'code'; value: string } // 行内代码
  | { type: 'strong'; children: MdInline[] } // 粗体
  | { type: 'em'; children: MdInline[] } // 斜体
  | { type: 'del'; children: MdInline[] } // 删除线
  | { type: 'link'; href: string; children: MdInline[] } // 安全协议链接
  | { type: 'image_chip'; alt: string; href: string | null; domain: string } // 远程图片节点（排版层渲染 img；失败/不安全回退占位）
  | { type: 'br' } // 段内软换行

/** 列表项（可嵌套块）。 */
export interface MdListItem {
  children: MdBlock[]
}

/** 块节点（解析 AST；不含渲染投影）。 */
export type MdBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: MdInline[] } // ATX 标题
  | { type: 'paragraph'; children: MdInline[] } // 段落（breaks）
  | { type: 'ul'; items: MdListItem[] } // 无序列表
  | { type: 'ol'; start: number; items: MdListItem[] } // 有序列表
  | { type: 'blockquote'; children: MdBlock[] } // 引用
  | { type: 'code'; lang: string; value: string } // 围栏代码
  | {
      type: 'table'
      align: MdAlign[]
      header: MdInline[][]
      rows: MdInline[][][]
    } // GFM 表格
  | { type: 'hr' } // 分隔线

/**
 * 远程图片投影节点（仅渲染层；不改 AST / 存储）。
 * 安全 http(s) 时详情排版直接渲染 img；失败或不安全协议回退占位。
 * `imageHref` / `sourceHref` 仅 http(s) 可作 src/href；不安全协议为 null。
 */
export type MdRemoteImagePlaceholder = {
  type: 'remote_image_placeholder'
  alt: string
  domain: string
  imageHref: string | null
  sourceHref: string | null
}

/** 投影后的列表项。 */
export interface MdProjectedListItem {
  children: MdProjectedBlock[]
}

/**
 * 详情排版视图用的块（AST + 图片占位投影）。
 * 容器块在投影后改持 `MdProjectedBlock`，以便嵌套占位。
 */
export type MdProjectedBlock =
  | {
      type: 'heading'
      level: 1 | 2 | 3 | 4 | 5 | 6
      children: MdInline[]
      /** 详情标题刻度导航锚点；annotate 后写入。 */
      headingIdx?: number
    }
  | { type: 'paragraph'; children: MdInline[] }
  | { type: 'ul'; items: MdProjectedListItem[] }
  | { type: 'ol'; start: number; items: MdProjectedListItem[] }
  | { type: 'blockquote'; children: MdProjectedBlock[] }
  | { type: 'code'; lang: string; value: string }
  | {
      type: 'table'
      align: MdAlign[]
      header: MdInline[][]
      rows: MdInline[][][]
    }
  | { type: 'hr' }
  | MdRemoteImagePlaceholder
