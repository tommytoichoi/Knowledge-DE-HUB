import type { ReadingEvent } from './types'

/*
 * Reading events for analytics (ANA-01). No DOM and no fetch in here: the caller passes
 * `send`, tells the tracker which chapter is being read, which chapter ends are in front of
 * the reader and whether the tab is visible. Tests pass a fake clock and fake timers.
 *
 *   open      once each time a chapter becomes the one being read
 *   page      active reading seconds of a chapter (tab visible), one event per flush with
 *             the seconds since the previous flush; skipped when 0
 *             (an unwritten "coming soon" chapter is never opened: see `leave`)
 *   complete  once per chapter per visit, when the end of a chapter is reached that was
 *             opened in this visit and is fully readable (not locked, not preview-gated,
 *             not an unwritten stub)
 *
 * Events wait in a queue. It is flushed every `intervalMs` while the tab is visible, when
 * it holds `flushSize` events, and when the page is hidden or the reader closes (mode
 * 'hide'). A request never carries more than `maxBatch` events. Failed sends are dropped.
 */

export type FlushMode = 'timer' | 'hide'

export interface ReadingEventsOptions {
  bookSlug: string
  send: (events: ReadingEvent[], mode: FlushMode) => unknown
  /** Is the tab visible right now? */
  visible?: boolean
  now?: () => number
  setTimer?: (run: () => void, ms: number) => unknown
  clearTimer?: (id: unknown) => void
  intervalMs?: number
  flushSize?: number
  maxBatch?: number
}

export interface ReadingEvents {
  /** The chapter being read. Calling it again for the same chapter only updates `readable`. */
  open(chapterSlug: string, readable: boolean): void
  /**
   * Nothing is being read (an unwritten chapter is on screen): the time read so far is
   * reported and the clock stops until the next `open`.
   */
  leave(): void
  /** Chapters whose end is in front of the reader right now (empty when none). */
  setEnds(chapterSlugs: readonly string[]): void
  setVisible(visible: boolean): void
  flush(mode: FlushMode): void
  /** Final flush (mode 'hide'); the tracker is silent afterwards. */
  dispose(): void
}

/** Contract limit for `seconds`. */
const MAX_SECONDS = 3600

export function createReadingEvents({
  bookSlug,
  send,
  visible: initiallyVisible = true,
  now = Date.now,
  setTimer = (run, ms) => setTimeout(run, ms),
  clearTimer = (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  intervalMs = 30_000,
  flushSize = 20,
  maxBatch = 50,
}: ReadingEventsOptions): ReadingEvents {
  let queue: ReadingEvent[] = []
  let current: string | null = null
  const readable = new Map<string, boolean>()
  const opened = new Set<string>()
  const completed = new Set<string>()
  let ends: readonly string[] = []

  let visible = initiallyVisible
  /** Start of the running stretch of reading time. */
  let since = now()
  /** Reading time of `current` that has not been reported yet. */
  let activeMs = 0
  let timer: unknown = null
  let disposed = false
  /** A sleeping laptop stops the clock without hiding the tab: never count more than this at once. */
  const maxGapMs = intervalMs * 2

  function accrue() {
    const t = now()
    if (visible && current !== null) activeMs += Math.min(Math.max(0, t - since), maxGapMs)
    since = t
  }

  /** Move the unreported time of `current` into a `page` event. */
  function reportSeconds(closing: boolean) {
    if (current === null) return
    // Whole seconds only; the rest stays for the next flush, or is rounded when the chapter closes.
    const seconds = closing ? Math.round(activeMs / 1000) : Math.floor(activeMs / 1000)
    activeMs = closing ? 0 : activeMs - seconds * 1000
    if (seconds > 0) queue.push({ bookSlug, chapterSlug: current, kind: 'page', seconds: Math.min(seconds, MAX_SECONDS) })
  }

  function checkComplete() {
    for (const chapter of ends) {
      if (!opened.has(chapter) || !readable.get(chapter) || completed.has(chapter)) continue
      completed.add(chapter)
      queue.push({ bookSlug, chapterSlug: chapter, kind: 'complete', seconds: 0 })
    }
  }

  const cancelTimer = () => {
    if (timer !== null) clearTimer(timer)
    timer = null
  }

  function schedule() {
    if (timer !== null || !visible || disposed) return
    timer = setTimer(() => {
      timer = null
      flush('timer')
      schedule()
    }, intervalMs)
  }

  function flush(mode: FlushMode) {
    if (disposed) return
    accrue()
    reportSeconds(false)
    if (!queue.length) return
    const batch = queue
    queue = []
    for (let i = 0; i < batch.length; i += maxBatch) {
      try {
        const result = send(batch.slice(i, i + maxBatch), mode)
        if (result instanceof Promise) result.catch(() => undefined)
      } catch {
        /* analytics must never break reading: the batch is dropped */
      }
    }
  }

  /** A burst of events (fast chapter hopping) goes out early instead of growing the queue. */
  function flushIfLarge() {
    if (queue.length < flushSize) return
    flush('timer')
    cancelTimer()
    schedule()
  }

  schedule()

  return {
    open(chapterSlug, isReadable) {
      if (disposed) return
      readable.set(chapterSlug, isReadable)
      if (chapterSlug !== current) {
        accrue()
        reportSeconds(true)
        current = chapterSlug
        opened.add(chapterSlug)
        queue.push({ bookSlug, chapterSlug, kind: 'open', seconds: 0 })
      }
      checkComplete()
      flushIfLarge()
    },
    leave() {
      if (disposed || current === null) return
      accrue()
      reportSeconds(true)
      current = null
    },
    setEnds(chapterSlugs) {
      if (disposed) return
      ends = [...chapterSlugs]
      checkComplete()
      flushIfLarge()
    },
    setVisible(next) {
      if (disposed || next === visible) return
      accrue()
      visible = next
      since = now()
      if (next) schedule()
      else cancelTimer()
    },
    flush,
    dispose() {
      if (disposed) return
      flush('hide')
      disposed = true
      cancelTimer()
    },
  }
}
