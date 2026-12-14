import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useAuth } from '@/auth/auth-context'
import { putProgress } from './api'
import { isSavablePosition } from './progress-items'
import { createProgressSaver, type ProgressSaver } from './progress-saver'
import { useProgressCache } from './queries'
import type { ProgressInput } from './types'

/**
 * Saves the reading position of one book while a signed-in learner reads (RDR-06).
 * Guests and admins never save. Timing and de-duplication live in progress-saver.ts; this
 * hook adds the request, the cache update and the "page is going away" flush.
 *
 * `report(position, baseline)`: `baseline` marks the position the reader starts from
 * (book just opened, layout just switched). It is remembered but not saved; only a later
 * change is.
 */
export function useReadingProgress(bookSlug: string) {
  const { user } = useAuth()
  const cache = useProgressCache()
  const latest = useRef({ enabled: user?.role === 'user', cache })
  useLayoutEffect(() => {
    latest.current = { enabled: user?.role === 'user', cache }
  })

  const saver = useRef<ProgressSaver | null>(null)
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  /** Made on first use: the reader's own effects (children) run before the effect below. */
  const getSaver = useCallback(
    () =>
      (saver.current ??= createProgressSaver({
        save: async (position, keepalive) => {
          const saved = await putProgress(bookSlug, position, keepalive)
          if (saved) latest.current.cache(saved)
        },
      })),
    [bookSlug],
  )

  useEffect(() => {
    clearTimeout(closing.current)
    const flush = () => saver.current?.flush()
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', flush)
      // Leaving the reader: send what is waiting. Deferred one tick because StrictMode
      // (development) runs this cleanup right after mounting and then mounts again.
      closing.current = setTimeout(() => {
        saver.current?.dispose()
        saver.current = null
      }, 0)
    }
  }, [])

  const report = useCallback(
    (position: ProgressInput, baseline: boolean) => {
      if (!latest.current.enabled || !isSavablePosition(position)) return
      if (baseline) getSaver().seed(position)
      else getSaver().update(position)
    },
    [getSaver],
  )

  return { report }
}
