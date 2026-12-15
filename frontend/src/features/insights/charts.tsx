// Hand-written SVG charts for the insights dashboard (no chart library).
// Rules they follow: one hue for one series, thin marks, a recessive grid,
// text in the theme's text colours, a hover layer, and a table view of the same numbers.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { dayLabel, labelIndexes, longDayLabel, planSlices, share, type PlanSlice } from './format'
import type { InsightsPlan } from './types'

const HEIGHT = 190
const MARGIN = { top: 10, right: 12, bottom: 24, left: 44 }
const SERIES = 'var(--chart-1)'

/** The width of an element, kept up to date, so the SVG is drawn at real pixel size. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

export interface TrendPoint {
  date: string
  value: number
}

interface TrendChartProps {
  /** Accessible name, e.g. "Time read per day". */
  label: string
  points: TrendPoint[]
  /** line: a continuous measure; bars: a count per day. */
  kind: 'line' | 'bars'
  max: number
  ticks: number[]
  tickLabel: (value: number) => string
  /** The value as written in the tooltip, e.g. "12m 30s" or "3 readers". */
  valueLabel: (value: number) => string
}

/** A bar with a rounded top that stands on the baseline. */
function barPath(x: number, y: number, width: number, height: number): string {
  const r = Math.min(4, width / 2, height)
  return `M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + height}Z`
}

export function TrendChart({ label, points, kind, max, ticks, tickLabel, valueLabel }: TrendChartProps) {
  const [ref, width] = useWidth()
  const [active, setActive] = useState<number | null>(null)
  const count = points.length
  const plotWidth = Math.max(0, width - MARGIN.left - MARGIN.right)
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom
  const baseline = MARGIN.top + plotHeight
  const band = count > 0 ? plotWidth / count : 0

  const x = (index: number) =>
    kind === 'bars'
      ? MARGIN.left + band * (index + 0.5)
      : MARGIN.left + (count > 1 ? (index / (count - 1)) * plotWidth : plotWidth / 2)
  const y = (value: number) => baseline - (max > 0 ? value / max : 0) * plotHeight

  const indexAt = (clientX: number, box: DOMRect) => {
    const offset = clientX - box.left - MARGIN.left
    const raw = kind === 'bars' ? Math.floor(offset / band) : Math.round((offset / plotWidth) * (count - 1))
    return Math.min(count - 1, Math.max(0, raw))
  }
  const onPointer = (event: PointerEvent<HTMLDivElement>) => {
    if (count > 0 && plotWidth > 0) setActive(indexAt(event.clientX, event.currentTarget.getBoundingClientRect()))
  }
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (count === 0) return
    const from = active ?? (event.key === 'ArrowLeft' ? count : -1)
    const next =
      event.key === 'ArrowRight' ? Math.min(count - 1, from + 1)
      : event.key === 'ArrowLeft' ? Math.max(0, from - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? count - 1
      : event.key === 'Escape' ? null
      : undefined
    if (next === undefined) return
    event.preventDefault()
    setActive(next)
  }

  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)},${y(point.value).toFixed(1)}`).join('')
  const barWidth = Math.max(1, Math.min(24, band - 2))
  const hovered = active !== null && active < count ? points[active] : null
  const hoveredX = active !== null ? x(active) : 0

  return (
    <div
      ref={ref}
      role="group"
      aria-label={`${label}. Use the left and right arrow keys to read each day.`}
      tabIndex={0}
      className="relative touch-pan-y rounded-lg outline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
      style={{ height: HEIGHT }}
      onPointerMove={onPointer}
      onPointerDown={onPointer}
      onPointerLeave={() => setActive(null)}
      onKeyDown={onKey}
      onBlur={() => setActive(null)}
    >
      {width > 0 && (
        <svg width={width} height={HEIGHT} aria-hidden="true" className="block">
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)} stroke="var(--border)" strokeWidth={1} />
              <text x={MARGIN.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--muted-foreground)">
                {tickLabel(tick)}
              </text>
            </g>
          ))}
          {labelIndexes(count, Math.floor(plotWidth / 72)).map((index) => (
            <text
              key={index}
              x={x(index)}
              y={HEIGHT - 6}
              fontSize={11}
              fill="var(--muted-foreground)"
              textAnchor={count > 1 && index === count - 1 ? 'end' : index === 0 && kind === 'line' && count > 1 ? 'start' : 'middle'}
            >
              {dayLabel(points[index].date)}
            </text>
          ))}

          {kind === 'bars' && hovered && (
            <rect x={hoveredX - band / 2} y={MARGIN.top} width={band} height={plotHeight} fill="var(--muted)" opacity={0.7} />
          )}
          {kind === 'bars' &&
            points.map((point, index) =>
              point.value > 0 ? (
                <path
                  key={point.date}
                  d={barPath(x(index) - barWidth / 2, y(point.value), barWidth, baseline - y(point.value))}
                  fill={SERIES}
                />
              ) : null,
            )}

          {kind === 'line' && count > 1 && (
            <>
              <path d={`${line}L${x(count - 1).toFixed(1)},${baseline}L${x(0).toFixed(1)},${baseline}Z`} fill={SERIES} opacity={0.1} />
              <path d={line} fill="none" stroke={SERIES} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            </>
          )}
          {kind === 'line' && count === 1 && <circle cx={x(0)} cy={y(points[0].value)} r={4} fill={SERIES} />}
          {kind === 'line' && hovered && (
            <>
              <line x1={hoveredX} x2={hoveredX} y1={MARGIN.top} y2={baseline} stroke="var(--muted-foreground)" strokeWidth={1} />
              <circle cx={hoveredX} cy={y(hovered.value)} r={4.5} fill={SERIES} stroke="var(--card)" strokeWidth={2} />
            </>
          )}
        </svg>
      )}

      {hovered && (
        <div
          className="pointer-events-none absolute top-1 z-10 whitespace-nowrap rounded-lg border bg-background px-3 py-2 text-xs shadow-sm"
          style={hoveredX > width / 2 ? { right: width - hoveredX + 12 } : { left: hoveredX + 12 }}
        >
          <p className="text-muted-foreground">{longDayLabel(hovered.date)}</p>
          <p className="mt-0.5 text-sm font-medium text-foreground">{valueLabel(hovered.value)}</p>
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {hovered ? `${longDayLabel(hovered.date)}: ${valueLabel(hovered.value)}` : ''}
      </p>
    </div>
  )
}

/** A chart with its title and a switch to read the same numbers as a table. */
export function ChartCard({
  title,
  caption,
  points,
  valueHeading,
  valueLabel,
  children,
}: {
  title: string
  caption: string
  points: TrendPoint[]
  valueHeading: string
  valueLabel: (value: number) => string
  children: ReactNode
}) {
  const [asTable, setAsTable] = useState(false)
  return (
    <section className="bento p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-medium">{title}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{caption}</p>
        </div>
        <button
          type="button"
          aria-pressed={asTable}
          onClick={() => setAsTable((value) => !value)}
          className="shrink-0 rounded-full border px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {asTable ? 'Chart' : 'Table'}
        </button>
      </div>
      {asTable ? (
        <div className="overflow-auto" style={{ height: HEIGHT }}>
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="py-1.5 font-medium">Day</th>
                <th scope="col" className="py-1.5 text-right font-medium">{valueHeading}</th>
              </tr>
            </thead>
            <tbody>
              {points.map((point) => (
                <tr key={point.date} className="border-t">
                  <td className="py-1.5">{longDayLabel(point.date)}</td>
                  <td className="py-1.5 text-right tabular-nums">{valueLabel(point.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}
    </section>
  )
}

/** A thin bar inside a table cell: the row's value against the largest row. */
export function InlineBar({ value, largest }: { value: number; largest: number }) {
  const percent = largest > 0 ? Math.max(2, (value / largest) * 100) : 0
  return (
    <span className="block h-1.5 w-full" aria-hidden="true">
      <span className="block h-full rounded-full" style={{ width: `${percent}%`, background: SERIES }} />
    </span>
  )
}

const PLAN_SLOTS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)']
const NEUTRAL = 'var(--muted-foreground)'
const sliceColor = (slice: PlanSlice) => (slice.slot === null ? NEUTRAL : PLAN_SLOTS[slice.slot])

/** Learners by plan: one thin segmented bar and a list that names every segment. */
export function PlanShare({ plans }: { plans: InsightsPlan[] }) {
  const slices = planSlices(plans)
  const total = slices.reduce((sum, slice) => sum + slice.users, 0)
  if (total === 0) return <p className="text-sm text-muted-foreground">No active learner accounts yet.</p>
  return (
    <div>
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {slices
          .filter((slice) => slice.users > 0)
          .map((slice) => (
            <span
              key={slice.key}
              title={`${slice.label}: ${slice.users} (${share(slice.users, total)})`}
              style={{ flexGrow: slice.users, background: sliceColor(slice), opacity: slice.faded ? 0.45 : 1 }}
              className="min-w-1 basis-0"
            />
          ))}
      </div>
      <ul className="mt-4 space-y-2 text-sm">
        {slices.map((slice) => (
          <li key={slice.key} className="flex items-center gap-3">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: sliceColor(slice), opacity: slice.faded ? 0.45 : 1 }}
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1 truncate">{slice.label}</span>
            <span className="tabular-nums">{slice.users.toLocaleString('en-US')}</span>
            <span className="w-10 text-right tabular-nums text-muted-foreground">{share(slice.users, total)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
