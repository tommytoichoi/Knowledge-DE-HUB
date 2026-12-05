import { memo } from 'react'
import { BookOpen, FilePlus2 } from 'lucide-react'
import type { Side } from './flip-book'
import { pad2, READER_PROSE } from './prose'
import type { Page, PageGeometry } from './types'
import { cn } from '@/lib/utils'

export interface BookMeta {
  title: string
  color: string
  textColor: string
  eyebrow?: string
  chapterTitles: Record<string, string>
}

type Variant = 'page' | 'cover-front' | 'cover-back' | 'blank' | 'back'

interface Props {
  variant: Variant
  page?: Page
  /** 0-based page index. */
  index?: number
  side: Side
  geometry: PageGeometry
  book: BookMeta
}

/** One printed page (or a paper surface: inside covers, blank page, back of a sheet). */
export const PageFace = memo(function PageFace({ variant, page, index = 0, side, geometry, book }: Props) {
  const { pageW, pageH, contentW, contentH, padX, padTop } = geometry
  const base = cn('reader-page', `reader-page-${side}`)
  const size = { width: pageW, height: pageH }

  if (variant === 'cover-front' || variant === 'cover-back') {
    return (
      <div className={cn(base, 'reader-endpaper')} style={{ ...size, background: book.color, color: book.textColor }}>
        <div className="reader-endpaper-pattern" />
        <div className="relative flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
          <BookOpen className="size-6 opacity-70" aria-hidden="true" />
          <p className="font-mono text-[10px] uppercase tracking-[0.3em] opacity-75">
            {variant === 'cover-front' ? (book.eyebrow ?? 'DE Hub') : 'The end'}
          </p>
          <p className="font-display text-3xl font-medium leading-tight">
            {variant === 'cover-front' ? book.title : 'DE Hub'}
          </p>
          <p className="font-mono text-[10px] uppercase tracking-[0.3em] opacity-60">
            {variant === 'cover-front' ? 'Ex libris · DE Hub' : `${book.title} · fin`}
          </p>
        </div>
      </div>
    )
  }
  if (variant === 'blank' || variant === 'back' || !page) {
    return <div className={cn(base, variant === 'back' && 'reader-page-back')} style={size} />
  }

  const opener = page.kind === 'stub' || page.y0 === 0
  const chapterTitle = book.chapterTitles[page.chapter] ?? ''
  const head = side === 'left' ? book.title : chapterTitle

  return (
    <div className={base} style={size}>
      {!opener && (
        <p
          className={cn('reader-running-head', side === 'left' ? 'text-left' : side === 'right' ? 'text-right' : 'text-center')}
          style={{ left: padX, right: padX }}
        >
          {head}
        </p>
      )}
      <div className="absolute" style={{ left: padX, top: padTop, width: contentW, height: contentH }}>
        {page.kind === 'flow' ? (
          <div className="relative overflow-hidden" style={{ height: page.y1 - page.y0 }}>
            <div
              className={cn(READER_PROSE, 'reader-flow-page absolute left-0')}
              style={{ top: -page.y0, width: contentW }}
              dangerouslySetInnerHTML={{ __html: page.blocks.map((b) => b.html).join('') }}
            />
          </div>
        ) : (
          <StubContent chapter={page.chapter} index={page.chapterIndex} title={chapterTitle} />
        )}
      </div>
      <p
        className={cn('reader-folio', side === 'left' ? 'text-left' : side === 'right' ? 'text-right' : 'text-center')}
        style={{ left: padX, right: padX }}
      >
        {index + 1}
      </p>
    </div>
  )
})

function StubContent({ chapter, index, title }: { chapter: string; index: number; title: string }) {
  return (
    <div className="flex h-full flex-col items-start justify-center gap-4" style={{ fontSize: 'var(--reader-font-size)' }}>
      <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
        <FilePlus2 className="size-5" aria-hidden="true" />
      </span>
      <p className="font-mono text-[0.68em] uppercase tracking-[0.22em] text-muted-foreground">
        Chapter {pad2(index + 1)} · not written yet
      </p>
      <h2 className="font-display text-[2.1em] font-medium leading-[1.05] tracking-tight">{title}</h2>
      <p className="max-w-prose text-[0.92em] leading-relaxed text-muted-foreground">
        This chapter is still blank. Write it as Markdown and it appears here:
      </p>
      <code className="rounded-lg bg-muted px-2.5 py-1.5 font-mono text-[0.75em]">content/{chapter}.md</code>
    </div>
  )
}
