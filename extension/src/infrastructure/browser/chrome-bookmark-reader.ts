import { optionalProp } from '@/core/common/optional-props'
import { isSavablePageUrl } from '@/infrastructure/browser/active-tab-reader'

/** Chrome 书签树中可导入的叶子节点。 */
export interface ChromeBookmarkLeaf {
  chromeBookmarkId: string
  title: string
  url: string
  parentFolderId?: string
  chromeCreatedAt?: string
}

/** 将单个 Chrome 书签节点转为可导入叶子；文件夹或不可保存 URL 返回 null。 */
export function toChromeBookmarkLeaf(
  node: chrome.bookmarks.BookmarkTreeNode
): ChromeBookmarkLeaf | null {
  if (!node.url || !isSavablePageUrl(node.url)) {
    return null
  }

  const chromeCreatedAt =
    typeof node.dateAdded === 'number' ? new Date(node.dateAdded).toISOString() : undefined

  return {
    chromeBookmarkId: node.id,
    title: node.title.trim() || node.url,
    url: node.url,
    ...optionalProp('parentFolderId', node.parentId),
    ...optionalProp('chromeCreatedAt', chromeCreatedAt)
  }
}

/** 将 Chrome 书签树扁平化为可保存的 http(s) 书签。 */
export function flattenChromeBookmarkTree(
  nodes: chrome.bookmarks.BookmarkTreeNode[]
): ChromeBookmarkLeaf[] {
  const leaves: ChromeBookmarkLeaf[] = []

  const visit = (node: chrome.bookmarks.BookmarkTreeNode): void => {
    const leaf = toChromeBookmarkLeaf(node)
    if (leaf) {
      leaves.push(leaf)
    }

    for (const child of node.children ?? []) {
      visit(child)
    }
  }

  for (const node of nodes) {
    visit(node)
  }

  return leaves
}

/** 读取单个 Chrome 书签节点。 */
export async function readChromeBookmarkById(
  chromeBookmarkId: string
): Promise<chrome.bookmarks.BookmarkTreeNode | null> {
  const nodes = await chrome.bookmarks.get(chromeBookmarkId)
  return nodes[0] ?? null
}

/** 读取整棵 Chrome 书签树（原始节点；Vault / probe 等需完整树时用）。 */
export async function readChromeBookmarkTree(): Promise<chrome.bookmarks.BookmarkTreeNode[]> {
  return chrome.bookmarks.getTree()
}

/** 读取子树（含根节点自身）。 */
export async function readChromeBookmarkSubTree(
  rootId: string
): Promise<chrome.bookmarks.BookmarkTreeNode[]> {
  return chrome.bookmarks.getSubTree(rootId)
}

/** 读取某节点的直接子节点。 */
export async function readChromeBookmarkChildren(
  parentId: string
): Promise<chrome.bookmarks.BookmarkTreeNode[]> {
  return chrome.bookmarks.getChildren(parentId)
}

/** 创建书签或文件夹（DEV probe / 同步路径经本 adapter，禁止业务层直调 chrome.bookmarks）。 */
export async function createChromeBookmark(
  bookmark: chrome.bookmarks.CreateDetails
): Promise<chrome.bookmarks.BookmarkTreeNode> {
  return chrome.bookmarks.create(bookmark)
}

/** 递归删除书签节点（含文件夹子树）。 */
export async function removeChromeBookmarkTree(id: string): Promise<void> {
  await chrome.bookmarks.removeTree(id)
}

/** 读取整棵 Chrome 书签树并扁平化。 */
export async function readChromeBookmarkLeaves(): Promise<ChromeBookmarkLeaf[]> {
  const tree = await readChromeBookmarkTree()
  return flattenChromeBookmarkTree(tree)
}
