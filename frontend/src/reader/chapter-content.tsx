import { memo, useMemo } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Element, Root } from 'hast'
import { ReadingGate } from './reading-gate'
import { annotateSourcePositions } from './source-positions'
import { blockId } from './anchors'
import { pad2, READER_PROSE } from './prose'
import type { Note } from '@/features/content/types'
import { cn } from '@/lib/utils'

/**
 * rehype plugin: stamp every top-level block with its stable id (`data-block="<slug>:<n>"`)
 * and mark the first paragraph for the drop cap. Ids are baked into the HTML, so they
 * survive being copied onto pages.
 */
function rehypeBlockIds(slug: string, source?: string) {
  return () => (tree: Root) => {
    let n = 0
    for (const node of tree.children) {
      if (node.type !== 'element') continue
      const el = node as Element
      el.properties = { ...el.properties, dataBlock: blockId(slug, n) }
      if (source !== undefined) annotateSourcePositions(el, source)
      if (n === 0 && el.tagName === 'p') el.properties.className = ['reader-dropcap']
      n++
    }
  }
}

const remarkPlugins = [remarkGfm]

/** Chapter opener: eyebrow, title, tags, ornament. Block id `<slug>:title`. */
export function ChapterOpener({ slug, index, note }: { slug: string; index: number; note: Note }) {
  return (
    <header data-block={blockId(slug, 'title')} className="not-prose reader-opener">
      <p className="font-mono text-[0.66em] uppercase tracking-[0.22em] text-muted-foreground">
        Chapter {pad2(index + 1)}
        {note.level && <> · {note.level}</>}
        {note.updated && <> · updated {note.updated}</>}
      </p>
      <h1 className="mt-[0.45em] font-display text-[2.35em] font-medium leading-[1.04] tracking-tight text-foreground">
        {note.title}
      </h1>
      {note.tags.length > 0 && (
        <p className="mt-[0.9em] flex flex-wrap gap-x-3 gap-y-1 font-mono text-[0.68em] text-muted-foreground">
          {note.tags.map((t) => (
            <span key={t}>#{t}</span>
          ))}
        </p>
      )}
      <div className="reader-ornament" aria-hidden="true">
        <span />
        <i />
        <span />
      </div>
    </header>
  )
}

/**
 * A whole chapter as one column: opener + Markdown blocks, all direct children.
 * Used hidden for measuring (pages mode) and visibly in scroll mode.
 */
export const ChapterFlow = memo(function ChapterFlow({
  slug,
  index,
  note,
  flowRef,
  className,
  sourceMapping = false,
}: {
  slug: string
  index: number
  note: Note
  flowRef?: (el: HTMLDivElement | null) => void
  className?: string
  sourceMapping?: boolean
}) {
  const rehypePlugins = useMemo(() => [rehypeBlockIds(slug, sourceMapping ? note.body : undefined)], [slug, sourceMapping, note.body])
  return (
    <div ref={flowRef} data-chapter={slug} className={cn(READER_PROSE, 'relative', className)}>
      <ChapterOpener slug={slug} index={index} note={note} />
      <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins}>
        {note.body}
      </ReactMarkdown>
      {/* The spacing lives on the measured block itself: a margin on the card inside it would
          collapse through this wrapper when measured, then push the card down on the page. */}
      {note.access?.locked && <div data-block={blockId(slug, Number.MAX_SAFE_INTEGER)} className="not-prose my-6 select-none">
        <ReadingGate access={note.access} readingPath={note.readingPath} />
      </div>}
    </div>
  )
})
