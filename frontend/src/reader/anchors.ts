import type { ContentAnchor, Page } from './types'

/** Block id for the n-th top-level block of a chapter (`title` for the chapter opener). */
export const blockId = (chapter: string, index: number | 'title') => `${chapter}:${index}`

/** Block index from a block id: `title` → -1, unknown → NaN. */
export function blockIndexOf(id: string): number {
  const tail = id.slice(id.lastIndexOf(':') + 1)
  return tail === 'title' ? -1 : Number.parseInt(tail, 10)
}

/** Order two anchors of the same chapter: negative if a comes first. */
export function compareInChapter(a: ContentAnchor, b: ContentAnchor): number {
  return blockIndexOf(a.blockId) - blockIndexOf(b.blockId) || a.offset - b.offset
}

/** Anchor at the very start of a chapter. */
export const chapterStart = (chapter: string): ContentAnchor => ({ chapter, blockId: blockId(chapter, 'title'), offset: 0 })

/** First content position on a page. */
export function pageToAnchor(pages: Page[], pageIndex: number): ContentAnchor | null {
  return pages[pageIndex]?.start ?? null
}

/**
 * Page that contains an anchor: the last page of the anchor's chapter whose first position
 * is at or before the anchor. Works for any page size because pages are cut from the same
 * text and every page records where it starts. Unknown chapter → -1; unknown block (the
 * chapter was edited) → nearest earlier position, at worst the chapter's first page.
 */
export function anchorToPage(pages: Page[], anchor: ContentAnchor): number {
  const parsed = blockIndexOf(anchor.blockId)
  const index = Number.isNaN(parsed) ? -1 : parsed
  const offset = Number.isNaN(parsed) ? 0 : anchor.offset
  let found = -1
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i]
    if (p.chapter !== anchor.chapter) {
      if (found >= 0) break // pages of a chapter are contiguous
      continue
    }
    if (found < 0) found = i
    const key = p.startIndex - index || p.start.offset - offset
    if (key <= 0) found = i
    else break
  }
  return found
}

/** First page of a chapter, or -1. */
export function chapterFirstPage(pages: Page[], chapter: string): number {
  return pages.findIndex((p) => p.chapter === chapter)
}

/**
 * Chapters whose last page is among the pages on screen. Only written chapters count: the
 * single title page of an unwritten chapter is not an end anyone has read up to.
 */
export function chapterEndsInView(pages: Page[], visible: readonly number[]): string[] {
  const ends: string[] = []
  for (const i of visible) {
    const page = pages[i]
    if (!page || page.kind !== 'flow') continue
    if (pages[i + 1]?.chapter !== page.chapter && !ends.includes(page.chapter)) ends.push(page.chapter)
  }
  return ends
}

/**
 * How much of `chapter` has been read once the `visible` pages are on screen, 0–1:
 * its pages up to the last visible one, out of all its pages.
 */
export function chapterFractionInView(pages: Page[], visible: readonly number[], chapter: string): number {
  let first = -1
  let count = 0
  for (let i = 0; i < pages.length; i++) {
    if (pages[i].chapter !== chapter) continue
    if (first < 0) first = i
    count++
  }
  if (count === 0) return 0
  let last = -1
  for (const i of visible) if (pages[i]?.chapter === chapter && i > last) last = i
  return last < 0 ? 0 : (last - first + 1) / count
}

/**
 * Anchor for a DOM point inside a rendered block (e.g. a text selection on a page).
 * Used by highlights (RDR-04): every block element carries `data-block`, on pages too.
 * The offset counts the characters of the block's text before the point, whether the point
 * is in a text node or between two child nodes of an element (as selections often are).
 */
export function domPointToAnchor(node: Node, offset: number): ContentAnchor | null {
  const el = (node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement)?.closest<HTMLElement>(
    '[data-block]',
  )
  const id = el?.dataset.block
  if (!el || !id) return null
  const before = document.createRange()
  before.selectNodeContents(el)
  try {
    before.setEnd(node, offset)
  } catch {
    return { chapter: id.slice(0, id.lastIndexOf(':')), blockId: id, offset: 0 }
  }
  // Range#toString is the text of the text nodes in the range: the same count as textContent
  return { chapter: id.slice(0, id.lastIndexOf(':')), blockId: id, offset: before.toString().length }
}

// ── Views: what is on screen ────────────────────────────────────────────
// Spread mode is laid out like a printed book: view v shows page 2v-1 on the left and page
// 2v on the right, so page 0 opens alone on the right (the inside cover is on its left).
// Single mode: view v shows page v.

export const lastView = (pageCount: number, spread: boolean) =>
  spread ? Math.floor(pageCount / 2) : Math.max(0, pageCount - 1)

export const viewOfPage = (page: number, spread: boolean) => (spread ? Math.floor((page + 1) / 2) : page)

/** The page a reader is "on" in a view (left page of a spread, unless that is the cover). */
export function readingPageOfView(view: number, spread: boolean, pageCount: number): number {
  if (!spread) return Math.min(view, pageCount - 1)
  const left = 2 * view - 1
  return left >= 0 ? Math.min(left, pageCount - 1) : 0
}

/** Pages visible in a view (for labels like "pages 4–5"). */
export function visiblePages(view: number, spread: boolean, pageCount: number): number[] {
  if (!spread) return [view]
  return [2 * view - 1, 2 * view].filter((p) => p >= 0 && p < pageCount)
}
