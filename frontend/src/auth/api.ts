import type { SessionUser } from './auth-context'

export class AuthApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  let response: Response
  try {
    response = await fetch(`/api/v1/auth/${path}`, { ...init, credentials: 'same-origin', signal: AbortSignal.timeout(10_000), cache: 'no-store' })
  } catch {
    throw new AuthApiError(0, 'Cannot reach the server. Check your connection and try again.')
  }
  if (!response.ok) {
    const message = response.status === 401 ? 'Email or password is incorrect.'
      : response.status === 429 ? 'Too many sign-in attempts. Please wait a minute and try again.'
        : 'The server could not complete the request. Please try again.'
    throw new AuthApiError(response.status, message)
  }
  return response
}

async function readUser(response: Response): Promise<SessionUser> {
  const value: unknown = await response.json()
  if (value && typeof value === 'object' && 'id' in value && 'name' in value && 'role' in value &&
    typeof value.id === 'string' && typeof value.name === 'string' && (value.role === 'admin' || value.role === 'user')) {
    return { id: value.id, name: value.name, role: value.role }
  }
  throw new AuthApiError(0, 'The server returned an invalid account. Please try again.')
}

export async function getSession(): Promise<SessionUser | null> {
  try { return await readUser(await request('me')) }
  catch (error) {
    if (error instanceof AuthApiError && error.status === 401) return null
    throw error
  }
}
export async function login(email: string, password: string): Promise<SessionUser> {
  return readUser(await request('login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }))
}
export async function logout(): Promise<void> { await request('logout', { method: 'POST' }) }
