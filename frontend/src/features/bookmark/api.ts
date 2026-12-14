import { parseBookmark, toBookmarkInput } from './bookmark-items.ts'
import type { Bookmark, BookmarkInput } from './types'

export class BookmarkApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

const url = (bookSlug: string) => `/api/v1/me/books/${encodeURIComponent(bookSlug)}/bookmark`

/**
 * The learner's bookmark in one book: null when there is none (204). 401 for guests, 403 for
 * admins, 404 when the book is unknown or not published.
 */
export async function getBookmark(bookSlug: string, signal?: AbortSignal): Promise<Bookmark | null> {
  const timeout = AbortSignal.timeout(10_000)
  let response: Response
  try {
    response = await fetch(url(bookSlug), { credentials: 'same-origin', cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new BookmarkApiError(0, 'Cannot reach the server.')
  }
  if (!response.ok) throw new BookmarkApiError(response.status, 'Could not load your bookmark.')
  if (response.status === 204) return null
  try {
    return parseBookmark(await response.json())
  } catch {
    return null // an empty or unreadable body is "no bookmark", not a broken reader
  }
}

/** Place (or move) the bookmark. Resolves with the saved item, or null when the reply cannot be read. */
export async function putBookmark(bookSlug: string, position: BookmarkInput): Promise<Bookmark | null> {
  let response: Response
  try {
    response = await fetch(url(bookSlug), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(toBookmarkInput(position)),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    throw new BookmarkApiError(0, 'Cannot reach the server.')
  }
  if (!response.ok) throw new BookmarkApiError(response.status, 'Could not save your bookmark.')
  try {
    return parseBookmark(await response.json())
  } catch {
    return null
  }
}

/** Remove the bookmark. Also succeeds when there was none. */
export async function deleteBookmark(bookSlug: string): Promise<void> {
  let response: Response
  try {
    response = await fetch(url(bookSlug), { method: 'DELETE', credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(10_000) })
  } catch {
    throw new BookmarkApiError(0, 'Cannot reach the server.')
  }
  if (!response.ok) throw new BookmarkApiError(response.status, 'Could not remove your bookmark.')
}
