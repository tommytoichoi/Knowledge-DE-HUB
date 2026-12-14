import { clampPercent } from './percent.ts'
import type { ProgressInput, ProgressItem, ReadingEvent } from './types'

const text = (v: unknown): v is string => typeof v === 'string' && v !== ''

/** One item of an API response, or null when it is not usable. Never trusts the shape. */
export function parseProgressItem(raw: unknown): ProgressItem | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!text(r.bookSlug) || !text(r.chapterSlug) || !text(r.blockId)) return null
  const offset = typeof r.offset === 'number' && Number.isFinite(r.offset) ? Math.max(0, Math.trunc(r.offset)) : 0
  return {
    bookSlug: r.bookSlug,
    bookTitle: text(r.bookTitle) ? r.bookTitle : r.bookSlug,
    chapterSlug: r.chapterSlug,
    chapterTitle: text(r.chapterTitle) ? r.chapterTitle : r.chapterSlug,
    blockId: r.blockId,
    offset,
    percent: clampPercent(typeof r.percent === 'number' ? r.percent : 0),
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : '',
  }
}

export function parseProgressList(raw: unknown): ProgressItem[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => parseProgressItem(item) ?? [])
}

/** The API takes block ids of 1–200 characters without control characters. */
export function isSavablePosition(position: ProgressInput): boolean {
  const { chapterSlug, blockId } = position
  // eslint-disable-next-line no-control-regex
  return chapterSlug !== '' && blockId.length >= 1 && blockId.length <= 200 && !/[\u0000-\u001f\u007f-\u009f]/.test(blockId)
}

/**
 * Body of a save: exactly the four contract fields (the API rejects unknown ones), a whole
 * offset ≥ 0 (a fraction is rejected) and a percent of 0–100, whatever the caller measured.
 */
export function toProgressInput(position: ProgressInput): ProgressInput {
  return {
    chapterSlug: position.chapterSlug,
    blockId: position.blockId,
    offset: Number.isFinite(position.offset) ? Math.max(0, Math.trunc(position.offset)) : 0,
    percent: clampPercent(position.percent),
  }
}

/**
 * Body events of a batch: exactly the four contract fields, whole seconds of 0–3600. An event
 * without a book would make the API refuse the whole batch, so it is left out.
 */
export function toEventBatch(events: readonly ReadingEvent[]): ReadingEvent[] {
  return events
    .filter((e) => e.bookSlug !== '')
    .map((e) => ({
      bookSlug: e.bookSlug,
      chapterSlug: e.chapterSlug,
      kind: e.kind,
      seconds: Number.isFinite(e.seconds) ? Math.min(3600, Math.max(0, Math.round(e.seconds))) : 0,
    }))
}

/** The list after a save: one entry per book, the saved book first (newest first). */
export function upsertProgress(list: readonly ProgressItem[], item: ProgressItem): ProgressItem[] {
  return [item, ...list.filter((p) => p.bookSlug !== item.bookSlug)]
}
