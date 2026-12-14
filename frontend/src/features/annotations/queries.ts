import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/auth/auth-context'
import type { ReaderBook } from '@/features/content/types'
import { AnnotationApiError, createAnnotation, deleteAnnotation, getAnnotations, patchAnnotation } from './api'
import { createAnnotationSync } from './annotation-sync'
import type { Annotation, ReaderAnnotations } from './types'

/** How long a "could not save" message stays. */
const NOTICE_MS = 6000

const NONE: Annotation[] = []

/** Highlights belong to a signed-in learner: never asked for guests or admins. */
function useAnnotationScope(bookSlug: string) {
  const { user, initializing, sessionError } = useAuth()
  return {
    user,
    // Keyed by user, like every private query: the cache is cleared when the account changes.
    key: ['annotations', user?.id, bookSlug] as const,
    enabled: !initializing && !sessionError && user?.role === 'user',
  }
}

/**
 * The highlights of the open book for the reader layouts and the notes panel: who is
 * looking, the list, and optimistic create / change / remove. Null for an admin (no
 * highlights at all, no request).
 */
export function useReaderAnnotations(book: ReaderBook, chapterSlug: string): ReaderAnnotations | null {
  const scope = useAnnotationScope(book.slug)
  const client = useQueryClient()
  /** A 401 / 403 on any call: the account has no highlights (any more). Nothing further is asked. */
  const [refused, setRefused] = useState(false)
  const query = useQuery({
    queryKey: scope.key,
    queryFn: ({ signal }) => getAnnotations(book.slug, signal),
    enabled: scope.enabled && !refused,
    // The reader works without them: one attempt, then the book is shown without highlights.
    retry: false,
  })
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice])

  const loadStatus = query.error instanceof AnnotationApiError ? query.error.status : undefined
  useEffect(() => {
    if (loadStatus === 401 || loadStatus === 403) setRefused(true)
  }, [loadStatus])

  const [keyName, userId, bookSlug] = scope.key
  const chapters = book.chapters
  const role = scope.user?.role
  const learner = role === 'user'
  const actions = useMemo(() => {
    const key = [keyName, userId, bookSlug] as const
    const sync = createAnnotationSync({
      read: () => client.getQueryData<Annotation[]>(key),
      write: (items) => { client.setQueryData<Annotation[]>(key, items) },
      create: createAnnotation,
      patch: patchAnnotation,
      remove: deleteAnnotation,
      onError: (message) => {
        setNotice(message)
        if (sync.stopped) setRefused(true)
      },
      // A refetch on its way would put the old list back over the optimistic one.
      onChange: () => { void client.cancelQueries({ queryKey: key }) },
      onStale: () => { void client.invalidateQueries({ queryKey: key }) },
    })
    // Text the reader can see: a written chapter that is open to them, or its preview.
    const written = (slug: string) => chapters.some((c) => c.slug === slug && c.written && (!c.access?.locked || Boolean(c.access.preview)))
    const actions: Pick<ReaderAnnotations, 'canAnnotate' | 'create' | 'update' | 'remove' | 'currentId'> = {
      canAnnotate: written,
      create: ({ start, end, quote, color, note = '' }) => {
        if (!learner) return null // guests and admins never call the annotation API
        setNotice(null)
        if (start.chapter !== end.chapter || !written(start.chapter)) {
          setNotice(start.chapter !== end.chapter ? 'A highlight has to stay inside one chapter.' : 'This chapter cannot be highlighted.')
          return null
        }
        const chapterTitle = chapters.find((c) => c.slug === start.chapter)?.title ?? start.chapter
        const { id, done } = sync.create({
          bookSlug, chapterSlug: start.chapter, chapterTitle,
          startBlockId: start.blockId, startOffset: start.offset, endBlockId: end.blockId, endOffset: end.offset,
          quote, color, note,
        })
        void done
        return id
      },
      update: (id, patch) => {
        if (!learner) return
        setNotice(null)
        void sync.update(id, patch)
      },
      remove: (id) => {
        if (!learner) return
        setNotice(null)
        void sync.remove(id)
      },
      currentId: (id) => sync.currentId(id),
    }
    return actions
  }, [client, keyName, userId, bookSlug, chapters, learner])

  // A highlight in a chapter that left the book cannot be opened: it is not listed.
  const data = query.data
  const items = useMemo(
    () => (learner && data ? data.filter((item) => chapters.some((c) => c.slug === item.chapterSlug)) : NONE),
    [learner, data, chapters],
  )

  const signInHref = `/login?redirect=${encodeURIComponent(`/books/${encodeURIComponent(book.slug)}?chapter=${encodeURIComponent(chapterSlug)}`)}`
  const ready = !scope.enabled || refused || query.isPaused || query.isSuccess || query.isError

  return useMemo<ReaderAnnotations | null>(
    () => (role === 'admin' ? null : { viewer: learner ? 'learner' : 'guest', ready, items, ...actions, signInHref, notice }),
    [role, learner, ready, items, actions, signInHref, notice],
  )
}
