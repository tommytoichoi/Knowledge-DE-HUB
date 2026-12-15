import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { RefreshCw } from 'lucide-react'
import { PageHeader } from '@/components/empty-state'
import { action, control, ErrorNotice, primaryAction } from '@/features/admin-content/components'
import { ChartCard, InlineBar, PlanShare, TrendChart } from '@/features/insights/charts'
import {
  dayLabel,
  daysBetween,
  formatCount,
  formatDuration,
  isDay,
  isStale,
  niceScale,
  presetPeriod,
  timeScale,
  todayIn,
} from '@/features/insights/format'
import { useInsights, useInsightsSync } from '@/features/insights/queries'
import type { Insights, Period } from '@/features/insights/types'
import { cn } from '@/lib/utils'

const PRESETS = [7, 30, 90]
const MAX_DAYS = 366
const STALE_AFTER_MS = 15 * 60_000

// Chart colours, checked with the dataviz palette validator against the card
// surface of each theme. Slot 1 is the single-series colour.
const PALETTE =
  '[--chart-1:#257de0] [--chart-2:#f47230] [--chart-3:#00b894] [--chart-4:#f2a600] ' +
  'dark:[--chart-1:#338ced] dark:[--chart-2:#e76624] dark:[--chart-3:#00a888] dark:[--chart-4:#d28e05]'

function plural(count: number, one: string, many = `${one}s`): string {
  return `${formatCount(count)} ${count === 1 ? one : many}`
}

/** "15 Dec, 10:42" in the reporting time zone. */
function momentLabel(iso: string, timeZone: string): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return 'unknown'
  return new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(at)
}

function periodProblem(from: string, to: string): string | null {
  if (!isDay(from) || !isDay(to)) return 'Pick both days.'
  if (from > to) return 'The first day must not be after the last day.'
  if (daysBetween(from, to) > MAX_DAYS) return `A period can be at most ${MAX_DAYS} days.`
  return null
}

export function AdminInsightsPage() {
  const [period, setPeriod] = useState<Period>({})
  // What is typed in the two date boxes before "Apply"; null shows the loaded period.
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [openedAt] = useState(() => Date.now())
  const query = useInsights(period)
  const sync = useInsightsSync()
  const data = query.data

  const timeZone = data?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  // "Now" is the moment the numbers arrived (or the page opened): rendering stays pure.
  const now = new Date(query.dataUpdatedAt || openedAt)
  const today = todayIn(timeZone, now)
  const shown = draft ?? { from: data?.from ?? '', to: data?.to ?? '' }
  const busy = query.isPlaceholderData || sync.isPending

  const choose = (next: Period) => {
    setDraft(null)
    setProblem(null)
    setPeriod(next)
  }
  const apply = (event: FormEvent) => {
    event.preventDefault()
    const found = periodProblem(shown.from, shown.to)
    setProblem(found)
    if (!found) choose({ from: shown.from, to: shown.to })
  }

  return (
    <div className={PALETTE}>
      <PageHeader eyebrow="Admin" title="Insights">
        <div className="flex flex-wrap items-center gap-3">
          {data && (
            <p className="text-sm text-muted-foreground">
              Data as of {momentLabel(data.syncedAt, data.timeZone)}
              {isStale(data.syncedAt, now, STALE_AFTER_MS) && ' · newer reading is not included yet'}
            </p>
          )}
          <button type="button" className={action} disabled={sync.isPending || !data} onClick={() => sync.mutate('incremental')}>
            <RefreshCw className={cn('size-4', sync.isPending && 'animate-spin')} aria-hidden="true" />
            {sync.isPending ? 'Updating…' : 'Refresh data'}
          </button>
        </div>
      </PageHeader>

      <div className="space-y-4">
        <section className="bento flex flex-wrap items-end gap-x-6 gap-y-4 p-4" aria-label="Period">
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((days) => {
              const preset = presetPeriod(days, today)
              const current = data !== undefined && !draft && data.from === preset.from && data.to === preset.to
              return (
                <button
                  key={days}
                  type="button"
                  aria-pressed={current}
                  className={current ? primaryAction : action}
                  onClick={() => choose(preset)}
                >
                  Last {days} days
                </button>
              )
            })}
          </div>
          <form className="flex flex-wrap items-end gap-3" onSubmit={apply} noValidate>
            <label className="text-xs font-medium text-muted-foreground">
              From
              <input
                type="date"
                className={cn(control, 'mt-1 w-40')}
                value={shown.from}
                max={shown.to || undefined}
                onChange={(event) => setDraft({ ...shown, from: event.target.value })}
              />
            </label>
            <label className="text-xs font-medium text-muted-foreground">
              To
              <input
                type="date"
                className={cn(control, 'mt-1 w-40')}
                value={shown.to}
                min={shown.from || undefined}
                onChange={(event) => setDraft({ ...shown, to: event.target.value })}
              />
            </label>
            <button type="submit" className={action} disabled={!draft}>
              Apply
            </button>
          </form>
          {problem && (
            <p role="alert" className="basis-full text-sm text-destructive">
              {problem}
            </p>
          )}
        </section>

        <ErrorNotice error={sync.error} retry={() => sync.mutate('incremental')} />
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />

        {query.isPending && <p className="bento p-6 text-sm text-muted-foreground">Loading the numbers…</p>}

        {data && !data.inSync && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/50 p-4 text-sm">
            <p className="max-w-prose">
              A book, chapter or account was deleted after its reading was counted, so some rows may show “(deleted …)”. Rebuilding
              reloads everything from the application database.
            </p>
            <button type="button" className={action} disabled={sync.isPending} onClick={() => sync.mutate('full')}>
              Rebuild
            </button>
          </div>
        )}

        {data && (
          <div className={cn('space-y-4 transition-opacity', busy && 'opacity-60')} aria-busy={busy}>
            <Dashboard data={data} />
          </div>
        )}
      </div>
    </div>
  )
}

function Tile({ label, value, caption }: { label: string; value: string; caption: string }) {
  return (
    <div className="bento p-5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 font-display text-3xl font-medium tracking-tight tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{caption}</p>
    </div>
  )
}

function Dashboard({ data }: { data: Insights }) {
  const { summary, daily } = data
  const series = (pick: (day: Insights['daily'][number]) => number) => daily.map((day) => ({ date: day.date, value: pick(day) }))
  const largest = (values: { value: number }[]) => values.reduce((most, point) => Math.max(most, point.value), 0)

  const seconds = series((day) => day.secondsRead)
  const time = timeScale(largest(seconds))
  const counts = [
    {
      title: 'Signed-in readers per day',
      caption: 'Learners who read that day',
      heading: 'Readers',
      points: series((day) => day.activeReaders),
      label: (value: number) => plural(value, 'reader'),
    },
    {
      title: 'Chapters completed per day',
      caption: 'A reader finishing a chapter',
      heading: 'Chapters',
      points: series((day) => day.chaptersCompleted),
      label: (value: number) => plural(value, 'chapter'),
    },
    {
      title: 'New sign-ups per day',
      caption: 'Learner accounts created that day',
      heading: 'Sign-ups',
      points: series((day) => day.newSignups),
      label: (value: number) => plural(value, 'sign-up'),
    },
  ]
  const days = daysBetween(data.from, data.to)
  const mostBookSeconds = data.topBooks.reduce((most, book) => Math.max(most, book.secondsRead), 0)
  const mostReaderSeconds = data.topReaders.reduce((most, reader) => Math.max(most, reader.secondsRead), 0)

  return (
    <>
      <p className="text-sm text-muted-foreground">
        {dayLabel(data.from)} – {dayLabel(data.to)} {data.to.slice(0, 4)} · {plural(days, 'day')} · days follow {data.timeZone}
      </p>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Tile label="Signed-in readers" value={formatCount(summary.activeReaders)} caption="learners who read at least once" />
        <Tile label="Guest visitors" value={formatCount(summary.guestVisitors)} caption="browsers reading without an account" />
        <Tile label="Time read" value={formatDuration(summary.secondsRead)} caption="learners and guests together" />
        <Tile label="Chapters completed" value={formatCount(summary.chaptersCompleted)} caption="each reader and chapter counted once" />
        <Tile label="New sign-ups" value={formatCount(summary.newSignups)} caption="learner accounts created in the period" />
      </div>

      <ChartCard
        title="Time read per day"
        caption="Learners and guests together"
        points={seconds}
        valueHeading="Time read"
        valueLabel={formatDuration}
      >
        <TrendChart
          label="Time read per day"
          kind="line"
          points={seconds}
          max={time.max}
          ticks={time.ticks}
          tickLabel={time.label}
          valueLabel={formatDuration}
        />
      </ChartCard>

      <div className="grid gap-4 lg:grid-cols-3">
        {counts.map((chart) => {
          const scale = niceScale(largest(chart.points), true)
          return (
            <ChartCard key={chart.title} title={chart.title} caption={chart.caption} points={chart.points} valueHeading={chart.heading} valueLabel={chart.label}>
              <TrendChart
                label={chart.title}
                kind="bars"
                points={chart.points}
                max={scale.max}
                ticks={scale.ticks}
                tickLabel={formatCount}
                valueLabel={chart.label}
              />
            </ChartCard>
          )
        })}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <RankTable
          title="Most read books"
          caption="Top 10 by time read"
          empty="Nobody read a book in this period."
          headings={['Book', 'Time read', 'Readers', 'Completed']}
          rows={data.topBooks.map((book) => ({
            key: book.bookId,
            name: book.slug ? (
              <Link to="/admin/books/$bookSlug" params={{ bookSlug: book.slug }} className="underline-offset-4 hover:underline">
                {book.title}
              </Link>
            ) : (
              book.title
            ),
            seconds: book.secondsRead,
            cells: [formatCount(book.readers), formatCount(book.chaptersCompleted)],
          }))}
          largest={mostBookSeconds}
        />
        <RankTable
          title="Top readers"
          caption="Signed-in learners, top 10 by time read"
          empty="No signed-in learner read in this period."
          headings={['Reader', 'Time read', 'Completed']}
          rows={data.topReaders.map((reader) => ({
            key: reader.userId,
            name: reader.name,
            seconds: reader.secondsRead,
            cells: [formatCount(reader.chaptersCompleted)],
          }))}
          largest={mostReaderSeconds}
        />
      </div>

      <section className="bento max-w-xl p-5">
        <h2 className="font-medium">Learners by plan</h2>
        <p className="mb-4 mt-0.5 text-xs text-muted-foreground">Active learner accounts as of the last refresh — not limited to the period</p>
        <PlanShare plans={data.plans} />
      </section>
    </>
  )
}

interface RankRow {
  key: string
  name: ReactNode
  seconds: number
  cells: string[]
}

function RankTable({
  title,
  caption,
  empty,
  headings,
  rows,
  largest,
}: {
  title: string
  caption: string
  empty: string
  headings: string[]
  rows: RankRow[]
  largest: number
}) {
  return (
    <section className="bento p-5">
      <h2 className="font-medium">{title}</h2>
      <p className="mb-3 mt-0.5 text-xs text-muted-foreground">{caption}</p>
      {rows.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                {headings.map((heading, index) => (
                  <th key={heading} scope="col" className={cn('py-2 font-medium', index > 1 && 'pl-4 text-right')}>
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="border-t">
                  <th scope="row" className="max-w-56 truncate py-2.5 pr-4 text-left font-normal">
                    {row.name}
                  </th>
                  <td className="w-2/5 py-2.5">
                    <span className="block whitespace-nowrap tabular-nums">{formatDuration(row.seconds)}</span>
                    <InlineBar value={row.seconds} largest={largest} />
                  </td>
                  {row.cells.map((cell, index) => (
                    <td key={index} className="py-2.5 pl-4 text-right tabular-nums">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
