import type { ContentAnchor } from '@/reader/types'

/**
 * Highlights & notes (RDR-04). Shapes follow the API contract:
 *   GET    /api/v1/me/annotations?book={slug}  → Annotation[] (creation order, oldest first)
 *   POST   /api/v1/me/annotations              ← AnnotationInput → 201 Annotation
 *   PATCH  /api/v1/me/annotations/{id}         ← AnnotationPatch → Annotation
 *   DELETE /api/v1/me/annotations/{id}         → 204
 *
 * A highlight is a range of text inside ONE chapter, stored as two content anchors (block id
 * + character offset in the block's text, the same convention as the bookmark and reading
 * progress) plus the text it covered (`quote`). The quote is what lets a highlight find its
 * text again after the chapter was edited.
 */

export const HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'pink'] as const
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number]

/** Limits the API enforces (422). Lengths are counted in characters (code points). */
export const QUOTE_MAX = 2000
export const NOTE_MAX = 2000
export const BOOK_MAX = 1000

export interface AnnotationInput {
  bookSlug: string
  chapterSlug: string
  /** Start ≤ end in reading order. Block ids: 1–200 characters, no control characters. */
  startBlockId: string
  startOffset: number
  endBlockId: string
  endOffset: number
  /** The exact text of the range: 1–2000 characters, not only whitespace. */
  quote: string
  color: HighlightColor
  /** At most 2000 characters; '' = no note. */
  note: string
}

export interface Annotation extends AnnotationInput {
  /** Server id (a UUID), or a local id while the highlight is still being saved. */
  id: string
  chapterTitle: string
  createdAt: string
  updatedAt: string
}

export type AnnotationPatch = Partial<Pick<Annotation, 'color' | 'note'>>

/** A position in a chapter's text: block + character offset. */
export interface TextPoint {
  blockId: string
  offset: number
}

/** A range of a chapter's text, start ≤ end in reading order. */
export interface TextSpan {
  start: TextPoint
  end: TextPoint
}

/** The text of one chapter as the reader shows it: its blocks in reading order. */
export interface ChapterText {
  chapter: string
  blocks: { id: string; text: string }[]
}

/** Where a highlight is in the text as it is now. */
export interface LocatedAnnotation extends TextSpan {
  /** False: at the stored range. True: the text moved and was found again by its quote. */
  moved: boolean
}

/**
 * - `exact`: the stored range still holds the quote.
 * - `moved`: the chapter was edited; the quote was found again elsewhere and is drawn there.
 * - `lost`: the quote is no longer in the chapter ("text changed"): not drawn.
 * - `unknown`: the chapter's text is not loaded, so nothing can be said yet.
 */
export type AnnotationStatus = 'exact' | 'moved' | 'lost' | 'unknown'

/** Who is looking. Admins have no reading area and never get highlights. */
export type Viewer = 'guest' | 'learner'

/** What the reader (both layouts and the notes panel) needs for the highlights of one book. */
export interface ReaderAnnotations {
  viewer: Viewer
  /** False while a learner's highlights are still being fetched. */
  ready: boolean
  /** The book's highlights whose chapter is still part of the book. Empty for guests. */
  items: Annotation[]
  /** Text of this chapter can be highlighted (an unwritten chapter has none). */
  canAnnotate: (chapterSlug: string) => boolean
  /**
   * Create a highlight. Optimistic; a failure rolls back and sets `notice`. Returns the id
   * the new highlight has for now, or null when it was refused at once.
   */
  create: (span: { start: ContentAnchor; end: ContentAnchor; quote: string; color: HighlightColor; note?: string }) => string | null
  update: (id: string, patch: AnnotationPatch) => void
  remove: (id: string) => void
  /** The id a highlight has now: a local id becomes the server's id once it is saved. */
  currentId: (id: string) => string
  /** Sign-in link that comes back to the chapter on screen (guests). */
  signInHref: string
  /** Short message after a failed change, cleared after a few seconds. */
  notice: string | null
}
