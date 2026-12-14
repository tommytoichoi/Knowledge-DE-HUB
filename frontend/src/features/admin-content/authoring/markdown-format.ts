/** Apply a block marker to complete selected lines while keeping the caret on its text. */
export function formatMarkdownLines(value: string, from: number, to: number, prefix: '## ' | '- ') {
  const start = from === 0 ? 0 : value.lastIndexOf('\n', from - 1) + 1
  const last = to > from && value[to - 1] === '\n' ? to - 1 : to
  const nextBreak = value.indexOf('\n', last)
  const end = nextBreak < 0 ? value.length : nextBreak
  const original = value.slice(start, end).split('\n')
  const clear = original.filter(line => line.trim()).every(line => line.startsWith(prefix)) && original.some(line => line.trim())
  let oldOffset = 0, newOffset = 0
  const offsets: { from: number; to: number; next: number; removed: number; added: number; length: number }[] = []
  const lines = original.map(line => {
    const marker = prefix === '## ' ? /^#{1,6}[ \t]+/.exec(line)?.[0] ?? '' : /^(?:[-+*]|\d+[.)])[ \t]+/.exec(line)?.[0] ?? ''
    const added = clear || (!line.trim() && original.length > 1) ? '' : prefix
    const text = added + line.slice(marker.length)
    offsets.push({ from: oldOffset, to: oldOffset + line.length, next: newOffset, removed: marker.length, added: added.length, length: text.length })
    oldOffset += line.length + 1
    newOffset += text.length + 1
    return text
  })
  const map = (position: number) => {
    const offset = Math.max(0, Math.min(end - start, position - start))
    const line = offsets.find(item => offset <= item.to) ?? offsets[offsets.length - 1]
    return start + line.next + Math.min(line.length, line.added + Math.max(0, offset - line.from - line.removed))
  }
  return { from: start, to: end, insert: lines.join('\n'), anchor: map(from), head: map(to) }
}
