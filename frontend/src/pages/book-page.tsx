import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type CSSProperties } from 'react'
import { getRouteApi, Link } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, BookOpen, FilePlus2, LockKeyhole, PanelLeftClose, PanelLeftOpen, ScrollText, X } from 'lucide-react'
import { AccountMenu } from '@/components/account-menu'
import { ApiStatus } from '@/components/api-status'
import { AnnotationLayer } from '@/features/annotations/annotation-layer'
import { readChapterText } from '@/features/annotations/dom'
import { NotesButton } from '@/features/annotations/notes-panel'
import { useReaderAnnotations } from '@/features/annotations/queries'
import { mergeResolved, NOTHING_RESOLVED, type Resolved } from '@/features/annotations/text-range'
import type { ChapterText, ReaderAnnotations } from '@/features/annotations/types'
import { useReaderBookmark } from '@/features/bookmark/queries'
import { ScrollBookmark, ScrollBookmarkMark, type ScrollJump } from '@/features/bookmark/scroll-bookmark'
import type { Chapter, Note, ReaderBook as ShelfBook } from '@/features/content/types'
import { useBook, useBookChapters, useChapter } from '@/features/content/queries'
import { lockedChapterNote } from '@/features/content/api'
import { ContentError, ContentLoading } from '@/features/content/content-state'
import { bookPercent } from '@/features/progress/percent'
import { useSavedProgress } from '@/features/progress/queries'
import { resumeTarget } from '@/features/progress/resume'
import type { ProgressItem } from '@/features/progress/types'
import { useReadingEvents } from '@/features/progress/use-reading-events'
import { useReadingProgress } from '@/features/progress/use-reading-progress'
import { cn } from '@/lib/utils'
import { chapterStart } from '@/reader/anchors'
import { ChapterFlow } from '@/reader/chapter-content'
import { PagedReader } from '@/reader/paged-reader'
import { pad2 } from '@/reader/prose'
import { ReaderSettingsButton } from '@/reader/reader-settings-panel'
import { FONT_STACK, isDarkTheme, MARGIN_PX, useReadingSettings, type ReaderTheme } from '@/reader/reading-settings'
import type { ContentAnchor, PagedPosition, PassageJump, ScrollPosition } from '@/reader/types'
import { useMediaQuery } from '@/reader/use-media-query'
import { useScrollPosition } from '@/reader/use-scroll-position'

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
  return <BookLoader key={bookSlug} bookSlug={bookSlug} />
}

/** Loads the book and, for a learner, the place they stopped at, before the reader opens. */
function BookLoader({ bookSlug }: { bookSlug: string }) {
  const query = useBook(bookSlug)
  const saved = useSavedProgress(bookSlug)
  if (query.error) return <ContentError error={query.error} retry={() => { void query.refetch() }} />
  if (query.isPending || !query.data || !saved.ready) return <ContentLoading label="Loading contents…" />
  if (!query.data.chapters.length) return <div className="grid min-h-dvh place-content-center gap-4 px-6 text-center"><p>No published chapters yet.</p><Link to="/">Back to the shelf</Link></div>
  return <BookReader book={query.data} saved={saved.item} />
}

function BookReader({ book, saved }: { book: ShelfBook; saved: ProgressItem | null }) {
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

  // Resume (RDR-06): decided once, when the book opens. Navigation afterwards works as before.
  const [resume] = useState(() => resumeTarget(saved, chapterSlug, book.chapters.map((c) => c.slug)))
  // Until the URL names a chapter, the saved chapter stands in for it.
  const [resumePending, setResumePending] = useState(() => resume !== null && !chapterSlug)
  if (resumePending && chapterSlug) setResumePending(false)
  useEffect(() => {
    if (resumePending && resume) void navigate({ search: { chapter: resume.chapter }, replace: true, resetScroll: false })
  }, [resumePending, resume, navigate])
  const wanted = chapterSlug ?? (resumePending ? resume?.chapter : undefined)

  const found = wanted ? book.chapters.findIndex((c) => c.slug === wanted) : -1
  const firstReadable = book.chapters.findIndex(c => c.written && (!c.access?.locked || c.access.preview))
  const index = Math.max(0, found >= 0 ? found : firstReadable >= 0 ? firstReadable : book.chapters.findIndex(c => c.written))
  const chapter = book.chapters[index]
  const paged = settings.layout === 'pages'

  /*
   * Reading position, reported by whichever layout is on screen.
   * - position: latest anchor. A layout that mounts opens at it (resume, Pages ⇄ Scroll).
   * - baseline: the next report is where the reader already was, not a change to save.
   */
  const position = useRef<ContentAnchor | null>(resume)
  const baseline = useRef(true)
  const progress = useReadingProgress(book.slug)
  const chapters = book.chapters
  const events = useReadingEvents(book.slug, chapter.written ? chapter.slug : null, chapter.written && !chapter.access?.locked)
  const reportProgress = progress.report
  const setChapterEnds = events.setEnds
  /** Scroll mode: the bookmark's passage in another chapter, until that chapter has opened at it. */
  const pendingJump = useRef<ContentAnchor | null>(null)
  const track = useCallback(
    (anchor: ContentAnchor, percent: number, chapterEnds: readonly string[]) => {
      position.current = anchor
      if (pendingJump.current?.chapter === anchor.chapter) pendingJump.current = null
      setChapterEnds(chapterEnds)
      // A "coming soon" page is not a place to come back to: the saved position stays on the
      // last passage with text (Scroll mode never reports these pages at all).
      if (!chapters.some((c) => c.slug === anchor.chapter && c.written)) return
      reportProgress({ chapterSlug: anchor.chapter, blockId: anchor.blockId, offset: anchor.offset, percent }, baseline.current)
      baseline.current = false
    },
    [reportProgress, setChapterEnds, chapters],
  )
  const onPagedPosition = useCallback(
    (p: PagedPosition) => track(p.anchor, bookPercent(chapters, p.anchor.chapter, p.fraction), p.chapterEnds),
    [track, chapters],
  )
  const onScrollPosition = useCallback(
    (p: ScrollPosition) => track(p.anchor, bookPercent(chapters, p.anchor.chapter, p.fraction), p.atEnd ? [p.anchor.chapter] : []),
    [track, chapters],
  )
  // Another chapter was chosen (contents, previous/next, back): it starts at its beginning.
  useEffect(() => {
    if (position.current && position.current.chapter !== chapter.slug) position.current = null
    if (pendingJump.current && pendingJump.current.chapter !== chapter.slug) pendingJump.current = null
  }, [chapter.slug])
  // Pages ⇄ Scroll shows the same passage again: its first report is not a change either.
  // (A layout effect, so it runs before the new layout reports from its own effects.)
  useLayoutEffect(() => {
    baseline.current = true
  }, [settings.layout])

  // Bookmark ribbon (RDR-03). Pages mode works on the book itself (PagedReader); Scroll mode
  // marks the passage at the top of the screen and scrolls back to it.
  const bookmark = useReaderBookmark(book, chapter.slug)
  const [markOnScreen, setMarkOnScreen] = useState(false)
  const [scrollJump, setScrollJump] = useState<ScrollJump | null>(null)
  const placeMarkHere = () => {
    const here = position.current
    // An unwritten chapter is refused by the ribbon itself (it is not a place to mark).
    bookmark?.place(here && here.chapter === chapter.slug ? here : chapterStart(chapter.slug))
  }
  /** Scroll mode: show a passage, opening its chapter first when it is another one. */
  const scrollTo = (anchor: ContentAnchor) => {
    if (anchor.chapter === chapter.slug) setScrollJump((j) => ({ anchor, id: (j?.id ?? 0) + 1 }))
    else {
      pendingJump.current = anchor
      void navigate({ search: { chapter: anchor.chapter }, resetScroll: false })
    }
  }
  const goToMark = () => {
    if (bookmark?.anchor) scrollTo(bookmark.anchor)
  }

  // Highlights & notes (RDR-04). The layout on screen draws them and reports where each one
  // is in the text now; the notes panel in the top bar lists them and jumps to them.
  const annotations = useReaderAnnotations(book, chapter.slug)
  const [resolved, setResolved] = useState<Resolved>(NOTHING_RESOLVED)
  const onResolved = useCallback((next: Resolved) => setResolved((before) => mergeResolved(before, next)), [])
  const [pagedJump, setPagedJump] = useState<PassageJump | null>(null)
  const goToHighlight = (anchor: ContentAnchor) => {
    if (paged) setPagedJump((j) => ({ anchor, id: (j?.id ?? 0) + 1 }))
    else scrollTo(anchor)
  }
  // The text column of a written chapter has these side margins; other cards have 24px or more.
  const hasText = chapter.written && (!chapter.access?.locked || chapter.access.preview)
  const scrollGutter = hasText ? `clamp(20px, 5vw, ${MARGIN_PX[settings.margins] + 16}px)` : '24px'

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
            {annotations && <NotesButton annotations={annotations} chapters={chapters} resolved={resolved} onGo={goToHighlight} />}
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
            initialAnchor={position.current}
            onPositionChange={onPagedPosition}
            bookmark={bookmark}
            annotations={annotations}
            onAnnotationsResolved={onResolved}
            jump={pagedJump}
            typography={typography}
            margins={settings.margins}
            reducedMotion={reducedMotion}
          />
        </div>
      ) : (
        <div className="mx-auto grid w-full max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[300px_minmax(0,1fr)] lg:py-10">
          <ChapterSidebar book={book} activeIndex={index} className="reader-chrome lg:sticky lg:top-20" />
          <main className="min-w-0 space-y-6">
            <div className="relative" style={{ '--reader-gutter': scrollGutter } as CSSProperties}>
              {bookmark && <ScrollBookmark bookmark={bookmark} chapterSlug={chapter.slug} onScreen={markOnScreen} onPlace={placeMarkHere} onGo={goToMark} />}
              <ScrollChapter
                book={book} chapter={chapter} index={index} margins={settings.margins}
                initialAnchor={pendingJump.current?.chapter === chapter.slug ? pendingJump.current : position.current}
                onPosition={onScrollPosition}
                mark={bookmark?.anchor ?? null} jump={scrollJump} reducedMotion={reducedMotion} onMarkOnScreen={setMarkOnScreen}
                annotations={annotations} onResolved={onResolved}
              />
            </div>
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
interface ScrollMarkProps {
  /** The bookmark's passage, wherever it is in the book. */
  mark: ContentAnchor | null
  jump: ScrollJump | null
  reducedMotion: boolean
  onMarkOnScreen: (onScreen: boolean) => void
  /** Highlights & notes; null for an admin. */
  annotations: ReaderAnnotations | null
  onResolved: (resolved: Resolved) => void
}

function ScrollChapter({ book, chapter, index, margins, initialAnchor, onPosition, ...markProps }: {
  book: ShelfBook; chapter: Chapter; index: number; margins: keyof typeof MARGIN_PX
  initialAnchor: ContentAnchor | null; onPosition: (position: ScrollPosition) => void
} & ScrollMarkProps) {
  const query = useChapter(book.slug, chapter.slug, chapter.written && (!chapter.access?.locked || chapter.access.preview))
  if (chapter.access?.locked && !chapter.access.preview) return <article className="bento reader-column px-6 py-8 sm:px-10">
    <ChapterFlow slug={chapter.slug} index={index} note={lockedChapterNote(book.slug, chapter)} />
  </article>
  if (!chapter.written && !chapter.access?.locked) return <ComingSoon chapter={chapter} index={index} />
  if (query.error) return <ContentError error={query.error} retry={() => { void query.refetch() }} />
  if (query.isPending || !query.data) return <ContentLoading label="Loading chapter…" />
  return <article className="bento reader-column py-8 sm:py-12" style={{ paddingInline: `clamp(20px, 5vw, ${MARGIN_PX[margins] + 16}px)` }}>
    <ScrollFlow key={chapter.slug} slug={chapter.slug} index={index} note={query.data} initialAnchor={initialAnchor} onPosition={onPosition} {...markProps} />
  </article>
}

/** The chapter text of scroll mode. Mounted once per chapter, when its text is there. */
function ScrollFlow({ slug, index, note, initialAnchor, onPosition, mark, jump, reducedMotion, onMarkOnScreen, annotations, onResolved }: {
  slug: string; index: number; note: Note
  initialAnchor: ContentAnchor | null; onPosition: (position: ScrollPosition) => void
} & ScrollMarkProps) {
  const flow = useRef<HTMLDivElement | null>(null)
  const setFlow = useCallback((el: HTMLDivElement | null) => { flow.current = el }, [])
  useScrollPosition(flow, slug, initialAnchor, onPosition)
  const getFlow = useCallback(() => flow.current, [])
  const readTexts = useCallback(() => {
    const text = flow.current ? readChapterText(flow.current) : null
    return new Map<string, ChapterText>(text ? [[text.chapter, text]] : [])
  }, [])
  // The box around the text column also carries the bookmark's marker, in the margin beside its
  // block, and the highlight layer (a sibling of the text, never inside it).
  return <div className="relative">
    <ChapterFlow slug={slug} index={index} note={note} flowRef={setFlow} className="mx-auto max-w-[72ch]" />
    {annotations && <AnnotationLayer annotations={annotations} getRoot={getFlow} readTexts={readTexts} layoutKey={note.body} onResolved={onResolved} noticeClassName="fixed inset-x-0 bottom-14 z-40 text-center" />}
    <ScrollBookmarkMark flowRef={flow} anchor={mark?.chapter === slug ? mark : null} jump={jump} reducedMotion={reducedMotion} onScreenChange={onMarkOnScreen} />
  </div>
}
