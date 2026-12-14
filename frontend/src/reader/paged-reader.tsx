import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react'
import {
  anchorToPage,
  chapterEndsInView,
  chapterFractionInView,
  chapterFirstPage,
  chapterStart,
  lastView,
  viewOfPage,
  visiblePages,
} from './anchors'
import {
  FlipBook,
  type FaceRef,
  type FlipBookHandle,
  type Side,
} from './flip-book'
import { PageFace, type BookMeta } from './page-face'
import type { ReaderMargins } from './reading-settings'
import { mergeSourceRanges } from './source-ranges'
import type { ContentAnchor, PagedPosition, PageGeometry, PassageJump, VisiblePageSource } from './types'
import { computeGeometry, useBookPages } from './use-book-pages'
import { AnnotationLayer } from '@/features/annotations/annotation-layer'
import { readChapterText } from '@/features/annotations/dom'
import type { Resolved } from '@/features/annotations/text-range'
import type { ChapterText, ReaderAnnotations } from '@/features/annotations/types'
import { PagedBookmark } from '@/features/bookmark/paged-bookmark'
import type { ReaderBookmark } from '@/features/bookmark/types'
import type { ReaderBook as ShelfBook, Note } from '@/features/content/types'
import { cn } from '@/lib/utils'

interface Props {
  onVisibleSourceChange?: (selection: VisiblePageSource | null) => void
  /** Passage to open at (resume). Read once, when the reader mounts; must be in `chapter`. */
  initialAnchor?: ContentAnchor | null
  /** Called with the reading position whenever a view has settled or the pages were re-cut. */
  onPositionChange?: (position: PagedPosition) => void
  /** The bookmark ribbon (RDR-03). Left out (admin preview): no ribbon, nothing else changes. */
  bookmark?: ReaderBookmark | null
  /** Highlights & notes (RDR-04). Left out (admin preview): nothing is drawn or listened to. */
  annotations?: ReaderAnnotations | null
  /** Where each highlight is in the text now, for the notes panel. */
  onAnnotationsResolved?: (resolved: Resolved) => void
  /** Flip to this passage (notes panel). A jump that was already there when the reader mounted is not played. */
  jump?: PassageJump | null
  chapterOffset?: number
  keyboardEnabled?: boolean
  notes: Record<string, Note>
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

/** Pages mode: the book on a desk, page turns and a compact page counter. */
export function PagedReader({
  notes,
  book,
  onVisibleSourceChange,
  initialAnchor,
  onPositionChange,
  bookmark,
  annotations,
  onAnnotationsResolved,
  jump,
  chapter,
  onChapterInView,
  typography,
  margins,
  reducedMotion,
  chapterOffset = 0,
  keyboardEnabled = true,
}: Props) {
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
  const geometry = useMemo(
    () => (geometryKey ? (JSON.parse(geometryKey) as PageGeometry) : null),
    [geometryKey],
  )

  const { pages, measurer } = useBookPages(
    book.chapters,
    notes,
    geometry,
    typography,
    chapterOffset,
    Boolean(onVisibleSourceChange),
  )
  const spread = geometry?.spread ?? false
  const maxView = lastView(pages.length, spread)

  const [view, setView] = useState(0)
  const viewRef = useRef(0)
  /** Reading position. Only reader navigation moves it, so resizing never drifts. */
  const anchorRef = useRef<ContentAnchor>(
    initialAnchor?.chapter === chapter ? initialAnchor : chapterStart(chapter),
  )
  const flipRef = useRef<FlipBookHandle>(null)
  /** A page turn is running: the bookmark ribbon is pulled up until the pages rest. */
  const [turning, setTurning] = useState(false)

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
      return visiblePages(v, spread, pages.length).includes(p)
        ? p
        : primaryPage(v)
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
      if (
        anchorToPage(pages, anchorRef.current) !== frontPage(v) ||
        page.chapter !== anchorRef.current.chapter
      ) {
        anchorRef.current = page.start
      }
      onChapterInView(page.chapter)
    },
    [pages, frontPage, onChapterInView],
  )

  // URL chapter changed (TOC link, back/forward): flip there, page by page.
  useEffect(() => {
    if (!pages.length) {
      // keep a resume anchor of this chapter while the pages are still being laid out
      if (anchorRef.current.chapter !== chapter) anchorRef.current = chapterStart(chapter)
      return
    }
    if (
      visiblePages(viewRef.current, spread, pages.length).some(
        (p) => pages[p]?.chapter === chapter,
      )
    )
      return
    const first = chapterFirstPage(pages, chapter)
    if (first < 0) return
    anchorRef.current = chapterStart(chapter)
    flipRef.current?.goTo(viewOfPage(first, spread), 'jump')
  }, [chapter, pages, spread])

  /** Flip to a passage anywhere in the book, page by page (bookmark ribbon). */
  const goToAnchor = useCallback(
    (anchor: ContentAnchor) => {
      const page = anchorToPage(pages, anchor)
      if (page < 0) return
      anchorRef.current = anchor
      flipRef.current?.goTo(viewOfPage(page, spread), 'jump')
    },
    [pages, spread],
  )

  const playedJump = useRef(jump?.id ?? 0)
  useEffect(() => {
    if (!jump || jump.id === playedJump.current || !pages.length) return
    playedJump.current = jump.id
    goToAnchor(jump.anchor)
  }, [jump, pages.length, goToAnchor])

  // Highlights: drawn on the open book, their text read from the measured chapters.
  const bookBox = useRef<HTMLDivElement>(null)
  const getBook = useCallback(() => bookBox.current?.querySelector<HTMLElement>('.reader-book') ?? null, [])
  const readTexts = useCallback(() => {
    const texts = new Map<string, ChapterText>()
    for (const flow of stageRef.current?.querySelectorAll('.reader-measure > [data-chapter]') ?? []) {
      const text = readChapterText(flow)
      if (text) texts.set(text.chapter, text)
    }
    return texts
  }, [])

  // Keyboard: ← → (and PageUp/PageDown, Home/End) anywhere outside form controls and dialogs.
  useEffect(() => {
    if (!keyboardEnabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
      const t = e.target as HTMLElement | null
      if (
        t?.closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]',
        )
      )
        return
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
  }, [keyboardEnabled])

  const meta = useMemo<BookMeta>(
    () => ({
      title: book.title,
      color: book.color,
      textColor: book.textColor,
      eyebrow: book.eyebrow,
      chapterTitles: Object.fromEntries(
        book.chapters.map((c) => [c.slug, c.title]),
      ),
    }),
    [book],
  )

  const renderFace = useCallback(
    (face: FaceRef, side: Side) =>
      geometry ? (
        typeof face === 'number' ? (
          <PageFace
            variant="page"
            page={pages[face]}
            index={face}
            side={side}
            geometry={geometry}
            book={meta}
          />
        ) : (
          <PageFace
            variant={face}
            side={side}
            geometry={geometry}
            book={meta}
          />
        )
      ) : null,
    [pages, geometry, meta],
  )

  // Notify only settled views/re-pagination, never a hover peek or an in-flight leaf.
  useEffect(() => {
    if (!onVisibleSourceChange) return
    const indices = visiblePages(view, spread, pages.length).filter(i => pages[i]?.chapter === chapter)
    const shown = indices.map(i => pages[i])
    const body = notes[chapter]?.body
    if (body === undefined || !shown.length || shown.some(p => p.kind === 'flow' && p.sourceBody !== body)) {
      onVisibleSourceChange(null)
      return
    }
    onVisibleSourceChange({
      chapter, body,
      pages: indices.map(i => i + 1),
      pageCount: pages.length,
      ranges: mergeSourceRanges(shown.flatMap(p => p.kind === 'flow' ? p.sourceRanges ?? [] : [])),
      includesTitle: shown.some(p => p.kind === 'flow' && p.blocks.some(b => b.id === `${chapter}:title`)),
    })
  }, [pages, view, spread, chapter, notes, onVisibleSourceChange])

  // Report the reading position (progress, reading events): settled views only, like above.
  useEffect(() => {
    if (!onPositionChange || !pages.length) return
    const anchor = anchorRef.current
    const p = anchorToPage(pages, anchor)
    // Right after a re-cut `view` still belongs to the old pages for one render: wait for it.
    if (p < 0 || viewOfPage(p, spread) !== view) return
    const shown = visiblePages(view, spread, pages.length)
    onPositionChange({
      anchor,
      fraction: chapterFractionInView(pages, shown.length ? shown : [p], anchor.chapter),
      chapterEnds: chapterEndsInView(pages, shown),
    })
  }, [pages, view, spread, onPositionChange])

  // ── Page counter ──
  const vis = visiblePages(view, spread, pages.length)
  const front = pages[frontPage(view)]
  const frontTitle = front
    ? (book.chapters.find((c) => c.slug === front.chapter)?.title ?? '')
    : ''
  const pageLabel = vis.length ? vis.map((p) => p + 1).join('–') : '—'
  const ready = geometry && pages.length > 0
  const flipBook = ready ? (
    <FlipBook
      ref={flipRef}
      pageCount={pages.length}
      geometry={geometry}
      view={Math.min(view, maxView)}
      onSettle={onSettle}
      onTurningChange={bookmark || annotations ? setTurning : undefined}
      renderFace={renderFace}
      reducedMotion={reducedMotion}
      label={`${book.title}, ${vis.length > 1 ? 'pages' : 'page'} ${pageLabel} of ${pages.length}`}
    />
  ) : null

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={stageRef}
        className="reader-stage relative min-h-0 flex-1 overflow-hidden"
        data-anchor={`${anchorRef.current.blockId}@${anchorRef.current.offset}`}
      >
        {measurer}
        {ready ? (
          <div className="absolute inset-0 isolate flex items-center justify-center">
            {bookmark || annotations ? (
              // The ribbon and the highlight layer are siblings of the book, in a box of the
              // book's size: the turning leaves never carry them and the book's pointer
              // handlers never see them.
              <div ref={bookBox} className="relative shrink-0">
                {flipBook}
                {annotations && (
                  <AnnotationLayer
                    annotations={annotations}
                    getRoot={getBook}
                    readTexts={readTexts}
                    layoutKey={pages}
                    paused={turning}
                    onResolved={onAnnotationsResolved}
                    noticeClassName="reader-ribbon-notice absolute inset-x-0 bottom-10 text-center"
                  />
                )}
                {bookmark && (
                  <PagedBookmark
                    bookmark={bookmark}
                    pages={pages}
                    view={Math.min(view, maxView)}
                    front={frontPage(Math.min(view, maxView))}
                    geometry={geometry}
                    turning={turning}
                    onGo={goToAnchor}
                  />
                )}
              </div>
            ) : (
              flipBook
            )}
          </div>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
            <LoaderCircle
              className="size-6 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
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
            <div className="absolute bottom-1 right-3 z-20 flex items-center gap-1 sm:bottom-2 sm:right-4">
              <button
                type="button"
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border bg-card/90 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 sm:hidden"
                onClick={() => flipRef.current?.turn(-1)}
                disabled={view <= 0}
                aria-label="Previous page"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </button>
              <p
                className="rounded-full bg-background/80 px-2 py-1 font-mono text-xs tabular-nums text-muted-foreground"
                aria-hidden="true"
              >
                {pageLabel} / {pages.length}
              </p>
              <button
                type="button"
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border bg-card/90 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 sm:hidden"
                onClick={() => flipRef.current?.turn(1)}
                disabled={view >= maxView}
                aria-label="Next page"
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </button>
            </div>
          </>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {ready
          ? `${vis.length > 1 ? 'Pages' : 'Page'} ${pageLabel} of ${pages.length}. ${frontTitle}`
          : ''}
      </p>
    </div>
  )
}
