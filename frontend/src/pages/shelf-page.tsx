import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import BookCarousel3D from '@/components/ui/cue-3d-book-carousel-reading-mode'
import { AccountMenu } from '@/components/account-menu'
import { ApiStatus } from '@/components/api-status'
import { DataPlantBackground } from '@/components/data-plant-background'
import { ThemeToggle } from '@/components/theme-toggle'
import type { ShelfBook } from '@/features/content/types'
import { useBooks, useBook } from '@/features/content/queries'
import { ContentError, ContentLoading } from '@/features/content/content-state'
import { ContinueReadingCard } from '@/features/progress/continue-reading'
import { useProgress } from '@/features/progress/queries'
import { cn } from '@/lib/utils'

const route = getRouteApi('/')

/*
 * Vertical layout, top to bottom:  top bar · data plant · book title · shelf · progress/hint.
 * "Continue reading" (learners with progress) sits in the free bottom-left corner of the
 * progress/hint band, so it takes no room from anything else.
 * Books have fixed pixel sizes, so on short viewports (e.g. a laptop at 125–150% Windows
 * scaling ≈ 600px tall) the whole shelf is scaled down to leave room for the plant.
 */
const TOP_BAR = 84 // header height
const TITLE_BLOCK = 70 // "VOL. 0x" + book title + gap
const BOOK_SPAN = 430 // tallest book (380px) when facing us, plus breathing room — unscaled
const MIN_PLANT = 130
const MAX_PLANT = 300

function computeLayout(h: number) {
  const bottom = Math.max(60, Math.round(h * 0.08)) // shelf baseline above progress bar + hint
  // The plant grows with the viewport too, so extra height is shared instead of all going to the books.
  const plantTarget = Math.min(MAX_PLANT, Math.max(MIN_PLANT, MIN_PLANT + (h - 587) * 0.35))
  const scale = Math.min(1, Math.max(0.5, (h - TOP_BAR - 12 - plantTarget - TITLE_BLOCK - bottom) / BOOK_SPAN))
  const titleTop = h - bottom - BOOK_SPAN * scale - TITLE_BLOCK
  const plantHeight = Math.min(MAX_PLANT, Math.floor(titleTop - TOP_BAR - 12))
  return { bottom, scale, plantHeight }
}

/** Measures the page element itself (window.innerHeight can disagree with the rendered 100dvh). */
function useShelfLayout(ref: RefObject<HTMLElement | null>) {
  const [height, setHeight] = useState(() => window.innerHeight)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setHeight(el.clientHeight)
    const observer = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height))
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return computeLayout(height)
}

/** Home: the 3D bookshelf. Click a book to bring it forward, click again to open it. */
export function ShelfPage() {
  const { book } = route.useSearch()
  const navigate = useNavigate()
  const query = useBooks()
  const books = query.data ?? []
  const initialIndex = Math.max(0, books.findIndex((b) => b.slug === book))
  const pageRef = useRef<HTMLDivElement>(null)
  const layout = useShelfLayout(pageRef)
  // Learners only (no request for guests). Nothing is drawn while loading or on an error.
  const inProgress = useProgress().data ?? []
  const lastRead = inProgress[0]

  const openReader = (b: ShelfBook) =>
    navigate({ to: '/books/$bookSlug', params: { bookSlug: b.slug } })

  return (
    <div
      ref={pageRef}
      className="relative h-dvh w-full touch-pan-y overflow-hidden bg-background select-none"
      style={{ '--bc-scale': layout.scale, '--bc-bottom': `${layout.bottom}px` } as CSSProperties}
    >
      {/* Data water plant: sources → raw → base → stg → intermediate → dim/fact → report → users */}
      <DataPlantBackground className="absolute inset-0 z-0" top={TOP_BAR + 4} height={layout.plantHeight} />

      {/* Top bar */}
      <header className="absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-4 px-4 py-5 sm:px-8">
        <div className="flex items-baseline gap-3">
          <span className="font-display text-3xl font-medium leading-none">DE Hub</span>
          <span className="hidden font-mono text-[11px] uppercase tracking-[0.25em] text-muted-foreground sm:inline">
            Data Engineering · Knowledge Shelf
          </span>
        </div>
        <nav className="flex items-center gap-2" aria-label="Main">
          <span
            className="hidden h-10 items-center rounded-full border border-dashed px-4 text-xs font-medium text-muted-foreground md:inline-flex"
            title="Quizzes, flashcards and the SQL playground are coming in Phase 2"
          >
            Practice · soon
          </span>
          <ApiStatus className="hidden sm:inline-flex" />
          <ThemeToggle />
          <AccountMenu />
        </nav>
      </header>

      {/*
        Book read last. Below 640px the plant is hidden and its band under the top bar is free;
        from 640px up the card goes to the bottom-left corner, beside the centred progress bar.
      */}
      {lastRead && (
        <ContinueReadingCard
          item={lastRead}
          className="absolute left-4 top-[88px] z-20 w-60 max-w-[calc(100vw-6rem)] sm:bottom-2 sm:top-auto sm:w-52 lg:w-60"
        />
      )}

      {query.error ? <div className="absolute inset-0 z-10 flex items-center justify-center"><ContentError error={query.error} retry={() => { void query.refetch() }} /></div>
        : query.isPending ? <div className="absolute inset-0 z-10 flex items-center justify-center"><ContentLoading /></div>
          : books.length === 0 ? <p role="status" className="absolute inset-0 z-10 flex items-center justify-center text-muted-foreground">No published books yet.</p>
            : <BookCarousel3D
        books={books}
        initialIndex={initialIndex}
        renderPage={(_, i, isOpen) => (
          <OpenBookPage book={books[i]} isOpen={isOpen} started={inProgress.some((p) => p.bookSlug === books[i].slug)} onRead={() => openReader(books[i])} />
        )}
      />}

      {/* Below 1024px the card would run into this line; a returning reader knows the shelf. */}
      <p className={cn('pointer-events-none absolute inset-x-0 bottom-3 z-20 text-center font-mono text-[11px] tracking-wide text-muted-foreground', lastRead && 'max-lg:hidden')}>
        Scroll, drag or use ← → to browse · click a book twice to open it
      </p>
    </div>
  )
}

/** The page revealed when a book swings open on the shelf. Always light, like paper. */
function OpenBookPage({ book, isOpen, started, onRead }: { book: ShelfBook; isOpen: boolean; started: boolean; onRead: () => void }) {
  const detail = useBook(book.slug, isOpen)
  const chapters = detail.data?.chapters ?? []

  return (
    <div className="flex h-full flex-col text-left">
      <div className="bc-page-eyebrow">{book.eyebrow} · Contents</div>
      <h3 className="bc-page-title">{book.title}</h3>
      <div className="bc-page-rule" />
      {isOpen && detail.isPending && <p role="status" className="text-xs text-slate-500">Loading contents…</p>}
      {detail.error && <p role="alert" className="text-xs text-slate-600">Contents unavailable. Open the reader to try again.</p>}
      <ol className="space-y-1.5 text-[12px] leading-snug text-slate-600">
        {chapters.slice(0, 5).map((c, i) => (
          <li key={c.slug} className="flex gap-2">
            <span className="font-mono text-slate-400">{String(i + 1).padStart(2, '0')}</span>
            <span className={c.written ? 'text-slate-900' : undefined}>{c.title}</span>
            {c.access?.locked && <span className="ml-auto shrink-0"><LockKeyhole className="size-3" aria-hidden="true" /><span className="sr-only">{c.access.preview ? 'Limited preview' : 'Reading access required'}</span></span>}
          </li>
        ))}
      </ol>
      <div className="mt-auto">
        <p className="mb-3 font-mono text-[10px] uppercase tracking-widest text-slate-400">
          {book.writtenCount}/{book.chapterCount} chapters written
        </p>
        <button
          type="button"
          tabIndex={isOpen ? 0 : -1}
          onClick={(e) => {
            e.stopPropagation() // don't let the shelf treat this as "close the book"
            onRead()
          }}
          onKeyDown={(e) => e.stopPropagation()}
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          {started ? 'Continue reading' : 'Start reading'} <ArrowRight className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
