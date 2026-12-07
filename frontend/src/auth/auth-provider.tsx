import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AuthContext, type SessionUser } from './auth-context'
import { getSession, login, logout } from './api'

type SessionState = { user: SessionUser | null; initializing: boolean; sessionError: string | null }

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ user: null, initializing: true, sessionError: null })
  const cache = useQueryClient()
  const identity = useRef<string | null>(null)
  const acceptSession = useCallback((user: SessionUser | null) => {
    const next = user ? `${user.id}:${user.role}` : null
    // Cancel and remove private content before rendering a different account.
    if (identity.current !== next) cache.clear()
    identity.current = next
    setState({ user, initializing: false, sessionError: null })
  }, [cache])
  const revision = useRef(0)
  const mutating = useRef(false)

  const restoreSession = useCallback(async (signal?: AbortSignal) => {
    if (mutating.current) return
    const current = ++revision.current
    try {
      const user = await getSession()
      if (current === revision.current && !signal?.aborted) acceptSession(user)
    } catch (error) {
      if (current === revision.current && !signal?.aborted) setState((previous) => ({ ...previous, initializing: false, sessionError: error instanceof Error ? error.message : 'Could not check your session.' }))
    }
  }, [acceptSession])

  useEffect(() => {
    // The obsolete demo key is removed; the server cookie is the session authority.
    try { localStorage.removeItem('dehub.session') } catch { /* storage can be unavailable */ }
    const lifecycle = new AbortController()
    void restoreSession(lifecycle.signal)
    const onFocus = () => { void restoreSession(lifecycle.signal) }
    const onVisible = () => { if (document.visibilityState === 'visible') void restoreSession(lifecycle.signal) }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      lifecycle.abort()
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [restoreSession])

  const retrySession = useCallback(() => {
    setState((previous) => ({ ...previous, initializing: true, sessionError: null }))
    void restoreSession()
  }, [restoreSession])
  const signIn = useCallback(async (email: string, password: string) => {
    const current = ++revision.current
    mutating.current = true
    try {
      const user = await login(email, password)
      if (current === revision.current) acceptSession(user)
    } finally { mutating.current = false }
  }, [acceptSession])
  const signOut = useCallback(async () => {
    const current = ++revision.current
    mutating.current = true
    try {
      await logout()
      if (current === revision.current) acceptSession(null)
    } finally { mutating.current = false }
  }, [acceptSession])
  const value = useMemo(() => ({ ...state, retrySession, signIn, signOut }), [state, retrySession, signIn, signOut])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
