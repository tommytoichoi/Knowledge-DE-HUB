import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { Dialog } from 'radix-ui'
import { Expand, X } from 'lucide-react'
import type { VisiblePageSource } from '@/reader/types'
import { PagedReader } from '@/reader/paged-reader'
import { ChapterFlow } from '@/reader/chapter-content'
import { FONT_STACK } from '@/reader/reading-settings'
import { useMediaQuery } from '@/reader/use-media-query'
import { toShelfBook } from '@/features/content/api'
import type { Note, ReaderBook } from '@/features/content/types'
import { action } from '../components'
import type { AdminBookDetail } from '../types'
function usePreviewNote(note: Note) {
  const [preview, setPreview] = useState(note)
  useEffect(() => {
    const timer = setTimeout(() => setPreview(note), 180)
    return () => clearTimeout(timer)
  }, [note])
  return preview
}
export function ChapterPreview({
  book,
  note,
  index,
  onVisibleSourceChange,
}: {
  book: AdminBookDetail
  note: Note
  index: number
  onVisibleSourceChange: (selection: VisiblePageSource | null) => void
}) {
  const preview = usePreviewNote(note),
    [mode, setMode] = useState<'pages' | 'scroll'>('pages'),
    [spread, setSpread] = useState(false),
    [expanded, setExpanded] = useState(false)
  const content = (full: boolean) => (
    <PreviewSurface
      book={book}
      note={preview}
      index={index}
      mode={mode}
      spread={spread}
      full={full}
      onVisibleSourceChange={onVisibleSourceChange}
    />
  )
  const toolbar = (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
      <div className="flex gap-1" role="group" aria-label="Preview layout">
        {(['pages', 'scroll'] as const).map((v) => (
          <button
            key={v}
            type="button"
            className={`${action} min-h-9 px-3 text-xs aria-pressed:bg-accent`}
            aria-pressed={mode === v}
            onClick={() => setMode(v)}
          >
            {v === 'pages' ? 'Pages' : 'Scroll'}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1">
        {mode === 'pages' && (
          <button
            type="button"
            className={`${action} min-h-9 px-3 text-xs`}
            onClick={() => setSpread(!spread)}
          >
            {spread ? 'Two pages' : 'One page'}
          </button>
        )}
        <button
          type="button"
          className={`${action} min-h-9 w-9 px-0!`}
          aria-label="Expand preview"
          onClick={() => setExpanded(true)}
        >
          <Expand className="size-4 shrink-0" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
  return (
    <section
      className="overflow-hidden rounded-2xl border bg-background/40"
      aria-label="Live chapter preview"
    >
      <div className="flex items-center justify-between gap-3 px-4 pt-4">
        <h3 className="text-sm font-medium">Reader preview</h3>
        <span className="text-xs text-muted-foreground">
          Only visible to you
        </span>
      </div>
      {toolbar}
      {!expanded && content(false)}
      <Dialog.Root open={expanded} onOpenChange={setExpanded}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50 backdrop-blur" />
          <Dialog.Content className="fixed inset-3 z-50 flex flex-col overflow-hidden rounded-2xl border bg-background shadow-xl sm:inset-6">
            <div className="flex shrink-0 items-center justify-between border-b px-5 py-2">
              <div>
                <Dialog.Title className="text-sm font-medium">
                  Reader preview
                </Dialog.Title>
                <Dialog.Description className="text-xs text-muted-foreground">
                  Your saved or unsaved draft. Learners see the published
                  version.
                </Dialog.Description>
              </div>
              <Dialog.Close className={action} aria-label="Close preview">
                <X className="size-4 shrink-0" aria-hidden="true" />
              </Dialog.Close>
            </div>
            {toolbar}
            {expanded && content(true)}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  )
}
function PreviewSurface({
  book,
  note,
  index,
  mode,
  spread,
  full,
  onVisibleSourceChange,
}: {
  book: AdminBookDetail
  note: Note
  index: number
  mode: 'pages' | 'scroll'
  spread: boolean
  full: boolean
  onVisibleSourceChange: (selection: VisiblePageSource | null) => void
}) {
  const container = useRef<HTMLDivElement>(null),
    [width, setWidth] = useState(500),
    reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  useLayoutEffect(() => {
    const el = container.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (mode === 'scroll') onVisibleSourceChange(null)
  }, [mode, onVisibleSourceChange])
  const readerBook = useMemo<ReaderBook>(
    () => ({
      ...toShelfBook(book),
      chapters: [{ slug: note.slug, title: note.title, written: true }],
    }),
    [book, note.slug, note.title],
  )
  const notes = useMemo(() => ({ [note.slug]: note }), [note])
  const designW = spread ? 1100 : 600,
    designH = 780,
    scale = Math.min(1, width / designW)
  const vars = {
    '--reader-font': FONT_STACK.serif,
    '--reader-font-size': '18px',
    '--reader-leading': 1.7,
  } as CSSProperties
  return (
    <div
      ref={container}
      className={`reader reader-preview min-w-0 overflow-auto ${full ? 'min-h-0 flex-1' : 'max-h-[720px]'}`}
      style={vars}
    >
      {mode === 'pages' ? (
        <div
          className="relative mx-auto"
          style={{ width: Math.min(width, designW), height: designH * scale }}
        >
          <div
            className="absolute left-0 top-0 flex"
            style={{
              width: designW,
              height: designH,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
            }}
          >
            <PagedReader
              book={readerBook}
              notes={notes}
              onVisibleSourceChange={onVisibleSourceChange}
              chapter={note.slug}
              chapterOffset={index}
              keyboardEnabled={full}
              onChapterInView={() => {}}
              typography="serif|18|1.7"
              margins="normal"
              reducedMotion={reduced}
            />
          </div>
        </div>
      ) : (
        <div className="reader-column p-6 sm:p-8">
          <ChapterFlow slug={note.slug} note={note} index={index} />
        </div>
      )}
    </div>
  )
}
