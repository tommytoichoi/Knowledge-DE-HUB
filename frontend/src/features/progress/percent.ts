/** Book-level progress as a percentage. Pure functions: no DOM. */

/** Any number → 0–100 with two decimals. NaN and infinities count as 0. */
export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round(Math.min(100, Math.max(0, value)) * 100) / 100
}

/**
 * How far through the book the reader is. One rule for Pages and Scroll mode, so the bar
 * does not jump when the layout, font size or window changes:
 * every WRITTEN chapter counts the same, unwritten ones count nothing, and `fraction` (0–1)
 * is how much of the current chapter has been read. Finishing the last written chapter reads 100.
 */
export function bookPercent(
  chapters: readonly { slug: string; written: boolean }[],
  chapterSlug: string,
  fraction: number,
): number {
  const at = chapters.findIndex((c) => c.slug === chapterSlug)
  const written = chapters.filter((c) => c.written).length
  if (at < 0 || written === 0) return 0
  const before = chapters.slice(0, at).filter((c) => c.written).length
  const within = chapters[at].written && Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0
  return clampPercent(((before + within) / written) * 100)
}

/** Whole number for labels. A started book never shows 0, an unfinished one never 100. */
export function percentLabel(percent: number): number {
  const value = clampPercent(percent)
  if (value > 0 && value < 1) return 1
  if (value > 99 && value < 100) return 99
  return Math.round(value)
}
