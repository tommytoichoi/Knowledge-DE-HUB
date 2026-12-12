import assert from 'node:assert/strict'
import { test } from 'node:test'
import { revisionDiff } from '../src/features/admin-content/authoring/revision-diff.ts'
import { markdownLink } from '../src/features/admin-content/authoring/markdown-link.ts'

test('revision diff reconstructs both versions and stays bounded on large replacements', () => {
  for (const [before, after] of [['a\nb\nc', 'a\nchanged\nc'], ['', 'new'], ['same', 'same'], ['old\n'.repeat(1500), 'new\n'.repeat(1500)]]) {
    const diff = revisionDiff(before, after)
    assert.equal(diff.filter(x => x.kind !== 'added').map(x => x.text).join('\n'), before)
    assert.equal(diff.filter(x => x.kind !== 'removed').map(x => x.text).join('\n'), after)
  }
})
test('Markdown insertions escape labels and reject executable or ambiguous URLs', () => {
  assert.equal(markdownLink('Image [one]', '/assets/a b.png', true), '![Image \\[one\\]](</assets/a%20b.png>)')
  assert.equal(markdownLink('Guide', 'https://example.com/a(b)', false), '[Guide](<https://example.com/a(b)>)')
  for (const url of ['javascript:alert(1)', 'data:image/png;base64,abc', '//evil.example/a', 'https://example.com/\nother', 'https://user:secret@example.com']) assert.throws(() => markdownLink('text', url, false))
})
