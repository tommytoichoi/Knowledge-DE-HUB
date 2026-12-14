import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { AnnotationApiError, createAnnotation, deleteAnnotation, getAnnotations, patchAnnotation } from '../src/features/annotations/api.ts'
import {
  annotationProblem, charCount, compareInText, groupByChapter, parseAnnotation, parseAnnotationList, patchProblem, quoteLine,
  removeAnnotation, toAnnotationInput, toAnnotationPatch, upsertAnnotation,
} from '../src/features/annotations/annotation-items.ts'
import { annotationErrorMessage, createAnnotationSync } from '../src/features/annotations/annotation-sync.ts'
import { blocksOfSpan, comparePoints, locateAnnotation, mergeResolved, normalizeSpace, quoteOf, resolveAnnotations, tightenSpan } from '../src/features/annotations/text-range.ts'

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

const item = {
  id: '6f1c2a7e-0d7b-4b53-9a53-0c1f6f0f4a11', bookSlug: 'sql', chapterSlug: 'joins', chapterTitle: 'Joins',
  startBlockId: 'joins:1', startOffset: 4, endBlockId: 'joins:1', endOffset: 15, quote: 'inner joins', color: 'yellow', note: '',
  createdAt: '2026-12-14T08:00:00Z', updatedAt: '2026-12-14T08:00:00Z',
}
const input = (over = {}) => ({
  bookSlug: 'sql', chapterSlug: 'joins', startBlockId: 'joins:1', startOffset: 4, endBlockId: 'joins:1', endOffset: 15,
  quote: 'inner joins', color: 'yellow', note: '', ...over,
})

// ── The text of a chapter: ranges, quotes ───────────────────────────────

const chapter = {
  chapter: 'joins',
  blocks: [
    { id: 'joins:title', text: 'Chapter 02Joins' },
    { id: 'joins:0', text: 'An inner join keeps the rows that match on both sides.' },
    { id: 'joins:1', text: 'Use inner joins when both tables must have the key.  ' },
    { id: 'joins:2', text: 'A left join keeps every row of the left table.' },
  ],
}
const at = (blockId, offset) => ({ blockId, offset })

test('a selection becomes a tight range in reading order, with the quote it covers', () => {
  // inside one block
  const one = tightenSpan(chapter, at('joins:1', 4), at('joins:1', 15))
  assert.deepEqual(one, { start: at('joins:1', 4), end: at('joins:1', 15) })
  assert.equal(quoteOf(chapter, one), 'inner joins')
  // dragged backwards (or across the two pages of a spread): start ≤ end is restored
  assert.deepEqual(tightenSpan(chapter, at('joins:2', 6), at('joins:0', 3)), { start: at('joins:0', 3), end: at('joins:2', 6) })
  assert.deepEqual(tightenSpan(chapter, at('joins:1', 15), at('joins:1', 4)), one)
  // whitespace around the selection is not part of the highlight
  const spaced = tightenSpan(chapter, at('joins:1', 3), at('joins:1', 53))
  assert.deepEqual(spaced, { start: at('joins:1', 4), end: at('joins:1', 51) })
  // an end at the very start of the next block (triple click) stays in the block before;
  // a start at the very end of a block moves to the next one
  assert.deepEqual(tightenSpan(chapter, at('joins:0', 0), at('joins:1', 0)), { start: at('joins:0', 0), end: at('joins:0', 54) })
  assert.deepEqual(tightenSpan(chapter, at('joins:0', 54), at('joins:1', 3)), { start: at('joins:1', 0), end: at('joins:1', 3) })
  // across blocks: the parts are joined by a line break
  const across = tightenSpan(chapter, at('joins:0', 43), at('joins:1', 9))
  assert.equal(quoteOf(chapter, across), 'both sides.\nUse inner')
  assert.deepEqual(blocksOfSpan(chapter, across), [{ blockId: 'joins:0', from: 43, to: 54 }, { blockId: 'joins:1', from: 0, to: 9 }])
  // offsets beyond the text are pulled in; nothing but whitespace is no range at all
  assert.deepEqual(tightenSpan(chapter, at('joins:2', 40), at('joins:2', 9999)), { start: at('joins:2', 40), end: at('joins:2', 46) })
  assert.equal(tightenSpan(chapter, at('joins:1', 51), at('joins:1', 53)), null)
  assert.equal(tightenSpan(chapter, at('joins:1', 5), at('joins:1', 5)), null)
  assert.equal(tightenSpan(chapter, at('gone:1', 0), at('joins:1', 5)), null)
  assert.equal(quoteOf(chapter, { start: at('joins:2', 6), end: at('joins:0', 3) }), null)
  assert.ok(comparePoints(chapter, at('joins:title', 9), at('joins:0', 0)) < 0)
  assert.ok(Number.isNaN(comparePoints(chapter, at('joins:9', 0), at('joins:0', 0))))
  assert.equal(normalizeSpace('  a \n\t b  '), 'a b')
})

test('a highlight is found at its stored range while the text there still is its quote', () => {
  assert.deepEqual(locateAnnotation(chapter, item), { start: at('joins:1', 4), end: at('joins:1', 15), moved: false })
  // whitespace is compared normalised: a quote taken across blocks, line breaks and all
  const across = { startBlockId: 'joins:0', startOffset: 43, endBlockId: 'joins:1', endOffset: 9, quote: 'both   sides.\n\nUse inner' }
  assert.deepEqual(locateAnnotation(chapter, across), { start: at('joins:0', 43), end: at('joins:1', 9), moved: false })
  // a stored range with whitespace at its ends is drawn tight
  const loose = { ...item, startOffset: 3, endOffset: 16, quote: ' inner joins ' }
  assert.deepEqual(locateAnnotation(chapter, loose), { start: at('joins:1', 4), end: at('joins:1', 15), moved: false })
})

test('after an edit the quote is looked for in the same block, then in the whole chapter', () => {
  // words were put in front, in the same block: same block, new offsets
  const edited = { ...chapter, blocks: chapter.blocks.map((b) => (b.id === 'joins:1' ? { ...b, text: `In most reports you will ${b.text}` } : b)) }
  assert.deepEqual(locateAnnotation(edited, item), { start: at('joins:1', 29), end: at('joins:1', 40), moved: true })
  // a paragraph was put before it: every block id after it moved by one
  const shifted = { chapter: 'joins', blocks: [chapter.blocks[0], chapter.blocks[1], { id: 'joins:1', text: 'A new paragraph about keys.' }, { id: 'joins:2', text: chapter.blocks[2].text }, { id: 'joins:3', text: chapter.blocks[3].text }] }
  assert.deepEqual(locateAnnotation(shifted, item), { start: at('joins:2', 4), end: at('joins:2', 15), moved: true })
  // the quote occurs twice: the one in the stored block wins, and there the nearest one
  const twice = { chapter: 'joins', blocks: [{ id: 'joins:0', text: 'inner joins first.' }, { id: 'joins:1', text: 'Then inner joins, and again inner joins.' }] }
  assert.deepEqual(locateAnnotation(twice, { ...item, startOffset: 30, endOffset: 41 }), { start: at('joins:1', 28), end: at('joins:1', 39), moved: true })
  assert.deepEqual(locateAnnotation(twice, { ...item, startOffset: 2, endOffset: 13 }), { start: at('joins:1', 5), end: at('joins:1', 16), moved: true })
  // not in its block any more: the nearest block that has it
  const far = { chapter: 'joins', blocks: [{ id: 'joins:0', text: 'inner joins.' }, { id: 'joins:1', text: 'Nothing here.' }, { id: 'joins:2', text: 'x' }, { id: 'joins:3', text: 'x' }, { id: 'joins:4', text: 'See inner joins.' }] }
  assert.deepEqual(locateAnnotation(far, item), { start: at('joins:0', 0), end: at('joins:0', 11), moved: true })
  assert.deepEqual(locateAnnotation(far, { ...item, startBlockId: 'joins:3', endBlockId: 'joins:3' }), { start: at('joins:4', 4), end: at('joins:4', 15), moved: true })
  // its block is gone altogether: still found by the quote
  assert.deepEqual(locateAnnotation(far, { ...item, startBlockId: 'joins:99', endBlockId: 'joins:99' }), { start: at('joins:0', 0), end: at('joins:0', 11), moved: true })
  // a quote that ran over two blocks is found across the new block boundary, whitespace differing
  const moved = { chapter: 'joins', blocks: [{ id: 'joins:0', text: 'Intro.' }, { id: 'joins:1', text: 'It matches on both\tsides.' }, { id: 'joins:2', text: '  Use inner joins.' }] }
  assert.deepEqual(
    locateAnnotation(moved, { startBlockId: 'joins:0', startOffset: 43, endBlockId: 'joins:1', endOffset: 9, quote: 'both sides.\nUse inner' }),
    { start: at('joins:1', 14), end: at('joins:2', 11), moved: true },
  )
  // the text was rewritten: not found, so not drawn
  const rewritten = { chapter: 'joins', blocks: [{ id: 'joins:0', text: 'Joins combine rows.' }, { id: 'joins:1', text: 'Inner ones need a match.' }] }
  assert.equal(locateAnnotation(rewritten, item), null)
  assert.equal(locateAnnotation(chapter, { ...item, quote: '  \n ' }), null)
})

test('resolving a book: exact, moved, lost, and unknown for a chapter that is not loaded', () => {
  const lost = { ...item, id: 'lost', quote: 'cross joins' }
  const moved = { ...item, id: 'moved', startOffset: 0, endOffset: 11 }
  const other = { ...item, id: 'other', chapterSlug: 'select' }
  const resolved = resolveAnnotations([item, lost, moved, other], new Map([['joins', chapter]]))
  assert.deepEqual(Object.fromEntries(resolved.status), { [item.id]: 'exact', lost: 'lost', moved: 'moved', other: 'unknown' })
  assert.deepEqual([...resolved.located.keys()], [item.id, 'moved'])
  // Scroll mode shows one chapter at a time: what an earlier chapter told is kept
  const later = resolveAnnotations([item, lost, other], new Map([['select', { chapter: 'select', blocks: [{ id: 'select:1', text: 'Only inner joins here.' }] }]]))
  assert.deepEqual(Object.fromEntries(later.status), { [item.id]: 'unknown', lost: 'unknown', other: 'moved' })
  const merged = mergeResolved(resolved, later)
  assert.deepEqual(Object.fromEntries(merged.status), { [item.id]: 'exact', lost: 'lost', other: 'moved' })
  assert.deepEqual(merged.located.get(item.id), { start: at('joins:1', 4), end: at('joins:1', 15), moved: false })
  assert.equal(merged.located.has('lost'), false)
  assert.equal(merged.status.has('moved'), false, 'a removed highlight is forgotten')
})

// ── Items: API shapes, validation, order ────────────────────────────────

test('annotation items: replies are never trusted, bodies carry exactly the contract fields', () => {
  assert.deepEqual(parseAnnotation({ ...item, startOffset: 4.9, extra: 'ignored' }), item)
  assert.deepEqual(parseAnnotation({ ...item, chapterTitle: '', color: 'red', note: 7, endOffset: -3, updatedAt: null }), { ...item, chapterTitle: 'joins', endOffset: 0, updatedAt: '' })
  for (const broken of [null, 'x', [], { ...item, id: '' }, { ...item, startBlockId: 5 }, { ...item, quote: undefined }, { ...item, chapterSlug: '' }]) assert.equal(parseAnnotation(broken), null)
  assert.deepEqual(parseAnnotationList([item, null, { ...item }, { ...item, id: 'b' }, 'x']).map((a) => a.id), [item.id, 'b'], 'unusable and repeated entries are left out')
  assert.deepEqual(parseAnnotationList({ items: [item] }), [])
  assert.deepEqual(toAnnotationInput({ ...item, startOffset: 4.7, endOffset: '15' }), { ...input(), endOffset: 0 })
  assert.deepEqual(Object.keys(toAnnotationInput(item)), ['bookSlug', 'chapterSlug', 'startBlockId', 'startOffset', 'endBlockId', 'endOffset', 'quote', 'color', 'note'])
  assert.deepEqual(toAnnotationPatch({ color: 'blue', id: 'x', quote: 'y' }), { color: 'blue' })
  assert.deepEqual(toAnnotationPatch({ note: '' }), { note: '' })
})

test('what the API would refuse (422) is refused before it is sent', () => {
  assert.equal(annotationProblem(input()), null)
  assert.equal(annotationProblem(input({ quote: 'é'.repeat(2000), note: '😀'.repeat(2000) })), null, 'limits count characters, not UTF-16 units')
  assert.match(annotationProblem(input({ quote: 'x'.repeat(2001) })), /too long/)
  assert.match(annotationProblem(input({ quote: ' \n\t ' })), /Select some text/)
  assert.match(annotationProblem(input({ quote: '' })), /Select some text/)
  assert.match(annotationProblem(input({ endBlockId: 'windows:3' })), /one chapter/)
  assert.match(annotationProblem(input({ startBlockId: 'joins:\n1' })), /cannot be highlighted/)
  assert.match(annotationProblem(input({ startBlockId: `joins:${'9'.repeat(200)}` })), /cannot be highlighted/)
  assert.match(annotationProblem(input({ color: 'red' })), /cannot be highlighted/)
  assert.match(annotationProblem(input({ note: 'n'.repeat(2001) })), /2000 characters/)
  assert.match(annotationProblem(input(), 1000), /already has 1000 highlights/)
  assert.equal(annotationProblem(input(), 999), null)
  assert.equal(patchProblem({ color: 'pink' }), null)
  assert.equal(patchProblem({ note: '' }), null)
  assert.match(patchProblem({}), /Nothing to change/)
  assert.match(patchProblem({ color: 'red' }), /colour/)
  assert.match(patchProblem({ note: 'n'.repeat(2001) }), /2000/)
  assert.equal(charCount('a😀'), 2)
})

test('the notes list: chapters in the order of the book, highlights in reading order', () => {
  const mk = (id, chapterSlug, block, offset, createdAt = '2026-12-14T08:00:00Z') => ({ ...item, id, chapterSlug, startBlockId: `${chapterSlug}:${block}`, startOffset: offset, endBlockId: `${chapterSlug}:${block}`, endOffset: offset + 5, createdAt })
  const list = [mk('a', 'joins', 12, 0), mk('b', 'select', 3, 9), mk('c', 'joins', 2, 40), mk('d', 'joins', 2, 7), mk('e', 'joins', 'title', 3), mk('f', 'gone', 1, 0), mk('g', 'joins', 2, 7, '2026-12-13T08:00:00Z')]
  const chapters = [{ slug: 'select', title: 'SELECT basics' }, { slug: 'windows', title: 'Windows' }, { slug: 'joins', title: 'Joins' }]
  const groups = groupByChapter(list, chapters)
  assert.deepEqual(groups.map((g) => [g.chapterTitle, g.items.map((x) => x.id).join('')]), [['SELECT basics', 'b'], ['Joins', 'egdca']])
  // a highlight that was found again elsewhere is listed where it is drawn now
  const regrouped = groupByChapter(list, chapters, (x) => (x.id === 'a' ? { blockId: 'joins:0', offset: 2 } : null))
  assert.equal(regrouped[1].items.map((x) => x.id).join(''), 'eagdc')
  assert.ok(compareInText(mk('x', 'joins', 2, 7), mk('y', 'joins', 'broken', 0)) < 0, 'an unreadable block id sorts last')
  // list operations of optimistic changes: oldest first, as the API lists them
  const older = { ...item, id: 'old', createdAt: '2026-12-13T08:00:00Z' }
  const newer = { ...item, id: 'new', createdAt: '2026-12-15T08:00:00Z' }
  assert.deepEqual(upsertAnnotation([older, newer], item).map((x) => x.id), ['old', item.id, 'new'])
  assert.deepEqual(upsertAnnotation([older, item, newer], { ...item, color: 'pink' }).map((x) => x.color), ['yellow', 'pink', 'yellow'])
  assert.deepEqual(removeAnnotation([older, item, newer], [item.id, 'nope']).map((x) => x.id), ['old', 'new'])
  assert.equal(quoteLine('  one\n\n two   three '), 'one two three')
  assert.equal(quoteLine('x'.repeat(100), 10), `${'x'.repeat(9)}…`)
})

// ── API client ──────────────────────────────────────────────────────────

test('GET annotations: asks for one book, parses the list, errors carry status, code and fields', async () => {
  let request
  globalThis.fetch = async (url, init) => { request = { url, init }; return Response.json([item, { nope: true }]) }
  assert.deepEqual(await getAnnotations('sql basics'), [item])
  assert.equal(request.url, '/api/v1/me/annotations?book=sql%20basics')
  assert.equal(request.init.credentials, 'same-origin')
  assert.equal(request.init.method, undefined)
  for (const body of ['', 'not json', 'null', '{}']) {
    globalThis.fetch = async () => new Response(body, { status: 200 })
    assert.deepEqual(await getAnnotations('sql'), [], body)
  }
  for (const status of [400, 401, 403, 404, 500]) {
    globalThis.fetch = async () => new Response('{"error":{"code":"nope"}}', { status })
    await assert.rejects(getAnnotations('sql'), (error) => error instanceof AnnotationApiError && error.status === status && error.code === 'nope')
  }
  globalThis.fetch = async () => new Response('<html>bad gateway</html>', { status: 502 })
  await assert.rejects(getAnnotations('sql'), (error) => error.status === 502 && error.code === '')
  globalThis.fetch = async () => { throw new TypeError('offline') }
  await assert.rejects(getAnnotations('sql'), (error) => error instanceof AnnotationApiError && error.status === 0)
  // a cancelled query stays a cancellation, not an error message
  const aborted = new AbortController()
  aborted.abort()
  globalThis.fetch = async (_url, init) => { throw init.signal.reason }
  await assert.rejects(getAnnotations('sql', aborted.signal), (error) => !(error instanceof AnnotationApiError))
})

test('POST / PATCH / DELETE: exact bodies and paths; a 422 says which field', async () => {
  const calls = []
  globalThis.fetch = async (url, init) => { calls.push({ url, method: init.method, body: init.body === undefined ? undefined : JSON.parse(init.body), type: init.headers?.['Content-Type'] }); return Response.json(item, { status: 201 }) }
  assert.deepEqual(await createAnnotation({ ...item, startOffset: 4.2 }), item)
  assert.deepEqual(await patchAnnotation(item.id, { note: 'why', id: 'x' }), item)
  globalThis.fetch = async (url, init) => { calls.push({ url, method: init.method, body: init.body, type: init.headers?.['Content-Type'] }); return new Response(null, { status: 204 }) }
  assert.equal(await deleteAnnotation('a/b'), undefined)
  assert.deepEqual(calls, [
    { url: '/api/v1/me/annotations', method: 'POST', body: input(), type: 'application/json' },
    { url: `/api/v1/me/annotations/${item.id}`, method: 'PATCH', body: { note: 'why' }, type: 'application/json' },
    { url: '/api/v1/me/annotations/a%2Fb', method: 'DELETE', body: undefined, type: undefined },
  ])
  globalThis.fetch = async () => new Response('{"error":{"code":"validation_failed","fields":{"quote":"too_long"}}}', { status: 422 })
  await assert.rejects(createAnnotation(item), (error) => error.status === 422 && error.code === 'validation_failed' && error.fields.quote === 'too_long')
  globalThis.fetch = async () => new Response('', { status: 201 })
  assert.equal(await createAnnotation(item), null, 'a reply that cannot be read is null, not a throw')
  for (const call of [() => createAnnotation(item), () => patchAnnotation(item.id, { color: 'blue' }), () => deleteAnnotation(item.id)]) {
    globalThis.fetch = async () => new Response('{"error":{"code":"not_found"}}', { status: 404 })
    await assert.rejects(call(), (error) => error instanceof AnnotationApiError && error.status === 404)
    globalThis.fetch = async () => { throw new TypeError('offline') }
    await assert.rejects(call(), (error) => error instanceof AnnotationApiError && error.status === 0)
  }
})

// ── Optimistic changes + rollback ───────────────────────────────────────

/** A sync wired to a fake screen and a fake API whose replies the test decides. */
function syncWith(initial = []) {
  const shown = [initial]
  const errors = []
  const calls = []
  const pending = []
  const reply = (kind, ...args) => new Promise((resolve, reject) => { calls.push([kind, ...args]); pending.push({ resolve, reject }) })
  const counts = { changes: 0, stale: 0 }
  let n = 0
  const sync = createAnnotationSync({
    read: () => shown.at(-1),
    write: (items) => { shown.push(items) },
    create: (body) => reply('create', body),
    patch: (id, body) => reply('patch', id, body),
    remove: (id) => reply('delete', id),
    onError: (message) => { errors.push(message) },
    onChange: () => { counts.changes++ },
    onStale: () => { counts.stale++ },
    now: () => '2026-12-14T09:00:00.000Z',
    localId: () => `local-${++n}`,
  })
  return { sync, shown, errors, calls, pending, counts, now: () => shown.at(-1) }
}
const failure = (status, fields) => Object.assign(new Error('failed'), { status, fields })
const request = (over = {}) => ({ ...input(over), chapterTitle: 'Joins' })
const saved = { ...item, id: 'c0a8012e-1111-4222-8333-444455556666', createdAt: '2026-12-14T09:00:01Z', updatedAt: '2026-12-14T09:00:01Z' }

test('creating shows the highlight at once under a local id, then the saved item replaces it', async () => {
  const t = syncWith([item])
  const { id, done } = t.sync.create(request({ startOffset: 20.6, endOffset: 30, quote: 'both tables' }))
  assert.equal(id, 'local-1')
  assert.deepEqual(t.now().map((x) => x.id), [item.id, 'local-1'], 'shown before the request has an answer')
  assert.deepEqual(t.now()[1], { ...input({ startOffset: 20, endOffset: 30, quote: 'both tables' }), id: 'local-1', chapterTitle: 'Joins', createdAt: '2026-12-14T09:00:00.000Z', updatedAt: '2026-12-14T09:00:00.000Z' })
  assert.equal(t.counts.changes, 1, 'a refetch on its way is cancelled first')
  assert.deepEqual(t.calls, [['create', input({ startOffset: 20, endOffset: 30, quote: 'both tables' })]])
  t.pending[0].resolve(saved)
  await done
  assert.deepEqual(t.now(), [item, saved])
  assert.equal(t.sync.currentId('local-1'), saved.id, 'the local id leads to the saved highlight')
  assert.equal(t.sync.currentId('other'), 'other')
  assert.deepEqual(t.errors, [])
  // nothing loaded yet (`undefined`) is an empty list
  const u = syncWith(undefined)
  const first = u.sync.create(request())
  u.pending[0].resolve(saved)
  await first.done
  assert.deepEqual(u.now(), [saved])
})

test('a failed create takes the highlight back and says why, once', async () => {
  const cases = [
    [failure(500), 'Could not save your highlight. Please try again.'],
    [failure(0), 'Cannot reach the server. Your highlight was not saved.'],
    [failure(404), 'This chapter can no longer be highlighted.'],
    [failure(422, { bookSlug: 'limit' }), 'This book has reached its limit of highlights. Remove one to add another.'],
    [failure(422, { quote: 'too_long' }), 'That selection cannot be highlighted (2000 characters at most).'],
  ]
  for (const [error, message] of cases) {
    const t = syncWith([item])
    const { done } = t.sync.create(request())
    assert.equal(t.now().length, 2)
    t.pending[0].reject(error)
    await done
    assert.deepEqual(t.now(), [item])
    assert.deepEqual(t.errors, [message])
  }
  // refused before anything is shown or sent
  const t = syncWith([item])
  for (const bad of [request({ quote: '   ' }), request({ quote: 'x'.repeat(2001) }), request({ endBlockId: 'windows:1' }), request({ color: 'red' })]) {
    const { id, done } = t.sync.create(bad)
    await done
    assert.equal(id, null)
  }
  assert.equal(t.calls.length, 0)
  assert.equal(t.shown.length, 1)
  assert.equal(t.errors.length, 4)
})

test('a note typed onto a highlight that is still being created waits for its id', async () => {
  const t = syncWith([])
  const { id, done } = t.sync.create(request())
  const noted = t.sync.update(id, { note: 'remember this' })
  const recoloured = t.sync.update(id, { color: 'green' })
  assert.deepEqual([t.now()[0].id, t.now()[0].note, t.now()[0].color], ['local-1', 'remember this', 'green'], 'both changes are shown at once')
  assert.equal(t.calls.length, 1, 'only the create is on its way')
  t.pending[0].resolve(saved)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(t.calls[1], ['patch', saved.id, { note: 'remember this' }], 'sent with the id the server gave')
  assert.deepEqual([t.now()[0].id, t.now()[0].note, t.now()[0].color], [saved.id, 'remember this', 'green'], 'the waiting changes stay on screen')
  t.pending[1].resolve({ ...saved, note: 'remember this' })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(t.calls[2], ['patch', saved.id, { color: 'green' }])
  t.pending[2].resolve({ ...saved, note: 'remember this', color: 'green', updatedAt: '2026-12-14T09:00:03Z' })
  await Promise.all([done, noted, recoloured])
  assert.deepEqual(t.now(), [{ ...saved, note: 'remember this', color: 'green', updatedAt: '2026-12-14T09:00:03Z' }])
  assert.deepEqual(t.errors, [])
  // the create fails: what waited for it is dropped without a request and without a second message
  const u = syncWith([])
  const made = u.sync.create(request())
  const waiting = u.sync.update(made.id, { note: 'lost' })
  u.pending[0].reject(failure(500))
  await Promise.all([made.done, waiting])
  assert.deepEqual(u.now(), [])
  assert.equal(u.calls.length, 1)
  assert.equal(u.errors.length, 1)
})

test('a failed change takes back exactly that change; other waiting changes go on', async () => {
  const t = syncWith([item])
  const colour = t.sync.update(item.id, { color: 'blue' })
  const note = t.sync.update(item.id, { note: 'kept' })
  assert.deepEqual([t.now()[0].color, t.now()[0].note], ['blue', 'kept'])
  assert.deepEqual(t.calls, [['patch', item.id, { color: 'blue' }]], 'one request at a time for one highlight')
  t.pending[0].reject(failure(500))
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual([t.now()[0].color, t.now()[0].note], ['yellow', 'kept'], 'the colour is back, the note still shown')
  assert.deepEqual(t.errors, ['Could not save your change. Please try again.'])
  t.pending[1].resolve({ ...item, note: 'kept' })
  await Promise.all([colour, note])
  assert.deepEqual(t.now(), [{ ...item, note: 'kept' }])
  // a reply that cannot be read keeps the optimistic item
  const done = t.sync.update(item.id, { color: 'pink' })
  t.pending[2].resolve(null)
  await done
  assert.deepEqual(t.now(), [{ ...item, note: 'kept', color: 'pink' }])
  // refused before it is sent
  await t.sync.update(item.id, { note: 'n'.repeat(2001) })
  await t.sync.update(item.id, {})
  await t.sync.update('unknown-id', { color: 'blue' })
  assert.equal(t.calls.length, 3)
  assert.equal(t.errors.length, 3)
  // the highlight is gone on the server (404): it leaves the list
  const gone = t.sync.update(item.id, { color: 'green' })
  t.pending[3].reject(failure(404))
  await gone
  assert.deepEqual(t.now(), [])
  assert.equal(t.errors.at(-1), 'This highlight no longer exists.')
})

test('deleting: gone at once, back again when the server refuses; already gone is fine', async () => {
  const other = { ...item, id: 'other', createdAt: '2026-12-14T07:00:00Z' }
  const t = syncWith([other, item])
  const removed = t.sync.remove(other.id)
  assert.deepEqual(t.now(), [item])
  assert.deepEqual(t.calls, [['delete', 'other']])
  t.pending[0].reject(failure(500))
  await removed
  assert.deepEqual(t.now(), [other, item], 'back in its place')
  assert.deepEqual(t.errors, ['Could not remove your highlight. Please try again.'])
  const again = t.sync.remove(other.id)
  t.pending[1].reject(failure(404))
  await again
  assert.deepEqual(t.now(), [item])
  assert.equal(t.errors.length, 1, 'a highlight that was already gone is not an error')
  // different highlights do not wait for each other
  const u = syncWith([other, item])
  const a = u.sync.remove(other.id)
  const b = u.sync.update(item.id, { color: 'pink' })
  assert.deepEqual(u.calls, [['delete', 'other'], ['patch', item.id, { color: 'pink' }]])
  u.pending[1].resolve({ ...item, color: 'pink' })
  u.pending[0].resolve()
  await Promise.all([a, b])
  assert.deepEqual(u.now(), [{ ...item, color: 'pink' }])
  // deleted while it was still being created: created, then deleted with its real id
  const v = syncWith([])
  const made = v.sync.create(request())
  const dropped = v.sync.remove(made.id)
  assert.deepEqual(v.now(), [])
  v.pending[0].resolve(saved)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(v.now(), [], 'it does not flash back')
  assert.deepEqual(v.calls[1], ['delete', saved.id])
  v.pending[1].resolve()
  await Promise.all([made.done, dropped])
  assert.deepEqual(v.now(), [])
})

test('401 / 403 stops every further call; nothing ever rejects or throws', async () => {
  for (const [status, message] of [[401, 'Your session has expired. Sign in again to keep your highlights.'], [403, 'This account cannot keep highlights.']]) {
    const other = { ...item, id: 'other', createdAt: '2026-12-14T07:00:00Z' }
    const t = syncWith([other, item])
    const first = t.sync.update(item.id, { color: 'blue' })
    const second = t.sync.update(item.id, { note: 'waiting' })
    t.pending[0].reject(failure(status))
    await Promise.all([first, second])
    assert.deepEqual(t.now(), [other, item], 'the failed change and the one waiting behind it are taken back')
    assert.deepEqual(t.errors, [message])
    assert.equal(t.sync.stopped, true)
    assert.equal(t.sync.create(request()).id, null)
    await t.sync.update(other.id, { color: 'pink' })
    await t.sync.remove(other.id)
    assert.equal(t.calls.length, 1, 'nothing more is sent')
    assert.deepEqual(t.now(), [other, item])
    assert.equal(t.errors.length, 4, 'each refused change says that the session ended')
  }
  // a screen or a message handler that throws never becomes a rejection
  const sync = createAnnotationSync({
    read: () => [item],
    write: () => { throw new Error('screen gone') },
    create: async () => { throw failure(500) },
    patch: async () => { throw failure(500) },
    remove: async () => { throw failure(500) },
    onError: () => { throw new Error('no place for a message') },
    onChange: () => { throw new Error('nothing to cancel') },
  })
  await sync.create(request()).done
  await sync.update(item.id, { color: 'blue' })
  await sync.remove(item.id)
  // a create whose reply cannot be read: kept as shown, and the list is fetched again
  const t = syncWith([])
  const { done } = t.sync.create(request())
  t.pending[0].resolve(null)
  await done
  assert.equal(t.now().length, 1)
  assert.equal(t.counts.stale, 1)
  assert.equal(annotationErrorMessage('remove', failure(0)), 'Cannot reach the server. Your highlight was not removed.')
  assert.equal(annotationErrorMessage('patch', failure(422)), 'That change was not accepted. A note can be 2000 characters at most.')
  assert.equal(annotationErrorMessage('patch', failure(0)), 'Cannot reach the server. Your change was not saved.')
  assert.equal(annotationErrorMessage('create', failure(422, {})), 'That selection cannot be highlighted.')
})
