import { Link } from '@tanstack/react-router'
import { ArrowRight, BookOpen } from 'lucide-react'
import { useAuth } from '@/auth/auth-context'
import { EmptyState, PageHeader } from '@/components/empty-state'
import { ContinueReadingList, ContinueReadingSkeleton } from '@/features/progress/continue-reading'
import { useProgress } from '@/features/progress/queries'

/** User home: the books the learner is reading, newest first (RDR-06). */
export function UserHomePage() {
  const { user } = useAuth()
  const progress = useProgress()

  return (
    <>
      <PageHeader eyebrow="My space" title={`Welcome, ${user?.name ?? 'reader'}`} />
      <section aria-labelledby="continue-reading">
        <h2 id="continue-reading" className="mb-4 font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
          Continue reading
        </h2>
        {progress.data ? (
          progress.data.length > 0 ? (
            <ContinueReadingList items={progress.data} />
          ) : (
            <EmptyState
              icon={BookOpen}
              title="Nothing in progress yet"
              description="Open a book on the shelf. Your place is saved while you read, and the book waits for you here."
            >
              <Link
                to="/"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Browse the shelf <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </EmptyState>
          )
        ) : progress.isError ? (
          <div className="bento flex min-h-40 flex-col items-start justify-center gap-4 px-6 py-5">
            <p role="alert" className="text-muted-foreground">{progress.error.message}</p>
            <button
              type="button"
              onClick={() => { void progress.refetch() }}
              className="inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Try again
            </button>
          </div>
        ) : (
          <ContinueReadingSkeleton />
        )}
      </section>
    </>
  )
}
