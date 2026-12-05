/**
 * Reader v2 core types (RDR-01).
 *
 * Block id   `<chapter slug>:<n>`: the n-th top-level Markdown block of a chapter
 *            (paragraph, heading, list, code, table, blockquote, rule), counted from 0.
 *            The chapter opener (eyebrow + title) is `<chapter slug>:title`.
 * Anchor     a position in the text that does not depend on screen or font size:
 *            chapter + block id + character offset inside that block's text.
 *            Bookmarks (RDR-03), highlights (RDR-04) and reading progress (RDR-06) store anchors.
 */

export interface ContentAnchor {
  /** Chapter slug. */
  chapter: string
  /** Stable block id, e.g. `oltp-vs-olap:12` or `oltp-vs-olap:title`. */
  blockId: string
  /** Character offset inside the block's text (textContent), 0 = block start. */
  offset: number
}

/** One positioned block copy shown on a page (absolutely placed inside the chapter flow). */
export interface PageBlock {
  id: string
  /** Serialized block HTML, with `position:absolute; top:<flow y>` baked in. */
  html: string
}

export type Page =
  | {
      kind: 'flow'
      chapter: string
      chapterIndex: number
      /** Visible slice of the chapter flow, in px of the measured layout. */
      y0: number
      y1: number
      blocks: PageBlock[]
      /** First content position on the page. */
      start: ContentAnchor
      /** Block index (title = -1) of `start`, for fast ordering. */
      startIndex: number
    }
  | {
      /** A chapter that is not written yet: one title page so the book can still be flipped through. */
      kind: 'stub'
      chapter: string
      chapterIndex: number
      start: ContentAnchor
      startIndex: number
    }

export interface PageGeometry {
  /** Two-page spread (wide screens) or a single page. */
  spread: boolean
  pageW: number
  pageH: number
  /** Text column size inside a page. */
  contentW: number
  contentH: number
  padX: number
  padTop: number
}
