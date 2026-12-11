import type { Element, Text } from 'hast'
import type { SourceRange } from './types'

function position(node: Element | Text): SourceRange | null {
  const from = node.position?.start.offset, to = node.position?.end.offset
  return typeof from === 'number' && typeof to === 'number' ? { from, to } : null
}

function codeRange(source: string, range: SourceRange, fenced: boolean): SourceRange {
  let { from, to } = range
  const raw = source.slice(from, to)
  if (fenced) {
    const opening = /^ {0,3}(?:`{3,}|~{3,})[^\n]*(?:\n|$)/.exec(raw)
    if (opening) {
      from += opening[0].length
      const closing = /\n {0,3}(?:`{3,}|~{3,})[ \t]*$/.exec(raw)
      if (closing) to = range.from + closing.index + 1
    }
  } else {
    const ticks = /^`+/.exec(raw)?.[0].length ?? 0
    from += ticks
    to -= ticks
    const inner = source.slice(from, to)
    if (inner.startsWith(' ') && inner.endsWith(' ') && inner.trim()) { from++; to-- }
  }
  return { from, to }
}

/** Source spans are inline and only enabled in author preview, never in learner pages. */
export function annotateSourcePositions(block: Element, source: string) {
  const blockRange = position(block)
  if (blockRange) {
    block.properties.dataSourceFrom = blockRange.from
    block.properties.dataSourceTo = blockRange.to
  }
  function visit(parent: Element, inherited: SourceRange | null, pre: boolean, literal: boolean) {
    const own = position(parent) ?? inherited
    parent.children = parent.children.map(child => {
      if (child.type === 'element') {
        const isCode = child.tagName === 'code'
        visit(child, position(child) ?? own, pre || parent.tagName === 'pre', literal || isCode)
        return child
      }
      // Synthetic whitespace under table/tbody must remain text, not an inline element.
      if (child.type !== 'text' || !child.value.trim()) return child
      let range = position(child)
      if (!range && literal && own) range = codeRange(source, own, pre)
      if (!range) return child
      return {
        type: 'element', tagName: 'span',
        properties: {
          dataSourceStart: range.from, dataSourceEnd: range.to,
          ...(literal ? { dataSourceLiteral: 'true' } : {}),
        },
        children: [child],
      } as Element
    })
  }
  visit(block, blockRange, block.tagName === 'pre', false)
}
