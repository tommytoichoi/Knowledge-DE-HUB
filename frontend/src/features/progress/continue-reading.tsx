import { Link } from '@tanstack/react-router'
import { ArrowRight, BookOpen } from 'lucide-react'
import { clampPercent, percentLabel } from './percent'
import type { ProgressItem } from './types'
import { cn } from '@/lib/utils'

/** Decorative bar: the number next to it carries the value for screen readers. */
function ProgressBar({ percent, className }: { percent: number; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('block h-1.5 overflow-hidden rounded-full bg-muted', className)}>
      <span className="block h-full rounded-full bg-primary" style={{ width: `${clampPercent(percent)}%` }} />
    </span>
  )
}

const lift =
  'transition-[transform,border-color] duration-200 hover:-translate-y-0.5 hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0'

/**
 * Shelf: the book read last, as one compact card (44px tall, so it fits under the shelf on
 * a 600px-high laptop viewport). The link opens the reader, which resumes at the saved passage.
 */
export function ContinueReadingCard({ item, className }: { item: ProgressItem; className?: string }) {
  return (
    <Link
      to="/books/$bookSlug"
      params={{ bookSlug: item.bookSlug }}
      draggable={false}
      className={cn(
        'relative flex h-11 flex-col justify-center overflow-hidden rounded-2xl border bg-card/90 px-3.5 pb-0.5 text-left shadow-sm backdrop-blur',
        lift,
        className,
      )}
    >
      <span className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase leading-4 tracking-[0.18em] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <BookOpen className="size-3" aria-hidden="true" />
          Continue reading
        </span>
        <span className="tabular-nums text-foreground">
          {percentLabel(item.percent)}%<span className="sr-only"> read</span>
        </span>
      </span>
      {/* both titles keep some room: a long book title must not push the chapter out */}
      <span className="flex min-w-0 gap-1 text-[13px] leading-[18px]">
        <span className="max-w-[60%] shrink-0 truncate font-medium">{item.bookTitle}</span>
        <span className="min-w-0 truncate text-muted-foreground">· {item.chapterTitle}</span>
      </span>
      <ProgressBar percent={item.percent} className="absolute inset-x-0 bottom-0 h-[3px] rounded-none" />
    </Link>
  )
}

function lastRead(updatedAt: string): string {
  const date = new Date(updatedAt)
  if (Number.isNaN(date.getTime())) return ''
  return `Last read ${new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(date)}`
}

/** My space: every book in progress, in the order given (the API sends newest first). */
export function ContinueReadingList({ items }: { items: ProgressItem[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {items.map((item) => (
        <li key={item.bookSlug}>
          <Link
            to="/books/$bookSlug"
            params={{ bookSlug: item.bookSlug }}
            className={cn('bento flex h-full min-h-40 flex-col gap-1 px-6 py-5', lift)}
          >
            <span className="font-display text-2xl font-medium leading-tight">{item.bookTitle}</span>
            <span className="text-sm text-muted-foreground">{item.chapterTitle}</span>
            <span className="mt-auto flex items-center gap-3 pt-4">
              <ProgressBar percent={item.percent} className="flex-1" />
              <span className="font-mono text-xs tabular-nums">
                {percentLabel(item.percent)}%<span className="sr-only"> read</span>
              </span>
            </span>
            <span className="flex items-center justify-between gap-3 pt-2 font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
              <span>{lastRead(item.updatedAt)}</span>
              <span className="inline-flex items-center gap-1.5 text-primary">
                Continue <ArrowRight className="size-3.5" aria-hidden="true" />
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** Same footprint as one row of cards, so the page does not jump when the list arrives. */
export function ContinueReadingSkeleton() {
  return (
    <div role="status" aria-label="Loading your reading progress…" className="grid gap-4 sm:grid-cols-2">
      <div aria-hidden="true" className="bento min-h-40 animate-pulse bg-muted/60 motion-reduce:animate-none" />
      <div aria-hidden="true" className="bento hidden min-h-40 animate-pulse bg-muted/60 motion-reduce:animate-none sm:block" />
    </div>
  )
}
