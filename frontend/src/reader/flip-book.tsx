import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from 'react'
import { lastView } from './anchors'
import { easeInOutCubic, easeOutCubic, planJump, planTurn, SINGLE_FLIP_MS, type PlannedLeaf } from './flip-schedule'
import type { PageGeometry } from './types'

/*
 * FlipBook (RDR-02): pages that turn like paper, built with CSS 3D transforms.
 *
 * Why not a library: StPageFlip (`page-flip`) and its React wrapper have had no release since
 * 2022, drive the DOM themselves (fights React re-renders) and can't play our ordered,
 * accelerating multi-page jumps. Own code: ~one file, no dependency.
 *
 * How it works
 * - Two static pages show the open book. A turning page is a "leaf" above them: front = the
 *   page it leaves, back = the page it reveals. A leaf is split into a chain of vertical
 *   segments; each segment rotates a little more than the one before, so the paper bends
 *   (curl) while it turns. Shading per segment + a shadow cast on the page below sell the 3D.
 * - All motion is written straight to `style.transform/opacity` in one requestAnimationFrame
 *   loop (compositor-only, 60 fps). React only re-renders when a leaf starts or lands.
 * - A jump plays a plan of leaves (see flip-schedule.ts) in order; leaves mount just before
 *   they start and unmount when they land, so even a 100-page riffle keeps a small DOM.
 */

/** What a face shows: a page index or one of the book's paper surfaces. */
export type FaceRef = number | 'cover-front' | 'cover-back' | 'blank' | 'back'
export type Side = 'left' | 'right' | 'single'

export interface FlipBookHandle {
  /** Turn one view forward (1) or back (-1). Rapid calls chain into a smooth sequence. */
  turn(dir: 1 | -1): void
  /** Go to a view: 'jump' plays the ordered multi-page flip, 'turn' a single leaf. */
  goTo(view: number, how?: 'turn' | 'jump'): void
}

interface Flight extends PlannedLeaf {
  key: string
  /** Progress 0 = leaf lies on the right, 1 = on the left. */
  from: number
  to: number
  ease: (t: number) => number
  /** Pointer-driven (drag / corner peek): progress follows `target`. */
  manual?: { p: number; target: number; dir: 1 | -1 }
}

interface Run {
  id: number
  flights: Flight[]
  /** Leaves start on the right and land on the left. */
  forward: boolean
  /** Frame timestamp the run started at (set by its first animation frame). */
  t0: number
}

interface LeafRefs {
  root: HTMLElement
  segs: HTMLElement[]
  front: HTMLElement[]
  back: HTMLElement[]
  gloss: HTMLElement[]
  castR: HTMLElement | null
  castL: HTMLElement | null
  pageW: number
  spread: boolean
  side: 'r' | 'l' | ''
}

interface Props {
  ref?: Ref<FlipBookHandle>
  pageCount: number
  geometry: PageGeometry
  view: number
  onSettle: (view: number) => void
  /**
   * A page is really being turned (a flip plays, or a hand drags a leaf), then false when
   * the book rests again. A corner that only lifts under the mouse is not a turn.
   */
  onTurningChange?: (turning: boolean) => void
  renderFace: (face: FaceRef, side: Side) => ReactNode
  reducedMotion: boolean
  label: string
}

const LOOKAHEAD = 2
const CURL_DEG = 38
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

/** View the book rests on once a (non-manual) run has played. */
function endView(r: Run): number {
  const last = r.flights[r.flights.length - 1]
  return last.to === 1 ? last.hi : last.lo
}

const toFlights = (plan: PlannedLeaf[], forward: boolean, id: number): Flight[] =>
  plan.map((p, i) => ({ ...p, key: `${id}-${i}`, from: forward ? 0 : 1, to: forward ? 1 : 0, ease: easeInOutCubic }))

/** Time since a run started, in the rAF clock (0 before its first frame). */
const elapsed = (r: Run, now: number) => (Number.isNaN(r.t0) ? 0 : now - r.t0)

function progressOf(f: Flight, t: number): number {
  if (f.manual) return f.manual.p
  const u = clamp((t - f.start) / f.dur, 0, 1)
  return f.from + (f.to - f.from) * f.ease(u)
}

/**
 * Pose of a leaf: rotation (deg) of every segment for progress p. The outer segments lead the
 * inner ones in the direction of motion, so the paper bends while it turns (curl).
 */
function pose(p: number, S: number, dir: number): number[] {
  const theta = p * 180
  const bend = S > 1 ? CURL_DEG * Math.sin(Math.PI * p) : 0
  return Array.from({ length: S }, (_, i) => clamp(theta + dir * bend * (S > 1 ? i / (S - 1) : 0), 0, 180))
}

/** Horizontal position of the leaf's outer edge, relative to the spine (perspective ignored). */
const edgeX = (phis: number[], pageW: number) =>
  phis.reduce((x, phi) => x + (pageW / phis.length) * Math.cos((phi * Math.PI) / 180), 0)

/** Progress at which the outer edge sits at `x` (relative to the spine). */
function progressForEdge(x: number, pageW: number, S: number, dir: number): number {
  let lo = 0
  let hi = 1
  for (let k = 0; k < 22; k++) {
    const mid = (lo + hi) / 2
    if (edgeX(pose(mid, S, dir), pageW) > x) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

/** Write one leaf's pose for progress p. Compositor-only properties. */
function applyLeaf(r: LeafRefs, f: Flight, p: number) {
  const S = r.segs.length
  const dir = f.manual ? f.manual.dir : Math.sign(f.to - f.from) || 1
  const phis = pose(p, S, dir)
  // light comes from the reader: a face darkens as it turns edge-on. Shade is interpolated
  // across segment joints (two gradient overlays per face), so the bend looks smooth.
  const front = phis.map((phi) => (1 - Math.cos((phi * Math.PI) / 180)) * 0.3)
  const back = phis.map((phi) => (1 + Math.cos((phi * Math.PI) / 180)) * 0.27)
  const joint = (v: number[], j: number) => (j <= 0 ? v[0] : j >= S ? v[S - 1] : (v[j - 1] + v[j]) / 2)
  let prev = 0
  for (let i = 0; i < S; i++) {
    const phi = phis[i]
    r.segs[i].style.transform = `rotateY(${(prev - phi).toFixed(3)}deg)`
    r.front[2 * i].style.opacity = joint(front, i).toFixed(3)
    r.front[2 * i + 1].style.opacity = joint(front, i + 1).toFixed(3)
    // back faces are mirrored: their left edge is the outer side
    r.back[2 * i].style.opacity = joint(back, i + 1).toFixed(3)
    r.back[2 * i + 1].style.opacity = joint(back, i).toFixed(3)
    if (i > 0) r.gloss[i - 1].style.opacity = clamp(Math.abs(phi - prev) / 18, 0, 1).toFixed(3)
    prev = phi
  }
  const x = edgeX(phis, r.pageW)
  const side = p < 0.5 ? 'r' : 'l'
  if (side !== r.side) {
    r.side = side
    // right stack: lower leaves (earlier pages) on top; left stack: later pages on top
    r.root.style.zIndex = String(side === 'r' ? 5000 - f.lo : 5000 + f.lo)
  }
  const lift = Math.sin(Math.PI * p)
  if (r.castR) {
    r.castR.style.opacity = x >= 0 ? (lift * 0.95).toFixed(3) : '0'
    r.castR.style.transform = `translateX(${Math.max(0, x).toFixed(1)}px) scaleX(${(0.2 + lift).toFixed(3)})`
  }
  if (r.castL) {
    r.castL.style.opacity = x < 0 ? (lift * 0.95).toFixed(3) : '0'
    r.castL.style.transform = `translateX(${Math.min(0, x).toFixed(1)}px) scaleX(${(0.2 + lift).toFixed(3)})`
  }
  // single page: the turned page leaves the stage instead of landing on a left page
  if (!r.spread) r.root.style.opacity = p > 0.55 ? clamp(1 - (p - 0.55) / 0.4, 0, 1).toFixed(3) : '1'
}

export function FlipBook({ ref, pageCount, geometry, view, onSettle, onTurningChange, renderFace, reducedMotion, label }: Props) {
  const { spread, pageW, pageH } = geometry
  const spineX = spread ? pageW : 0
  const maxView = lastView(pageCount, spread)

  const [run, setRun] = useState<Run | null>(null)
  const [counts, setCounts] = useState({ started: 0, finished: 0 })
  const [fadeKey, setFadeKey] = useState(0)

  const runRef = useRef<Run | null>(null)
  const countsRef = useRef(counts)
  const settledRef = useRef(view)
  const rafRef = useRef(0)
  /** Timestamp of the last animation frame (all timing uses the rAF clock). */
  const frameRef = useRef(0)
  const leaves = useRef(new Map<string, LeafRefs>())
  const runSeq = useRef(0)
  const bookRef = useRef<HTMLDivElement>(null)
  const onSettleRef = useRef(onSettle)
  const onTurningRef = useRef(onTurningChange)
  const turningRef = useRef(false)

  useLayoutEffect(() => {
    onSettleRef.current = onSettle
    onTurningRef.current = onTurningChange
  })

  const setTurning = useCallback((turning: boolean) => {
    if (turningRef.current === turning) return
    turningRef.current = turning
    onTurningRef.current?.(turning)
  }, [])
  useLayoutEffect(() => {
    if (!runRef.current) settledRef.current = view
  }, [view])

  const finish = useCallback((r: Run) => {
    cancelAnimationFrame(rafRef.current)
    const end = endView(r)
    runRef.current = null
    settledRef.current = end
    countsRef.current = { started: 0, finished: 0 }
    setRun(null)
    setCounts(countsRef.current)
    onSettleRef.current(end)
    setTurning(false)
  }, [setTurning])

  const tick = useCallback((now: number) => {
    const r = runRef.current
    if (!r) return
    frameRef.current = now
    if (Number.isNaN(r.t0)) r.t0 = now
    const t = now - r.t0
    let started = 0
    let finished = 0
    r.flights.forEach((f, i) => {
      if (f.manual) f.manual.p += (f.manual.target - f.manual.p) * 0.32
      if (f.manual || t >= f.start) started = i + 1
      if (!f.manual && t >= f.start + f.dur) finished = i + 1
      const el = leaves.current.get(f.key)
      if (el) applyLeaf(el, f, progressOf(f, t))
    })
    if (started !== countsRef.current.started || finished !== countsRef.current.finished) {
      countsRef.current = { started, finished }
      setCounts(countsRef.current)
    }
    if (finished === r.flights.length) finish(r)
    else rafRef.current = requestAnimationFrame(tick)
  }, [finish])

  const startRun = useCallback(
    (flights: Flight[], forward: boolean) => {
      const r: Run = { id: ++runSeq.current, flights, forward, t0: Number.NaN }
      runRef.current = r
      countsRef.current = { started: 0, finished: 0 }
      setRun(r)
      setCounts(countsRef.current)
      cancelAnimationFrame(rafRef.current)
      rafRef.current = requestAnimationFrame(tick)
      if (!flights.some((f) => f.manual)) setTurning(true)
    },
    [tick, setTurning],
  )

  const goTo = useCallback(
    (target: number, how: 'turn' | 'jump' = 'jump') => {
      let from = settledRef.current
      const current = runRef.current
      if (current) {
        if (current.flights.some((f) => f.manual)) return // a hand is on the page
        from = endView(current)
        finish(current) // fast-forward whatever is playing
      }
      const to = clamp(target, 0, maxView)
      if (to === from) return
      if (reducedMotion) {
        settledRef.current = to
        setFadeKey((k) => k + 1)
        onSettleRef.current(to)
        return
      }
      const forward = to > from
      startRun(toFlights(how === 'turn' ? planTurn(from, to) : planJump(from, to), forward, runSeq.current + 1), forward)
    },
    [finish, maxView, reducedMotion, startRun],
  )

  const turn = useCallback(
    (dir: 1 | -1) => {
      const r = runRef.current
      // Rapid presses: queue another leaf behind the one in flight instead of cutting it short.
      if (r && !r.flights.some((f) => f.manual) && r.forward === dir > 0 && !reducedMotion) {
        const last = r.flights[r.flights.length - 1]
        const lo = dir > 0 ? last.hi : last.lo - 1
        const hi = dir > 0 ? last.hi + 1 : last.lo
        if (lo < 0 || hi > maxView) return
        const t = elapsed(r, frameRef.current)
        const start = Math.max(t, last.start + 150)
        const dur = Math.max(SINGLE_FLIP_MS * 0.8, last.start + last.dur + 40 - start)
        const f: Flight = { lo, hi, start, dur, segs: 7, key: `${r.id}-${r.flights.length}`, from: dir > 0 ? 0 : 1, to: dir > 0 ? 1 : 0, ease: easeInOutCubic }
        const next = { ...r, flights: [...r.flights, f] }
        runRef.current = next
        setRun(next)
        return
      }
      const base = r && !r.flights.some((f) => f.manual) ? endView(r) : settledRef.current
      goTo(base + dir, 'turn')
    },
    [goTo, maxView, reducedMotion],
  )

  useImperativeHandle(ref, () => ({ turn, goTo }), [turn, goTo])

  // Page size or count changed (resize, new settings): drop any animation, the parent re-anchors.
  useLayoutEffect(() => {
    const r = runRef.current
    if (!r) return
    cancelAnimationFrame(rafRef.current)
    runRef.current = null
    countsRef.current = { started: 0, finished: 0 }
    setRun(null)
    setCounts(countsRef.current)
    setTurning(false)
  }, [pageW, pageH, spread, pageCount, setTurning])

  useEffect(() => () => cancelAnimationFrame(rafRef.current), [])

  // ── Pointer: drag / swipe / click / corner peek ─────────────────────────
  const gesture = useRef<{
    id: number
    x0: number
    side: 'l' | 'r'
    dragging: boolean
    touch: boolean
    samples: [number, number][]
  } | null>(null)

  const edge = clamp(pageW * 0.14, 44, 96)

  const zoneAt = (clientX: number, touch: boolean): 'l' | 'r' | null => {
    const rect = bookRef.current?.getBoundingClientRect()
    if (!rect) return null
    const scale = rect.width / (spread ? pageW * 2 : pageW)
    const x = (clientX - rect.left) / scale
    if (touch) return x > (spread ? spineX : pageW / 2) ? 'r' : 'l'
    if (x > (spread ? pageW * 2 : pageW) - edge) return 'r'
    if (x < edge) return 'l'
    return null
  }

  const canGo = (side: 'l' | 'r') => (side === 'r' ? settledRef.current < maxView : settledRef.current > 0)

  /** Start a pointer-driven leaf (drag or peek). Returns false if not possible now. */
  const beginManual = (side: 'l' | 'r', target: number): boolean => {
    if (runRef.current || reducedMotion || !canGo(side)) return false
    const v = settledRef.current
    const forward = side === 'r'
    const id = runSeq.current + 1
    const f: Flight = {
      lo: forward ? v : v - 1,
      hi: forward ? v + 1 : v,
      start: 0,
      dur: 1,
      segs: 7,
      key: `${id}-0`,
      from: forward ? 0 : 1,
      to: forward ? 0 : 1,
      ease: easeOutCubic,
      manual: { p: forward ? 0 : 1, target, dir: forward ? 1 : -1 },
    }
    startRun([f], forward)
    return true
  }

  const manualFlight = () => runRef.current?.flights.find((f) => f.manual)

  /** Let go of a pointer-driven leaf: complete the turn or fall back. */
  const release = (complete: boolean) => {
    const r = runRef.current
    const f = manualFlight()
    if (!r || !f?.manual) return
    const p = f.manual.p
    const forward = f.manual.dir > 0
    const to = complete === forward ? 1 : 0
    f.from = p
    f.to = to
    f.start = elapsed(r, frameRef.current)
    f.dur = Math.max(160, 620 * Math.abs(to - p) + 120)
    f.manual = undefined
    if (complete) setTurning(true)
  }

  const progressFromPointer = (x: number, g: NonNullable<typeof gesture.current>) => {
    const rect = bookRef.current!.getBoundingClientRect()
    const scale = rect.width / (spread ? pageW * 2 : pageW)
    const pointer = (x - rect.left) / scale
    const start = (g.x0 - rect.left) / scale
    const spine = spineX
    const f = manualFlight()
    if (spread && f?.manual) {
      // keep the grabbed point of the paper under the pointer (the curled edge follows the hand)
      const grab = start - (spine + (g.side === 'r' ? pageW : -pageW))
      return progressForEdge(pointer - spine - grab, pageW, f.segs, f.manual.dir)
    }
    if (g.side === 'r') return clamp((start - pointer) / Math.max(40, start - spine + pageW), 0, 1)
    return 1 - clamp((pointer - start) / Math.max(40, spine + pageW - start), 0, 1)
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const touch = e.pointerType !== 'mouse'
    const side = zoneAt(e.clientX, touch)
    if (!side) return
    const peeking = manualFlight()
    if (runRef.current && !peeking) return
    gesture.current = { id: e.pointerId, x0: e.clientX, side, dragging: false, touch, samples: [[e.clientX, e.timeStamp]] }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (!touch) e.preventDefault() // no text selection while grabbing a corner
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    if (!g || g.id !== e.pointerId) {
      // hover peek: lift the corner a little under the mouse
      if (e.pointerType !== 'mouse' || e.buttons) return
      const side = zoneAt(e.clientX, false)
      const f = manualFlight()
      // A lifted corner re-renders the page under it: text selected on the open pages (a
      // highlight in the making, RDR-04) would be lost, so the corner stays down meanwhile.
      const selection = side && !runRef.current ? window.getSelection() : null
      const selecting = Boolean(selection && !selection.isCollapsed && bookRef.current?.contains(selection.anchorNode))
      if (side && !runRef.current && !selecting) beginManual(side, side === 'r' ? 0.045 : 0.955)
      else if (!side && f) release(false)
      return
    }
    g.samples.push([e.clientX, e.timeStamp])
    if (g.samples.length > 5) g.samples.shift()
    const dx = e.clientX - g.x0
    if (!g.dragging) {
      if (Math.abs(dx) < 6) return
      if (g.touch) g.side = dx < 0 ? 'r' : 'l' // swipe direction decides
      const f = manualFlight()
      if (f && (f.manual!.dir > 0) !== (g.side === 'r')) release(false)
      if (!manualFlight() && !beginManual(g.side, g.side === 'r' ? 0 : 1)) {
        gesture.current = null
        return
      }
      g.dragging = true
      setTurning(true)
    }
    const f = manualFlight()
    if (f?.manual) f.manual.target = progressFromPointer(e.clientX, g)
  }

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    if (!g || g.id !== e.pointerId) return
    gesture.current = null
    const f = manualFlight()
    if (!g.dragging) {
      // a click / tap on a page edge
      if (f) {
        if ((f.manual!.dir > 0) === (g.side === 'r')) release(true)
        else release(false)
        return
      }
      turn(g.side === 'r' ? 1 : -1)
      return
    }
    if (!f?.manual) return
    const [x1, t1] = g.samples[0]
    const [x2, t2] = g.samples[g.samples.length - 1]
    const v = (x2 - x1) / Math.max(1, t2 - t1) // px/ms, negative = moving left
    const forward = f.manual.dir > 0
    const moved = forward ? f.manual.target : 1 - f.manual.target // 0 = untouched, 1 = fully turned
    const fling = forward ? v < -0.35 : v > 0.35
    const back = forward ? v > 0.35 : v < -0.35
    release(!back && (fling || moved > 0.3))
  }

  const onPointerLeave = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && !gesture.current && manualFlight()) release(false)
  }

  // ── Render ─────────────────────────────────────────────────────────────
  const recto = (v: number): FaceRef => (spread ? (2 * v < pageCount ? 2 * v : 'cover-back') : v < pageCount ? v : 'blank')
  const verso = (v: number): FaceRef =>
    spread ? (v < 0 ? 'cover-front' : 2 * v + 1 < pageCount ? 2 * v + 1 : 'blank') : 'back'

  let L = view
  let R = view
  if (run) {
    const fl = run.flights
    const { started, finished } = counts
    if (run.forward) {
      R = started < fl.length ? fl[started].lo : fl[fl.length - 1].hi
      L = finished > 0 ? fl[finished - 1].hi : fl[0].lo
    } else {
      L = started < fl.length ? fl[started].hi : fl[fl.length - 1].lo
      R = finished > 0 ? fl[finished - 1].lo : fl[0].hi
    }
  }
  const mounted = run ? run.flights.slice(counts.finished, counts.started + LOOKAHEAD) : []

  // page-stack thickness at the outer edges (how much book is left on each side)
  const leftLeaves = L
  const rightLeaves = maxView - R
  const stack = (n: number) => Math.min(6, Math.ceil(n / 3))

  const register = useCallback((key: string, refs: LeafRefs | null) => {
    if (refs) {
      leaves.current.set(key, refs)
      const r = runRef.current
      const f = r?.flights.find((x) => x.key === key)
      if (r && f) applyLeaf(refs, f, progressOf(f, elapsed(r, frameRef.current)))
    } else leaves.current.delete(key)
  }, [])

  return (
    <div
      ref={bookRef}
      role="group"
      aria-roledescription="book"
      aria-label={label}
      className="reader-book relative select-text"
      data-spread={spread || undefined}
      style={{ width: spread ? pageW * 2 : pageW, height: pageH, touchAction: 'pan-y' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={onPointerLeave}
    >
      <div key={reducedMotion ? fadeKey : 0} className={reducedMotion ? 'reader-fade absolute inset-0' : 'absolute inset-0'}>
        {spread && (
          <div
            className="reader-static absolute top-0 left-0"
            data-stack={stack(leftLeaves)}
            data-side="left"
            style={{ width: pageW, height: pageH }}
          >
            {renderFace(verso(L - 1), 'left')}
          </div>
        )}
        <div
          className="reader-static absolute top-0"
          data-stack={stack(rightLeaves)}
          data-side={spread ? 'right' : 'single'}
          style={{ left: spineX, width: pageW, height: pageH }}
        >
          {renderFace(recto(R), spread ? 'right' : 'single')}
        </div>
      </div>

      {mounted.map((f) => (
        <Leaf
          key={f.key}
          flight={f}
          pageW={pageW}
          pageH={pageH}
          spineX={spineX}
          spread={spread}
          front={recto(f.lo)}
          back={verso(f.hi - 1)}
          renderFace={renderFace}
          register={register}
        />
      ))}

      {/* page-edge hot zones (mouse): cursor hint; events bubble to the book */}
      {!reducedMotion && (
        <>
          <div aria-hidden="true" className="reader-zone left-0" data-active={L > 0 || undefined} style={{ width: edge }} />
          <div
            aria-hidden="true"
            className="reader-zone right-0"
            data-active={R < maxView || undefined}
            style={{ width: edge }}
          />
        </>
      )}
    </div>
  )
}

interface LeafProps {
  flight: Flight
  pageW: number
  pageH: number
  spineX: number
  spread: boolean
  front: FaceRef
  back: FaceRef
  renderFace: (face: FaceRef, side: Side) => ReactNode
  register: (key: string, refs: LeafRefs | null) => void
}

const Leaf = memo(function Leaf({ flight, pageW, pageH, spineX, spread, front, back, renderFace, register }: LeafProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const S = flight.segs
  const segW = pageW / S

  useLayoutEffect(() => {
    const root = rootRef.current!
    const all = (sel: string) => Array.from(root.querySelectorAll<HTMLElement>(sel))
    register(flight.key, {
      root,
      segs: all('[data-seg]'),
      front: all('[data-shade="front"]'),
      back: all('[data-shade="back"]'),
      gloss: all('[data-gloss]'),
      castR: root.querySelector('[data-cast="r"]'),
      castL: root.querySelector('[data-cast="l"]'),
      pageW,
      spread,
      side: '',
    })
    return () => register(flight.key, null)
  }, [flight.key, pageW, spread, register])

  const frontFace = renderFace(front, spread ? 'right' : 'single')
  const backFace = renderFace(back, spread ? 'left' : 'single')

  let chain: ReactNode = null
  for (let i = S - 1; i >= 0; i--) {
    chain = (
      <div
        data-seg={i}
        className="reader-seg"
        style={{ left: i === 0 ? 0 : segW, width: segW + (i < S - 1 ? 1 : 0), height: pageH }}
      >
        <div className="reader-face">
          <div className="absolute top-0" style={{ left: -i * segW, width: pageW, height: pageH }}>
            {frontFace}
          </div>
          <div data-shade="front" className="reader-shade reader-shade-l" />
          <div data-shade="front" className="reader-shade reader-shade-r" />
          {i > 0 && <div data-gloss className="reader-gloss" />}
        </div>
        <div className="reader-face reader-face-back">
          <div className="absolute top-0" style={{ left: -(pageW - (i + 1) * segW), width: pageW, height: pageH }}>
            {backFace}
          </div>
          <div data-shade="back" className="reader-shade reader-shade-l" />
          <div data-shade="back" className="reader-shade reader-shade-r" />
        </div>
        {chain}
      </div>
    )
  }

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      className="reader-leaf"
      style={{
        left: spineX,
        width: pageW,
        height: pageH,
        perspective: Math.max(1700, pageW * 3.8),
        zIndex: 5000,
      }}
    >
      <div className="reader-cast-clip" style={{ left: 0, width: pageW }}>
        <div data-cast="r" className="reader-cast reader-cast-r" />
      </div>
      {spread && (
        <div className="reader-cast-clip" style={{ left: -pageW, width: pageW }}>
          <div data-cast="l" className="reader-cast reader-cast-l" />
        </div>
      )}
      {chain}
    </div>
  )
})
