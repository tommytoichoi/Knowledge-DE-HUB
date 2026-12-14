import type { ProgressInput } from './types'

/*
 * Debounced saving of the reading position (RDR-06). No DOM and no fetch in here: the
 * caller passes `save`, tests pass fake timers.
 *
 * - `update` starts (or restarts) the debounce; the position is sent once the reader has
 *   stayed on it for `delayMs`.
 * - The same position is never sent twice in a row. "Same" means the same anchor
 *   (chapter + block + offset); the percent alone can change with the page size.
 * - `seed` tells the saver where the reader already was (first position after opening the
 *   book or switching layout), so only a real change is saved.
 * - `flush` sends a waiting position at once, with `keepalive` so it survives a closing tab.
 * - A failed save is dropped. 401/403 stops saving until the reader is opened again.
 */

export interface ProgressSaverOptions {
  /** Sends one position. May reject; an error with `status` 401/403 stops further saves. */
  save: (position: ProgressInput, keepalive: boolean) => Promise<unknown>
  /** Quiet time before a changed position is sent. */
  delayMs?: number
  setTimer?: (run: () => void, ms: number) => unknown
  clearTimer?: (id: unknown) => void
}

export interface ProgressSaver {
  seed(position: ProgressInput | null): void
  update(position: ProgressInput): void
  flush(): void
  dispose(): void
}

const keyOf = (p: ProgressInput) => `${p.chapterSlug}\n${p.blockId}\n${p.offset}`

function isAuthFailure(error: unknown): boolean {
  const status = typeof error === 'object' && error !== null ? (error as { status?: unknown }).status : undefined
  return status === 401 || status === 403
}

export function createProgressSaver({
  save,
  delayMs = 2000,
  setTimer = (run, ms) => setTimeout(run, ms),
  clearTimer = (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
}: ProgressSaverOptions): ProgressSaver {
  /** Position the server has, or is being sent right now. */
  let last: string | null = null
  let pending: ProgressInput | null = null
  let timer: unknown = null
  let inFlight = 0
  let stopped = false

  const cancelTimer = () => {
    if (timer !== null) clearTimer(timer)
    timer = null
  }

  function send(keepalive: boolean) {
    cancelTimer()
    if (stopped) {
      pending = null
      return
    }
    if (!pending) return
    // One request at a time, so an older position can never land after a newer one.
    // A closing tab cannot wait: it sends at once.
    if (inFlight > 0 && !keepalive) return
    const position = pending
    pending = null
    const key = keyOf(position)
    const previous = last
    last = key
    inFlight++
    let request: Promise<unknown>
    try {
      request = Promise.resolve(save(position, keepalive))
    } catch (error) {
      request = Promise.reject(error)
    }
    request
      .then(
        () => undefined,
        (error: unknown) => {
          if (isAuthFailure(error)) {
            stopped = true
            pending = null
            cancelTimer()
          } else if (last === key) {
            last = previous // not saved: the same position may be sent again later
          }
        },
      )
      .then(() => {
        inFlight--
        if (inFlight === 0 && pending && timer === null) send(false)
      })
  }

  return {
    seed(position) {
      last = position ? keyOf(position) : null
    },
    update(position) {
      if (stopped) return
      const key = keyOf(position)
      if (pending && keyOf(pending) === key) {
        pending = position // same passage, fresher percent: keep the running debounce
        return
      }
      if (key === last) {
        // back on the saved passage: nothing to send
        pending = null
        cancelTimer()
        return
      }
      pending = position
      cancelTimer()
      timer = setTimer(() => {
        timer = null
        send(false)
      }, delayMs)
    },
    flush() {
      send(true)
    },
    dispose() {
      send(true)
      stopped = true
      pending = null
      cancelTimer()
    },
  }
}
