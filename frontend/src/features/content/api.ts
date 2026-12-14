import type { BookResponse, BookDetailResponse, ChapterResponse, ShelfBook, ReaderBook, Note, Chapter } from './types'

export class ContentApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/v1/books${path}`, { credentials: 'same-origin', cache: 'no-store', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000) })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ContentApiError(0, 'Cannot reach the server. Check your connection and try again.')
  }
  if (!response.ok) throw new ContentApiError(response.status,
    response.status === 401 ? 'Your session has expired. Check your session to sign in again.'
      : response.status === 403 ? 'This account cannot read learner content. Check your session to continue.'
        : response.status === 404 ? 'This content is unavailable or has not been published.'
          : 'Could not load this content. Please try again.')
  return response.json() as Promise<T>
}
export function toShelfBook(b: BookResponse): ShelfBook {
  return { slug: b.slug, title: b.title, subtitle: b.subtitle, eyebrow: b.eyebrow, color: b.coverColor, textColor: b.coverTextColor, spineW: b.spineWidth, h: b.height, rotZ: b.tilt, img: b.coverImageUrl, chapterCount: b.chapterCount, writtenCount: b.writtenCount }
}
export function toNote(c: ChapterResponse): Note {
  return { slug: c.slug, title: c.title, tags: c.tags, level: c.level, updated: c.updatedAt.slice(0, 10), body: c.bodyMd.replace(/^\s*# .*\n/, ''), access: c.access }
}
export async function getBooks(signal?: AbortSignal): Promise<ShelfBook[]> { return (await get<BookResponse[]>('', signal)).map(toShelfBook) }
export async function getBook(slug: string, signal?: AbortSignal): Promise<ReaderBook> {
  const book = await get<BookDetailResponse>(`/${encodeURIComponent(slug)}`, signal)
  return { ...toShelfBook(book), chapters: book.chapters }
}
export async function getChapter(book: string, chapter: string, signal?: AbortSignal): Promise<Note> {
  return { ...toNote(await get<ChapterResponse>(`/${encodeURIComponent(book)}/chapters/${encodeURIComponent(chapter)}`, signal)), readingPath: `/books/${encodeURIComponent(book)}?chapter=${encodeURIComponent(chapter)}` }
}

/** A fully gated chapter needs only the server-provided TOC metadata, not a body fetch. */
export function lockedChapterNote(book: string, chapter: Chapter): Note {
  return { slug: chapter.slug, title: chapter.title, tags: [], body: '', access: chapter.access,
    readingPath: `/books/${encodeURIComponent(book)}?chapter=${encodeURIComponent(chapter.slug)}` }
}
