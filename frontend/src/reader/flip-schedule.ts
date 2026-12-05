/**
 * Timing plans for page turns (RDR-02).
 *
 * A plan is a list of leaves that turn one after another, in page order. Each leaf moves the
 * book from view `lo` to view `hi` (forward) or back. Start times and durations are in ms.
 * Leaves always finish in the order they started, so a later page never passes an earlier one.
 */

export interface PlannedLeaf {
  lo: number
  hi: number
  start: number
  dur: number
  /** Number of bending segments: more = rounder paper curl, more DOM. */
  segs: number
}

export const SINGLE_FLIP_MS = 760
/** Jumps further than this many leaves riffle through the stack. */
const RIFFLE_FROM = 20
/** Max leaves drawn in the fast middle of a riffle (more pages are grouped per leaf). */
const RIFFLE_MAX_LEAVES = 26

const segsFor = (dur: number) => (dur >= 600 ? 7 : dur >= 420 ? 5 : dur >= 280 ? 3 : 1)

function steps(from: number, to: number, sizes: number[]): { lo: number; hi: number }[] {
  const dir = Math.sign(to - from)
  let v = from
  return sizes.map((n) => {
    const a = v
    v += dir * n
    return dir > 0 ? { lo: a, hi: v } : { lo: v, hi: a }
  })
}

function keepOrder(plan: PlannedLeaf[]): PlannedLeaf[] {
  for (let i = 1; i < plan.length; i++) {
    const prevEnd = plan[i - 1].start + plan[i - 1].dur
    if (plan[i].start + plan[i].dur < prevEnd + 12) plan[i].dur = prevEnd + 12 - plan[i].start
  }
  // Curl (multi-segment leaves) only where the eye can follow it: short jumps and the first
  // leaves of a long one. Fast leaves stay flat — cheaper, and a blur either way.
  plan.forEach((p, i) => (p.segs = plan.length <= 6 || i < 2 || i >= plan.length - 2 ? Math.min(3, segsFor(p.dur)) : 1))
  return plan
}

/** One ordinary page turn (button, key, click). */
export function planTurn(from: number, to: number): PlannedLeaf[] {
  return [{ ...steps(from, to, [Math.abs(to - from)])[0], start: 0, dur: SINGLE_FLIP_MS, segs: segsFor(SINGLE_FLIP_MS) }]
}

/**
 * Jump across many views (TOC, scrubber): pages turn one after another, accelerating
 * (ease-in), whole jump ≤ ~1.5 s. Far jumps riffle through the stack, then slow down for the
 * last few pages so the reader sees where they land.
 */
export function planJump(from: number, to: number): PlannedLeaf[] {
  const n = Math.abs(to - from)
  if (n === 0) return []
  if (n === 1) return planTurn(from, to)

  if (n <= RIFFLE_FROM) {
    const total = Math.min(1500, 820 + 45 * n)
    const dFirst = n <= 3 ? 640 : 560
    const dLast = n <= 3 ? 520 : Math.max(260, 420 - 12 * n)
    const span = total - dLast
    const plan = steps(from, to, Array(n).fill(1)).map((s, i) => {
      const u = i / (n - 1)
      return {
        ...s,
        // ease-out start times = shrinking gaps = each page turns sooner than the last
        start: Math.round(span * (1 - (1 - u) ** 2.2)),
        dur: Math.round(dFirst + (dLast - dFirst) * u),
        segs: 1,
      }
    })
    return keepOrder(plan)
  }

  // Riffle: one slow first leaf, a fast stream, then 4 decelerating final leaves.
  const tail = 4
  const middle = n - tail - 1
  const groups = Math.min(middle, RIFFLE_MAX_LEAVES)
  const sizes = [1]
  for (let g = 0; g < groups; g++) {
    sizes.push(Math.floor(((g + 1) * middle) / groups) - Math.floor((g * middle) / groups))
  }
  sizes.push(...Array(tail).fill(1))
  const tailStart = [700, 790, 900, 1040]
  const tailDur = [300, 340, 400, 460]
  const plan = steps(from, to, sizes).map((s, i) => {
    if (i === 0) return { ...s, start: 0, dur: 360, segs: 1 }
    if (i <= groups) {
      const u = (i - 1) / Math.max(1, groups - 1)
      return { ...s, start: Math.round(110 + 540 * u ** 0.9), dur: 280, segs: 1 }
    }
    const k = i - groups - 1
    return { ...s, start: tailStart[k], dur: tailDur[k], segs: 1 }
  })
  return keepOrder(plan)
}

// ── Easing ─────────────────────────────────────────────────────────────
export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3
