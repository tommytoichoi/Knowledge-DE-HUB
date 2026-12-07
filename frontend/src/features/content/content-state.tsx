import { Link } from '@tanstack/react-router'
import { useAuth } from '@/auth/auth-context'
import { ContentApiError } from './api'

export function ContentLoading({ label = 'Loading books…' }: { label?: string }) {
  return <div className="mx-auto w-full max-w-xl space-y-5 px-6 py-12" role="status" aria-label={label}>
    <p className="text-center text-muted-foreground">{label}</p>
    <div aria-hidden="true" className="space-y-3 animate-pulse motion-reduce:animate-none">
      <div className="h-9 w-2/3 rounded-xl bg-muted" />
      <div className="h-28 rounded-2xl bg-muted" />
      <div className="h-4 w-5/6 rounded bg-muted" />
    </div>
  </div>
}
export function ContentError({ error, retry }: { error: Error; retry: () => void }) {
  const { retrySession } = useAuth()
  const session = error instanceof ContentApiError && (error.status === 401 || error.status === 403)
  return <section className="mx-auto max-w-lg space-y-5 px-6 py-12 text-center">
    <p role="alert" className="text-muted-foreground">{error.message}</p>
    <button type="button" onClick={session ? retrySession : retry} className="min-h-11 rounded-full bg-primary px-5 py-2 text-sm text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{session ? 'Check session' : 'Try again'}</button>
    <div><Link to="/" className="text-sm underline underline-offset-4">Back to the shelf</Link></div>
  </section>
}
