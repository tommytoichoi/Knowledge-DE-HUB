import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/auth/auth-context'
import type { ReaderBook } from '@/features/content/types'
import type { ContentAnchor } from '@/reader/types'
import { deleteBookmark, getBookmark, putBookmark } from './api'
import { anchorToInput, bookmarkAnchor } from './bookmark-items'
import { createBookmarkSync } from './bookmark-sync'
import type { Bookmark, ReaderBookmark } from './types'

/** How long a "could not save" message stays. */
const NOTICE_MS = 6000

/** A bookmark belongs to a signed-in learner: never asked for guests or admins. */
function useBookmarkScope(bookSlug: string) {
  const { user, initializing, sessionError } = useAuth()
  return {
    user,
    // Keyed by user, like every private query: the cache is cleared when the account changes.
    key: ['bookmark', user?.id, bookSlug] as const,
    enabled: !initializing && !sessionError && user?.role === 'user',
  }
}

/** The learner's bookmark in one book (null = none). Disabled (no request) for guests and admins. */
export function useBookmark(bookSlug: string) {
  const scope = useBookmarkScope(bookSlug)
  return useQuery({
    queryKey: scope.key,
    queryFn: ({ signal }) => getBookmark(bookSlug, signal),
    enabled: scope.enabled,
    // The reader works without it: one attempt, then the ribbon shows "no bookmark".
    retry: false,
  })
}

/**
 * The bookmark of the open book for the reader layouts: who is looking, where the ribbon
 * is, and optimistic place / remove. Null for an admin (no ribbon at all).
 */
export function useReaderBookmark(book: ReaderBook, chapterSlug: string): ReaderBookmark | null {
  const scope = useBookmarkScope(book.slug)
  const client = useQueryClient()
  const query = useBookmark(book.slug)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice])

  const [keyName, userId, bookSlug] = scope.key
  const chapters = book.chapters
  const role = scope.user?.role
  const learner = role === 'user'
  const actions = useMemo(() => {
    const key = [keyName, userId, bookSlug] as const
    const sync = createBookmarkSync({
      bookSlug,
      read: () => client.getQueryData<Bookmark | null>(key),
      write: (bookmark) => { client.setQueryData<Bookmark | null>(key, bookmark) },
      put: (input) => putBookmark(bookSlug, input),
      remove: () => deleteBookmark(bookSlug),
      onError: setNotice,
      // A refetch on its way would put the old bookmark back over the optimistic one.
      onChange: () => { void client.cancelQueries({ queryKey: key }) },
    })
    return {
      canMark: (slug: string) => chapters.some((c) => c.slug === slug && c.written),
      place: (anchor: ContentAnchor) => {
        if (!learner) return // guests and admins never call the bookmark API
        setNotice(null)
        const chapterTitle = chapters.find((c) => c.slug === anchor.chapter)?.title ?? anchor.chapter
        void sync.place({ ...anchorToInput(anchor), chapterTitle })
      },
      remove: () => {
        if (!learner) return
        setNotice(null)
        void sync.remove()
      },
    }
  }, [client, keyName, userId, bookSlug, chapters, learner])

  // A bookmark in a chapter that left the book cannot be opened: the ribbon is free again.
  const data = query.data ?? null
  const item = data && chapters.some((c) => c.slug === data.chapterSlug) ? data : null
  // From the fields, not the object: a refetch may return a new object for the same place.
  const markChapter = item?.chapterSlug
  const markBlock = item?.blockId
  const markOffset = item?.offset ?? 0
  const anchor = useMemo(
    () => (markChapter !== undefined && markBlock !== undefined ? bookmarkAnchor({ chapterSlug: markChapter, blockId: markBlock, offset: markOffset }) : null),
    [markChapter, markBlock, markOffset],
  )

  const signInHref = `/login?redirect=${encodeURIComponent(`/books/${encodeURIComponent(book.slug)}?chapter=${encodeURIComponent(chapterSlug)}`)}`
  const ready = !scope.enabled || query.isPaused || query.isSuccess || query.isError

  return useMemo<ReaderBookmark | null>(
    () =>
      role === 'admin'
        ? null
        : { viewer: learner ? 'learner' : 'guest', ready, item: learner ? item : null, anchor: learner ? anchor : null, ...actions, signInHref, notice },
    [role, learner, ready, item, anchor, actions, signInHref, notice],
  )
}
