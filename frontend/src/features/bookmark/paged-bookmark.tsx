import { useRef, useState } from 'react'
import { BookmarkNotice, BookmarkRibbon } from './bookmark-ribbon'
import { markTarget, ribbonPlacement, sideOfPage } from './ribbon-page'
import { ribbonState } from './ribbon-state'
import type { ReaderBookmark } from './types'
import { visiblePages } from '@/reader/anchors'
import type { ContentAnchor, Page, PageGeometry } from '@/reader/types'

interface Props {
  bookmark: ReaderBookmark
  pages: Page[]
  /** The settled view. */
  view: number
  /** The page in front of the reader in that view. */
  front: number
  geometry: PageGeometry
  /** A page turn is running. */
  turning: boolean
  /** Flip the book to a passage. */
  onGo: (anchor: ContentAnchor) => void
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

/**
 * Pages mode: the ribbon on the open book. Rendered next to the FlipBook (not inside it), in
 * a box of the book's size, so the turning leaves never carry it and the book's pointer
 * handlers never see it.
 *
 * It hangs from the top edge in the gutter beside the spine, where no text is printed: on
 * the marked page when that page is open, otherwise as a short end on the side of the spine
 * the marked page lies on (earlier pages left, later pages right). Without a bookmark the
 * pale end sits on the spine itself.
 */
export function PagedBookmark({ bookmark, pages, view, front, geometry, turning, onGo }: Props) {
  const { spread, pageW, pageH, padX } = geometry
  const rail = useRef<HTMLDivElement>(null)
  const [dragSide, setDragSide] = useState<'left' | 'right' | null>(null)
  const dropped = useRef(false)

  const visible = visiblePages(view, spread, pages.length)
  const placement = ribbonPlacement(pages, bookmark.anchor, view, spread)
  const target = (prefer?: 'left' | 'right') => markTarget(pages, visible, front, bookmark.canMark, prefer)
  const state = ribbonState({
    viewer: bookmark.viewer,
    ready: bookmark.ready,
    bookmark: placement.page >= 0 ? bookmark.item : null,
    onScreen: placement.where === 'here',
    canMarkHere: target() >= 0,
    layout: 'pages',
  })

  /** The page of the spread under the pointer, when a bookmark can go on it. */
  const sideAt = (clientX: number): 'left' | 'right' | null => {
    const book = rail.current?.parentElement
    if (!spread || !book) return null
    const rect = book.getBoundingClientRect()
    const side = clientX < rect.left + rect.width / 2 ? 'left' : 'right'
    const page = target(side)
    return page >= 0 && sideOfPage(page, true) === side ? side : null
  }

  const place = (clientX?: number) => {
    if (turning) return // the page in front of the reader is not settled yet
    const page = target(clientX === undefined ? undefined : (sideAt(clientX) ?? undefined))
    if (page < 0) return
    dropped.current = clientX !== undefined
    bookmark.place(pages[page].start)
  }

  const onDrag = (clientX: number | null) => {
    if (clientX !== null) setDragSide(sideAt(clientX))
    else if (dropped.current) {
      // keep the side it was dropped on until the placed bookmark is shown there
      dropped.current = false
      setTimeout(() => setDragSide(null), 350)
    } else setDragSide(null)
  }

  // Inside the gutter (padX wide, no text): the fabric keeps clear of the text column.
  const width = padX < 30 ? 14 : 18
  const side = dragSide ?? placement.side
  const spineX = spread ? pageW : 0
  const x = side === 'left' ? spineX - padX / 2 : side === 'spine' ? spineX : spineX + padX / 2

  return (
    <>
      <div ref={rail} className="reader-ribbon-rail" style={{ transform: `translateX(${x - width / 2}px)` }}>
        <BookmarkRibbon
          state={state}
          lengths={{ peek: 24, short: 42, long: Math.round(clamp(pageH * 0.36, 90, 260)) }}
          width={width}
          tucked={turning}
          place="page"
          chapterTitle={bookmark.item?.chapterTitle ?? ''}
          signInHref={bookmark.signInHref}
          onPlace={place}
          onGo={() => {
            if (bookmark.anchor) onGo(bookmark.anchor)
          }}
          onRemove={bookmark.remove}
          onDrag={onDrag}
        />
      </div>
      <BookmarkNotice message={bookmark.notice} className="reader-ribbon-notice absolute inset-x-0 bottom-2 text-center" />
    </>
  )
}
