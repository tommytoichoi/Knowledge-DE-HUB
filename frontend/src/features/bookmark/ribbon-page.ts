import { anchorToPage, visiblePages } from '../../reader/anchors.ts'
import type { ContentAnchor, Page } from '../../reader/types'

/*
 * Pages mode: where the ribbon sits for the pages as they are cut right now (RDR-03).
 * Everything is derived from the bookmark's content anchor on every render, so a new cut
 * (font size, window size, Pages ⇄ Scroll) moves the ribbon to the page that now holds it.
 */

/** Which gutter the ribbon hangs in. `spine`: between the pages, on neither. */
export type RibbonSide = 'spine' | 'left' | 'right' | 'single'

export interface RibbonPlacement {
  /** Page that holds the bookmark with this cut, -1 without a bookmark. */
  page: number
  /** Is that page on screen, or earlier / later in the book? */
  where: 'none' | 'here' | 'before' | 'after'
  side: RibbonSide
}

/** Side of the spine a page lies on: in a spread, page 0 opens alone on the right. */
export const sideOfPage = (page: number, spread: boolean): RibbonSide => (!spread ? 'single' : page % 2 === 1 ? 'left' : 'right')

export function ribbonPlacement(pages: Page[], anchor: ContentAnchor | null, view: number, spread: boolean): RibbonPlacement {
  const page = anchor ? anchorToPage(pages, anchor) : -1
  if (page < 0) return { page: -1, where: 'none', side: spread ? 'spine' : 'single' }
  const visible = visiblePages(view, spread, pages.length)
  if (visible.includes(page)) return { page, where: 'here', side: sideOfPage(page, spread) }
  // Earlier pages lie in the left stack, later ones in the right stack.
  const before = page < (visible[0] ?? 0)
  return { page, where: before ? 'before' : 'after', side: !spread ? 'single' : before ? 'left' : 'right' }
}

/**
 * The page a new bookmark goes on: the page in front of the reader, unless that one cannot
 * be marked (a "coming soon" page) and the other page of the spread can. A drop on one side
 * of the spine asks for that side first. -1: nothing on screen can be marked.
 */
export function markTarget(
  pages: Page[],
  visible: readonly number[],
  front: number,
  canMark: (chapter: string) => boolean,
  prefer?: 'left' | 'right',
): number {
  const preferred = prefer ? visible.filter((p) => sideOfPage(p, true) === prefer) : []
  for (const p of [...preferred, front, ...visible]) {
    const page = pages[p]
    if (page && visible.includes(p) && page.kind === 'flow' && canMark(page.chapter)) return p
  }
  return -1
}
