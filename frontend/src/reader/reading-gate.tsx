import { LockKeyhole } from 'lucide-react'
import { useAuth } from '@/auth/auth-context'
import type { ReadingAccess } from '@/features/content/types'

/** Render the API's access decision. Hidden Markdown is never a client input. */
export function ReadingGate({ access, readingPath }: { access: ReadingAccess; readingPath?: string }) {
  const { user } = useAuth()
  const signIn = access.reason === 'sign_in'
  return <section className="not-prose my-6 rounded-2xl border border-primary/25 bg-primary/5 p-5 text-left" aria-label="Reading access">
    <LockKeyhole className="mb-3 size-5 text-primary" aria-hidden="true" />
    <h2 className="font-display text-2xl leading-tight">
      {signIn ? access.preview ? 'Preview ends here' : 'Sign in to read this chapter' : 'Plan access required'}
    </h2>
    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
      {signIn ? 'Sign in to keep reading the member chapters.' : !user ? 'This chapter requires a plan. Sign in if you already have access.' : 'Your current plan does not include this chapter. Contact the team for access.'}
    </p>
    {(signIn || !user) && <a href={`/login?redirect=${encodeURIComponent(readingPath ?? '/')}`}
      className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 py-2 text-sm font-medium text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
      Sign in to continue
    </a>}
  </section>
}
