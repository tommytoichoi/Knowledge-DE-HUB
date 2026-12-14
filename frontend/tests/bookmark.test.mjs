import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { BookmarkApiError, deleteBookmark, getBookmark, putBookmark } from '../src/features/bookmark/api.ts'
import { anchorToInput, bookmarkAnchor, isMarkablePosition, parseBookmark, toBookmarkInput } from '../src/features/bookmark/bookmark-items.ts'
import { bookmarkErrorMessage, createBookmarkSync } from '../src/features/bookmark/bookmark-sync.ts'
import { markTarget, ribbonPlacement, sideOfPage } from '../src/features/bookmark/ribbon-page.ts'
import { isUnplaced, opensPanel, ribbonState } from '../src/features/bookmark/ribbon-state.ts'

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

const settle = () => new Promise((resolve) => setImmediate(resolve))
const item = { bookSlug: 'sql', chapterSlug: 'joins', chapterTitle: 'Joins', blockId: 'joins:7', offset: 120, updatedAt: '2026-12-14T08:00:00Z' }

// ── What the ribbon is ──────────────────────────────────────────────────

test('ribbon state: decision table and the accessible name of every state', () => {
  const base = { viewer: 'learner', ready: true, bookmark: null, onScreen: false, canMarkHere: true, layout: 'pages' }
  const mark = { chapterTitle: 'Joins' }
  const rows = [
    // no bookmark
    [{}, 'place', 'Place bookmark on this page', null],
    [{ layout: 'scroll' }, 'place', 'Place bookmark here', null],
    // an unwritten "coming soon" chapter is not a place to mark
    [{ canMarkHere: false }, 'unavailable', 'Bookmark: this chapter is not written yet', null],
    // the bookmarked passage is in front of the reader
    [{ bookmark: mark, onScreen: true }, 'here', 'Remove bookmark', null],
    [{ bookmark: mark, onScreen: true, canMarkHere: false }, 'here', 'Remove bookmark', null],
    // the bookmark is somewhere else
    [{ bookmark: mark }, 'elsewhere', 'Go to bookmark: Joins', 'Move bookmark to this page'],
    [{ bookmark: mark, layout: 'scroll' }, 'elsewhere', 'Go to bookmark: Joins', 'Move bookmark here'],
    [{ bookmark: mark, canMarkHere: false }, 'elsewhere', 'Go to bookmark: Joins', null],
    // still loading: nothing can be placed over a bookmark that is not known yet
    [{ ready: false }, 'loading', 'Bookmark: loading', null],
    // a guest, whatever else is true
    [{ viewer: 'guest' }, 'sign-in', 'Bookmark: sign in to keep your place', null],
    [{ viewer: 'guest', bookmark: mark, onScreen: true, canMarkHere: false, ready: false }, 'sign-in', 'Bookmark: sign in to keep your place', null],
  ]
  for (const [input, kind, label, moveLabel] of rows) {
    assert.deepEqual(ribbonState({ ...base, ...input }), { kind, label, moveLabel }, JSON.stringify(input))
  }
  // which states open a panel instead of acting at once, and which show the pale ribbon
  assert.deepEqual(['sign-in', 'loading', 'place', 'unavailable', 'here', 'elsewhere'].map(opensPanel), [true, false, false, true, true, false])
  assert.deepEqual(['sign-in', 'loading', 'place', 'unavailable', 'here', 'elsewhere'].map(isUnplaced), [true, true, true, true, false, false])
})

// ── Which page holds the anchor ─────────────────────────────────────────

const flow = (chapter, index, offset = 0) => ({
  kind: 'flow', chapter, chapterIndex: 0, y0: index < 0 ? 0 : 1, y1: 2, blocks: [],
  start: { chapter, blockId: `${chapter}:${index < 0 ? 'title' : index}`, offset }, startIndex: index,
})
const stub = (chapter) => ({ kind: 'stub', chapter, chapterIndex: 0, start: { chapter, blockId: `${chapter}:title`, offset: 0 }, startIndex: -1 })
// The same book cut twice: large pages, then small ones (bigger font, smaller window).
const large = [flow('a', -1), flow('a', 4), flow('a', 9), stub('soon'), flow('c', -1), flow('c', 3)]
const small = [flow('a', -1), flow('a', 2), flow('a', 4, 120), flow('a', 6), flow('a', 9), flow('a', 11), stub('soon'), flow('c', -1), flow('c', 2), flow('c', 3)]

test('the ribbon stays on the page that holds the anchor when the pages are re-cut', () => {
  const anchor = { chapter: 'a', blockId: 'a:5', offset: 10 }
  // spread: view v shows pages 2v-1 | 2v
  assert.deepEqual(ribbonPlacement(large, anchor, 1, true), { page: 1, where: 'here', side: 'left' })
  assert.deepEqual(ribbonPlacement(small, anchor, 1, true), { page: 2, where: 'here', side: 'right' })
  // single pages: view v shows page v
  assert.deepEqual(ribbonPlacement(large, anchor, 1, false), { page: 1, where: 'here', side: 'single' })
  assert.deepEqual(ribbonPlacement(small, anchor, 1, false), { page: 2, where: 'after', side: 'single' })
  assert.deepEqual(ribbonPlacement(small, anchor, 2, false), { page: 2, where: 'here', side: 'single' })
  // a page that starts inside the bookmarked block: before that offset is the page before
  assert.equal(ribbonPlacement(small, { chapter: 'a', blockId: 'a:4', offset: 119 }, 0, true).page, 1)
  assert.equal(ribbonPlacement(small, { chapter: 'a', blockId: 'a:4', offset: 120 }, 0, true).page, 2)
  // another chapter, and the last page of the book
  const late = { chapter: 'c', blockId: 'c:3', offset: 0 }
  assert.deepEqual(ribbonPlacement(large, late, 3, true), { page: 5, where: 'here', side: 'left' })
  assert.deepEqual(ribbonPlacement(small, late, 5, true), { page: 9, where: 'here', side: 'left' })
})

test('a bookmark that is not on screen: earlier pages are left of the spine, later ones right', () => {
  const anchor = { chapter: 'a', blockId: 'a:9', offset: 0 } // page 2 of `large`
  assert.deepEqual(ribbonPlacement(large, anchor, 0, true), { page: 2, where: 'after', side: 'right' })
  assert.deepEqual(ribbonPlacement(large, anchor, 1, true), { page: 2, where: 'here', side: 'right' })
  assert.deepEqual(ribbonPlacement(large, anchor, 2, true), { page: 2, where: 'before', side: 'left' })
  assert.deepEqual(ribbonPlacement(large, anchor, 3, true), { page: 2, where: 'before', side: 'left' })
  assert.deepEqual(ribbonPlacement(large, anchor, 4, false), { page: 2, where: 'before', side: 'single' })
  // no bookmark, or one in a chapter the book no longer has: the ribbon hangs on the spine
  assert.deepEqual(ribbonPlacement(large, null, 1, true), { page: -1, where: 'none', side: 'spine' })
  assert.deepEqual(ribbonPlacement(large, { chapter: 'gone', blockId: 'gone:1', offset: 0 }, 1, true), { page: -1, where: 'none', side: 'spine' })
  assert.deepEqual(ribbonPlacement(large, null, 1, false), { page: -1, where: 'none', side: 'single' })
  // a block the chapter no longer has (edited): nearest earlier position
  assert.equal(ribbonPlacement(large, { chapter: 'a', blockId: 'a:99', offset: 0 }, 0, true).page, 2)
  assert.equal(ribbonPlacement(large, { chapter: 'a', blockId: 'a:broken', offset: 7 }, 0, true).page, 0)
  assert.deepEqual([0, 1, 2, 3].map((p) => sideOfPage(p, true)), ['right', 'left', 'right', 'left'])
  assert.equal(sideOfPage(3, false), 'single')
})

test('mark target: the page in front of the reader, never a "coming soon" page', () => {
  const written = (chapter) => chapter !== 'soon'
  // large: 0 a | 1 a, 2 a | 3 stub, 4 c | 5 c
  assert.equal(markTarget(large, [1, 2], 1, written), 1)
  assert.equal(markTarget(large, [1, 2], 2, written), 2)
  // the stub is in front (it opens a chapter), the page beside it has text
  assert.equal(markTarget(large, [3, 4], 3, written), 4)
  assert.equal(markTarget(large, [3], 3, written), -1, 'single page on an unwritten chapter: nothing to mark')
  // a chapter the contents list as unwritten is refused even when it has a page
  assert.equal(markTarget(large, [5], 5, (chapter) => chapter !== 'c'), -1)
  // a ribbon dropped on one side of the spine goes on that page when it can be marked
  assert.equal(markTarget(large, [1, 2], 1, written, 'right'), 2)
  assert.equal(markTarget(large, [1, 2], 2, written, 'left'), 1)
  assert.equal(markTarget(large, [3, 4], 3, written, 'left'), 4)
  assert.equal(markTarget(large, [0], 0, written, 'left'), 0, 'the first page stands alone on the right')
  assert.equal(markTarget(large, [], 0, written), -1)
  assert.equal(markTarget(large, [9], 9, written), -1)
})

// ── API client ──────────────────────────────────────────────────────────

test('GET bookmark: 204 is "no bookmark", 200 is parsed, errors carry their status', async () => {
  let request
  globalThis.fetch = async (url, init) => { request = { url, init }; return new Response(null, { status: 204 }) }
  assert.equal(await getBookmark('sql basics'), null)
  assert.equal(request.url, '/api/v1/me/books/sql%20basics/bookmark')
  assert.equal(request.init.credentials, 'same-origin')
  assert.equal(request.init.method, undefined)

  globalThis.fetch = async () => Response.json({ ...item, offset: 120.9, extra: 'ignored' })
  assert.deepEqual(await getBookmark('sql'), item)
  globalThis.fetch = async () => Response.json({ ...item, chapterTitle: '', offset: -4, updatedAt: 7 })
  assert.deepEqual(await getBookmark('sql'), { ...item, chapterTitle: 'joins', offset: 0, updatedAt: '' })
  // a 200 that is not a bookmark must not break the reader
  for (const body of ['', 'not json', 'null', '{"bookSlug":"sql"}', '[]']) {
    globalThis.fetch = async () => new Response(body, { status: 200 })
    assert.equal(await getBookmark('sql'), null, body)
  }
  for (const status of [401, 403, 404, 500]) {
    globalThis.fetch = async () => new Response('{"error":{"code":"x","message":"y"}}', { status })
    await assert.rejects(getBookmark('sql'), (error) => error instanceof BookmarkApiError && error.status === status)
  }
  globalThis.fetch = async () => { throw new TypeError('offline') }
  await assert.rejects(getBookmark('sql'), (error) => error instanceof BookmarkApiError && error.status === 0)
  // a cancelled query stays a cancellation, not an error message
  const aborted = new AbortController()
  aborted.abort()
  globalThis.fetch = async (_url, init) => { throw init.signal.reason ?? new Error('aborted') }
  await assert.rejects(getBookmark('sql', aborted.signal), (error) => !(error instanceof BookmarkApiError))
})

test('PUT bookmark sends exactly the three contract fields with a whole offset', async () => {
  let request
  globalThis.fetch = async (url, init) => { request = { url, init }; return Response.json(item) }
  const saved = await putBookmark('sql basics', { chapterSlug: 'joins', blockId: 'joins:7', offset: 120.7, chapterTitle: 'extra', bookSlug: 'extra', percent: 5 })
  assert.equal(request.url, '/api/v1/me/books/sql%20basics/bookmark')
  assert.equal(request.init.method, 'PUT')
  assert.equal(request.init.credentials, 'same-origin')
  assert.equal(request.init.headers['Content-Type'], 'application/json')
  assert.equal(request.init.body, '{"chapterSlug":"joins","blockId":"joins:7","offset":120}')
  assert.deepEqual(saved, item)
  for (const [offset, sent] of [[-3, 0], [Number.NaN, 0], [Number.POSITIVE_INFINITY, 0], [0, 0], [41.999, 41]]) {
    await putBookmark('sql', { chapterSlug: 'joins', blockId: 'joins:7', offset })
    const body = JSON.parse(request.init.body)
    assert.deepEqual(Object.keys(body), ['chapterSlug', 'blockId', 'offset'])
    assert.ok(Number.isInteger(body.offset) && body.offset === sent, String(offset))
  }
  for (const status of [400, 401, 403, 404, 500]) {
    globalThis.fetch = async () => new Response('{"error":{"code":"x","message":"y"}}', { status })
    await assert.rejects(putBookmark('sql', item), (error) => error instanceof BookmarkApiError && error.status === status)
  }
  globalThis.fetch = async () => { throw new TypeError('offline') }
  await assert.rejects(putBookmark('sql', item), (error) => error instanceof BookmarkApiError && error.status === 0)
  globalThis.fetch = async () => new Response('not json', { status: 200 })
  assert.equal(await putBookmark('sql', item), null)
})

test('DELETE bookmark: 204 resolves, also when there was none; errors carry their status', async () => {
  let request
  globalThis.fetch = async (url, init) => { request = { url, init }; return new Response(null, { status: 204 }) }
  assert.equal(await deleteBookmark('sql/1'), undefined)
  assert.equal(request.url, '/api/v1/me/books/sql%2F1/bookmark')
  assert.equal(request.init.method, 'DELETE')
  assert.equal(request.init.credentials, 'same-origin')
  assert.equal(request.init.body, undefined)
  for (const status of [401, 403, 404, 500]) {
    globalThis.fetch = async () => new Response('{"error":{"code":"x","message":"y"}}', { status })
    await assert.rejects(deleteBookmark('sql'), (error) => error instanceof BookmarkApiError && error.status === status)
  }
  globalThis.fetch = async () => { throw new TypeError('offline') }
  await assert.rejects(deleteBookmark('sql'), (error) => error instanceof BookmarkApiError && error.status === 0)
})

test('bookmark items: what the API would refuse is not markable; anchors and bodies are made safe', () => {
  const at = (blockId, chapterSlug = 'joins') => ({ chapterSlug, blockId, offset: 0 })
  assert.equal(isMarkablePosition(at('joins:2')), true)
  assert.equal(isMarkablePosition(at('x'.repeat(200))), true)
  assert.equal(isMarkablePosition(at('')), false)
  assert.equal(isMarkablePosition(at('x'.repeat(201))), false)
  assert.equal(isMarkablePosition(at('joins:\n2')), false)
  assert.equal(isMarkablePosition(at('joins:2', '')), false)
  assert.deepEqual(anchorToInput({ chapter: 'joins', blockId: 'joins:7', offset: 12.5 }), { chapterSlug: 'joins', blockId: 'joins:7', offset: 12 })
  assert.deepEqual(toBookmarkInput({ ...item, offset: '3' }), { chapterSlug: 'joins', blockId: 'joins:7', offset: 0 })
  assert.deepEqual(bookmarkAnchor(item), { chapter: 'joins', blockId: 'joins:7', offset: 120 })
  assert.deepEqual(bookmarkAnchor({ ...item, blockId: 'joins:title', offset: 0 }), { chapter: 'joins', blockId: 'joins:title', offset: 0 })
  // a block id of another chapter cannot be trusted: the start of the bookmark's own chapter
  assert.deepEqual(bookmarkAnchor({ ...item, blockId: 'windows:3' }), { chapter: 'joins', blockId: 'joins:title', offset: 0 })
  assert.deepEqual(bookmarkAnchor({ ...item, blockId: 'joins:' }), { chapter: 'joins', blockId: 'joins:title', offset: 0 })
  assert.deepEqual(bookmarkAnchor({ ...item, offset: -2.5 }), { chapter: 'joins', blockId: 'joins:7', offset: 0 })
  assert.equal(parseBookmark(null), null)
  assert.equal(parseBookmark({ ...item, blockId: '' }), null)
  assert.equal(parseBookmark({ ...item, chapterSlug: 5 }), null)
})

// ── Optimistic change + rollback ────────────────────────────────────────

/** A sync wired to a fake screen and a fake API whose replies the test decides. */
function syncWith(initial = null) {
  const shown = [initial]
  const errors = []
  const calls = []
  const pending = []
  const reply = (kind, body) => new Promise((resolve, reject) => { calls.push({ kind, body }); pending.push({ resolve, reject }) })
  let cancelled = 0
  const sync = createBookmarkSync({
    bookSlug: 'sql',
    read: () => shown.at(-1),
    write: (bookmark) => { shown.push(bookmark) },
    put: (input) => reply('put', input),
    remove: () => reply('delete'),
    onError: (message) => { errors.push(message) },
    onChange: () => { cancelled++ },
    now: () => '2026-12-14T09:00:00.000Z',
  })
  return { sync, shown, errors, calls, pending, get cancelled() { return cancelled } }
}
const failure = (status) => Object.assign(new Error('failed'), { status })
const place = (blockId, offset = 0) => ({ chapterSlug: 'joins', chapterTitle: 'Joins', blockId, offset })
const optimistic = (blockId, offset = 0) => ({ bookSlug: 'sql', chapterSlug: 'joins', chapterTitle: 'Joins', blockId, offset, updatedAt: '2026-12-14T09:00:00.000Z' })

test('placing shows the bookmark at once, then the saved item replaces it', async () => {
  const t = syncWith(null)
  const done = t.sync.place(place('joins:7', 120.4))
  assert.deepEqual(t.shown.at(-1), optimistic('joins:7', 120), 'shown before the request has an answer')
  assert.equal(t.cancelled, 1, 'a refetch on its way is cancelled first')
  assert.deepEqual(t.calls, [{ kind: 'put', body: { chapterSlug: 'joins', blockId: 'joins:7', offset: 120 } }])
  t.pending[0].resolve(item)
  await done
  assert.deepEqual(t.shown.at(-1), item)
  assert.deepEqual(t.errors, [])
  // a reply that cannot be read keeps the optimistic item
  const u = syncWith(null)
  const again = u.sync.place(place('joins:2'))
  u.pending[0].resolve(null)
  await again
  assert.deepEqual(u.shown.at(-1), optimistic('joins:2'))
})

test('a failed save rolls back to what the server has and says so once', async () => {
  // moving an existing bookmark fails: the old one is back
  const t = syncWith(item)
  const done = t.sync.place(place('joins:9'))
  assert.deepEqual(t.shown.at(-1), optimistic('joins:9'))
  t.pending[0].reject(failure(500))
  await done
  assert.deepEqual(t.shown.at(-1), item)
  assert.deepEqual(t.errors, ['Could not save your bookmark. Please try again.'])

  // removing fails: the bookmark is back
  const u = syncWith(item)
  const removed = u.sync.remove()
  assert.equal(u.shown.at(-1), null)
  assert.deepEqual(u.calls, [{ kind: 'delete', body: undefined }])
  u.pending[0].reject(failure(0))
  await removed
  assert.deepEqual(u.shown.at(-1), item)
  assert.deepEqual(u.errors, ['Cannot reach the server. Your bookmark was not removed.'])

  // the first bookmark of a book fails: no bookmark again (also when nothing was loaded yet)
  const v = syncWith(undefined)
  const first = v.sync.place(place('joins:1'))
  v.pending[0].reject(failure(404))
  await first
  assert.equal(v.shown.at(-1), null)
  assert.deepEqual(v.errors, ['This chapter can no longer be bookmarked.'])

  // after a rollback the next change starts from the server's state again
  const retry = t.sync.place(place('joins:10'))
  t.pending[1].resolve({ ...item, blockId: 'joins:10', offset: 0 })
  await retry
  assert.equal(t.shown.at(-1).blockId, 'joins:10')
  assert.equal(t.errors.length, 1)
})

test('changes made in a hurry: one request at a time, the last wish wins', async () => {
  const t = syncWith(null)
  const a = t.sync.place(place('joins:1'))
  const b = t.sync.place(place('joins:2'))
  const c = t.sync.remove()
  const d = t.sync.place(place('joins:4'))
  assert.equal(t.calls.length, 1, 'the second request waits for the first')
  assert.deepEqual(t.shown.at(-1), optimistic('joins:4'), 'the screen follows every wish at once')
  t.pending[0].resolve({ ...item, blockId: 'joins:1', offset: 0 })
  await settle()
  // joins:2 and the removal were replaced before they were sent
  assert.deepEqual(t.calls.map((x) => [x.kind, x.body?.blockId]), [['put', 'joins:1'], ['put', 'joins:4']])
  assert.deepEqual(t.shown.at(-1), optimistic('joins:4'), 'an older answer does not overwrite a newer wish')
  t.pending[1].resolve({ ...item, blockId: 'joins:4', offset: 0 })
  await Promise.all([a, b, c, d])
  assert.equal(t.shown.at(-1).blockId, 'joins:4')
  assert.deepEqual(t.errors, [])
})

test('a failure that a newer wish replaced stays silent; a failure of the last wish rolls back to the last saved state', async () => {
  const t = syncWith(item)
  const a = t.sync.place(place('joins:1'))
  const b = t.sync.remove()
  t.pending[0].reject(failure(500))
  await settle()
  assert.deepEqual(t.errors, [], 'the removal is what the reader wants now')
  assert.equal(t.shown.at(-1), null)
  t.pending[1].resolve()
  await Promise.all([a, b])
  assert.equal(t.shown.at(-1), null)
  assert.deepEqual(t.errors, [])

  // first wish saved, second fails: back to the first, not to the state before both
  const u = syncWith(null)
  const first = u.sync.place(place('joins:1'))
  const second = u.sync.place(place('joins:2'))
  const savedFirst = { ...item, blockId: 'joins:1', offset: 0 }
  u.pending[0].resolve(savedFirst)
  await settle()
  u.pending[1].reject(failure(401))
  await Promise.all([first, second])
  assert.deepEqual(u.shown.at(-1), savedFirst)
  assert.deepEqual(u.errors, ['Your session has expired. Sign in again to keep your place.'])
})

test('nothing the sync does ends in an unhandled rejection; a position the API would refuse is never sent', async () => {
  const unhandled = []
  const onUnhandled = (reason) => unhandled.push(reason)
  process.on('unhandledRejection', onUnhandled)
  try {
    const errors = []
    const sent = []
    const options = (over) => ({
      bookSlug: 'sql', read: () => null, write: () => {}, onError: (m) => { errors.push(m) },
      put: async (input) => { sent.push(input); throw failure(500) }, remove: async () => { throw failure(403) }, ...over,
    })
    const rejecting = createBookmarkSync(options())
    void rejecting.place(place('joins:1'))
    void rejecting.remove()
    await settle()
    const throwing = createBookmarkSync(options({ put: () => { throw new Error('sync failure') } }))
    void throwing.place(place('joins:1'))
    // even a screen or a message handler that throws does not escape
    const brokenScreen = createBookmarkSync(options({ write: () => { throw new Error('no screen') } }))
    void brokenScreen.place(place('joins:1'))
    const brokenHandler = createBookmarkSync(options({ onError: () => { throw new Error('no toast') } }))
    void brokenHandler.place(place('joins:1'))
    void brokenHandler.place(place(''))
    await settle()
    await settle()
    assert.deepEqual(unhandled, [])
    assert.ok(errors.includes('This account cannot keep a bookmark.'))

    sent.length = 0
    errors.length = 0
    const strict = createBookmarkSync(options())
    await strict.place(place('x'.repeat(201)))
    await strict.place(place('joins:\u00002'))
    assert.deepEqual(sent, [])
    assert.deepEqual(errors, ['This passage cannot be bookmarked.', 'This passage cannot be bookmarked.'])
  } finally {
    process.off('unhandledRejection', onUnhandled)
  }
  assert.equal(bookmarkErrorMessage('place', failure(0)), 'Cannot reach the server. Your bookmark was not saved.')
  assert.equal(bookmarkErrorMessage('remove', failure(500)), 'Could not remove your bookmark. Please try again.')
  assert.equal(bookmarkErrorMessage('remove', new Error('anything')), 'Could not remove your bookmark. Please try again.')
  assert.equal(bookmarkErrorMessage('remove', failure(401)), 'Your session has expired. Sign in again to keep your place.')
})
