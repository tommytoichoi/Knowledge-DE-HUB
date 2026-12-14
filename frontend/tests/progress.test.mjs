import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { getProgress, putProgress, ProgressApiError } from '../src/features/progress/api.ts'
import { bookPercent, clampPercent, percentLabel } from '../src/features/progress/percent.ts'
import { isSavablePosition, parseProgressList, upsertProgress } from '../src/features/progress/progress-items.ts'
import { createProgressSaver } from '../src/features/progress/progress-saver.ts'
import { resumeTarget } from '../src/features/progress/resume.ts'
import { chapterEndsInView, chapterFractionInView } from '../src/reader/anchors.ts'

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

/** Timers the test moves by hand. */
function fakeTimers() {
  let now = 0, seq = 0
  const timers = new Map()
  return {
    setTimer: (run, ms) => { timers.set(++seq, { run, at: now + ms }); return seq },
    clearTimer: (id) => { timers.delete(id) },
    advance(ms) {
      const end = now + ms
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!due) break
        timers.delete(due[0])
        now = due[1].at
        due[1].run()
      }
      now = end
    },
    get waiting() { return timers.size },
  }
}
const settle = () => new Promise((resolve) => setImmediate(resolve))
const at = (blockId, offset = 0, percent = 10, chapterSlug = 'joins') => ({ chapterSlug, blockId, offset, percent })

function saverWith(save) {
  const timers = fakeTimers()
  const sent = []
  const saver = createProgressSaver({
    save: (position, keepalive) => { sent.push({ ...position, keepalive }); return save ? save(position, keepalive) : Promise.resolve() },
    setTimer: timers.setTimer, clearTimer: timers.clearTimer,
  })
  return { saver, sent, timers }
}

test('a changed position is saved once, after 2 s without a further change', async () => {
  const { saver, sent, timers } = saverWith()
  saver.update(at('joins:1'))
  timers.advance(1500)
  saver.update(at('joins:2'))
  timers.advance(1999)
  assert.equal(sent.length, 0)
  timers.advance(1)
  assert.deepEqual(sent, [{ ...at('joins:2'), keepalive: false }])
  await settle()
  timers.advance(10_000)
  assert.equal(sent.length, 1)
})

test('identical consecutive positions are not saved again; the percent alone is no change', async () => {
  const { saver, sent, timers } = saverWith()
  saver.update(at('joins:2', 40, 10))
  timers.advance(2000)
  await settle()
  saver.update(at('joins:2', 40, 10))
  saver.update(at('joins:2', 40, 12.5)) // pages were re-cut: same passage, other percent
  assert.equal(timers.waiting, 0)
  timers.advance(5000)
  assert.equal(sent.length, 1)
  saver.update(at('joins:2', 41))
  timers.advance(2000)
  assert.equal(sent.length, 2)
})

test('the position a reader starts from is a baseline; returning to the saved passage cancels the save', () => {
  const { saver, sent, timers } = saverWith()
  saver.seed(at('joins:5'))
  saver.update(at('joins:5'))
  timers.advance(5000)
  assert.equal(sent.length, 0)
  saver.update(at('joins:6'))
  timers.advance(1000)
  saver.update(at('joins:5')) // turned back within the debounce
  timers.advance(5000)
  assert.equal(sent.length, 0)
})

test('while waiting, a fresher percent of the same passage is sent without restarting the debounce', () => {
  const { saver, sent, timers } = saverWith()
  saver.update(at('joins:3', 0, 20))
  timers.advance(1500)
  saver.update(at('joins:3', 0, 21))
  timers.advance(500)
  assert.deepEqual(sent, [{ ...at('joins:3', 0, 21), keepalive: false }])
})

test('flush sends a waiting position at once with keepalive and nothing when nothing waits', () => {
  const { saver, sent, timers } = saverWith()
  saver.flush()
  assert.equal(sent.length, 0)
  saver.update(at('joins:7'))
  saver.flush()
  assert.deepEqual(sent, [{ ...at('joins:7'), keepalive: true }])
  timers.advance(5000)
  saver.flush()
  assert.equal(sent.length, 1)
})

test('one request at a time: a newer position waits for the one in flight, a closing page does not', async () => {
  let release
  const { saver, sent, timers } = saverWith(() => new Promise((resolve) => { release = resolve }))
  saver.update(at('joins:1'))
  timers.advance(2000)
  saver.update(at('joins:2'))
  timers.advance(2000)
  assert.equal(sent.length, 1) // joins:2 is held back
  release()
  await settle()
  assert.deepEqual(sent.map((p) => p.blockId), ['joins:1', 'joins:2'])
  saver.update(at('joins:3'))
  saver.flush() // page hidden while joins:2 is still in flight
  assert.deepEqual(sent.map((p) => [p.blockId, p.keepalive]), [['joins:1', false], ['joins:2', false], ['joins:3', true]])
})

test('failed saves never reject; 401/403 stop saving, other failures allow the same position again', async () => {
  const unhandled = []
  const onUnhandled = (reason) => unhandled.push(reason)
  process.on('unhandledRejection', onUnhandled)
  try {
    for (const status of [401, 403]) {
      const { saver, sent, timers } = saverWith(() => Promise.reject(new ProgressApiError(status, 'no')))
      saver.update(at('joins:1'))
      timers.advance(2000)
      await settle()
      saver.update(at('joins:2'))
      timers.advance(5000)
      saver.flush()
      assert.equal(sent.length, 1, `stopped after ${status}`)
    }
    let fail = true
    const { saver, sent, timers } = saverWith(() => (fail ? Promise.reject(new ProgressApiError(500, 'down')) : Promise.resolve()))
    saver.update(at('joins:1'))
    timers.advance(2000)
    await settle()
    fail = false
    saver.update(at('joins:1')) // not saved before, so not a duplicate
    timers.advance(2000)
    assert.equal(sent.length, 2)
    const thrower = saverWith(() => { throw new Error('sync failure') })
    thrower.saver.update(at('joins:1'))
    thrower.timers.advance(2000)
    await settle()
    assert.deepEqual(unhandled, [])
  } finally {
    process.off('unhandledRejection', onUnhandled)
  }
})

test('dispose sends what is waiting and ignores later positions', () => {
  const { saver, sent, timers } = saverWith()
  saver.update(at('joins:4'))
  saver.dispose()
  saver.update(at('joins:5'))
  timers.advance(5000)
  assert.deepEqual(sent, [{ ...at('joins:4'), keepalive: true }])
})

test('percent: written chapters count equally, unwritten ones count nothing, always 0–100', () => {
  const book = [
    { slug: 'a', written: true }, { slug: 'stub', written: false },
    { slug: 'b', written: true }, { slug: 'c', written: true }, { slug: 'd', written: true },
  ]
  assert.equal(bookPercent(book, 'a', 0), 0)
  assert.equal(bookPercent(book, 'a', 1), 25)
  assert.equal(bookPercent(book, 'stub', 0.7), 25) // an unwritten chapter adds nothing
  assert.equal(bookPercent(book, 'b', 0.5), 37.5)
  assert.equal(bookPercent(book, 'd', 1), 100)
  assert.equal(bookPercent(book, 'd', 7), 100)
  assert.equal(bookPercent(book, 'c', -1), 50)
  assert.equal(bookPercent(book, 'b', Number.NaN), 25)
  assert.equal(bookPercent(book, 'missing', 0.5), 0)
  assert.equal(bookPercent([{ slug: 'stub', written: false }], 'stub', 1), 0)
  assert.equal(bookPercent([], 'a', 0.5), 0)
  // the single written chapter of a book: finishing it finishes the book
  assert.equal(bookPercent([{ slug: 'only', written: true }, { slug: 'soon', written: false }], 'only', 1), 100)
  // Pages mode: fraction of the chapter's own pages, whatever else shares the spread
  const cut = ['a', 'a', 'a', 'a', 'b', 'b'].map((chapter) => ({ kind: 'flow', chapter }))
  assert.equal(chapterFractionInView(cut, [0, 1], 'a'), 0.5)
  assert.equal(chapterFractionInView(cut, [3, 4], 'a'), 1)
  assert.equal(chapterFractionInView(cut, [3, 4], 'b'), 0.5)
  assert.equal(chapterFractionInView(cut, [0], 'b'), 0)
  assert.equal(chapterFractionInView(cut, [9], 'a'), 0)
  assert.equal(chapterFractionInView(cut, [0], 'missing'), 0)
  for (const [value, expected] of [[-3, 0], [140, 100], [Number.NaN, 0], [Number.POSITIVE_INFINITY, 0], [12.345, 12.35]]) assert.equal(clampPercent(value), expected)
  assert.deepEqual([0, 0.2, 41.5, 99.6, 100].map(percentLabel), [0, 1, 42, 99, 100])
})

test('resume decision table', () => {
  const chapters = ['intro', 'joins', 'windows']
  const saved = { chapterSlug: 'joins', blockId: 'joins:12', offset: 37 }
  const anchor = { chapter: 'joins', blockId: 'joins:12', offset: 37 }
  assert.deepEqual(resumeTarget(saved, undefined, chapters), anchor, 'no ?chapter= → saved passage')
  assert.deepEqual(resumeTarget(saved, 'joins', chapters), anchor, '?chapter= is the saved chapter → saved passage')
  assert.equal(resumeTarget(saved, 'windows', chapters), null, 'another chapter in the URL wins')
  assert.equal(resumeTarget(saved, 'no-such-chapter', chapters), null, 'an unknown chapter in the URL is still another chapter')
  assert.equal(resumeTarget(null, undefined, chapters), null, 'no saved progress')
  assert.equal(resumeTarget(undefined, 'joins', chapters), null)
  assert.equal(resumeTarget(saved, undefined, ['intro', 'windows']), null, 'saved chapter no longer in the book')
  assert.equal(resumeTarget(saved, 'joins', ['intro', 'windows']), null)
  // damaged positions fall back to the start of the saved chapter instead of another chapter's block
  assert.deepEqual(resumeTarget({ chapterSlug: 'joins', blockId: 'windows:3', offset: 9 }, undefined, chapters), { chapter: 'joins', blockId: 'joins:title', offset: 0 })
  assert.deepEqual(resumeTarget({ chapterSlug: 'joins', blockId: 'joins:4', offset: -2.5 }, undefined, chapters), { chapter: 'joins', blockId: 'joins:4', offset: 0 })
})

test('chapter ends in view: last written page of a chapter, never a stub', () => {
  const flow = (chapter) => ({ kind: 'flow', chapter })
  const pages = [flow('a'), flow('a'), flow('b'), { kind: 'stub', chapter: 'c' }, flow('d')]
  assert.deepEqual(chapterEndsInView(pages, [0]), [])
  assert.deepEqual(chapterEndsInView(pages, [1, 2]), ['a', 'b'])
  assert.deepEqual(chapterEndsInView(pages, [3, 4]), ['d'])
  assert.deepEqual(chapterEndsInView(pages, [3]), [])
  assert.deepEqual(chapterEndsInView(pages, [9]), [])
})

const item = { bookSlug: 'sql', bookTitle: 'SQL', chapterSlug: 'joins', chapterTitle: 'Joins', blockId: 'joins:2', offset: 4, percent: 42.5, updatedAt: '2026-12-14T08:00:00Z' }

test('progress list: same-origin GET, unusable items dropped, numbers made safe', async () => {
  globalThis.fetch = async (url, init) => {
    assert.equal(url, '/api/v1/me/progress')
    assert.equal(init.credentials, 'same-origin')
    return Response.json([item, { bookSlug: 'broken' }, null, { ...item, bookSlug: 'dbt', percent: 250, offset: -3, bookTitle: '' }])
  }
  const list = await getProgress()
  assert.deepEqual(list[0], item)
  assert.deepEqual(list.map((p) => [p.bookSlug, p.bookTitle, p.percent, p.offset]), [['sql', 'SQL', 42.5, 4], ['dbt', 'dbt', 100, 0]])
  assert.deepEqual(parseProgressList({ not: 'a list' }), [])
  for (const status of [401, 403, 500]) {
    globalThis.fetch = async () => new Response('{}', { status })
    await assert.rejects(getProgress(), (error) => error instanceof ProgressApiError && error.status === status)
  }
  globalThis.fetch = async () => { throw new TypeError('offline') }
  await assert.rejects(getProgress(), (error) => error instanceof ProgressApiError && error.status === 0)
})

test('saving sends exactly the four contract fields with a whole offset and a clamped percent', async () => {
  let request
  globalThis.fetch = async (url, init) => { request = { url, init }; return Response.json(item) }
  const saved = await putProgress('sql basics', { chapterSlug: 'joins', blockId: 'joins:2', offset: 4.9, percent: 142.123, bookSlug: 'extra', updatedAt: 'extra' }, true)
  assert.equal(request.url, '/api/v1/me/books/sql%20basics/progress')
  assert.equal(request.init.method, 'PUT')
  assert.equal(request.init.keepalive, true)
  assert.equal(request.init.credentials, 'same-origin')
  assert.equal(request.init.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(request.init.body), { chapterSlug: 'joins', blockId: 'joins:2', offset: 4, percent: 100 })
  assert.deepEqual(saved, item)
  for (const status of [401, 403, 404]) {
    globalThis.fetch = async () => new Response('{"error":{"code":"x","message":"y"}}', { status })
    await assert.rejects(putProgress('sql', at('joins:2')), (error) => error instanceof ProgressApiError && error.status === status)
  }
  globalThis.fetch = async () => new Response('not json', { status: 200 })
  assert.equal(await putProgress('sql', at('joins:2')), null)
})

test('positions the API would refuse are not savable; a save moves its book to the front', () => {
  assert.equal(isSavablePosition(at('joins:2')), true)
  assert.equal(isSavablePosition(at('')), false)
  assert.equal(isSavablePosition(at('x'.repeat(201))), false)
  assert.equal(isSavablePosition(at('joins:\n2')), false)
  assert.equal(isSavablePosition(at('joins:2', 0, 10, '')), false)
  const other = { ...item, bookSlug: 'dbt' }
  const newer = { ...item, percent: 60 }
  assert.deepEqual(upsertProgress([other, item], newer), [newer, other])
  assert.deepEqual(upsertProgress([], item), [item])
})
