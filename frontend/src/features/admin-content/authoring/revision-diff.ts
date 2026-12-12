export interface DiffLine { kind: 'same' | 'added' | 'removed'; text: string }

/** Bounded line diff: large replacements fall back to a linear, complete before/after diff. */
export function revisionDiff(before: string, after: string): DiffLine[] {
  const a = before.split('\n'), b = after.split('\n')
  let start = 0, endA = a.length, endB = b.length
  while (start < endA && start < endB && a[start] === b[start]) start++
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  const out: DiffLine[] = a.slice(0, start).map(text => ({ kind: 'same', text }))
  const n = endA - start, m = endB - start
  if ((n + 1) * (m + 1) > 250_000) {
    for (let i = start; i < endA; i++) out.push({ kind: 'removed', text: a[i] })
    for (let i = start; i < endB; i++) out.push({ kind: 'added', text: b[i] })
  } else {
    const width = m + 1, table = new Uint32Array((n + 1) * width)
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] = a[start + i] === b[start + j]
        ? 1 + table[(i + 1) * width + j + 1]
        : Math.max(table[(i + 1) * width + j], table[i * width + j + 1])
    }
    let i = 0, j = 0
    while (i < n || j < m) {
      if (i < n && j < m && a[start + i] === b[start + j]) {
        out.push({ kind: 'same', text: a[start + i] }); i++; j++
      } else if (i < n && (j === m || table[(i + 1) * width + j] >= table[i * width + j + 1])) {
        out.push({ kind: 'removed', text: a[start + i++] })
      } else out.push({ kind: 'added', text: b[start + j++] })
    }
  }
  for (let i = endA; i < a.length; i++) out.push({ kind: 'same', text: a[i] })
  return out
}
