import { useCallback, useLayoutEffect, useState, type ComponentProps, type CSSProperties } from 'react'
import { getRouteApi, Link } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, BookOpen, FilePlus2, LockKeyhole, PanelLeftClose, PanelLeftOpen, ScrollText, X } from 'lucide-react'
import { AccountMenu } from '@/components/account-menu'
import { ApiStatus } from '@/components/api-status'
import type { Chapter, ReaderBook as ShelfBook } from '@/features/content/types'
import { useBook, useBookChapters, useChapter } from '@/features/content/queries'
import { lockedChapterNote } from '@/features/content/api'
import { ContentError, ContentLoading } from '@/features/content/content-state'
import { cn } from '@/lib/utils'
import { ChapterFlow } from '@/reader/chapter-content'
import { PagedReader } from '@/reader/paged-reader'
import { pad2 } from '@/reader/prose'
import { ReaderSettingsButton } from '@/reader/reader-settings-panel'
import { FONT_STACK, isDarkTheme, MARGIN_PX, useReadingSettings, type ReaderTheme } from '@/reader/reading-settings'
import { useMediaQuery } from '@/reader/use-media-query'

const route = getRouteApi('/books/$bookSlug')

const pill =
  'inline-flex h-10 items-center gap-2 rounded-full border bg-card/80 px-3 text-sm font-medium backdrop-blur transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'

/**
 * While the reader is open, its reading theme drives the page colours (and the app's
 * light/dark class, so menus and popovers match). Leaving the reader restores the app theme.
 */
function useReaderTheme(theme: ReaderTheme) {
  useLayoutEffect(() => {
    const html = document.documentElement
    const original = html.classList.contains('dark')
    return () => {
      html.classList.toggle('dark', original)
      delete html.dataset.readerTheme
    }
  }, [])
  useLayoutEffect(() => {
    const html = document.documentElement
    html.classList.toggle('dark', isDarkTheme(theme))
    html.dataset.readerTheme = theme
  }, [theme])
}

/** Reader: table of contents + the book, as turning pages (default) or one scrolling chapter. */
export function BookPage() {
  const { bookSlug } = route.useParams()
  const query = useBook(bookSlug)
  if (query.error) return <ContentError error={query.error} retry={() => { void query.refetch() }} />
  if (query.isPending || !query.data) return <ContentLoading label="Loading contents…" />
  if (!query.data.chapters.length) return <div className="grid min-h-dvh place-content-center gap-4 px-6 text-center"><p>No published chapters yet.</p><Link to="/">Back to the shelf</Link></div>
  return <BookReader key={bookSlug} book={query.data} />
}

function BookReader({ book }: { book: ShelfBook }) {
  const { chapter: chapterSlug } = route.useSearch()
  const navigate = route.useNavigate()
  const [settings, update] = useReadingSettings()
  useReaderTheme(settings.theme)
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const wide = useMediaQuery('(min-width: 1024px)')
  const [tocChoice, setTocChoice] = useState<boolean | null>(null)
  const tocOpen = tocChoice ?? wide

  const onChapterInView = useCallback(
    (slug: string) => {
      if (slug !== chapterSlug) void navigate({ search: { chapter: slug }, replace: true })
    },
    [chapterSlug, navigate],
  )

  const found = chapterSlug ? book.chapters.findIndex((c) => c.slug === chapterSlug) : -1
  const firstReadable = book.chapters.findIndex(c => c.written && (!c.access?.locked || c.access.preview))
  const index = Math.max(0, found >= 0 ? found : firstReadable >= 0 ? firstReadable : book.chapters.findIndex(c => c.written))
  const chapter = book.chapters[index]
  const paged = settings.layout === 'pages'

  const vars = {
    '--reader-font': FONT_STACK[settings.font],
    '--reader-font-size': `${settings.fontSize}px`,
    '--reader-leading': settings.lineHeight,
  } as CSSProperties
  const typography = `${settings.font}|${settings.fontSize}|${settings.lineHeight}`

  return (
    <div
      className={cn('reader flex flex-col bg-background', paged ? 'h-dvh overflow-hidden' : 'min-h-dvh')}
      data-theme={settings.theme}
      style={vars}
    >
      <header className="reader-chrome sticky top-0 z-30 shrink-0 border-b bg-background/85 backdrop-blur">
        <div className={cn('flex h-14 items-center gap-2 px-3 sm:gap-3 sm:px-5', !paged && 'mx-auto max-w-7xl')}>
          <Link to="/" search={{ book: book.slug }} className={cn(pill, 'px-3 sm:px-4')}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">Shelf</span>
          </Link>
          {paged && (
            <button
              type="button"
              className={cn(pill, 'w-10 justify-center px-0')}
              onClick={() => setTocChoice(!tocOpen)}
              aria-expanded={tocOpen}
              aria-controls="reader-toc"
              aria-label={tocOpen ? 'Hide contents' : 'Show contents'}
            >
              {tocOpen ? <PanelLeftClose className="size-4" aria-hidden="true" /> : <PanelLeftOpen className="size-4" aria-hidden="true" />}
            </button>
          )}
          <span className="hidden min-w-0 truncate font-display text-xl md:inline">
            DE Hub <span className="text-muted-foreground">/ {book.title}</span>
          </span>
          <div className="ml-auto flex items-center gap-2">
            <ApiStatus className="hidden xl:inline-flex" />
            <div role="group" aria-label="Reading layout" className="inline-flex h-10 items-center rounded-full border bg-card/80 p-1">
              {(
                [
                  { value: 'pages', label: 'Pages', Icon: BookOpen },
                  { value: 'scroll', label: 'Scroll', Icon: ScrollText },
                ] as const
              ).map(({ value, label, Icon }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={settings.layout === value}
                  onClick={() => update({ layout: value })}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm text-foreground/80 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                >
                  <Icon className="size-4" aria-hidden="true" />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>
            <ReaderSettingsButton />
            <AccountMenu />
          </div>
        </div>
      </header>

      {paged ? (
        <div className="relative flex min-h-0 flex-1">
          {tocOpen && (
            <>
              {!wide && (
                <button
                  type="button"
                  aria-label="Close contents"
                  className="absolute inset-0 z-30 bg-black/30 backdrop-blur-[1px]"
                  onClick={() => setTocChoice(false)}
                />
              )}
              <div
                id="reader-toc"
                className={cn(
                  'reader-chrome w-[300px] shrink-0 overflow-y-auto p-4',
                  wide ? 'pr-0' : 'absolute inset-y-0 left-0 z-40 bg-background shadow-2xl',
                )}
              >
                {!wide && (
                  <button type="button" className={cn(pill, 'mb-3 w-10 justify-center px-0')} onClick={() => setTocChoice(false)} aria-label="Close contents">
                    <X className="size-4" aria-hidden="true" />
                  </button>
                )}
                <ChapterSidebar book={book} activeIndex={index} onNavigate={() => !wide && setTocChoice(false)} />
              </div>
            </>
          )}
          <BookPages
            book={book}
            chapter={chapter.slug}
            onChapterInView={onChapterInView}
            typography={typography}
            margins={settings.margins}
            reducedMotion={reducedMotion}
          />
        </div>
      ) : (
        <div className="mx-auto grid w-full max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[300px_minmax(0,1fr)] lg:py-10">
          <ChapterSidebar book={book} activeIndex={index} className="reader-chrome lg:sticky lg:top-20" />
          <main className="min-w-0 space-y-6">
            <ScrollChapter book={book} chapter={chapter} index={index} margins={settings.margins} />
            <ChapterPager book={book} index={index} />
          </main>
        </div>
      )}
    </div>
  )
}

function ChapterSidebar({
  book,
  activeIndex,
  className,
  onNavigate,
}: {
  book: ShelfBook
  activeIndex: number
  className?: string
  onNavigate?: () => void
}) {
  return (
    <aside className={cn('h-fit', className)}>
      <div className="bento overflow-hidden">
        {/* Mini cover */}
        <div className="px-6 pb-5 pt-5" style={{ background: book.color, color: book.textColor }}>
          <p className="font-mono text-[10px] uppercase tracking-[0.25em] opacity-75">{book.eyebrow}</p>
          <p className="mt-6 font-display text-3xl font-medium leading-none">{book.title}</p>
          {book.subtitle && <p className="mt-2 text-xs opacity-80">{book.subtitle}</p>}
        </div>

        <nav aria-label="Chapters" className="p-3">
          <p className="px-3 pb-2 pt-1 font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Contents</p>
          <ol className="space-y-0.5">
            {book.chapters.map((c, i) => {
              const active = i === activeIndex
              const written = c.written
              return (
                <li key={c.slug}>
                  <Link
                    to="/books/$bookSlug"
                    params={{ bookSlug: book.slug }}
                    search={{ chapter: c.slug }}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
                      active ? 'bg-accent font-medium text-accent-foreground' : 'text-foreground/80 hover:bg-secondary',
                      !written && !active && 'text-muted-foreground',
                    )}
                  >
                    <span className="w-6 shrink-0 font-mono text-xs opacity-60">{pad2(i + 1)}</span>
                    <span className="flex-1">{c.title}</span>
                    {c.access?.locked && <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                      <LockKeyhole className="size-3.5" aria-hidden="true" />
                      <span className="sr-only">{c.access.reason === 'upgrade' ? 'Plan required' : c.access.preview ? 'Limited preview' : 'Sign in required'}</span>
                    </span>}
                    {!written && !c.access?.locked && (
                      <span className="rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        soon
                      </span>
                    )}
                  </Link>
                </li>
              )
            })}
          </ol>
        </nav>
      </div>
    </aside>
  )
}

function ComingSoon({ chapter, index }: { chapter: Chapter; index: number }) {
  return (
    <section className="bento reader-column flex flex-col items-start gap-4 px-6 py-12 sm:px-10">
      <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
        <FilePlus2 className="size-5" aria-hidden="true" />
      </span>
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
        Chapter {pad2(index + 1)} · not written yet
      </p>
      <h1 className="font-display text-4xl font-medium tracking-tight">{chapter.title}</h1>
      <p className="max-w-prose text-muted-foreground">This chapter is being prepared. Check back soon.</p>
    </section>
  )
}

function ChapterPager({ book, index }: { book: ShelfBook; index: number }) {
  const prev = book.chapters[index - 1]
  const next = book.chapters[index + 1]
  const cardClass =
    'bento reader-chrome group flex min-h-24 flex-col justify-center gap-1 px-6 py-5 transition-[transform,border-color] duration-200 hover:-translate-y-0.5 hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0'

  return (
    <nav aria-label="Chapter navigation" className="grid gap-4 sm:grid-cols-2">
      {prev ? (
        <Link to="/books/$bookSlug" params={{ bookSlug: book.slug }} search={{ chapter: prev.slug }} className={cardClass}>
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
            <ArrowLeft className="size-3.5" aria-hidden="true" /> Previous
          </span>
          <span className="font-display text-xl">{prev.title}</span>
        </Link>
      ) : (
        <span className="hidden sm:block" />
      )}
      {next && (
        <Link
          to="/books/$bookSlug"
          params={{ bookSlug: book.slug }}
          search={{ chapter: next.slug }}
          className={cn(cardClass, 'sm:items-end sm:text-right')}
        >
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
            Next <ArrowRight className="size-3.5" aria-hidden="true" />
          </span>
          <span className="font-display text-xl">{next.title}</span>
        </Link>
      )}
    </nav>
  )
}

function BookPages(props: Omit<ComponentProps<typeof PagedReader>, 'notes'>) {
  const chapters = useBookChapters(props.book)
  if (chapters.error) return <div className="min-w-0 flex-1 overflow-auto"><ContentError error={chapters.error} retry={chapters.retry} /></div>
  if (chapters.pending) return <ContentLoading label="Loading chapters…" />
  return <PagedReader {...props} notes={chapters.notes} />
}
function ScrollChapter({ book, chapter, index, margins }: { book: ShelfBook; chapter: Chapter; index: number; margins: keyof typeof MARGIN_PX }) {
  const query = useChapter(book.slug, chapter.slug, chapter.written && (!chapter.access?.locked || chapter.access.preview))
  if (chapter.access?.locked && !chapter.access.preview) return <article className="bento reader-column px-6 py-8 sm:px-10">
    <ChapterFlow slug={chapter.slug} index={index} note={lockedChapterNote(book.slug, chapter)} />
  </article>
  if (!chapter.written && !chapter.access?.locked) return <ComingSoon chapter={chapter} index={index} />
  if (query.error) return <ContentError error={query.error} retry={() => { void query.refetch() }} />
  if (query.isPending || !query.data) return <ContentLoading label="Loading chapter…" />
  return <article className="bento reader-column py-8 sm:py-12" style={{ paddingInline: `clamp(20px, 5vw, ${MARGIN_PX[margins] + 16}px)` }}>
    <ChapterFlow slug={chapter.slug} index={index} note={query.data} className="mx-auto max-w-[72ch]" />
  </article>
}
