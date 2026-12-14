import { useCallback, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/auth/auth-context'
import { getProgress } from './api'
import { upsertProgress } from './progress-items'
import type { ProgressItem } from './types'

/** Reading progress belongs to a signed-in learner: never asked for guests or admins. */
function useProgressScope() {
  const { user, initializing, sessionError } = useAuth()
  return { key: ['progress', user?.id] as const, enabled: !initializing && !sessionError && user?.role === 'user' }
}

/** The learner's books in progress, newest first. Disabled (no request) for guests and admins. */
export function useProgress() {
  const scope = useProgressScope()
  return useQuery({
    queryKey: scope.key,
    queryFn: ({ signal }) => getProgress(signal),
    enabled: scope.enabled,
    // Extra information on every page that shows it: one attempt, then the page goes on without it.
    retry: false,
  })
}

/**
 * The saved place in one book, read once per mount: `ready` turns true when the answer is
 * known (at once for guests), and later saves or refetches do not change `item` any more.
 * The reader uses it to decide where to open; an open reader must not jump afterwards.
 */
export function useSavedProgress(bookSlug: string): { ready: boolean; item: ProgressItem | null } {
  const scope = useProgressScope()
  const query = useProgress()
  const [read, setRead] = useState<{ item: ProgressItem | null } | null>(null)
  // A refetch in flight may carry a newer place (another device): wait for it.
  // Offline the request is paused, not failed: do not keep the book closed for it.
  const settled = !scope.enabled || query.isPaused || (!query.isFetching && (query.isSuccess || query.isError))
  if (!read && settled) {
    setRead({ item: scope.enabled ? (query.data?.find((p) => p.bookSlug === bookSlug) ?? null) : null })
  }
  return read ? { ready: true, item: read.item } : { ready: false, item: null }
}

/** Put a saved position into the cached list, so "Continue reading" is right without a refetch. */
export function useProgressCache() {
  const client = useQueryClient()
  const { key } = useProgressScope()
  const [userKey, userId] = key
  return useCallback(
    (item: ProgressItem) => {
      // No list yet (not loaded, or the load failed): leave it, the next page fetches it.
      client.setQueryData<ProgressItem[]>([userKey, userId], (list) => (list ? upsertProgress(list, item) : undefined))
    },
    [client, userKey, userId],
  )
}
