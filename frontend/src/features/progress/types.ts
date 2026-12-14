/**
 * Reading progress (RDR-06) and reading events (ANA-01). Shapes follow the API contract:
 *   GET  /api/v1/me/progress               → ProgressItem[]   (newest first)
 *   PUT  /api/v1/me/books/{slug}/progress  ← ProgressInput → ProgressItem
 *   POST /api/v1/events                    ← { anonId, events: ReadingEvent[] }  (1–50 events)
 *
 * A position is a content anchor (chapter + block id + character offset), never a page
 * number: pages change with the font size and the screen.
 */

export interface ProgressInput {
  chapterSlug: string
  /** Stable block id, e.g. `oltp-vs-olap:12`. */
  blockId: string
  /** Character offset inside the block, integer ≥ 0. */
  offset: number
  /** Progress through the whole book, 0–100. */
  percent: number
}

export interface ProgressItem extends ProgressInput {
  bookSlug: string
  bookTitle: string
  chapterTitle: string
  /** RFC 3339 timestamp of the last save. */
  updatedAt: string
}

export type ReadingEventKind = 'open' | 'page' | 'complete'

/** Slugs, a kind and a number of seconds: no reader content and no personal text. */
export interface ReadingEvent {
  bookSlug: string
  chapterSlug: string
  kind: ReadingEventKind
  /** Active reading seconds for `page` (0–3600); 0 for `open` and `complete`. */
  seconds: number
}
