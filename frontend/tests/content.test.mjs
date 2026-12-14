import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { ContentApiError, getBooks, getBook, getChapter } from '../src/features/content/api.ts'

const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch })
const book = { slug: 'foundations', title: 'Foundations', coverColor: '#1E293B', coverTextColor: '#FFFFFF', spineWidth: 48, height: 360, tilt: -2, chapterCount: 2, writtenCount: 1 }

test('API catalog maps database cover fields to existing carousel props', async () => {
  globalThis.fetch = async (url, init) => {
    assert.equal(url, '/api/v1/books')
    assert.equal(init.credentials, 'same-origin')
    assert.equal(init.cache, 'no-store')
    return Response.json([book])
  }
  const [result] = await getBooks()
  assert.equal(result.slug, book.slug)
  assert.equal(result.spineW, 48)
  assert.equal(result.rotZ, -2)
  assert.equal(result.chapterCount, 2)
  assert.equal(result.writtenCount, 1)
})
test('detail preserves ordered chapter metadata; body strips only the opening title', async () => {
  globalThis.fetch = async () => Response.json({ ...book, chapters: [{ slug: 'first', title: 'First', written: true }, { slug: 'later', title: 'Later', written: false }] })
  const detail = await getBook(book.slug)
  assert.deepEqual(detail.chapters.map(c => [c.slug, c.written]), [['first', true], ['later', false]])
  globalThis.fetch = async (url) => {
    assert.equal(url, '/api/v1/books/foundations/chapters/first')
    return Response.json({ slug: 'first', title: 'First', tags: ['sql'], bodyMd: '# First\n\nReal content\n\n## Section', updatedAt: '2026-12-06T00:00:00Z' })
  }
  const note = await getChapter('foundations', 'first')
  assert.equal(note.body, '\nReal content\n\n## Section')
  assert.equal(note.updated, '2026-12-06')
  assert.deepEqual(note.tags, ['sql'])
})
test('HTTP and network errors remain errors instead of appearing as unwritten chapters', async () => {
  for (const status of [401, 403, 404, 500]) {
    globalThis.fetch = async () => new Response('{}', { status })
    await assert.rejects(getChapter('foundations', 'first'), error => error instanceof ContentApiError && error.status === status)
  }
  globalThis.fetch = async () => { throw new TypeError('offline') }
  await assert.rejects(getBooks(), error => error instanceof ContentApiError && error.status === 0)
})
test('query cancellation propagates and does not become a network retry error', async () => {
  const controller = new AbortController()
  controller.abort()
  globalThis.fetch = async (_url, init) => { init.signal.throwIfAborted() }
  await assert.rejects(getBooks(controller.signal), error => error.name === 'AbortError' && !(error instanceof ContentApiError))
})

test('locked and partial chapter access survives API mapping without inventing content', async () => {
  const access = { locked: true, reason: 'sign_in', preview: true }
  globalThis.fetch = async () => Response.json({ slug: 'chapter', title: 'Chapter', tags: [], bodyMd: '# Chapter\n\nAllowed preview.', updatedAt: '2026-12-12T00:00:00Z', access })
  const preview = await getChapter('book', 'chapter')
  assert.deepEqual(preview.access, access)
  assert.equal(preview.body, '\nAllowed preview.')
  assert.equal(preview.readingPath, '/books/book?chapter=chapter')
  globalThis.fetch = async () => Response.json({ slug: 'chapter', title: 'Chapter', tags: [], bodyMd: '', updatedAt: '2026-12-12T00:00:00Z', access: { locked: true, reason: 'upgrade', plan: 'pro' } })
  const locked = await getChapter('book', 'chapter')
  assert.equal(locked.body, '')
  assert.equal(locked.access.reason, 'upgrade')
})
