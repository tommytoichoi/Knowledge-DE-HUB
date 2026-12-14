import { useEffect } from 'react'
import { RouterProvider } from '@tanstack/react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '@/features/content/query-client'
import { AuthProvider } from '@/auth/auth-provider'
import { useAuth } from '@/auth/auth-context'
import { useSettingsSync } from '@/features/settings/use-settings-sync'
import { router } from '@/router'

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RoutedApp />
      </AuthProvider>
    </QueryClientProvider>
  )
}

/** Gives the router the current session so route guards (beforeLoad) can check roles. */
function RoutedApp() {
  const auth = useAuth()
  // Reading settings follow a signed-in learner to this browser (RDR-05).
  useSettingsSync(auth.user)

  // Re-run guards when the session changes (e.g. signing out while on /admin).
  useEffect(() => {
    // RouterProvider must first supply its context. Invalidating while the initial
    // session screen is mounted would run private guards with an undefined auth.
    if (!auth.initializing && !auth.sessionError) void router.invalidate()
  }, [auth.user, auth.initializing, auth.sessionError])

  if (auth.initializing || auth.sessionError) {
    return (
      <main className="grid min-h-dvh place-items-center bg-background px-6 text-center">
        <div className="max-w-md space-y-4">
          <p className="font-display text-3xl">DE Hub</p>
          {auth.sessionError ? <>
            <p role="alert" className="text-muted-foreground">{auth.sessionError}</p>
            <button type="button" onClick={auth.retrySession} className="min-h-11 rounded-full bg-primary px-6 text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Try again</button>
          </> : <p role="status" className="text-muted-foreground">Checking your session…</p>}
        </div>
      </main>
    )
  }
  return <RouterProvider router={router} context={{ auth }} />
}
