import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useAuth } from '@/auth/auth-context'
import { getAnonId } from './anon-id'
import { postEvents } from './api'
import { createReadingEvents, type ReadingEvents } from './reading-events'

/**
 * Reading events of one reader visit (ANA-01), for guests and learners; admins never send.
 * What counts as an event and when batches leave is decided in reading-events.ts; this
 * hook feeds it the chapter being read, the tab visibility and the transport.
 *
 * @param chapterSlug the chapter being read, or null while an unwritten chapter is on screen
 *                    (a "coming soon" page is not reading: no events, no reading time)
 * @param readable the chapter can be read to its end (written, not locked, no preview gate)
 * @returns `setEnds(chapters)`: chapters whose end is in front of the reader right now
 */
export function useReadingEvents(bookSlug: string, chapterSlug: string | null, readable: boolean) {
  const { user, initializing } = useAuth()
  const enabled = !initializing && user?.role !== 'admin'
  const enabledRef = useRef(enabled)
  useLayoutEffect(() => {
    enabledRef.current = enabled
  })

  const tracker = useRef<ReadingEvents | null>(null)
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  /** Made on first use: the reader's own effects (children) run before the effects below. */
  const getTracker = useCallback(
    () =>
      (tracker.current ??= createReadingEvents({
        bookSlug,
        visible: document.visibilityState === 'visible',
        send: (events, mode) => postEvents(getAnonId(), events, mode === 'hide'),
      })),
    [bookSlug],
  )

  useEffect(() => {
    if (!enabled) return
    clearTimeout(closing.current)
    const events = getTracker()
    const sync = () => {
      const visible = document.visibilityState === 'visible'
      events.setVisible(visible)
      if (!visible) events.flush('hide')
    }
    const onPageHide = () => {
      events.setVisible(false)
      events.flush('hide')
    }
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', sync) // back from the back/forward cache
    return () => {
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', sync)
      // Leaving the reader: last batch. Deferred one tick because StrictMode (development)
      // runs this cleanup right after mounting and then mounts again.
      closing.current = setTimeout(() => {
        events.dispose()
        if (tracker.current === events) tracker.current = null
      }, 0)
    }
  }, [enabled, getTracker])

  useEffect(() => {
    if (!enabled) return
    if (chapterSlug === null) tracker.current?.leave()
    else getTracker().open(chapterSlug, readable)
  }, [enabled, getTracker, chapterSlug, readable])

  const setEnds = useCallback(
    (chapterSlugs: readonly string[]) => {
      if (enabledRef.current) getTracker().setEnds(chapterSlugs)
    },
    [getTracker],
  )

  return { setEnds }
}
