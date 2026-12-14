import { isMarkablePosition, toBookmarkInput } from './bookmark-items.ts'
import type { Bookmark, BookmarkInput } from './types'

/*
 * Optimistic bookmark changes with rollback (RDR-03). No DOM, no fetch and no query client
 * in here: the caller passes how to read and write the shown bookmark and how to reach the
 * API, so the rules can be tested on their own.
 *
 * - `place` / `remove` change what is shown at once, then send the request.
 * - One request at a time, in order. While one is on its way only the latest wish waits
 *   behind it (ribbon placed, moved and removed in a hurry → the last one wins).
 * - Success: the server's item replaces the optimistic one.
 * - Failure: what the server last confirmed is shown again and `onError` gets a short
 *   message. A failure that a newer wish has already replaced stays silent.
 * - Neither method ever rejects.
 */

export interface PlaceRequest extends BookmarkInput {
  /** For the optimistic item only; the server sends its own. */
  chapterTitle: string
}

export interface BookmarkSyncOptions {
  bookSlug: string
  /** The bookmark shown now (`undefined` = not loaded yet, treated as none). */
  read: () => Bookmark | null | undefined
  /** Show this bookmark. */
  write: (bookmark: Bookmark | null) => void
  put: (input: BookmarkInput) => Promise<Bookmark | null>
  remove: () => Promise<void>
  onError: (message: string) => void
  /** Called before every optimistic change, e.g. to cancel a refetch that would undo it. */
  onChange?: () => void
  now?: () => string
}

export interface BookmarkSync {
  place(request: PlaceRequest): Promise<void>
  remove(): Promise<void>
}

type Wish = { kind: 'place'; optimistic: Bookmark } | { kind: 'remove' }

/** What to tell the reader after a failed save. Short: it is shown in one line. */
export function bookmarkErrorMessage(kind: Wish['kind'], error: unknown): string {
  const status = typeof error === 'object' && error !== null ? (error as { status?: unknown }).status : undefined
  if (status === 401) return 'Your session has expired. Sign in again to keep your place.'
  if (status === 403) return 'This account cannot keep a bookmark.'
  if (kind === 'place') {
    if (status === 404) return 'This chapter can no longer be bookmarked.'
    if (status === 0) return 'Cannot reach the server. Your bookmark was not saved.'
    return 'Could not save your bookmark. Please try again.'
  }
  if (status === 0) return 'Cannot reach the server. Your bookmark was not removed.'
  return 'Could not remove your bookmark. Please try again.'
}

export function createBookmarkSync({
  bookSlug,
  read,
  write,
  put,
  remove,
  onError,
  onChange,
  now = () => new Date().toISOString(),
}: BookmarkSyncOptions): BookmarkSync {
  /** What the server has, as far as this reader knows. */
  let confirmed: Bookmark | null = null
  let waiting: Wish | null = null
  let running: Promise<void> | null = null

  async function send(wish: Wish): Promise<Bookmark | null> {
    if (wish.kind === 'remove') {
      await remove()
      return null
    }
    return (await put(toBookmarkInput(wish.optimistic))) ?? wish.optimistic
  }

  async function drain() {
    while (waiting) {
      const wish = waiting
      waiting = null
      let failure: { error: unknown } | null = null
      try {
        confirmed = await send(wish)
      } catch (error) {
        failure = { error }
      }
      if (waiting) continue // a newer wish is already shown and goes next
      try {
        write(confirmed)
        if (failure) onError(bookmarkErrorMessage(wish.kind, failure.error))
      } catch {
        /* showing the result must never turn into an unhandled rejection */
      }
    }
    running = null
  }

  function submit(wish: Wish): Promise<void> {
    try {
      if (!running) confirmed = read() ?? null
      onChange?.()
      write(wish.kind === 'place' ? wish.optimistic : null)
    } catch {
      return Promise.resolve()
    }
    waiting = wish
    running ??= drain()
    return running
  }

  return {
    place(request) {
      if (!isMarkablePosition(request)) {
        try {
          onError('This passage cannot be bookmarked.')
        } catch {
          /* see drain */
        }
        return Promise.resolve()
      }
      const optimistic: Bookmark = { ...toBookmarkInput(request), bookSlug, chapterTitle: request.chapterTitle, updatedAt: now() }
      return submit({ kind: 'place', optimistic })
    },
    remove() {
      return submit({ kind: 'remove' })
    },
  }
}
