import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react'
import {
  anchorToPage,
  chapterFirstPage,
  chapterStart,
  lastView,
  viewOfPage,
  visiblePages,
} from './anchors'
import { FlipBook, type FaceRef, type FlipBookHandle, type Side } from './flip-book'
import { PageFace, type BookMeta } from './page-face'
import type { ReaderMargins } from './reading-settings'
import type { ContentAnchor, PageGeometry } from './types'
import { computeGeometry, useBookPages } from './use-book-pages'
import type { ShelfBook } from '@/data/books'
import { notes } from '@/data/content'
import { cn } from '@/lib/utils'

interface Props {
  book: ShelfBook
  /** Chapter from the URL. Changing it (TOC link, back button) plays the ordered flip to it. */
  chapter: string
  /** Called when the page in front of the reader belongs to another chapter (sync the URL). */
  onChapterInView: (chapter: string) => void
  typography: string
  margins: ReaderMargins
  reducedMotion: boolean
}

const turnButton =
  'absolute top-1/2 z-10 hidden sm:inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full border bg-card/85 text-foreground shadow-sm backdrop-blur transition-[background-color,opacity] hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-0'

/** Pages mode: the book on a desk, page turns, status bar with a page scrubber. */
export function PagedReader({ book, chapter, onChapterInView, typography, margins, reducedMotion }: Props) {
  const stageRef = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState({ w: 0, h: 0 })

  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setStage({ w: Math.round(width), h: Math.round(height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // same numbers → same object, so pagination only re-runs when the page really changed
  const g = computeGeometry(stage.w, stage.h, margins)
  const geometryKey = g ? JSON.stringify(g) : ''
  const geometry = useMemo(() => (geometryKey ? (JSON.parse(geometryKey) as PageGeometry) : null), [geometryKey])

  const { pages, measurer } = useBookPages(book.chapters, notes, geometry, typography)
  const spread = geometry?.spread ?? false
  const maxView = lastView(pages.length, spread)

  const [view, setView] = useState(0)
  const viewRef = useRef(0)
  /** Reading position. Only reader navigation moves it, so resizing never drifts. */
  const anchorRef = useRef<ContentAnchor>(chapterStart(chapter))
  const flipRef = useRef<FlipBookHandle>(null)

  /** The page in front of the reader: left page of a spread, unless the right one opens a chapter. */
  const primaryPage = useCallback(
    (v: number) => {
      const vis = visiblePages(v, spread, pages.length)
      if (vis.length === 2) {
        const right = pages[vis[1]]
        if (right.kind === 'stub' || right.y0 === 0) return vis[1]
      }
      return vis[0] ?? 0
    },
    [pages, spread],
  )

  // New pages (resize, settings, fonts): put the same passage back in front of the reader.
  useLayoutEffect(() => {
    if (!pages.length) return
    const p = anchorToPage(pages, anchorRef.current)
    const v = viewOfPage(Math.max(0, p), spread)
    viewRef.current = v
    setView(v)
  }, [pages, spread])

  /** Page of the reading position if it is on screen in view v, else the view's primary page. */
  const frontPage = useCallback(
    (v: number) => {
      const p = anchorToPage(pages, anchorRef.current)
      return visiblePages(v, spread, pages.length).includes(p) ? p : primaryPage(v)
    },
    [pages, spread, primaryPage],
  )

  const onSettle = useCallback(
    (v: number) => {
      viewRef.current = v
      setView(v)
      const page = pages[frontPage(v)]
      if (!page) return
      // keep the exact anchor while its page is still visible (e.g. after a TOC jump)
      if (anchorToPage(pages, anchorRef.current) !== frontPage(v) || page.chapter !== anchorRef.current.chapter) {
        anchorRef.current = page.start
      }
      onChapterInView(page.chapter)
    },
    [pages, frontPage, onChapterInView],
  )

  // URL chapter changed (TOC link, back/forward): flip there, page by page.
  useEffect(() => {
    if (!pages.length) {
      anchorRef.current = chapterStart(chapter)
      return
    }
    if (visiblePages(viewRef.current, spread, pages.length).some((p) => pages[p]?.chapter === chapter)) return
    const first = chapterFirstPage(pages, chapter)
    if (first < 0) return
    anchorRef.current = chapterStart(chapter)
    flipRef.current?.goTo(viewOfPage(first, spread), 'jump')
  }, [chapter, pages, spread])

  // Keyboard: ← → (and PageUp/PageDown, Home/End) anywhere outside form controls and dialogs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
      const t = e.target as HTMLElement | null
      if (t?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]')) return
      const book = flipRef.current
      if (!book) return
      if (e.key === 'ArrowRight' || e.key === 'PageDown') book.turn(1)
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') book.turn(-1)
      else if (e.key === 'Home') book.goTo(0, 'jump')
      else if (e.key === 'End') book.goTo(Number.MAX_SAFE_INTEGER, 'jump')
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const meta = useMemo<BookMeta>(
    () => ({
      title: book.title,
      color: book.color,
      textColor: book.textColor,
      eyebrow: book.eyebrow,
      chapterTitles: Object.fromEntries(book.chapters.map((c) => [c.slug, c.title])),
    }),
    [book],
  )

  const renderFace = useCallback(
    (face: FaceRef, side: Side) =>
      geometry ? (
        typeof face === 'number' ? (
          <PageFace variant="page" page={pages[face]} index={face} side={side} geometry={geometry} book={meta} />
        ) : (
          <PageFace variant={face} side={side} geometry={geometry} book={meta} />
        )
      ) : null,
    [pages, geometry, meta],
  )

  // ── Status bar ──
  const vis = visiblePages(view, spread, pages.length)
  const front = pages[frontPage(view)]
  const frontTitle = front ? (book.chapters[front.chapterIndex]?.title ?? '') : ''
  const pageLabel = vis.length ? vis.map((p) => p + 1).join('–') : '—'
  const [scrub, setScrub] = useState<number | null>(null)
  const commitScrub = () => {
    if (scrub === null) return
    flipRef.current?.goTo(viewOfPage(scrub, spread), 'jump')
    setScrub(null)
  }
  const shownPage = scrub ?? vis[vis.length - 1] ?? 0
  const ready = geometry && pages.length > 0

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={stageRef}
        className="reader-stage relative min-h-0 flex-1 overflow-hidden"
        data-anchor={`${anchorRef.current.blockId}@${anchorRef.current.offset}`}
      >
        {measurer}
        {ready ? (
          <div className="absolute inset-0 flex items-center justify-center">
            <FlipBook
              ref={flipRef}
              pageCount={pages.length}
              geometry={geometry}
              view={Math.min(view, maxView)}
              onSettle={onSettle}
              renderFace={renderFace}
              reducedMotion={reducedMotion}
              label={`${book.title}, ${vis.length > 1 ? 'pages' : 'page'} ${pageLabel} of ${pages.length}`}
            />
          </div>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <span className="sr-only">Laying out pages…</span>
          </div>
        )}
        {ready && (
          <>
            <button
              type="button"
              className={cn(turnButton, 'left-3 sm:left-4')}
              onClick={() => flipRef.current?.turn(-1)}
              disabled={view <= 0}
              aria-label="Previous page"
            >
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={cn(turnButton, 'right-3 sm:right-4')}
              onClick={() => flipRef.current?.turn(1)}
              disabled={view >= maxView}
              aria-label="Next page"
            >
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      <div className="reader-chrome flex h-12 shrink-0 items-center gap-3 sm:gap-4 border-t bg-background/80 px-4 backdrop-blur sm:px-6">
        <p className="hidden min-w-0 max-w-[40%] truncate font-display text-lg md:block">{frontTitle}</p>
        <button
          type="button"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border bg-card focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 sm:hidden"
          onClick={() => flipRef.current?.turn(-1)}
          disabled={!ready || view <= 0}
          aria-label="Previous page"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </button>
        <input
          type="range"
          aria-label="Go to page"
          aria-valuetext={`Page ${shownPage + 1} of ${pages.length}`}
          min={0}
          max={Math.max(0, pages.length - 1)}
          value={shownPage}
          disabled={!ready}
          onChange={(e) => setScrub(Number(e.target.value))}
          onPointerUp={commitScrub}
          onKeyUp={commitScrub}
          onBlur={commitScrub}
          className="reader-range min-w-0 flex-1"
        />
        <p className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
          {scrub !== null ? `→ ${scrub + 1}` : pageLabel} / {pages.length || '—'}
        </p>
        <button
          type="button"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border bg-card focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 sm:hidden"
          onClick={() => flipRef.current?.turn(1)}
          disabled={!ready || view >= maxView}
          aria-label="Next page"
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
        <p className="sr-only" aria-live="polite">
          {ready ? `${vis.length > 1 ? 'Pages' : 'Page'} ${pageLabel} of ${pages.length}. ${frontTitle}` : ''}
        </p>
      </div>
    </div>
  )
}
