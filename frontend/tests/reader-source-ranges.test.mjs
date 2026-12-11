import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mergeSourceRanges, renderedSourceRange } from '../src/reader/source-ranges.ts'

test('page boundaries map rendered escapes and entities to complete Markdown tokens', () => {
  const raw = 'Việt \\*star\\* &amp; &#x1F600; end'
  const rendered = 'Việt *star* & 😀 end'
  const from = rendered.indexOf('*'), to = rendered.indexOf(' end')
  assert.deepEqual(renderedSourceRange(raw, rendered, from, to), {
    from: raw.indexOf('\\*'), to: raw.indexOf(' end'),
  })
  assert.deepEqual(renderedSourceRange(raw, rendered, rendered.indexOf('&'), rendered.indexOf('&') + 1), {
    from: raw.indexOf('&amp;'), to: raw.indexOf('&amp;') + 5,
  })
})

test('literal code preserves escapes and inline-code whitespace normalization', () => {
  const code = 'SELECT \\* &amp;'
  assert.deepEqual(renderedSourceRange(code, code, 7, code.length, true), { from: 7, to: code.length })
  assert.deepEqual(renderedSourceRange('one\ntwo', 'one two', 4, 7, true), { from: 4, to: 7 })
})

test('a two-page selection combines adjacent passages without changing its input ranges', () => {
  const ranges = [{ from: 30, to: 45 }, { from: 0, to: 10 }, { from: 10, to: 35 }]
  assert.deepEqual(mergeSourceRanges(ranges), [{ from: 0, to: 45 }])
  assert.deepEqual(ranges[0], { from: 30, to: 45 })
})
