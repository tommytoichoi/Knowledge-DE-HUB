import { useEffect, useId, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Popover } from 'radix-ui'
import { ArrowDownToLine, BookmarkX, LogIn } from 'lucide-react'
import { isUnplaced, opensPanel, type RibbonState } from './ribbon-state'
import { cn } from '@/lib/utils'

/** Visible length of the fabric below the top edge, px. */
export interface RibbonLengths {
  /** No bookmark yet: just the end of the ribbon. */
  peek: number
  /** The bookmark is somewhere else. */
  short: number
  /** The bookmark is here: the ribbon lies on the page. */
  long: number
}

interface Props {
  state: RibbonState
  lengths: RibbonLengths
  /** Width of the fabric, px. */
  width: number
  /** A page turn is running: a long ribbon is pulled up until the pages rest. */
  tucked?: boolean
  /** What "here" is called in the panel text. */
  place: 'page' | 'passage'
  chapterTitle: string
  signInHref: string
  /** Place (or move) the bookmark here. `clientX`: where a dragged ribbon was let go. */
  onPlace: (clientX?: number) => void
  onGo: () => void
  onRemove: () => void
  /** While the ribbon is dragged towards the page: pointer x, then null when it is let go. */
  onDrag?: (clientX: number | null) => void
  className?: string
}

/** A drag shorter than this is a click. */
const DRAG_START = 6
/** How far the ribbon must be pulled down (to place) or up (to remove). */
const DRAG_COMMIT = 32

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

/** Back from a dragged length to the length of the ribbon's state. */
function releaseRibbon(el: HTMLElement | null) {
  if (!el) return
  el.style.removeProperty('--ribbon-drag')
  delete el.dataset.dragging
}

const panelAction =
  'inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'

/**
 * The bookmark ribbon (RDR-03): a strip of fabric that is one real button. Its accessible
 * name says what activating it does; dragging (down to place, up to remove) is an extra on
 * top of the click, never the only way. Used by Pages mode (on the book) and Scroll mode
 * (beside the chapter); the caller positions it and decides what "here" is.
 */
export function BookmarkRibbon({ state, lengths, width, tucked = false, place, chapterTitle, signInHref, onPlace, onGo, onRemove, onDrag, className }: Props) {
  const { kind } = state
  const panel = opensPanel(kind)
  const [open, setOpen] = useState(false)
  const titleId = useId()
  const root = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; y0: number; dy: number; moved: boolean } | null>(null)
  const skipClick = useRef(false)

  const rest = kind === 'here' ? (tucked ? lengths.short : lengths.long) : kind === 'elsewhere' ? lengths.short : lengths.peek
  const draggable = kind === 'place' || kind === 'here' || (kind === 'elsewhere' && state.moveLabel !== null)

  const endDrag = () => releaseRibbon(root.current)
  // A dropped ribbon keeps its length until the new state arrives, then settles from there.
  useEffect(() => releaseRibbon(root.current), [kind])
  // The popover trigger adds dialog attributes; a ribbon that acts at once must not carry them.
  const plain = panel ? {} : { 'aria-haspopup': undefined, 'aria-expanded': undefined, 'aria-controls': undefined }

  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (skipClick.current) {
      skipClick.current = false
      event.preventDefault()
      return
    }
    if (panel) return // the popover trigger opens the panel
    event.preventDefault()
    if (kind === 'place') onPlace()
    else if (kind === 'elsewhere') onGo()
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!draggable || event.button !== 0) return
    drag.current = { id: event.pointerId, y0: event.clientY, dy: 0, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    const el = root.current
    if (!d || d.id !== event.pointerId || !el) return
    d.dy = event.clientY - d.y0
    if (!d.moved) {
      if (Math.abs(d.dy) < DRAG_START) return
      d.moved = true
      el.dataset.dragging = ''
      setOpen(false)
    }
    el.style.setProperty('--ribbon-drag', `${clamp(rest + d.dy, lengths.peek, lengths.long)}px`)
    if (kind !== 'here') onDrag?.(event.clientX)
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    if (!d || d.id !== event.pointerId) return
    drag.current = null
    if (!d.moved) return
    // the click that follows a drag is not an activation
    skipClick.current = true
    setTimeout(() => { skipClick.current = false }, 0)
    const cancelled = event.type === 'pointercancel'
    if (kind === 'here') {
      if (!cancelled && d.dy <= -DRAG_COMMIT) onRemove()
      endDrag()
      return
    }
    const dropped = !cancelled && d.dy >= DRAG_COMMIT
    if (dropped) {
      onPlace(event.clientX)
      setTimeout(endDrag, 300) // nothing changed after all (the save was refused at once)
    } else endDrag()
    onDrag?.(null)
  }

  const vars = { '--ribbon-w': `${width}px`, '--ribbon-len': `${rest}px` } as CSSProperties

  return (
    <div ref={root} className={cn('reader-ribbon', className)} data-kind={kind} data-unplaced={isUnplaced(kind) || undefined} style={vars}>
      <Popover.Root open={open && panel} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            className="reader-ribbon-button"
            aria-label={state.label}
            title={state.label}
            {...plain}
            aria-disabled={kind === 'loading' || undefined}
            data-draggable={draggable || undefined}
            onClick={onClick}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <span className="reader-ribbon-fabric" aria-hidden="true" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side="bottom"
            align="start"
            sideOffset={8}
            collisionPadding={12}
            aria-labelledby={titleId}
            // No closing animation: focus is back on the ribbon at once, so the reader's
            // shortcuts (← → Home End) work again without a pause.
            className="z-50 w-64 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-[0_20px_50px_-12px_rgb(0_0_0/0.35)] outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none"
          >
            {kind === 'sign-in' ? (
              <>
                <h2 id={titleId} className="font-display text-xl font-medium leading-tight">Sign in to keep your place</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">A bookmark is saved to your account, so the ribbon is where you left it on every device.</p>
                <a href={signInHref} className={cn(panelAction, 'mt-4 bg-primary text-primary-foreground hover:bg-primary/90')}>
                  <LogIn className="size-4" aria-hidden="true" /> Sign in
                </a>
              </>
            ) : kind === 'unavailable' ? (
              <>
                <h2 id={titleId} className="font-display text-xl font-medium leading-tight">Nothing to mark yet</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">This chapter is not written yet. The ribbon can be placed on any {place} with text.</p>
              </>
            ) : (
              <>
                <h2 id={titleId} className="font-display text-xl font-medium leading-tight">Bookmark</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  This {place} is marked{chapterTitle && <> in <span className="text-foreground">{chapterTitle}</span></>}.
                </p>
                <button
                  type="button"
                  className={cn(panelAction, 'mt-4 border bg-card hover:bg-accent hover:text-accent-foreground')}
                  onClick={() => {
                    setOpen(false)
                    onRemove()
                  }}
                >
                  <BookmarkX className="size-4" aria-hidden="true" /> Remove bookmark
                </button>
              </>
            )}
            <Popover.Arrow className="fill-popover" />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {kind === 'elsewhere' && state.moveLabel && (
        <button type="button" className="reader-ribbon-bead" aria-label={state.moveLabel} title={state.moveLabel} onClick={() => onPlace()}>
          <ArrowDownToLine className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

/** A failed save, said once and quietly. The caller positions it. */
export function BookmarkNotice({ message, className }: { message: string | null; className?: string }) {
  return (
    <p role="status" aria-live="polite" className={cn('pointer-events-none', className)}>
      {message && (
        <span className="inline-block max-w-[min(26rem,calc(100vw-2rem))] rounded-full border bg-popover px-4 py-1.5 text-center text-xs text-popover-foreground shadow-md">
          {message}
        </span>
      )}
    </p>
  )
}
