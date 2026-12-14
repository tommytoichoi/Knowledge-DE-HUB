import type { ContentAnchor } from '@/reader/types'

/**
 * Bookmark ribbon (RDR-03). One bookmark per learner per book. Shapes follow the API contract:
 *   GET    /api/v1/me/books/{slug}/bookmark  → Bookmark, or 204 when there is none
 *   PUT    /api/v1/me/books/{slug}/bookmark  ← BookmarkInput → Bookmark
 *   DELETE /api/v1/me/books/{slug}/bookmark  → 204
 *
 * The place is a content anchor (chapter + block id + character offset), never a page
 * number: pages change with the font size and the screen.
 */

export interface BookmarkInput {
  chapterSlug: string
  /** Stable block id, e.g. `oltp-vs-olap:12`. 1–200 characters, no control characters. */
  blockId: string
  /** Character offset inside the block, integer ≥ 0. */
  offset: number
}

export interface Bookmark extends BookmarkInput {
  bookSlug: string
  chapterTitle: string
  /** RFC 3339 timestamp of the last change. */
  updatedAt: string
}

/** Who is looking at the ribbon. Admins have no reading area and never see one. */
export type Viewer = 'guest' | 'learner'

/** What the reader layouts (Pages and Scroll) need to show and move the ribbon of one book. */
export interface ReaderBookmark {
  viewer: Viewer
  /** False while a learner's bookmark is still being fetched: the ribbon waits. */
  ready: boolean
  /** The saved bookmark, when its chapter is still part of the book. */
  item: Bookmark | null
  /** `item` as a content anchor. */
  anchor: ContentAnchor | null
  /** A passage of this chapter can be marked (an unwritten chapter cannot). */
  canMark: (chapterSlug: string) => boolean
  /** Put the bookmark on a passage. Optimistic; a failure rolls back and sets `notice`. */
  place: (anchor: ContentAnchor) => void
  remove: () => void
  /** Sign-in link that comes back to the chapter on screen (guests). */
  signInHref: string
  /** Short message after a failed save, cleared after a few seconds. */
  notice: string | null
}
