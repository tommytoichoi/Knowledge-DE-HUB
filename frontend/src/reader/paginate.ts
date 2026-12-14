import { sourceRangeForTextSlice } from './source-ranges'
import { blockIndexOf, chapterStart } from './anchors'
import type { ContentAnchor, Page, PageBlock } from './types'

/*
 * Pagination engine (RDR-01).
 *
 * A chapter is first laid out as one long column in a hidden container that has exactly
 * the width and typography of a page's text column. Pages are then vertical slices
 * [y0, y1) of that column. Cut points are only chosen where the text can break cleanly:
 *   - between two blocks,
 *   - between two lines of a paragraph / list / blockquote,
 *   - between two lines of a code block or two rows of a table, but only when that block is
 *     taller than a whole page (otherwise it moves to the next page in one piece).
 * A page shows the blocks that intersect its slice, absolutely positioned at their measured
 * y, inside a box clipped to the slice. That keeps every page's DOM small (cheap to flip)
 * and the layout identical to what was measured.
 */

type BreakRule = 'never' | 'lines' | 'lines-if-tall' | 'rows-if-tall'

interface MeasuredBlock {
  el: HTMLElement
  id: string
  index: number
  top: number
  bottom: number
  rule: BreakRule
  heading: boolean
  html: string
  cuts?: number[]
}

function breakRule(el: HTMLElement): BreakRule {
  switch (el.tagName) {
    case 'P':
    case 'UL':
    case 'OL':
    case 'BLOCKQUOTE':
    case 'DL':
      return 'lines'
    case 'PRE':
      return 'lines-if-tall'
    case 'TABLE':
      return 'rows-if-tall'
    default:
      return 'never' // headings, the chapter opener, rules, anything unknown
  }
}

const HEADING = /^(H[1-6]|HEADER)$/

/** Vertical bands occupied by text lines inside an element, relative to `originY`. */
function lineBands(el: HTMLElement, originY: number, scale: number): [number, number][] {
  const rects: [number, number][] = []
  const range = document.createRange()
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.textContent?.trim()) continue
    range.selectNodeContents(t)
    for (const r of range.getClientRects()) if (r.height > 0) rects.push([(r.top - originY) / scale, (r.bottom - originY) / scale])
  }
  rects.sort((a, b) => a[0] - b[0])
  const bands: [number, number][] = []
  for (const [top, bottom] of rects) {
    const last = bands[bands.length - 1]
    if (last && top < last[1] - 1) last[1] = Math.max(last[1], bottom)
    else bands.push([top, bottom])
  }
  return bands
}

/** Candidate cut positions strictly inside a block. */
function innerCuts(b: MeasuredBlock, originY: number, scale: number): number[] {
  if (b.cuts) return b.cuts
  let cuts: number[] = []
  if (b.rule === 'rows-if-tall') {
    for (const tr of b.el.querySelectorAll('tr')) cuts.push((tr.getBoundingClientRect().bottom - originY) / scale)
  } else if (b.rule !== 'never') {
    const bands = lineBands(b.el, originY, scale)
    for (let i = 0; i < bands.length - 1; i++) cuts.push((bands[i][1] + bands[i + 1][0]) / 2)
  }
  cuts = cuts.filter((y) => y > b.top + 1 && y < b.bottom - 1)
  b.cuts = cuts
  return cuts
}

/** Character offset of the first character below `clientY` inside an element. */
export function charOffsetAt(el: HTMLElement, clientY: number): number {
  const range = document.createRange()
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let chars = 0
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const len = t.textContent?.length ?? 0
    range.selectNodeContents(t)
    const rects = range.getClientRects()
    const last = rects[rects.length - 1]
    if (!last || last.bottom <= clientY) {
      chars += len
      continue
    }
    // binary search: first character whose vertical middle is below the cut
    let lo = 0
    let hi = len
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      range.setStart(t, mid)
      range.setEnd(t, mid + 1)
      const r = range.getBoundingClientRect()
      if ((r.top + r.bottom) / 2 > clientY) hi = mid
      else lo = mid + 1
    }
    return chars + lo
  }
  return chars
}

/**
 * Split one measured chapter into pages.
 * @param flow  the hidden chapter container: `position: relative`, children = blocks with `data-block`.
 * @param pageH height of a page's text column.
 */
export function paginateChapter(flow: HTMLElement, chapter: string, chapterIndex: number, pageH: number, source?: string): Page[] {
  const origin = flow.getBoundingClientRect()
  // Admin preview scales the book to fit. Measure in page coordinates, not screen pixels.
  const scale = flow.offsetWidth ? origin.width / flow.offsetWidth : 1
  const blocks: MeasuredBlock[] = []
  for (const child of flow.children) {
    const el = child as HTMLElement
    const id = el.dataset.block
    if (!id) continue
    const r = el.getBoundingClientRect()
    const top = (r.top - origin.top) / scale
    const clone = el.cloneNode(true) as HTMLElement
    clone.style.cssText += `;position:absolute;top:${top}px;left:0;right:0;margin:0`
    blocks.push({
      el,
      id,
      index: blockIndexOf(id),
      top,
      bottom: (r.bottom - origin.top) / scale,
      rule: breakRule(el),
      heading: HEADING.test(el.tagName),
      html: clone.outerHTML,
    })
  }
  if (blocks.length === 0) return [stubPage(chapter, chapterIndex)]

  const end = Math.ceil(blocks[blocks.length - 1].bottom)
  const H = Math.max(80, pageH)
  /** [visible from, visible to] per page. The gap between two blocks is never shown at a page top. */
  const slices: [number, number][] = []
  let y0 = 0

  while (y0 < end - 1) {
    const limit = y0 + H
    if (end <= limit) {
      slices.push([y0, end])
      break
    }
    // Best break = the lowest one that still fits. `stop` ends this page, `next` starts the next.
    let stop = -1
    let next = -1
    let between = -1 // break between blocks: index of the block that starts the next page
    for (let k = 0; k < blocks.length; k++) {
      const b = blocks[k]
      if (b.top > limit) {
        // gap before b: fits if the previous block ends on this page
        const prev = blocks[k - 1]
        if (prev && prev.bottom <= limit && b.top > y0 + 0.5 && prev.bottom > stop) {
          stop = prev.bottom
          next = b.top
          between = k
        }
        break
      }
      if (k > 0 && b.top > y0 + 0.5 && b.top > stop) {
        stop = b.top
        next = b.top
        between = k
      }
      const tall = b.bottom - b.top > H
      const splittable = b.rule === 'lines' || (tall && b.rule !== 'never')
      if (splittable && b.top < limit && b.bottom > limit) {
        const all = innerCuts(b, origin.top, scale)
        const cuts = all.filter((y) => y > y0 + 0.5 && y <= limit)
        if (!cuts.length) continue
        let pick = cuts[cuts.length - 1]
        // widow: never leave a single line of a paragraph alone at the top of the next page
        if (b.rule === 'lines' && pick === all[all.length - 1] && cuts.length >= 2 && cuts[cuts.length - 2] > y0 + H * 0.6) {
          pick = cuts[cuts.length - 2]
        }
        // orphan: a lone first line at the bottom of a page → the paragraph starts on the next page
        if (b.rule === 'lines' && pick === all[0] && b.top > y0 + 0.5) continue
        if (pick > stop) {
          stop = pick
          next = pick
          between = -1
        }
      }
    }
    if (stop < 0) {
      stop = limit // nothing breakable fits (one enormous line / image): hard cut
      next = limit
    } else if (between > 0) {
      // keep a heading with the text that follows it
      const h = blocks[between - 1]
      if (h.heading && h.top > y0 + 0.5 && between - 1 > 0) {
        stop = blocks[between - 2].bottom
        next = h.top
      }
    }
    slices.push([y0, Math.min(stop, limit)])
    y0 = next
  }

  return slices.map(([a, b]) => {
    const visible: PageBlock[] = blocks
      .filter((blk) => blk.top < b - 0.5 && blk.bottom > a + 0.5)
      .map((blk) => ({ id: blk.id, html: blk.html }))
    const first = blocks.find((blk) => blk.bottom > a + 0.5) ?? blocks[0]
    const offset = first.top >= a - 0.5 ? 0 : charOffsetAt(first.el, origin.top + a * scale)
    const start: ContentAnchor = { chapter, blockId: first.id, offset }
    const sourceRanges = source === undefined ? undefined : blocks
      .filter(blk => blk.top < b - 0.5 && blk.bottom > a + 0.5)
      .flatMap(blk => {
        const from = Number(blk.el.dataset.sourceFrom), to = Number(blk.el.dataset.sourceTo)
        if (!blk.el.hasAttribute('data-source-from') || !Number.isFinite(from) || !Number.isFinite(to)) return []
        if (a <= blk.top + 0.5 && b >= blk.bottom - 0.5) return [{ from, to }]
        const range = sourceRangeForTextSlice(
          blk.el,
          charOffsetAt(blk.el, origin.top + a * scale),
          charOffsetAt(blk.el, origin.top + b * scale),
          source,
        )
        if (!range) return []
        if (a <= blk.top + 0.5) range.from = from
        if (b >= blk.bottom - 0.5) range.to = to
        return [range]
      })
    return { kind: 'flow', chapter, chapterIndex, y0: a, y1: b, blocks: visible, start, startIndex: first.index, sourceRanges, sourceBody: source }
  })
}

export function stubPage(chapter: string, chapterIndex: number): Page {
  return { kind: 'stub', chapter, chapterIndex, start: chapterStart(chapter), startIndex: -1 }
}
