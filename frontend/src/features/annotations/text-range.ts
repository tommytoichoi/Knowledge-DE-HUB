import type { Annotation, AnnotationStatus, ChapterText, LocatedAnnotation, TextPoint, TextSpan } from './types'

/*
 * Ranges in a chapter's text (RDR-04). The chapter is a list of blocks, each with the text
 * the reader shows for it; a position is a block id + a character offset in that text
 * (UTF-16 units of `textContent`, the convention of every content anchor). No DOM in here:
 * the caller reads the block texts from the page.
 *
 * - tightenSpan / quoteOf: from a selection to the range and the quote that are saved.
 * - locateAnnotation: where a saved highlight is in the text as it is now. When the stored
 *   range no longer holds the quote (the chapter was edited), the quote is looked for in the
 *   same block, then in the whole chapter. Positions found this way are only used for
 *   drawing: nothing is written back.
 */

const SPACE = /\s/

/** Whitespace of any kind and length counts as one space; none at the ends. */
export const normalizeSpace = (s: string) => s.replace(/\s+/g, ' ').trim()

const indexOfBlock = (chapter: ChapterText, id: string) => chapter.blocks.findIndex((b) => b.id === id)

/** Order two positions of one chapter: negative when a comes first. NaN when a block is unknown. */
export function comparePoints(chapter: ChapterText, a: TextPoint, b: TextPoint): number {
  const ia = indexOfBlock(chapter, a.blockId)
  const ib = indexOfBlock(chapter, b.blockId)
  if (ia < 0 || ib < 0) return Number.NaN
  return ia - ib || a.offset - b.offset
}

/**
 * The range a selection really covers: in reading order (a selection dragged backwards, or
 * across two pages, may arrive the other way round), offsets inside their blocks, and
 * without the whitespace and the empty block ends around it. Null when nothing is left.
 */
export function tightenSpan(chapter: ChapterText, from: TextPoint, to: TextPoint): TextSpan | null {
  let a = indexOfBlock(chapter, from.blockId)
  let b = indexOfBlock(chapter, to.blockId)
  if (a < 0 || b < 0) return null
  const clampTo = (i: number, offset: number) => Math.min(Math.max(0, Math.trunc(offset)), chapter.blocks[i].text.length)
  let ao = clampTo(a, from.offset)
  let bo = clampTo(b, to.offset)
  if (a > b || (a === b && ao > bo)) [a, ao, b, bo] = [b, bo, a, ao]
  // forward over whitespace and block ends
  for (;;) {
    const t = chapter.blocks[a].text
    if (ao < t.length && SPACE.test(t[ao])) ao++
    else if (ao >= t.length && a < b) {
      a++
      ao = 0
    } else break
  }
  // backward over whitespace and block starts
  for (;;) {
    const t = chapter.blocks[b].text
    if (bo > 0 && SPACE.test(t[bo - 1])) bo--
    else if (bo === 0 && b > a) {
      b--
      bo = chapter.blocks[b].text.length
    } else break
  }
  if (a > b || (a === b && ao >= bo)) return null
  return { start: { blockId: chapter.blocks[a].id, offset: ao }, end: { blockId: chapter.blocks[b].id, offset: bo } }
}

/** The text of a range; the parts of different blocks are joined by a line break. Null: not a range of this text. */
export function quoteOf(chapter: ChapterText, span: TextSpan): string | null {
  const a = indexOfBlock(chapter, span.start.blockId)
  const b = indexOfBlock(chapter, span.end.blockId)
  if (a < 0 || b < 0 || a > b) return null
  const parts: string[] = []
  for (let i = a; i <= b; i++) {
    const t = chapter.blocks[i].text
    const from = i === a ? span.start.offset : 0
    const to = i === b ? span.end.offset : t.length
    if (from > t.length || to > t.length || (a === b && from >= to)) return null
    parts.push(t.slice(from, to))
  }
  return parts.join('\n')
}

// ── Finding a quote again ───────────────────────────────────────────────

interface FlatText {
  /** The whole chapter with whitespace normalised, blocks separated by one space. */
  text: string
  /** For every character of `text`: its block and its offset in that block's own text. */
  block: Int32Array
  offset: Int32Array
}

const flats = new WeakMap<ChapterText, FlatText>()

function flatten(chapter: ChapterText): FlatText {
  const cached = flats.get(chapter)
  if (cached) return cached
  const chars: string[] = []
  const block: number[] = []
  const offset: number[] = []
  let space = true // nothing emitted yet: no leading space
  chapter.blocks.forEach((b, i) => {
    for (let k = 0; k < b.text.length; k++) {
      const ch = b.text[k]
      if (SPACE.test(ch)) {
        if (space) continue
        space = true
        chars.push(' ')
      } else {
        space = false
        chars.push(ch)
      }
      block.push(i)
      offset.push(k)
    }
    if (!space) {
      // the gap between two blocks reads as a space; it belongs to the end of this block
      space = true
      chars.push(' ')
      block.push(i)
      offset.push(b.text.length)
    }
  })
  const flat = { text: chars.join(''), block: Int32Array.from(block), offset: Int32Array.from(offset) }
  flats.set(chapter, flat)
  return flat
}

/** At most this many places are compared when a quote occurs many times. */
const MAX_MATCHES = 200

/**
 * Where a saved highlight is now, or null when its text is gone.
 *  1. the stored range, when it still holds the quote (whitespace normalised);
 *  2. else the quote inside the stored start block, nearest to the stored offset;
 *  3. else the quote anywhere in the chapter, nearest to the stored block.
 */
export function locateAnnotation(chapter: ChapterText, item: Pick<Annotation, 'startBlockId' | 'startOffset' | 'endBlockId' | 'endOffset' | 'quote'>): LocatedAnnotation | null {
  const wanted = normalizeSpace(item.quote)
  if (!wanted) return null
  const stored: TextSpan = { start: { blockId: item.startBlockId, offset: item.startOffset }, end: { blockId: item.endBlockId, offset: item.endOffset } }
  const there = quoteOf(chapter, stored)
  if (there !== null && normalizeSpace(there) === wanted) {
    // the same text: only trim the range to it, so stray whitespace is never painted
    const tight = tightenSpan(chapter, stored.start, stored.end)
    if (tight) return { ...tight, moved: false }
  }

  const flat = flatten(chapter)
  const home = indexOfBlock(chapter, item.startBlockId)
  let best: { at: number; cost: number } | null = null
  let seen = 0
  for (let at = flat.text.indexOf(wanted); at >= 0 && seen < MAX_MATCHES; at = flat.text.indexOf(wanted, at + 1), seen++) {
    const startBlock = flat.block[at]
    const endBlock = flat.block[at + wanted.length - 1]
    const inHome = home >= 0 && startBlock === home && endBlock === home
    // same block first (by distance in characters), then the nearest block
    const cost = inHome ? Math.abs(flat.offset[at] - item.startOffset) : 1e9 + (home < 0 ? at : Math.abs(startBlock - home) * 1e6 + flat.offset[at])
    if (!best || cost < best.cost) best = { at, cost }
  }
  if (!best) return null
  const last = best.at + wanted.length - 1
  return {
    start: { blockId: chapter.blocks[flat.block[best.at]].id, offset: flat.offset[best.at] },
    end: { blockId: chapter.blocks[flat.block[last]].id, offset: flat.offset[last] + 1 },
    moved: true,
  }
}

export interface Resolved {
  located: Map<string, LocatedAnnotation>
  status: Map<string, AnnotationStatus>
}

/**
 * Every highlight against the chapter texts that are loaded (`texts`: by chapter slug).
 * A highlight of a chapter without loaded text is `unknown` and has no place.
 */
export function resolveAnnotations(items: readonly Annotation[], texts: ReadonlyMap<string, ChapterText>): Resolved {
  const located = new Map<string, LocatedAnnotation>()
  const status = new Map<string, AnnotationStatus>()
  for (const item of items) {
    const chapter = texts.get(item.chapterSlug)
    if (!chapter) {
      status.set(item.id, 'unknown')
      continue
    }
    const found = locateAnnotation(chapter, item)
    if (found) located.set(item.id, found)
    status.set(item.id, found ? (found.moved ? 'moved' : 'exact') : 'lost')
  }
  return { located, status }
}

export const NOTHING_RESOLVED: Resolved = { located: new Map(), status: new Map() }

/**
 * The newest picture, keeping what an earlier one knew about highlights whose chapter is
 * not loaded right now (Scroll mode shows one chapter at a time).
 */
export function mergeResolved(before: Resolved, now: Resolved): Resolved {
  const located = new Map(now.located)
  const status = new Map(now.status)
  for (const [id, state] of now.status) {
    const known = before.status.get(id)
    if (state !== 'unknown' || !known || known === 'unknown') continue
    status.set(id, known)
    const at = before.located.get(id)
    if (at) located.set(id, at)
  }
  return { located, status }
}

/** The blocks a range touches, with the part of each that belongs to it. */
export function blocksOfSpan(chapter: ChapterText, span: TextSpan): { blockId: string; from: number; to: number }[] {
  const a = indexOfBlock(chapter, span.start.blockId)
  const b = indexOfBlock(chapter, span.end.blockId)
  if (a < 0 || b < 0 || a > b) return []
  const out: { blockId: string; from: number; to: number }[] = []
  for (let i = a; i <= b; i++) {
    const length = chapter.blocks[i].text.length
    const from = i === a ? Math.min(span.start.offset, length) : 0
    const to = i === b ? Math.min(span.end.offset, length) : length
    if (to > from) out.push({ blockId: chapter.blocks[i].id, from, to })
  }
  return out
}
