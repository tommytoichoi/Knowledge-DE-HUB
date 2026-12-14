import { blockIndexOf, domPointToAnchor } from '@/reader/anchors'
import { charOffsetAt } from '@/reader/paginate'
import type { ContentAnchor } from '@/reader/types'
import { HIGHLIGHT_COLORS } from './types'
import type { ChapterText, HighlightColor } from './types'

/*
 * Highlights on the page (RDR-04): the only file of the feature that reads the DOM.
 *
 * Drawing uses the CSS Custom Highlight API (`CSS.highlights` + `::highlight()`): ranges
 * are registered with the browser and painted like a text selection. Nothing is added to
 * or changed in the chapter's DOM, so
 *   - the text layout cannot move (the pagination engine measures a hidden copy of every
 *     chapter and positions clones of its blocks: one extra element would shift pages),
 *   - React keeps sole ownership of the chapter markup,
 *   - the hidden measuring copy never gets a highlight: only blocks inside the given root
 *     are looked at.
 * In Pages mode a block can be on screen several times (a paragraph that runs over two
 * pages is a clone on each of them, clipped to its slice; a turning leaf carries more
 * clones). Every clone holds the block's whole text, so the same character range is
 * registered in each of them and each page shows its part.
 */

/** Names registered in `CSS.highlights`, styled in index.css. `-note`: the highlight has a note. */
export const highlightName = (color: HighlightColor, note: boolean) => `reader-hl-${color}${note ? '-note' : ''}`

export const supportsHighlights = () => typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined'

export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

/** The access gate at the end of a preview is a block of the flow, but not text to highlight. */
const isGate = (id: string) => blockIndexOf(id) === Number.MAX_SAFE_INTEGER

/** Blocks on screen under `root` that carry chapter text. Never the hidden measuring copy. */
export function textBlocks(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-block]')).filter((el) => {
    const id = el.dataset.block
    return Boolean(id) && !isGate(id as string) && !el.closest('.reader-measure')
  })
}

/** The text of one rendered chapter column (`[data-chapter]`, visible or the measuring copy). */
export function readChapterText(flow: Element): ChapterText | null {
  const chapter = (flow as HTMLElement).dataset?.chapter
  if (!chapter) return null
  const blocks: ChapterText['blocks'] = []
  for (const child of flow.children) {
    const id = (child as HTMLElement).dataset?.block
    if (id && !isGate(id)) blocks.push({ id, text: child.textContent ?? '' })
  }
  return { chapter, blocks }
}

/** A turning leaf: its pages are drawn on, but they are not a place to select or click. */
const inLeaf = (el: Element) => el.closest('.reader-leaf') !== null

/** Pages mode: the box that clips a block clone to its page slice. Null in Scroll mode. */
function clipOf(block: Element): DOMRect | null {
  return block.closest('.reader-flow-page')?.parentElement?.getBoundingClientRect() ?? null
}

/** The part of a block clone (character offsets) that its page shows. */
function visiblePart(block: HTMLElement): { from: number; to: number } {
  const length = block.textContent?.length ?? 0
  const clip = clipOf(block)
  if (!clip) return { from: 0, to: length }
  const rect = block.getBoundingClientRect()
  return {
    from: rect.top >= clip.top - 0.5 ? 0 : charOffsetAt(block, clip.top),
    to: rect.bottom <= clip.bottom + 0.5 ? length : charOffsetAt(block, clip.bottom),
  }
}

/**
 * The two ends of a selection as content anchors, or null when it touches no chapter text.
 * An end outside any block (a margin, the running head) is moved to the nearest selected
 * text; an end in the clipped part of a page clone is moved to what that page shows, so the
 * highlight covers what the reader saw selected. Not yet in reading order: see tightenSpan.
 */
export function selectionAnchors(root: HTMLElement, range: Range): { from: ContentAnchor; to: ContentAnchor } | null {
  const blocks = textBlocks(root).filter((el) => !inLeaf(el) && range.intersectsNode(el))
  if (!blocks.length) return null
  const first = blocks[0]
  const last = blocks[blocks.length - 1]
  const anchorIn = (block: HTMLElement, offset: number): ContentAnchor => {
    const id = block.dataset.block as string
    return { chapter: id.slice(0, id.lastIndexOf(':')), blockId: id, offset }
  }
  const startIn = first.contains(range.startContainer) ? domPointToAnchor(range.startContainer, range.startOffset) : null
  const endIn = last.contains(range.endContainer) ? domPointToAnchor(range.endContainer, range.endOffset) : null
  const firstPart = visiblePart(first)
  const lastPart = visiblePart(last)
  const clamp = (v: number, part: { from: number; to: number }) => Math.min(part.to, Math.max(part.from, v))
  return {
    from: anchorIn(first, clamp(startIn && startIn.blockId === first.dataset.block ? startIn.offset : 0, firstPart)),
    to: anchorIn(last, clamp(endIn && endIn.blockId === last.dataset.block ? endIn.offset : Number.MAX_SAFE_INTEGER, lastPart)),
  }
}

/** Text nodes of a block with the offset each starts at, for turning offsets into DOM points. */
function textIndex(block: HTMLElement): { nodes: Text[]; starts: number[]; length: number } {
  const nodes: Text[] = []
  const starts: number[] = []
  let length = 0
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    nodes.push(t as Text)
    starts.push(length)
    length += t.textContent?.length ?? 0
  }
  return { nodes, starts, length }
}

function rangeIn(index: ReturnType<typeof textIndex>, from: number, to: number): Range | null {
  const a = Math.max(0, from)
  const b = Math.min(index.length, to)
  if (b <= a || !index.nodes.length) return null
  const point = (offset: number, end: boolean): [Text, number] => {
    // the last node that starts before (end) / at or before (start) the offset
    let i = index.nodes.length - 1
    while (i > 0 && (end ? index.starts[i] >= offset : index.starts[i] > offset)) i--
    return [index.nodes[i], offset - index.starts[i]]
  }
  const range = document.createRange()
  range.setStart(...point(a, false))
  range.setEnd(...point(b, true))
  return range
}

export interface DrawItem {
  id: string
  color: HighlightColor
  note: boolean
  /** The part of each block the highlight covers. */
  parts: readonly { blockId: string; from: number; to: number }[]
}

/**
 * Register the highlights of `items` on the blocks under `root`, replacing whatever was
 * registered before. Returns, per highlight, the ranges on pages at rest (not on a turning
 * leaf): the places it can be clicked.
 */
export function paintHighlights(root: HTMLElement | null, items: readonly DrawItem[]): Map<string, Range[]> {
  const places = new Map<string, Range[]>()
  if (!supportsHighlights()) return places
  const byName = new Map<string, Range[]>()
  if (root && items.length) {
    const blocks = new Map<string, HTMLElement[]>()
    for (const el of textBlocks(root)) {
      const id = el.dataset.block as string
      const list = blocks.get(id)
      if (list) list.push(el)
      else blocks.set(id, [el])
    }
    const indexes = new Map<HTMLElement, ReturnType<typeof textIndex>>()
    for (const item of items) {
      const name = highlightName(item.color, item.note)
      for (const part of item.parts) {
        for (const el of blocks.get(part.blockId) ?? []) {
          let index = indexes.get(el)
          if (!index) indexes.set(el, (index = textIndex(el)))
          const range = rangeIn(index, part.from, part.to)
          if (!range) continue
          const named = byName.get(name)
          if (named) named.push(range)
          else byName.set(name, [range])
          if (inLeaf(el)) continue
          const own = places.get(item.id)
          if (own) own.push(range)
          else places.set(item.id, [range])
        }
      }
    }
  }
  for (const color of HIGHLIGHT_COLORS) {
    for (const note of [false, true]) {
      const name = highlightName(color, note)
      const ranges = byName.get(name)
      if (ranges) CSS.highlights.set(name, new Highlight(...ranges))
      else CSS.highlights.delete(name)
    }
  }
  return places
}

/** Take every highlight of the reader off the page. */
export function clearHighlights() {
  if (!supportsHighlights()) return
  for (const color of HIGHLIGHT_COLORS) for (const note of [false, true]) CSS.highlights.delete(highlightName(color, note))
}

/**
 * Where ranges are painted, as rectangles relative to `origin` (one or more per line). In
 * Pages mode the part of a clone outside its page slice is left out.
 */
export function visibleRects(ranges: readonly Range[], origin: { left: number; top: number }): Rect[] {
  const out: Rect[] = []
  for (const range of ranges) {
    const holder = range.startContainer.parentElement
    const clip = holder ? clipOf(holder) : null
    for (const r of range.getClientRects()) {
      const top = clip ? Math.max(r.top, clip.top) : r.top
      const bottom = clip ? Math.min(r.bottom, clip.bottom) : r.bottom
      // a line cut by the page edge belongs to the other page
      if (r.width < 0.5 || bottom - top < Math.min(4, r.height) || (clip && bottom - top < r.height * 0.5)) continue
      out.push({ left: r.left - origin.left, top: top - origin.top, width: r.width, height: bottom - top })
    }
  }
  return out
}

/** Ranges for a span of text on the pages at rest under `root` (e.g. the selection's own range). */
export function rangesOf(root: HTMLElement, parts: readonly { blockId: string; from: number; to: number }[]): Range[] {
  const out: Range[] = []
  const blocks = textBlocks(root).filter((el) => !inLeaf(el))
  for (const part of parts) {
    for (const el of blocks) {
      if (el.dataset.block !== part.blockId) continue
      const range = rangeIn(textIndex(el), part.from, part.to)
      if (range) out.push(range)
    }
  }
  return out
}

export const rectContains = (r: Rect, x: number, y: number) => x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height
