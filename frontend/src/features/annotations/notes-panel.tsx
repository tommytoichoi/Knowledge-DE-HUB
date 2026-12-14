import { useId, useMemo, useState } from 'react'
import { Popover } from 'radix-ui'
import { Highlighter, LogIn, PencilLine } from 'lucide-react'
import { AnnotationEditor } from './annotation-editor'
import { groupByChapter, quoteLine } from './annotation-items'
import type { Resolved } from './text-range'
import type { Annotation, ReaderAnnotations } from './types'
import type { ContentAnchor } from '@/reader/types'
import { cn } from '@/lib/utils'

interface Props {
  annotations: ReaderAnnotations
  /** The book's chapters, in order. */
  chapters: readonly { slug: string; title: string }[]
  /** Where each highlight is in the text now (from the layout on screen). */
  resolved: Resolved
  /** Show this passage in the reader. */
  onGo: (anchor: ContentAnchor) => void
  className?: string
}

/**
 * "Notes" in the reader's top bar: the number of highlights in this book, and a panel that
 * lists them by chapter in reading order. A row jumps to its passage; its pencil opens the
 * same editor as the popover on the text (colour, note, delete). The panel scrolls inside
 * itself, so the page never grows.
 */
export function NotesButton({ annotations, chapters, resolved, onGo, className }: Props) {
  const titleId = useId()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const { items, viewer } = annotations
  const groups = useMemo(
    () => groupByChapter(items, chapters, (item) => resolved.located.get(item.id)?.start),
    [items, chapters, resolved],
  )
  const count = items.length
  const editingId = editing ? annotations.currentId(editing) : null

  const go = (item: Annotation) => {
    // where it is drawn now; a highlight whose text is gone opens at the place it was made
    const at = resolved.located.get(item.id)?.start ?? { blockId: item.startBlockId, offset: item.startOffset }
    setOpen(false)
    onGo({ chapter: item.chapterSlug, blockId: at.blockId, offset: at.offset })
  }

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setEditing(null)
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={viewer === 'learner' ? `Notes and highlights: ${count}` : 'Notes and highlights'}
          className={cn(
            'inline-flex h-10 items-center gap-2 rounded-full border bg-card/80 px-3 text-sm font-medium backdrop-blur transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-expanded:bg-accent aria-expanded:text-accent-foreground motion-reduce:transition-none',
            className,
          )}
        >
          <Highlighter className="size-4" aria-hidden="true" />
          <span className="hidden md:inline">Notes</span>
          {viewer === 'learner' && count > 0 && (
            <span className="rounded-full bg-secondary px-1.5 font-mono text-xs tabular-nums text-secondary-foreground" aria-hidden="true">{count}</span>
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-labelledby={titleId}
          className="z-50 flex max-h-[calc(100dvh-80px)] w-[min(380px,calc(100vw-24px))] flex-col rounded-3xl border bg-popover text-popover-foreground shadow-[0_20px_50px_-12px_rgb(0_0_0/0.35)] outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none"
        >
          <div className="flex items-baseline justify-between px-5 pb-3 pt-5">
            <h2 id={titleId} className="font-display text-2xl font-medium">Notes</h2>
            {viewer === 'learner' && count > 0 && (
              <span className="font-mono text-xs text-muted-foreground">{count} {count === 1 ? 'highlight' : 'highlights'}</span>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4" data-notes-list="">
            {viewer === 'guest' ? (
              <div className="px-2 pb-1">
                <p className="text-sm leading-relaxed text-muted-foreground">Highlights and notes are saved to your account, so they are on the text on every device.</p>
                <a
                  href={annotations.signInHref}
                  className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <LogIn className="size-4" aria-hidden="true" /> Sign in to highlight
                </a>
              </div>
            ) : !annotations.ready ? (
              <p className="px-2 text-sm text-muted-foreground">Loading your highlights…</p>
            ) : count === 0 ? (
              <p className="px-2 text-sm leading-relaxed text-muted-foreground">No highlights yet. Select some text in a chapter to highlight it or to add a note.</p>
            ) : (
              <div className="space-y-4">
                {groups.map((group) => (
                  <section key={group.chapterSlug} aria-label={group.chapterTitle}>
                    <h3 className="px-2 pb-1.5 font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">{group.chapterTitle}</h3>
                    <ul className="space-y-1">
                      {group.items.map((item) => {
                        const lost = resolved.status.get(item.id) === 'lost'
                        const isEditing = editingId === item.id
                        return (
                          <li key={item.id} className="reader-hl-row" data-color={item.color}>
                            <div className="flex items-start gap-1">
                              <button
                                type="button"
                                className="min-w-0 flex-1 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring motion-reduce:transition-none"
                                onClick={() => go(item)}
                                aria-label={`Go to highlight: ${quoteLine(item.quote, 60)}`}
                              >
                                <span className="line-clamp-3 text-sm leading-snug text-foreground">{quoteLine(item.quote, 240)}</span>
                                {item.note && <span className="mt-1 line-clamp-3 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">{item.note}</span>}
                                {lost && (
                                  <span className="mt-1.5 inline-flex rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground" title="The chapter was edited and this text is no longer in it.">
                                    text changed
                                  </span>
                                )}
                              </button>
                              <button
                                type="button"
                                className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring aria-expanded:bg-accent aria-expanded:text-accent-foreground motion-reduce:transition-none"
                                aria-label={`Edit highlight: ${quoteLine(item.quote, 40)}`}
                                aria-expanded={isEditing}
                                onClick={() => setEditing(isEditing ? null : item.id)}
                              >
                                <PencilLine className="size-4" aria-hidden="true" />
                              </button>
                            </div>
                            {isEditing && (
                              <div className="px-2 pb-2 pt-1">
                                <AnnotationEditor
                                  item={item}
                                  onChange={(patch) => annotations.update(item.id, patch)}
                                  onDelete={() => {
                                    setEditing(null)
                                    annotations.remove(item.id)
                                  }}
                                  onDone={() => setEditing(null)}
                                />
                              </div>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </div>
          <Popover.Arrow className="fill-popover" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
