import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Popover } from 'radix-ui'
import { NotebookText } from 'lucide-react'
import { AnnotationEditor } from './annotation-editor'
import { charCount, quoteLine } from './annotation-items'
import { clearHighlights, paintHighlights, rangesOf, rectContains, selectionAnchors, visibleRects, type DrawItem, type Rect } from './dom'
import { SelectionToolbar } from './selection-toolbar'
import { blocksOfSpan, quoteOf, resolveAnnotations, tightenSpan, type Resolved } from './text-range'
import { QUOTE_MAX, type ChapterText, type HighlightColor, type ReaderAnnotations, type TextSpan } from './types'
import { BookmarkNotice } from '@/features/bookmark/bookmark-ribbon'
import { cn } from '@/lib/utils'

interface Props {
  annotations: ReaderAnnotations
  /**
   * The element whose blocks are drawn on and listened to: the open book (Pages) or the
   * chapter column (Scroll). Never the hidden measuring copy. This layer must be rendered
   * outside it, in a box of the same place and size (`position: relative` parent).
   */
  getRoot: () => HTMLElement | null
  /** The text of every chapter that is loaded, read from the page. */
  readTexts: () => Map<string, ChapterText>
  /** Changes when the chapter texts or their layout changed (new pages, another chapter body). */
  layoutKey: unknown
  /** A page turn is running: nothing on the page can be pointed at until it rests. */
  paused?: boolean
  /** Where each highlight is in the text now, for the notes panel. */
  onResolved?: (resolved: Resolved) => void
  /** Position of the "could not save" notice. */
  noticeClassName: string
}

/** What the reader has selected, ready to become a highlight. */
interface Picked {
  chapter: string
  /** Null when the selection cannot be one highlight (see `problem`). */
  span: TextSpan | null
  quote: string
  problem: string | null
  /** The selected text for Copy. */
  text: string
  box: { left: number; top: number; right: number; bottom: number }
}

interface Active {
  id: string
  /** Where the popover points, relative to this layer. */
  rect: Rect
  note: boolean
  /** A new number for every opening, so the editor starts fresh. */
  key: number
}

const sameSpots = (a: Map<string, Rect[]>, b: Map<string, Rect[]>) => {
  if (a.size !== b.size) return false
  for (const [id, rects] of a) {
    const other = b.get(id)
    if (!other || other.length !== rects.length) return false
    for (let i = 0; i < rects.length; i++) {
      const p = rects[i]
      const q = other[i]
      if (Math.abs(p.left - q.left) > 0.5 || Math.abs(p.top - q.top) > 0.5 || Math.abs(p.width - q.width) > 0.5 || Math.abs(p.height - q.height) > 0.5) return false
    }
  }
  return true
}

const boxOf = (rects: readonly Rect[]) => ({
  left: Math.min(...rects.map((r) => r.left)),
  top: Math.min(...rects.map((r) => r.top)),
  right: Math.max(...rects.map((r) => r.left + r.width)),
  bottom: Math.max(...rects.map((r) => r.top + r.height)),
})

/**
 * Highlights on the text of one reader layout (RDR-04): draws them, offers the toolbar for
 * a selection, and opens the popover of a highlight that is clicked or activated from the
 * keyboard. Drawing never touches the chapter's DOM (see dom.ts).
 *
 * The layer itself is an empty box over the text that lets every pointer through. It only
 * holds what the CSS highlights cannot be: one focusable stand-in per highlight on screen
 * (keyboard access, the popover's anchor) and the small mark of a highlight with a note.
 */
export function AnnotationLayer({ annotations, getRoot, readTexts, layoutKey, paused = false, onResolved, noticeClassName }: Props) {
  const { items, viewer } = annotations
  const layer = useRef<HTMLDivElement>(null)
  const titleId = useId()

  // ── Where every highlight is in the text as it is now ──
  const [texts, setTexts] = useState<Map<string, ChapterText>>(() => new Map())
  useLayoutEffect(() => {
    setTexts(readTexts())
  }, [readTexts, layoutKey])
  const resolved = useMemo(() => resolveAnnotations(items, texts), [items, texts])
  useEffect(() => {
    onResolved?.(resolved)
  }, [resolved, onResolved])

  const drawItems = useMemo<DrawItem[]>(() => {
    const out: DrawItem[] = []
    for (const item of items) {
      const at = resolved.located.get(item.id)
      const chapter = texts.get(item.chapterSlug)
      if (!at || !chapter) continue
      out.push({ id: item.id, color: item.color, note: item.note !== '', parts: blocksOfSpan(chapter, at) })
    }
    return out
  }, [items, resolved, texts])

  // ── Drawing ──
  /** Per highlight: where it is painted on the pages at rest, relative to the layer. */
  const [spots, setSpots] = useState<Map<string, Rect[]>>(() => new Map())
  const spotsRef = useRef(spots)
  const places = useRef(new Map<string, Range[]>())

  const measure = useCallback(() => {
    const origin = layer.current?.getBoundingClientRect()
    const next = new Map<string, Rect[]>()
    if (origin) {
      for (const [id, ranges] of places.current) {
        const rects = visibleRects(ranges, origin)
        if (rects.length) next.set(id, rects)
      }
    }
    if (sameSpots(spotsRef.current, next)) return
    spotsRef.current = next
    setSpots(next)
  }, [])

  useLayoutEffect(() => {
    const root = getRoot()
    if (!root) return
    let frame = 0
    const paint = () => {
      frame = 0
      places.current = paintHighlights(root, drawItems)
      measure()
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(paint)
    }
    paint()
    // Pages re-rendered (a turn, a new cut) or the chapter text replaced: the ranges are stale.
    const mutated = new MutationObserver(schedule)
    mutated.observe(root, { childList: true, subtree: true })
    // Same DOM, new geometry (late fonts and images, a resized window).
    const resized = new ResizeObserver(schedule)
    resized.observe(root)
    window.addEventListener('resize', schedule)
    return () => {
      cancelAnimationFrame(frame)
      mutated.disconnect()
      resized.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [getRoot, drawItems, measure, layoutKey])
  // A layout effect: its cleanup runs before the layer of the other layout paints.
  useLayoutEffect(() => clearHighlights, [])

  // ── The popover of one highlight ──
  const [active, setActive] = useState<Active | null>(null)
  const opened = useRef(0)
  const opener = useRef<HTMLElement | null>(null)
  const open = useCallback((id: string, rect: Rect, note = false) => {
    const focused = document.activeElement
    opener.current = focused instanceof HTMLElement && layer.current?.contains(focused) ? focused : null
    setActive({ id, rect, note, key: ++opened.current })
  }, [])
  const activeId = active ? annotations.currentId(active.id) : null
  const activeItem = activeId ? (items.find((item) => item.id === activeId) ?? null) : null
  // The page under an open popover is turned away: close it.
  useEffect(() => {
    if (paused) setActive(null)
  }, [paused])

  const anchor = useRef({ getBoundingClientRect: () => new DOMRect() })
  const activeRect = active?.rect
  useLayoutEffect(() => {
    anchor.current = {
      getBoundingClientRect: () => {
        const origin = layer.current?.getBoundingClientRect()
        const r = activeRect
        return origin && r ? new DOMRect(origin.left + r.left, origin.top + r.top, r.width, r.height) : new DOMRect()
      },
    }
  }, [activeRect])

  /** The highlight painted at a point of the window (the newest one where two overlap). */
  const hit = useCallback((clientX: number, clientY: number): { id: string; rect: Rect } | null => {
    const origin = layer.current?.getBoundingClientRect()
    if (!origin) return null
    const x = clientX - origin.left
    const y = clientY - origin.top
    let found: { id: string; rect: Rect } | null = null
    for (const [id, rects] of spotsRef.current) {
      const rect = rects.find((r) => rectContains(r, x, y))
      if (rect) found = { id, rect }
    }
    return found
  }, [])

  // ── Selection → toolbar ──
  const [picked, setPicked] = useState<Picked | null>(null)
  const canAnnotate = annotations.canAnnotate
  const textsRef = useRef(texts)
  useLayoutEffect(() => {
    textsRef.current = texts
  }, [texts])

  const readSelection = useCallback((): Picked | null => {
    const root = getRoot()
    const selection = document.getSelection()
    if (!root || !selection || selection.isCollapsed || !selection.rangeCount) return null
    // A leaf is up (a turn, or a corner lifted under the mouse): the pages under it are not at rest.
    if (root.querySelector('.reader-leaf')) return null
    const range = selection.getRangeAt(0)
    if (!range.intersectsNode(root)) return null
    const ends = selectionAnchors(root, range)
    if (!ends || !canAnnotate(ends.from.chapter) || !canAnnotate(ends.to.chapter)) return null
    const text = selection.toString()
    if (text.trim() === '') return null
    const outline = () => {
      // what the selection covers inside the text area, for a selection that is not one span
      const all = Array.from(range.getClientRects()).filter((r) => r.width > 0.5 && r.height > 0.5)
      const frame = root.getBoundingClientRect()
      const inside = all.filter((r) => r.bottom > frame.top && r.top < frame.bottom && r.right > frame.left && r.left < frame.right)
      return inside.length ? boxOf(inside.map((r) => ({ left: r.left, top: r.top, width: r.width, height: r.height }))) : { left: frame.left, top: frame.top, right: frame.right, bottom: frame.top }
    }
    if (ends.from.chapter !== ends.to.chapter) {
      return { chapter: ends.from.chapter, span: null, quote: '', text, box: outline(), problem: 'A highlight has to stay inside one chapter.' }
    }
    const chapter = textsRef.current.get(ends.from.chapter)
    const span = chapter ? tightenSpan(chapter, ends.from, ends.to) : null
    const quote = chapter && span ? quoteOf(chapter, span) : null
    // only whitespace, or text that is not chapter text: nothing to offer
    if (!chapter || !span || quote === null || quote.trim() === '') return null
    const rects = visibleRects(rangesOf(root, blocksOfSpan(chapter, span)), { left: 0, top: 0 })
    const box = rects.length ? boxOf(rects) : outline()
    if (charCount(quote) > QUOTE_MAX) {
      return { chapter: chapter.chapter, span: null, quote: '', text, box, problem: `That is too long to highlight (${QUOTE_MAX} characters at most).` }
    }
    return { chapter: chapter.chapter, span, quote, text: quote, box, problem: null }
  }, [getRoot, canAnnotate])

  /** Escape put the toolbar away: it stays away until the selection changes. */
  const dismissed = useRef(false)
  useEffect(() => {
    let pressed = false
    let frame = 0
    const update = () => {
      frame = 0
      // while the mouse is still dragging, the selection is not final
      setPicked(pressed || dismissed.current ? null : readSelection())
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    const onSelection = () => {
      dismissed.current = false
      schedule()
    }
    const inToolbar = (target: EventTarget | null) => target instanceof Element && target.closest('[data-reader-selection-toolbar]') !== null
    const onDown = (event: PointerEvent) => {
      if (inToolbar(event.target)) return
      pressed = true
      schedule()
    }
    const onUp = () => {
      pressed = false
      schedule()
    }
    document.addEventListener('selectionchange', onSelection)
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('pointerup', onUp, true)
    document.addEventListener('pointercancel', onUp, true)
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', onSelection)
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('pointerup', onUp, true)
      document.removeEventListener('pointercancel', onUp, true)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [readSelection])

  const toolbarOpen = picked !== null && !paused
  // Tab goes from the selected text into the toolbar; Escape puts the toolbar away.
  useEffect(() => {
    if (!toolbarOpen) return
    const onKey = (event: KeyboardEvent) => {
      const toolbar = document.querySelector<HTMLElement>('[data-reader-selection-toolbar]')
      if (!toolbar) return
      if (event.key === 'Escape' && !event.defaultPrevented) {
        dismissed.current = true
        setPicked(null)
        return
      }
      if (event.key !== 'Tab' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
      const focused = document.activeElement
      if (focused && (toolbar.contains(focused) || focused.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]'))) return
      const first = toolbar.querySelector<HTMLElement>('button, a[href]')
      if (!first) return
      event.preventDefault()
      first.focus()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [toolbarOpen])

  const dropSelection = () => {
    document.getSelection()?.removeAllRanges()
    setPicked(null)
  }
  const highlight = (color: HighlightColor, withNote: boolean) => {
    if (!picked?.span) return
    const { chapter, span, quote, box } = picked
    const id = annotations.create({
      start: { chapter, ...span.start },
      end: { chapter, ...span.end },
      quote,
      color,
    })
    dropSelection()
    if (!id || !withNote) return
    const origin = layer.current?.getBoundingClientRect()
    open(id, { left: box.left - (origin?.left ?? 0), top: box.top - (origin?.top ?? 0), width: box.right - box.left, height: box.bottom - box.top }, true)
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(picked?.text ?? '')
      return true
    } catch {
      try {
        return document.execCommand('copy') // no clipboard permission: the browser's own copy of the selection
      } catch {
        return false
      }
    }
  }

  // ── Pointer on a highlight: click opens its popover ──
  useEffect(() => {
    const root = getRoot()
    if (!root || viewer !== 'learner') return
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return
      const selection = document.getSelection()
      if (selection && !selection.isCollapsed) return // that was a selection, not a click
      const target = event.target as Element | null
      // links keep working; the page-edge zones turn the page
      if (target?.closest('a[href], button, .reader-zone')) return
      const found = hit(event.clientX, event.clientY)
      if (found) open(found.id, found.rect)
    }
    let frame = 0
    let last: MouseEvent | null = null
    const onMove = (event: MouseEvent) => {
      last = event
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (!last) return
        root.classList.toggle('reader-hl-hover', !last.buttons && hit(last.clientX, last.clientY) !== null)
      })
    }
    root.addEventListener('click', onClick)
    root.addEventListener('mousemove', onMove)
    return () => {
      cancelAnimationFrame(frame)
      root.removeEventListener('click', onClick)
      root.removeEventListener('mousemove', onMove)
      root.classList.remove('reader-hl-hover')
    }
  }, [getRoot, viewer, hit, open, layoutKey])

  const shown = paused ? [] : items.filter((item) => spots.has(item.id))

  return (
    <>
      <div ref={layer} className="reader-hl-layer">
        {shown.map((item) => {
          const rects = spots.get(item.id) as Rect[]
          const first = rects[0]
          const last = rects[rects.length - 1]
          const noted = item.note !== ''
          return (
            <span key={item.id}>
              <button
                type="button"
                className="reader-hl-proxy"
                style={{ left: first.left, top: first.top, width: first.width, height: first.height }}
                aria-label={`${noted ? 'Highlight with a note' : 'Highlight'}: ${quoteLine(item.quote, 60)}`}
                aria-haspopup="dialog"
                onClick={() => open(item.id, first)}
              />
              {noted && (
                <span className="reader-hl-note" data-color={item.color} style={{ left: last.left + last.width, top: last.top }} aria-hidden="true">
                  <NotebookText className="size-2.5" />
                </span>
              )}
            </span>
          )
        })}
      </div>

      <Popover.Root open={activeItem !== null} onOpenChange={(next) => { if (!next) setActive(null) }}>
        <Popover.Anchor virtualRef={anchor} />
        <Popover.Portal>
          <Popover.Content
            side="bottom"
            align="center"
            sideOffset={8}
            collisionPadding={12}
            aria-labelledby={titleId}
            onCloseAutoFocus={(event) => {
              // back to the highlight it was opened from, when that was the keyboard
              const from = opener.current
              opener.current = null
              if (from?.isConnected) {
                event.preventDefault()
                from.focus()
              }
            }}
            className="z-50 w-72 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-[0_20px_50px_-12px_rgb(0_0_0/0.35)] outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none"
          >
            {activeItem && active && (
              <>
                <h2 id={titleId} className="font-display text-xl font-medium leading-tight">Highlight</h2>
                <p className="mb-3 mt-1 line-clamp-2 text-sm leading-relaxed text-muted-foreground">“{quoteLine(activeItem.quote, 140)}”</p>
                <AnnotationEditor
                  key={active.key}
                  item={activeItem}
                  focusNote={active.note}
                  onChange={(patch) => annotations.update(activeItem.id, patch)}
                  onDelete={() => {
                    setActive(null)
                    annotations.remove(activeItem.id)
                  }}
                  onDone={() => setActive(null)}
                />
              </>
            )}
            <Popover.Arrow className="fill-popover" />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      {toolbarOpen && picked && (
        <SelectionToolbar
          viewer={viewer}
          box={picked.box}
          problem={viewer === 'learner' ? picked.problem : null}
          signInHref={annotations.signInHref}
          onColor={(color) => highlight(color, false)}
          onNote={() => highlight('yellow', true)}
          onCopy={copy}
          onDismiss={() => {
            dismissed.current = true
            setPicked(null)
          }}
        />
      )}

      <BookmarkNotice message={annotations.notice} className={cn(noticeClassName)} />
    </>
  )
}
