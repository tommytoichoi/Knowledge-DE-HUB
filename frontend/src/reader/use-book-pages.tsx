import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { anchorToPage, pageToAnchor } from './anchors'
import { ChapterFlow } from './chapter-content'
import { paginateChapter, stubPage } from './paginate'
import { MARGIN_PX, type ReadingSettings } from './reading-settings'
import type { ContentAnchor, Page, PageGeometry } from './types'
import type { Chapter, Note } from '@/features/content/types'

/** Page size for a reading stage of `w × h` px. Two-page spread when there is room. */
export function computeGeometry(
  w: number,
  h: number,
  margins: ReadingSettings['margins'],
): PageGeometry | null {
  if (w < 200 || h < 200) return null
  const availW = w - (w >= 720 ? 120 : 16) // room for the turn buttons
  const availH = h - 20
  const spread = availW >= 800
  let pageH = Math.min(availH, 1080)
  let pageW: number
  if (spread) {
    pageW = Math.min(availW / 2, pageH * 0.74, 680)
    if (pageW < pageH * 0.6) pageH = pageW / 0.6
  } else {
    pageW = Math.min(availW, 700)
    pageH = Math.min(pageH, pageW * 1.9)
  }
  pageW = Math.floor(pageW)
  pageH = Math.floor(pageH)
  const padX = Math.round(Math.min(MARGIN_PX[margins], pageW * 0.11))
  const padTop = pageH < 520 ? 40 : 52
  const padBottom = pageH < 520 ? 40 : 50
  return {
    spread,
    pageW,
    pageH,
    padX,
    padTop,
    contentW: pageW - 2 * padX,
    contentH: pageH - padTop - padBottom,
  }
}

/**
 * Pagination for a whole book (RDR-01): renders every written chapter in a hidden column
 * that has the page's text width, measures it and cuts it into pages. Re-runs on a new
 * page size, new typography or when web fonts finish loading. Unwritten chapters get one
 * title page each, so the whole book can be flipped through.
 *
 * Render `measurer` somewhere inside the element that carries the reading CSS variables.
 */
export function useBookPages(
  chapters: Chapter[],
  notes: Record<string, Note>,
  geometry: PageGeometry | null,
  typography: string,
  chapterOffset = 0,
  sourceMapping = false,
) {
  const flows = useRef(new Map<string, HTMLElement>())
  const [pages, setPages] = useState<Page[]>([])
  const [fontsTick, setFontsTick] = useState(0)

  useEffect(() => {
    const fonts = document.fonts
    if (!fonts) return
    let alive = true
    const bump = () => alive && setFontsTick((t) => t + 1)
    fonts.ready.then(bump)
    fonts.addEventListener('loadingdone', bump)
    return () => {
      alive = false
      fonts.removeEventListener('loadingdone', bump)
    }
  }, [])

  const contentW = geometry?.contentW ?? 0
  const contentH = geometry?.contentH ?? 0

  useLayoutEffect(() => {
    if (!contentW || !contentH) return
    const out: Page[] = []
    chapters.forEach((c, i) => {
      const el = flows.current.get(c.slug)
      out.push(
        ...(el
          ? paginateChapter(el, c.slug, i + chapterOffset, contentH, sourceMapping ? notes[c.slug]?.body : undefined)
          : [stubPage(c.slug, i + chapterOffset)]),
      )
    })
    setPages(out)
  }, [
    chapters,
    notes,
    contentW,
    contentH,
    typography,
    fontsTick,
    chapterOffset,
    sourceMapping,
  ])

  const refs = useMemo(() => {
    const map: Record<string, (el: HTMLDivElement | null) => void> = {}
    for (const c of chapters) {
      map[c.slug] = (el) => {
        if (el) flows.current.set(c.slug, el)
        else flows.current.delete(c.slug)
      }
    }
    return map
  }, [chapters])

  const measurer: ReactNode = contentW ? (
    <div
      aria-hidden="true"
      className="reader-measure"
      style={{ width: contentW }}
    >
      {chapters.map((c, i) =>
        notes[c.slug] ? (
          <ChapterFlow
            key={c.slug}
            slug={c.slug}
            index={i + chapterOffset}
            note={notes[c.slug]}
            flowRef={refs[c.slug]}
            sourceMapping={sourceMapping}
          />
        ) : null,
      )}
    </div>
  ) : null

  const toPage = useCallback(
    (anchor: ContentAnchor) => anchorToPage(pages, anchor),
    [pages],
  )
  const toAnchor = useCallback(
    (page: number) => pageToAnchor(pages, page),
    [pages],
  )

  return { pages, measurer, anchorToPage: toPage, pageToAnchor: toAnchor }
}
