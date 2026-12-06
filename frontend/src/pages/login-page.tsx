import { useEffect, useState, type FormEvent } from 'react'
import { getRouteApi, useRouter } from '@tanstack/react-router'
import { ArrowRight, LoaderCircle } from 'lucide-react'
import { ROLE_HOME, useAuth } from '@/auth/auth-context'
import { safeRedirect } from '@/auth/safe-redirect'
import { ThemeToggle } from '@/components/theme-toggle'

const route = getRouteApi('/login')
const inputClass = 'mt-2 min-h-12 w-full rounded-xl border bg-background px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60'

export function LoginPage() {
  const { redirect } = route.useSearch()
  const { user, signIn } = useAuth()
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (user) router.history.replace(safeRedirect(redirect) ?? ROLE_HOME[user.role])
  }, [user, redirect, router])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setError(null)
    try {
      await signIn(email.trim(), password)
      setPassword('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not sign in. Please try again.')
    } finally { setPending(false) }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="flex items-center justify-between px-4 py-5 sm:px-8">
        <span className="font-display text-3xl font-medium leading-none">DE Hub</span>
        <ThemeToggle />
      </header>
      <main className="grid flex-1 place-items-center px-4 pb-16">
        <div className="w-full max-w-md">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">Sign in</p>
          <h1 className="mt-2 font-display text-4xl font-medium tracking-tight sm:text-5xl">Back to your shelf.</h1>
          <p className="mt-3 text-muted-foreground">Sign in with your DE Hub account.</p>
          <form onSubmit={(event) => { void submit(event) }} aria-busy={pending} className="bento mt-8 space-y-5 p-6 sm:p-8">
            <div>
              <label htmlFor="email" className="text-sm font-medium">Email</label>
              <input id="email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} disabled={pending} className={inputClass} />
            </div>
            <div>
              <label htmlFor="password" className="text-sm font-medium">Password</label>
              <input id="password" name="password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} disabled={pending} aria-describedby={error ? 'login-error' : undefined} className={inputClass} />
            </div>
            {error && <p id="login-error" role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-foreground">{error}</p>}
            <button type="submit" disabled={pending} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-wait disabled:opacity-60">
              {pending ? <><LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Signing in…</> : <>Sign in <ArrowRight className="size-4" aria-hidden="true" /></>}
            </button>
          </form>
        </div>
      </main>
    </div>
  )
}
