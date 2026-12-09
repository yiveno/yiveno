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
  | { type: 'image_chip'; alt: string; href: string | null; domain: string } // 图片 chip（不发网）
  | { type: 'br' } // 段内软换行

/** 列表项（可嵌套块）。 */
export interface MdListItem {
  children: MdBlock[]
}

/** 块节点。 */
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
