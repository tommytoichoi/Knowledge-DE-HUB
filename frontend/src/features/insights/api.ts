import { AdminContentError } from '@/features/admin-content/api'
import type { Insights, Period, SyncMode } from './types'

// The admin area already has one error type that the shared ErrorNotice
// understands (session expired, field errors), so the dashboard reuses it.
const MESSAGES: Record<number, string> = {
  401: 'Your session has expired. Check your session to sign in again.',
  403: 'An active admin account is required.',
  422: 'Please check the period.',
  503: 'The numbers are being updated right now. Try again in a moment.',
}

async function request<T>(path: string, method: 'GET' | 'POST', timeoutMs: number, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/v1/admin/insights${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new AdminContentError(0, 'Cannot reach the server. Try again when connected.')
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new AdminContentError(
      response.status,
      MESSAGES[response.status] ?? 'The numbers could not be loaded. Please try again.',
      payload?.error?.fields ?? {},
    )
  }
  return response.json() as Promise<T>
}

export const insightsApi = {
  get: (period: Period, signal?: AbortSignal) => {
    const query = new URLSearchParams()
    if (period.from) query.set('from', period.from)
    if (period.to) query.set('to', period.to)
    const suffix = query.size > 0 ? `?${query}` : ''
    return request<Insights>(suffix, 'GET', 20_000, signal)
  },
  /** Copies new rows from the application database into the analytics file. `full` rebuilds it. */
  sync: (mode: SyncMode) => request<{ inSync: boolean }>(`/sync?mode=${mode}`, 'POST', 60_000),
}
