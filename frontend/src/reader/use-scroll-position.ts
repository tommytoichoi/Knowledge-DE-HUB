import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { blockId, blockIndexOf } from './anchors'
import type { ContentAnchor, ScrollPosition } from './types'

/** Text above this line is under the sticky top bar (56px) or about to be. */
export const READING_LINE = 72

/** The chapter's blocks: direct children of the flow, so nothing nested or hidden is picked up. */
function blocksOf(flow: HTMLElement): HTMLElement[] {
  return Array.from(flow.children).filter((el): el is HTMLElement => el instanceof HTMLElement && Boolean(el.dataset.block))
}

/**
 * The block an anchor points into, and the offset to use inside it. After an edit of the
 * chapter the block may be gone: then the nearest earlier block, at worst the chapter opener.
 */
export function anchorBlock(flow: HTMLElement, anchor: ContentAnchor): { el: HTMLElement; offset: number } | null {
  const blocks = blocksOf(flow)
  const exact = blocks.find((b) => b.dataset.block === anchor.blockId)
  if (exact) return { el: exact, offset: anchor.offset }
  const parsed = blockIndexOf(anchor.blockId)
  const index = Number.isNaN(parsed) ? -1 : parsed
  let el: HTMLElement | undefined
  for (const b of blocks) if (blockIndexOf(b.dataset.block ?? '') <= index) el = b
  return el ? { el, offset: 0 } : null
}

/** Viewport y of an anchor: the line that holds its character, else the top of its block. */
export function anchorTop(flow: HTMLElement, anchor: ContentAnchor): number | null {
  const found = anchorBlock(flow, anchor)
  if (!found) return null
  const { el, offset } = found
  if (offset > 0) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let chars = 0
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      const length = t.textContent?.length ?? 0
      if (offset < chars + length) {
        const range = document.createRange()
        range.setStart(t, offset - chars)
        range.setEnd(t, offset - chars + 1)
        const rect = range.getBoundingClientRect()
        if (rect.height > 0) return rect.top
        break
      }
      chars += length
    }
  }
  return el.getBoundingClientRect().top
}

/**
 * Scroll mode: follows the reading position of the chapter rendered in `flowRef`, and on
 * mount scrolls to `initialAnchor` (resume) when that anchor is in this chapter.
 *
 * The position is the first block below the top bar. `onPosition` is called after mount
 * and then whenever scrolling, resizing or late-loading content changes it (at most once a
 * frame).
 */
export function useScrollPosition(
  flowRef: RefObject<HTMLElement | null>,
  chapter: string,
  initialAnchor: ContentAnchor | null | undefined,
  onPosition: (position: ScrollPosition) => void,
) {
  const restore = useRef(initialAnchor ?? null)
  const report = useRef(onPosition)
  useLayoutEffect(() => {
    report.current = onPosition
  })

  // Before paint, so a resumed chapter never flashes its first screen.
  useLayoutEffect(() => {
    const anchor = restore.current
    restore.current = null
    const flow = flowRef.current
    if (!flow || !anchor || anchor.chapter !== chapter) return
    const top = anchorTop(flow, anchor)
    if (top !== null) window.scrollTo({ top: Math.max(0, window.scrollY + top - READING_LINE), behavior: 'instant' })
  }, [flowRef, chapter])

  useEffect(() => {
    const flow = flowRef.current
    if (!flow) return
    let frame = 0
    const measure = () => {
      frame = 0
      const blocks = blocksOf(flow)
      const first = blocks.find((b) => b.getBoundingClientRect().bottom > READING_LINE) ?? blocks[blocks.length - 1]
      const rect = flow.getBoundingClientRect()
      report.current({
        anchor: { chapter, blockId: first?.dataset.block ?? blockId(chapter, 'title'), offset: 0 },
        fraction: rect.height > 0 ? Math.min(1, Math.max(0, (window.innerHeight - rect.top) / rect.height)) : 0,
        atEnd: rect.height > 0 && rect.bottom <= window.innerHeight + 1,
      })
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    schedule()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    const resized = new ResizeObserver(schedule) // images and fonts arriving late move the text
    resized.observe(flow)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      resized.disconnect()
    }
  }, [flowRef, chapter])
}
