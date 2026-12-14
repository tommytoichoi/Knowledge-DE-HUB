import type { ContentAnchor } from '@/reader/types'

export interface SavedPosition {
  chapterSlug: string
  blockId: string
  offset: number
}

/**
 * Where to open a book on its first load (RDR-06).
 *
 *   saved progress   URL ?chapter=        result
 *   none             anything             null: open as before
 *   chapter gone     anything             null: open as before
 *   chapter C        (none)               resume at the saved passage
 *   chapter C        C                    resume at the saved passage
 *   chapter C        another chapter      null: the URL wins, start of that chapter
 */
export function resumeTarget(
  saved: SavedPosition | null | undefined,
  urlChapter: string | undefined,
  chapters: readonly string[],
): ContentAnchor | null {
  if (!saved || !chapters.includes(saved.chapterSlug)) return null
  if (urlChapter !== undefined && urlChapter !== saved.chapterSlug) return null
  const chapter = saved.chapterSlug
  // A block id of another chapter or a broken offset cannot be trusted: chapter start.
  const ownBlock = saved.blockId.startsWith(`${chapter}:`) && saved.blockId.length > chapter.length + 1
  const offset = Number.isFinite(saved.offset) ? Math.max(0, Math.trunc(saved.offset)) : 0
  return ownBlock ? { chapter, blockId: saved.blockId, offset } : { chapter, blockId: `${chapter}:title`, offset: 0 }
}
