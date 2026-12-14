import { useEffect, useRef, useState, type RefObject } from 'react'
import { BookmarkNotice, BookmarkRibbon } from './bookmark-ribbon'
import { ribbonState } from './ribbon-state'
import type { ReaderBookmark } from './types'
import type { ContentAnchor } from '@/reader/types'
import { useMediaQuery } from '@/reader/use-media-query'
import { anchorBlock, anchorTop, READING_LINE } from '@/reader/use-scroll-position'

/** "Scroll to this passage": a new `id` asks again for the same passage. */
export interface ScrollJump {
  anchor: ContentAnchor
  id: number
}

/**
 * Scroll mode: the ribbon as a control. It hangs from the top edge of the chapter card, in
 * the card's right margin where no text runs, and follows the reader down the page under
 * the top bar (`position: sticky`). Same states as on the book: place here / go to the
 * bookmark (plus "move here") / remove.
 */
export function ScrollBookmark({ bookmark, chapterSlug, onScreen, onPlace, onGo }: {
  bookmark: ReaderBookmark
  /** Chapter on screen. */
  chapterSlug: string
  /** The bookmarked block is on screen. */
  onScreen: boolean
  onPlace: () => void
  onGo: () => void
}) {
  const roomy = useMediaQuery('(min-width: 640px)')
  const state = ribbonState({
    viewer: bookmark.viewer,
    ready: bookmark.ready,
    bookmark: bookmark.item,
    onScreen,
    canMarkHere: bookmark.canMark(chapterSlug),
    layout: 'scroll',
  })
  return (
    <>
      <div className="reader-ribbon-sticky reader-chrome">
        <BookmarkRibbon
          state={state}
          lengths={{ peek: 24, short: 42, long: 84 }}
          width={roomy ? 18 : 14}
          place="passage"
          chapterTitle={bookmark.item?.chapterTitle ?? ''}
          signInHref={bookmark.signInHref}
          onPlace={() => onPlace()}
          onGo={onGo}
          onRemove={bookmark.remove}
        />
      </div>
      <BookmarkNotice message={bookmark.notice} className="fixed inset-x-0 bottom-4 z-40 text-center" />
    </>
  )
}

/**
 * Scroll mode, inside the chapter: a small ribbon marker in the margin beside the
 * bookmarked block, the "is that block on screen" answer for the control above, and the
 * scroll to it. Render it next to the element of `flowRef`, inside a `position: relative` box.
 *
 * Only blocks of `flowRef` are looked at (its direct children), never a hidden copy.
 */
export function ScrollBookmarkMark({ flowRef, anchor, jump, reducedMotion, onScreenChange }: {
  flowRef: RefObject<HTMLElement | null>
  /** The bookmark, when it is in this chapter. */
  anchor: ContentAnchor | null
  jump: ScrollJump | null
  reducedMotion: boolean
  onScreenChange: (onScreen: boolean) => void
}) {
  const [spot, setSpot] = useState<{ anchor: ContentAnchor; top: number; left: number; onScreen: boolean } | null>(null)
  const current = anchor && spot?.anchor === anchor ? spot : null
  const onScreen = current?.onScreen ?? false

  useEffect(() => {
    const flow = flowRef.current
    if (!flow || !anchor) return
    let frame = 0
    const measure = () => {
      frame = 0
      const found = anchorBlock(flow, anchor)
      const y = anchorTop(flow, anchor)
      if (!found || y === null) return
      const block = found.el.getBoundingClientRect()
      // in the coordinates of the box around the text column (the flow's offset parent)
      const top = Math.round(flow.offsetTop + y - flow.getBoundingClientRect().top)
      const left = flow.offsetLeft
      const visible = block.bottom > READING_LINE && block.top < window.innerHeight
      setSpot((s) => (s && s.anchor === anchor && s.top === top && s.left === left && s.onScreen === visible ? s : { anchor, top, left, onScreen: visible }))
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    schedule()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    const resized = new ResizeObserver(schedule) // images and fonts arriving late move the text
    resized.observe(flow)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      resized.disconnect()
    }
  }, [flowRef, anchor])

  useEffect(() => {
    onScreenChange(onScreen)
  }, [onScreen, onScreenChange])
  useEffect(() => () => onScreenChange(false), [onScreenChange])

  // Only a jump asked for while this chapter is on screen: a remount must not scroll again.
  const handled = useRef(jump?.id ?? 0)
  useEffect(() => {
    const flow = flowRef.current
    if (!jump || jump.id === handled.current || !flow) return
    handled.current = jump.id
    const y = anchorTop(flow, jump.anchor)
    if (y !== null) window.scrollTo({ top: Math.max(0, window.scrollY + y - READING_LINE), behavior: reducedMotion ? 'instant' : 'smooth' })
  }, [jump, flowRef, reducedMotion])

  return current ? <span aria-hidden="true" className="reader-ribbon-mark" style={{ top: current.top, left: current.left }} /> : null
}
