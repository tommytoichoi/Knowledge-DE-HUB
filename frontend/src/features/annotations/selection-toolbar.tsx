import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, LogIn, NotebookPen } from 'lucide-react'
import { ColorDots } from './annotation-editor'
import type { HighlightColor, Viewer } from './types'

interface Props {
  viewer: Viewer
  /** Where the selection is painted, in viewport coordinates. */
  box: { left: number; top: number; right: number; bottom: number }
  /** Why this selection cannot become a highlight (crosses chapters, too long); Copy still works. */
  problem: string | null
  signInHref: string
  onColor: (color: HighlightColor) => void
  onNote: () => void
  /** Resolves true when the text is on the clipboard. */
  onCopy: () => Promise<boolean>
  onDismiss: () => void
}

const HEIGHT = 44
const GAP = 8
/** The reader's top bar: the toolbar never sits under it. */
const TOP_BAR = 60

const item =
  'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-sm font-medium text-popover-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring motion-reduce:transition-none'

/**
 * The small bar that floats by a text selection: four colours, Note, Copy (a learner), or
 * Copy and a sign-in link (a guest). Rendered in a portal, so the book's pointer handlers
 * never see it; pressing the mouse on it keeps the selection.
 *
 * Keyboard: Tab moves from the text into the bar (the layer does that), ← → move inside
 * it, Escape puts it away.
 */
export function SelectionToolbar({ viewer, box, problem, signInHref, onColor, onNote, onCopy, onDismiss }: Props) {
  const bar = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)

  useEffect(() => {
    const el = bar.current
    if (!el) return
    const observer = new ResizeObserver(() => setWidth(el.offsetWidth))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(null), 1600)
    return () => clearTimeout(timer)
  }, [copied])

  // Above the selection when there is room, else below it; always inside the window.
  // (A selection can reach beyond the screen, e.g. "select all": the bar stays on screen.)
  const above = box.top - HEIGHT - GAP >= TOP_BAR
  const lowest = Math.max(TOP_BAR, window.innerHeight - HEIGHT - GAP)
  const top = Math.min(above ? box.top - HEIGHT - GAP : Math.max(TOP_BAR, box.bottom + GAP), lowest)
  const half = width / 2
  const centre = Math.min(Math.max((box.left + box.right) / 2, half + GAP), Math.max(half + GAP, window.innerWidth - half - GAP))

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onDismiss()
      return
    }
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    // also keeps the arrow keys from turning the page behind the bar
    event.preventDefault()
    const stops = Array.from(bar.current?.querySelectorAll<HTMLElement>('button, a[href]') ?? [])
    const at = stops.indexOf(document.activeElement as HTMLElement)
    const next = stops[(at + (event.key === 'ArrowRight' ? 1 : stops.length - 1)) % stops.length]
    next?.focus()
  }

  return createPortal(
    <div
      ref={bar}
      role="toolbar"
      aria-label={viewer === 'learner' ? 'Highlight the selected text' : 'Selected text'}
      data-reader-selection-toolbar=""
      className="reader-hl-toolbar"
      style={{ top, left: centre, visibility: width ? undefined : 'hidden' }}
      onMouseDown={(event) => event.preventDefault()}
      onKeyDown={onKeyDown}
    >
      {problem ? (
        <p role="status" className="px-2 text-xs text-muted-foreground">{problem}</p>
      ) : viewer === 'learner' ? (
        <>
          <ColorDots onPick={onColor} verb="Highlight" className="px-1" />
          <span className="h-5 w-px shrink-0 bg-border" aria-hidden="true" />
          <button type="button" className={item} onClick={onNote}>
            <NotebookPen className="size-4" aria-hidden="true" /> Note
          </button>
        </>
      ) : null}
      <button
        type="button"
        className={item}
        onClick={() => {
          void onCopy().then((ok) => setCopied(ok ? 'yes' : 'no'))
        }}
      >
        {copied === 'yes' ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
        <span aria-live="polite">{copied === 'yes' ? 'Copied' : copied === 'no' ? 'Copy failed' : 'Copy'}</span>
      </button>
      {viewer === 'guest' && !problem && (
        <a href={signInHref} className={item}>
          <LogIn className="size-4" aria-hidden="true" /> Sign in to highlight
        </a>
      )}
    </div>,
    document.body,
  )
}
