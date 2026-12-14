import { sanitizeSettings, type ReadingSettings } from '../../reader/reading-settings.ts'

export class SettingsApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

const URL = '/api/v1/me/settings'

/** The six values the API stores, in the shape `PUT /api/v1/me/settings` accepts. */
export const toSettingsInput = (s: ReadingSettings) => ({
  theme: s.theme, font: s.font, fontSize: s.fontSize, lineHeight: s.lineHeight, margins: s.margins, layout: s.layout,
})

/** An API answer as settings, or null when it is not a settings object at all. */
export function parseSettings(raw: unknown): ReadingSettings | null {
  if (!raw || typeof raw !== 'object' || typeof (raw as { theme?: unknown }).theme !== 'string') return null
  return sanitizeSettings(raw)
}

/**
 * The reading settings saved on the account: null when none were ever saved (204).
 * 401 for guests, 403 for admins.
 */
export async function getSettings(signal?: AbortSignal): Promise<ReadingSettings | null> {
  const timeout = AbortSignal.timeout(10_000)
  let response: Response
  try {
    response = await fetch(URL, { credentials: 'same-origin', cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new SettingsApiError(0, 'Cannot reach the server.')
  }
  if (!response.ok) throw new SettingsApiError(response.status, 'Could not load your reading settings.')
  if (response.status === 204) return null
  try {
    return parseSettings(await response.json())
  } catch {
    return null // an empty or unreadable body is "nothing saved", not a broken reader
  }
}

/** Save the whole set. `keepalive` lets the request finish while the tab is closing. */
export async function putSettings(settings: ReadingSettings, keepalive = false): Promise<void> {
  let response: Response
  try {
    response = await fetch(URL, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(toSettingsInput(settings)),
      credentials: 'same-origin',
      cache: 'no-store',
      keepalive,
      // a closing tab must not abort its own last request
      signal: keepalive ? undefined : AbortSignal.timeout(10_000),
    })
  } catch {
    throw new SettingsApiError(0, 'Cannot reach the server.')
  }
  if (!response.ok) throw new SettingsApiError(response.status, 'Could not save your reading settings.')
}
