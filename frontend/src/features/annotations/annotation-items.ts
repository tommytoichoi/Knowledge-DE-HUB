import { blockIndexOf } from '../../reader/anchors.ts'
import { BOOK_MAX, HIGHLIGHT_COLORS, NOTE_MAX, QUOTE_MAX } from './types.ts'
import type { Annotation, AnnotationInput, AnnotationPatch, HighlightColor } from './types'

/*
 * Highlights as data (RDR-04): reading API replies, shaping request bodies, the client-side
 * copy of the API's validation, reading order and the list operations of optimistic changes.
 * No DOM, no fetch.
 */

const text = (v: unknown): v is string => typeof v === 'string' && v !== ''

/** A whole number ≥ 0, whatever was measured or received. */
const wholeOffset = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : 0)

/** Length in characters (code points), the way the API counts. */
export const charCount = (s: string) => Array.from(s).length

export const isHighlightColor = (v: unknown): v is HighlightColor => (HIGHLIGHT_COLORS as readonly unknown[]).includes(v)

// eslint-disable-next-line no-control-regex
const validBlockId = (id: string) => id.length >= 1 && id.length <= 200 && !/[\u0000-\u001f\u007f-\u009f]/.test(id)

/** The highlight of an API response, or null when it is not usable. Never trusts the shape. */
export function parseAnnotation(raw: unknown): Annotation | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!text(r.id) || !text(r.bookSlug) || !text(r.chapterSlug) || !text(r.startBlockId) || !text(r.endBlockId)) return null
  if (typeof r.quote !== 'string') return null
  return {
    id: r.id,
    bookSlug: r.bookSlug,
    chapterSlug: r.chapterSlug,
    chapterTitle: text(r.chapterTitle) ? r.chapterTitle : r.chapterSlug,
    startBlockId: r.startBlockId,
    startOffset: wholeOffset(r.startOffset),
    endBlockId: r.endBlockId,
    endOffset: wholeOffset(r.endOffset),
    quote: r.quote,
    color: isHighlightColor(r.color) ? r.color : 'yellow',
    note: typeof r.note === 'string' ? r.note : '',
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : '',
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : '',
  }
}

/** The highlights of a list response; entries that cannot be used (or repeat an id) are left out. */
export function parseAnnotationList(raw: unknown): Annotation[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: Annotation[] = []
  for (const entry of raw) {
    const item = parseAnnotation(entry)
    if (!item || seen.has(item.id)) continue
    seen.add(item.id)
    out.push(item)
  }
  return out
}

/** Body of a create: exactly the contract's fields (the API rejects unknown ones) and whole offsets. */
export function toAnnotationInput(input: AnnotationInput): AnnotationInput {
  return {
    bookSlug: input.bookSlug,
    chapterSlug: input.chapterSlug,
    startBlockId: input.startBlockId,
    startOffset: wholeOffset(input.startOffset),
    endBlockId: input.endBlockId,
    endOffset: wholeOffset(input.endOffset),
    quote: input.quote,
    color: input.color,
    note: input.note ?? '',
  }
}

/** Body of a change: only `color` and `note`, and only the ones that were given. */
export function toAnnotationPatch(patch: AnnotationPatch): AnnotationPatch {
  const out: AnnotationPatch = {}
  if (patch.color !== undefined) out.color = patch.color
  if (patch.note !== undefined) out.note = patch.note
  return out
}

/**
 * Why the API would refuse this highlight, as a short message, or null when it is fine.
 * The same rules as the server's 422, checked before anything is shown or sent.
 */
export function annotationProblem(input: AnnotationInput, countInBook = 0): string | null {
  if (!input.chapterSlug || !validBlockId(input.startBlockId) || !validBlockId(input.endBlockId)) return 'This passage cannot be highlighted.'
  if (!input.startBlockId.startsWith(`${input.chapterSlug}:`) || !input.endBlockId.startsWith(`${input.chapterSlug}:`)) return 'A highlight has to stay inside one chapter.'
  if (input.quote.trim() === '') return 'Select some text to highlight.'
  if (charCount(input.quote) > QUOTE_MAX) return `That is too long to highlight (${QUOTE_MAX} characters at most).`
  if (!isHighlightColor(input.color)) return 'This passage cannot be highlighted.'
  const noteProblem = patchProblem({ note: input.note })
  if (noteProblem) return noteProblem
  if (countInBook >= BOOK_MAX) return `This book already has ${BOOK_MAX} highlights. Remove one to add another.`
  return null
}

/** The same for a change of colour or note. */
export function patchProblem(patch: AnnotationPatch): string | null {
  if (patch.color === undefined && patch.note === undefined) return 'Nothing to change.'
  if (patch.color !== undefined && !isHighlightColor(patch.color)) return 'Unknown highlight colour.'
  if (patch.note !== undefined && charCount(patch.note) > NOTE_MAX) return `A note can be ${NOTE_MAX} characters at most.`
  return null
}

// ── Reading order ───────────────────────────────────────────────────────

const blockOrder = (id: string) => {
  const n = blockIndexOf(id)
  return Number.isNaN(n) ? Number.MAX_SAFE_INTEGER : n
}

/** Order two highlights of the same chapter by where they start (then where they end, then age). */
export function compareInText(a: Annotation, b: Annotation): number {
  return (
    blockOrder(a.startBlockId) - blockOrder(b.startBlockId) ||
    a.startOffset - b.startOffset ||
    blockOrder(a.endBlockId) - blockOrder(b.endBlockId) ||
    a.endOffset - b.endOffset ||
    a.createdAt.localeCompare(b.createdAt)
  )
}

export interface ChapterGroup {
  chapterSlug: string
  chapterTitle: string
  items: Annotation[]
}

/**
 * The notes panel's list: highlights grouped by chapter, chapters in the book's order, each
 * group in reading order. Highlights of a chapter the book no longer lists are left out
 * (the API does not send them either). `startOf` gives where a highlight is drawn now when
 * that differs from where it was stored (re-attached after an edit).
 */
export function groupByChapter(
  items: readonly Annotation[],
  chapters: readonly { slug: string; title: string }[],
  startOf?: (item: Annotation) => { blockId: string; offset: number } | null | undefined,
): ChapterGroup[] {
  const key = (item: Annotation) => {
    const at = startOf?.(item)
    return at ? { ...item, startBlockId: at.blockId, startOffset: at.offset } : item
  }
  const groups: ChapterGroup[] = []
  for (const chapter of chapters) {
    const own = items.filter((item) => item.chapterSlug === chapter.slug)
    if (!own.length) continue
    groups.push({
      chapterSlug: chapter.slug,
      chapterTitle: chapter.title,
      items: own.map((item) => ({ item, key: key(item) })).sort((a, b) => compareInText(a.key, b.key)).map((x) => x.item),
    })
  }
  return groups
}

// ── List operations (optimistic changes) ────────────────────────────────

/** The list with this highlight in it (replacing the one with the same id), oldest first. */
export function upsertAnnotation(list: readonly Annotation[], item: Annotation): Annotation[] {
  const rest = list.filter((x) => x.id !== item.id)
  const at = rest.findIndex((x) => x.createdAt > item.createdAt)
  if (at < 0) return [...rest, item]
  return [...rest.slice(0, at), item, ...rest.slice(at)]
}

export function removeAnnotation(list: readonly Annotation[], ids: readonly string[]): Annotation[] {
  return list.filter((x) => !ids.includes(x.id))
}

/** One line for a list or an accessible name: the quote on one line, cut at `max` characters. */
export function quoteLine(quote: string, max = 80): string {
  const line = quote.replace(/\s+/g, ' ').trim()
  const chars = Array.from(line)
  return chars.length <= max ? line : `${chars.slice(0, max - 1).join('').trimEnd()}…`
}
