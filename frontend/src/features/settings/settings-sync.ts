import type { ReadingSettings } from '../../reader/reading-settings'

/*
 * Keeps the reading settings of this browser and of the account the same (RDR-05).
 * No DOM and no fetch in here: the caller passes `load` and `save`, tests pass fake timers.
 *
 * - `start` asks the server once. Settings saved on the account win and are applied here,
 *   which is what makes them follow the learner to another browser. An account without
 *   saved settings takes the ones this browser already holds.
 * - A change the reader makes while that first answer is on its way is the newest choice:
 *   it is kept and sent, the answer is not applied over it.
 * - `changed` starts (or restarts) the debounce; the whole set is sent once the reader has
 *   left the controls alone for `delayMs`. A set the server already has is never sent again.
 * - One request at a time, so an older set can never land after a newer one.
 * - `flush` sends a waiting change at once, with `keepalive` so it survives a closing tab.
 * - A failed save is dropped; the next change sends the whole set again. 401/403 stops
 *   syncing until the learner signs in again.
 */

export interface SettingsSyncOptions {
  /** The settings saved on the account, or null when none were ever saved. May reject. */
  load: () => Promise<ReadingSettings | null>
  /** Sends the whole set. May reject; an error with `status` 401/403 stops further saves. */
  save: (settings: ReadingSettings, keepalive: boolean) => Promise<unknown>
  /** The settings in use in this browser right now. */
  getLocal: () => ReadingSettings
  /** This browser holds settings the reader chose (not just the defaults). */
  hasLocal: () => boolean
  /** Put the account's settings in use here. */
  applyRemote: (settings: ReadingSettings) => void
  /** Quiet time before a change is sent. */
  delayMs?: number
  setTimer?: (run: () => void, ms: number) => unknown
  clearTimer?: (id: unknown) => void
}

export interface SettingsSync {
  start(): Promise<void>
  changed(): void
  flush(): void
  dispose(): void
}

/** Two sets are the same when these six values are. */
export const settingsKey = (s: ReadingSettings) => JSON.stringify([s.theme, s.font, s.fontSize, s.lineHeight, s.margins, s.layout])

function isAuthFailure(error: unknown): boolean {
  const status = typeof error === 'object' && error !== null ? (error as { status?: unknown }).status : undefined
  return status === 401 || status === 403
}

export function createSettingsSync({
  load,
  save,
  getLocal,
  hasLocal,
  applyRemote,
  delayMs = 800,
  setTimer = (run, ms) => setTimeout(run, ms),
  clearTimer = (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
}: SettingsSyncOptions): SettingsSync {
  /** The set the server has, or is being sent right now. */
  let synced: string | null = null
  /** The first answer of the server has arrived (or failed). */
  let ready = false
  /** The reader changed something before that answer arrived. */
  let dirty = false
  let timer: unknown = null
  let inFlight = 0
  /** A change arrived while a request was running: send again when it ends. */
  let again = false
  let stopped = false

  const cancelTimer = () => {
    if (timer !== null) clearTimer(timer)
    timer = null
  }

  function send(keepalive: boolean) {
    cancelTimer()
    if (stopped) return
    const settings = getLocal()
    const key = settingsKey(settings)
    if (key === synced) return
    // A closing tab cannot wait for the running request: it sends at once.
    if (inFlight > 0 && !keepalive) {
      again = true
      return
    }
    const previous = synced
    synced = key
    inFlight++
    let request: Promise<unknown>
    try {
      request = Promise.resolve(save(settings, keepalive))
    } catch (error) {
      request = Promise.reject(error)
    }
    request
      .catch((error: unknown) => {
        if (synced === key) synced = previous
        if (isAuthFailure(error)) stopped = true
      })
      .finally(() => {
        inFlight--
        if (again && inFlight === 0) {
          again = false
          send(false)
        }
      })
  }

  return {
    async start() {
      let remote: ReadingSettings | null = null
      let failed = false
      try {
        remote = await load()
      } catch (error) {
        failed = true
        if (isAuthFailure(error)) stopped = true
      }
      if (stopped) return
      ready = true
      if (failed) {
        // Unknown what the account holds: only a real change of the reader is sent.
        if (dirty) send(false)
        return
      }
      if (remote) {
        synced = settingsKey(remote)
        if (dirty) send(false)
        else if (synced !== settingsKey(getLocal())) applyRemote(remote)
        return
      }
      if (dirty || hasLocal()) send(false)
    },
    changed() {
      if (stopped) return
      if (!ready) {
        dirty = true
        return
      }
      cancelTimer()
      if (settingsKey(getLocal()) === synced && inFlight === 0) return
      timer = setTimer(() => {
        timer = null
        send(false)
      }, delayMs)
    },
    flush() {
      if (timer !== null) send(true)
    },
    dispose() {
      cancelTimer()
      stopped = true
    },
  }
}
