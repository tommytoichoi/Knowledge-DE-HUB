import type { Bookmark, BookmarkInput } from './types'
import type { ContentAnchor } from '@/reader/types'

const text = (v: unknown): v is string => typeof v === 'string' && v !== ''

/** A whole number ≥ 0, whatever was measured or received. */
const wholeOffset = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : 0)

/** The bookmark of an API response, or null when it is not usable. Never trusts the shape. */
export function parseBookmark(raw: unknown): Bookmark | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!text(r.bookSlug) || !text(r.chapterSlug) || !text(r.blockId)) return null
  return {
    bookSlug: r.bookSlug,
    chapterSlug: r.chapterSlug,
    chapterTitle: text(r.chapterTitle) ? r.chapterTitle : r.chapterSlug,
    blockId: r.blockId,
    offset: wholeOffset(r.offset),
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : '',
  }
}

/** The API takes block ids of 1–200 characters without control characters. */
export function isMarkablePosition(position: BookmarkInput): boolean {
  const { chapterSlug, blockId } = position
  // eslint-disable-next-line no-control-regex
  return chapterSlug !== '' && blockId.length >= 1 && blockId.length <= 200 && !/[\u0000-\u001f\u007f-\u009f]/.test(blockId)
}

/**
 * Body of a save: exactly the three contract fields (the API rejects unknown ones) and a
 * whole offset ≥ 0 (a fraction is rejected), whatever the caller passed.
 */
export function toBookmarkInput(position: BookmarkInput): BookmarkInput {
  return { chapterSlug: position.chapterSlug, blockId: position.blockId, offset: wholeOffset(position.offset) }
}

/** Request fields for a content anchor. */
export function anchorToInput(anchor: ContentAnchor): BookmarkInput {
  return toBookmarkInput({ chapterSlug: anchor.chapter, blockId: anchor.blockId, offset: anchor.offset })
}

/**
 * Where a saved bookmark points. A block id of another chapter cannot be trusted: the
 * bookmark then stands at the start of its chapter.
 */
export function bookmarkAnchor(bookmark: BookmarkInput): ContentAnchor {
  const chapter = bookmark.chapterSlug
  const ownBlock = bookmark.blockId.startsWith(`${chapter}:`) && bookmark.blockId.length > chapter.length + 1
  return ownBlock
    ? { chapter, blockId: bookmark.blockId, offset: wholeOffset(bookmark.offset) }
    : { chapter, blockId: `${chapter}:title`, offset: 0 }
}
