import { decodeString } from 'micromark-util-decode-string'
import type { SourceRange } from './types'

export function mergeSourceRanges(ranges: SourceRange[]): SourceRange[] {
  const sorted = ranges
    .filter(r => Number.isFinite(r.from) && Number.isFinite(r.to) && r.to > r.from)
    .sort((a, b) => a.from - b.from || a.to - b.to)
  const result: SourceRange[] = []
  for (const range of sorted) {
    const last = result[result.length - 1]
    if (last && range.from <= last.to) last.to = Math.max(last.to, range.to)
    else result.push({ ...range })
  }
  return result
}

/** Map rendered character boundaries through Markdown escapes/entities back to source.
 * Inline syntax is excluded by the renderer's source positions, not searched globally.
 */
export function renderedSourceRange(
  raw: string,
  rendered: string,
  from: number,
  to: number,
  literal = false,
): SourceRange {
  from = Math.max(0, Math.min(rendered.length, from))
  to = Math.max(from, Math.min(rendered.length, to))
  if (raw === rendered) return { from, to }
  const starts: number[] = [], ends: number[] = []
  let i = 0, j = 0
  while (i < raw.length && j < rendered.length) {
    const token = literal ? null : /^(?:\\[!-/:-@[-`{-~]|&(?:#(?:\d{1,7}|x[\da-f]{1,6})|[\da-z]{1,31});)/i.exec(raw.slice(i))
    const decoded = token ? decodeString(token[0]) : raw[i]
    const length = token && decoded !== token[0] ? token[0].length : 1
    const output = length > 1 ? decoded : literal && raw[i] === '\n' && rendered[j] === ' ' ? ' ' : raw[i]
    if (rendered.startsWith(output, j)) {
      for (let k = 0; k < output.length; k++) {
        starts[j + k] = i
        ends[j + k] = i + length
      }
      j += output.length
      i += length
    } else i++
  }
  return { from: starts[from] ?? raw.length, to: to === 0 ? 0 : ends[to - 1] ?? raw.length }
}

/** Character offsets here are relative to the flattened DOM text of one block. */
export function sourceRangeForTextSlice(
  element: HTMLElement,
  from: number,
  to: number,
  source: string,
): SourceRange | null {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const ranges: SourceRange[] = []
  let offset = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? '', end = offset + text.length
    if (offset >= to) break
    if (end > from) {
      const span = node.parentElement?.closest<HTMLElement>('[data-source-start]')
      const start = Number(span?.dataset.sourceStart), stop = Number(span?.dataset.sourceEnd)
      if (span && Number.isFinite(start) && Number.isFinite(stop)) {
        const range = renderedSourceRange(
          source.slice(start, stop), text, Math.max(0, from - offset),
          Math.min(text.length, to - offset), span.dataset.sourceLiteral === 'true',
        )
        if (range.to > range.from) ranges.push({ from: start + range.from, to: start + range.to })
      }
    }
    offset = end
  }
  return ranges.length ? {
    from: Math.min(...ranges.map(r => r.from)),
    to: Math.max(...ranges.map(r => r.to)),
  } : null
}
