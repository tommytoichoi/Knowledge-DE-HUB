import { parseProgressItem, parseProgressList, toEventBatch, toProgressInput } from './progress-items.ts'
import type { ProgressInput, ProgressItem, ReadingEvent } from './types'

export class ProgressApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

const JSON_HEADERS = { 'Content-Type': 'application/json' }

/** The learner's books in progress, newest first. 401 for guests, 403 for admins. */
export async function getProgress(signal?: AbortSignal): Promise<ProgressItem[]> {
  // Shorter than content requests: the reader waits for this before it opens a book.
  const timeout = AbortSignal.timeout(8_000)
  let response: Response
  try {
    response = await fetch('/api/v1/me/progress', { credentials: 'same-origin', cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ProgressApiError(0, 'Cannot reach the server. Check your connection and try again.')
  }
  if (!response.ok) throw new ProgressApiError(response.status, 'Could not load your reading progress. Please try again.')
  return parseProgressList(await response.json())
}

/**
 * Save the reading position of one book. `keepalive` lets the request outlive a closing
 * tab. Resolves with the saved item, or null when the reply cannot be read.
 */
export async function putProgress(bookSlug: string, position: ProgressInput, keepalive = false): Promise<ProgressItem | null> {
  let response: Response
  try {
    response = await fetch(`/api/v1/me/books/${encodeURIComponent(bookSlug)}/progress`, {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify(toProgressInput(position)),
      credentials: 'same-origin',
      cache: 'no-store',
      keepalive,
      // nothing may cancel the last save of a closing tab
      signal: keepalive ? undefined : AbortSignal.timeout(10_000),
    })
  } catch {
    throw new ProgressApiError(0, 'Cannot reach the server.')
  }
  if (!response.ok) throw new ProgressApiError(response.status, 'Could not save your reading progress.')
  try {
    return parseProgressItem(await response.json())
  } catch {
    return null
  }
}

/**
 * Send one batch of reading events (1–50). Never rejects: analytics must not disturb
 * reading, so a failed batch is dropped. With `hide` the page is going away: sendBeacon
 * queues the request in the browser; fetch with keepalive is the fallback.
 */
export async function postEvents(anonId: string, events: readonly ReadingEvent[], hide = false): Promise<void> {
  const batch = toEventBatch(events)
  if (!batch.length) return
  const url = '/api/v1/events'
  const body = JSON.stringify({ anonId, events: batch })
  if (hide) {
    try {
      const nav = globalThis.navigator
      if (typeof nav?.sendBeacon === 'function' && nav.sendBeacon(url, new Blob([body], { type: 'application/json' }))) return
    } catch {
      /* no beacon (old browser, queue full): fetch below */
    }
  }
  try {
    await fetch(url, { method: 'POST', headers: JSON_HEADERS, body, credentials: 'same-origin', cache: 'no-store', keepalive: true })
  } catch {
    /* dropped */
  }
}
