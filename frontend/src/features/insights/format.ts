// Pure helpers of the insights dashboard: no React, no DOM, so they are unit-tested directly.

const DAY_MS = 86_400_000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** "2026-11-10" as a UTC date: a calendar day, free of the browser's time zone. */
function parseDay(day: string): Date {
  return new Date(`${day}T00:00:00Z`)
}

export function isDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parseDay(value).getTime())
}

/** 90 → "1m 30s", 5400 → "1h 30m". Whole minutes above ten minutes. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  if (total < 60) return `${total}s`
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`
  const rest = total % 60
  return minutes < 10 && rest > 0 ? `${minutes}m ${rest}s` : `${minutes}m`
}

/** 1284 → "1,284", 12900 → "12.9K". */
export function formatCount(value: number): string {
  return Math.abs(value) < 10_000
    ? value.toLocaleString('en-US')
    : new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

/** "2026-11-10" → "10 Nov". */
export function dayLabel(day: string): string {
  const date = parseDay(day)
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`
}

/** "2026-11-10" → "Tue, 10 Nov 2026". */
export function longDayLabel(day: string): string {
  const date = parseDay(day)
  return `${WEEKDAYS[date.getUTCDay()]}, ${dayLabel(day)} ${date.getUTCFullYear()}`
}

export function addDays(day: string, amount: number): string {
  return new Date(parseDay(day).getTime() + amount * DAY_MS).toISOString().slice(0, 10)
}

/** The calendar day it is now in a time zone, e.g. "Asia/Ho_Chi_Minh". */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  // The Canadian English format is year-month-day.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** The last `days` days ending today. */
export function presetPeriod(days: number, today: string): { from: string; to: string } {
  return { from: addDays(today, -(days - 1)), to: today }
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / DAY_MS) + 1
}

/** true when the copy of the data is older than maxAgeMs (or its time is unreadable). */
export function isStale(syncedAt: string, now: Date, maxAgeMs: number): boolean {
  const at = new Date(syncedAt).getTime()
  return Number.isNaN(at) || now.getTime() - at > maxAgeMs
}

export interface Scale {
  /** Top of the axis: a round number at or above the largest value. */
  max: number
  ticks: number[]
}

/** A y-axis from 0 with at most six round ticks. */
export function niceScale(largest: number, wholeNumbers = false): Scale {
  const top = largest > 0 ? largest : 1
  const rough = top / 4
  const power = 10 ** Math.floor(Math.log10(rough))
  let step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power
  if (wholeNumbers) step = Math.max(1, Math.round(step))
  const max = Math.ceil(top / step - 1e-9) * step
  const ticks: number[] = []
  for (let tick = 0; tick <= max + step / 2; tick += step) ticks.push(Number(tick.toFixed(6)))
  return { max: Number(max.toFixed(6)), ticks }
}

export interface TimeScale extends Scale {
  /** Labels a tick (given in seconds) in the unit of the axis. */
  label: (seconds: number) => string
}

/** A y-axis for durations: seconds, minutes or hours, whichever keeps the ticks short. */
export function timeScale(largestSeconds: number): TimeScale {
  const [unit, suffix] = largestSeconds >= 7200 ? [3600, 'h'] : largestSeconds >= 120 ? [60, 'm'] : [1, 's']
  const scale = niceScale(largestSeconds / unit, unit === 1)
  return {
    max: scale.max * unit,
    ticks: scale.ticks.map((tick) => tick * unit),
    label: (seconds) => `${Number((seconds / unit).toFixed(2))}${suffix}`,
  }
}

/**
 * Indexes of the days that get a label under the axis: the first day, then
 * one every `step` days, and always the last day. A label that would sit too
 * close to the last one gives way to it.
 */
export function labelIndexes(count: number, room: number): number[] {
  if (count <= 0) return []
  if (count === 1) return [0]
  const wanted = Math.max(2, Math.min(count, room))
  const last = count - 1
  const step = Math.ceil(last / (wanted - 1))
  const out: number[] = []
  for (let index = 0; index <= last; index += step) out.push(index)
  const tail = out[out.length - 1]
  if (tail !== last) {
    if (last - tail < step * 0.75 && out.length > 1) out[out.length - 1] = last
    else out.push(last)
  }
  return out
}

/** 3 of 12 → "25%". */
export function share(part: number, total: number): string {
  return total > 0 ? `${Math.round((part / total) * 100)}%` : '0%'
}

export interface PlanSlice {
  key: string
  label: string
  users: number
  /** Index of the palette colour; null is the neutral grey. */
  slot: number | null
  faded: boolean
}

/**
 * Colours belong to the plan, not to its rank: plan codes are put in
 * alphabetical order and take the palette slots in that order, so a plan
 * keeps its colour when the numbers change. "none" (no plan) is neutral,
 * and plans beyond the palette are added up as "Other plans".
 */
export function planSlices(plans: { planCode: string; users: number }[], slots = 4): PlanSlice[] {
  const codes = plans
    .map((plan) => plan.planCode)
    .filter((code) => code !== 'none')
    .sort()
  const slices: PlanSlice[] = []
  let other = 0
  for (const plan of plans) {
    const slot = codes.indexOf(plan.planCode)
    if (plan.planCode === 'none') slices.push({ key: 'none', label: 'No plan', users: plan.users, slot: null, faded: false })
    else if (slot < slots) slices.push({ key: plan.planCode, label: plan.planCode, users: plan.users, slot, faded: false })
    else other += plan.users
  }
  if (other > 0) slices.push({ key: 'other plans', label: 'Other plans', users: other, slot: null, faded: true })
  return slices
}
