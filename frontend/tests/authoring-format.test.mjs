import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatMarkdownLines } from '../src/features/admin-content/authoring/markdown-format.ts'

test('heading toolbar formats a complete line and retains a middle-of-line caret', () => {
  const value = 'Before\nalpha beta\nAfter'
  const change = formatMarkdownLines(value, 13, 13, '## ')
  assert.equal(value.slice(0, change.from) + change.insert + value.slice(change.to), 'Before\n## alpha beta\nAfter')
  assert.equal(change.anchor, 16)
  assert.equal(change.head, 16)
})
test('list toolbar formats each selected line, excludes the next line, and can toggle off', () => {
  const value = 'one\ntwo\nthree'
  const change = formatMarkdownLines(value, 0, 8, '- ')
  const formatted = value.slice(0, change.from) + change.insert + value.slice(change.to)
  assert.equal(formatted, '- one\n- two\nthree')
  const cleared = formatMarkdownLines(formatted, 0, 11, '- ')
  assert.equal(formatted.slice(0, cleared.from) + cleared.insert + formatted.slice(cleared.to), value)
})
