import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { ANON_ID_KEY, ANON_ID_PATTERN, getAnonId } from '../src/features/progress/anon-id.ts'
import { postEvents } from '../src/features/progress/api.ts'
import { createReadingEvents } from '../src/features/progress/reading-events.ts'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
  delete globalThis.navigator.sendBeacon
})

/** A clock and timers the test moves by hand. */
function fakeClock() {
  let now = 1_000_000, seq = 0
  const timers = new Map()
  return {
    now: () => now,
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
    /** The clock moves but no timer runs: a sleeping laptop. */
    sleep(ms) { now += ms },
  }
}

function tracker(options = {}) {
  const clock = fakeClock()
  const batches = []
  const events = createReadingEvents({
    bookSlug: 'sql',
    send: (batch, mode) => { batches.push({ mode, events: batch }) },
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer,
    ...options,
  })
  const kinds = () => batches.flatMap((b) => b.events.map((e) => `${e.kind}:${e.chapterSlug}:${e.seconds}`))
  return { events, clock, batches, kinds }
}

test('events wait for the 30 s flush; open is sent once per chapter change with the seconds read', () => {
  const { events, clock, batches, kinds } = tracker()
  events.open('intro', true)
  events.open('intro', true) // same chapter again (re-render): not a second open
  clock.advance(29_999)
  assert.equal(batches.length, 0)
  clock.advance(1)
  assert.deepEqual(kinds(), ['open:intro:0', 'page:intro:30'])
  assert.equal(batches[0].mode, 'timer')
  clock.advance(30_000)
  assert.deepEqual(kinds().slice(2), ['page:intro:30'])
  for (const event of batches.flatMap((b) => b.events)) {
    assert.deepEqual(Object.keys(event).sort(), ['bookSlug', 'chapterSlug', 'kind', 'seconds'])
    assert.equal(event.bookSlug, 'sql')
    assert.ok(Number.isInteger(event.seconds) && event.seconds >= 0 && event.seconds <= 3600)
  }
})

test('seconds belong to the chapter they were read in; leaving and returning opens again', () => {
  const { events, clock, kinds } = tracker()
  events.open('intro', true)
  clock.advance(12_400)
  events.open('joins', true)
  clock.advance(5_000)
  events.open('intro', true)
  clock.advance(12_600) // 30 s since the start: timer flush
  assert.deepEqual(kinds(), ['open:intro:0', 'page:intro:12', 'open:joins:0', 'page:joins:5', 'open:intro:0', 'page:intro:12'])
})

test('an unwritten chapter is not reading: leave reports the time so far and stops the clock', () => {
  const { events, clock, kinds } = tracker()
  events.leave() // nothing open yet: no effect
  events.open('intro', true)
  clock.advance(12_000)
  events.leave() // a "coming soon" page came on screen
  clock.advance(40_000) // looked at it for 40 s: counts for nobody
  events.leave()
  events.open('intro', true) // back to the text: a new open
  clock.advance(5_000)
  events.flush('hide')
  assert.deepEqual(kinds(), ['open:intro:0', 'page:intro:12', 'open:intro:0', 'page:intro:5'])
})

test('partial seconds carry over to the next flush and a flush with 0 seconds sends no page event', () => {
  const { events, clock, batches, kinds } = tracker({ intervalMs: 1_500 })
  events.open('intro', true)
  clock.advance(1_500)
  clock.advance(1_500)
  assert.deepEqual(kinds(), ['open:intro:0', 'page:intro:1', 'page:intro:2'])
  const quiet = tracker({ intervalMs: 400 })
  quiet.events.open('intro', true)
  quiet.clock.advance(400)
  assert.deepEqual(quiet.kinds(), ['open:intro:0'])
  quiet.clock.advance(400)
  assert.equal(quiet.batches.length, 1) // 0.8 s read, nothing queued: no request at all
  assert.equal(batches.length, 2)
})

test('only visible time counts and the timer rests while the tab is hidden', () => {
  const { events, clock, batches, kinds } = tracker()
  events.open('intro', true)
  clock.advance(10_000)
  events.setVisible(false)
  events.flush('hide')
  assert.deepEqual(batches.map((b) => b.mode), ['hide'])
  assert.deepEqual(kinds(), ['open:intro:0', 'page:intro:10'])
  clock.advance(600_000) // ten minutes in another tab
  assert.equal(batches.length, 1)
  events.setVisible(true)
  clock.advance(30_000)
  assert.deepEqual(kinds().slice(2), ['page:intro:30'])
})

test('a reader opened in a background tab counts nothing until it is shown', () => {
  const { events, clock, batches, kinds } = tracker({ visible: false })
  events.open('intro', true)
  clock.advance(120_000)
  assert.equal(batches.length, 0)
  events.setVisible(true)
  clock.advance(30_000)
  assert.deepEqual(kinds(), ['open:intro:0', 'page:intro:30'])
})

test('a stopped clock (sleep) never becomes hours of reading; seconds stay within the contract', () => {
  const { events, clock, kinds } = tracker()
  events.open('intro', true)
  clock.sleep(8 * 3600_000)
  events.flush('timer')
  assert.deepEqual(kinds(), ['open:intro:0', 'page:intro:60'])
})

test('complete: once per chapter per visit, only for a fully readable chapter that was opened', () => {
  const { events, clock, kinds } = tracker()
  events.setEnds(['intro']) // end on screen before the chapter is the one being read
  events.open('intro', true)
  events.setEnds([])
  events.setEnds(['intro']) // scrolled away and back
  events.open('preview', false) // locked, preview-gated or an unwritten stub
  events.setEnds(['preview'])
  events.open('joins', true)
  events.setEnds(['windows']) // end of a chapter never opened (left page of a spread after a jump)
  events.open('intro', true)
  events.setEnds(['intro'])
  clock.advance(30_000)
  const sent = kinds()
  assert.deepEqual(sent.filter((k) => k.startsWith('complete')), ['complete:intro:0'])
  assert.deepEqual(sent.filter((k) => k.startsWith('open')), ['open:intro:0', 'open:preview:0', 'open:joins:0', 'open:intro:0'])
})

test('complete follows a chapter that becomes readable (sign-in) while its end is on screen', () => {
  const { events, clock, kinds } = tracker()
  events.open('joins', false)
  events.setEnds(['joins'])
  events.open('joins', true)
  clock.advance(30_000)
  assert.deepEqual(kinds(), ['open:joins:0', 'complete:joins:0', 'page:joins:30'])
})

test('a burst of events is flushed early and no request carries more than 50 events', () => {
  const { events, batches } = tracker()
  for (let i = 0; i < 20; i++) events.open(`chapter-${i}`, true)
  assert.equal(batches.length, 1) // 20 queued → sent without waiting for the timer
  assert.equal(batches[0].events.length, 20)
  const big = tracker({ flushSize: 1000 })
  for (let i = 0; i < 120; i++) big.events.open(`chapter-${i}`, true)
  big.events.flush('hide')
  assert.deepEqual(big.batches.map((b) => b.events.length), [50, 50, 20])
  assert.ok(big.batches.every((b) => b.mode === 'hide'))
})

test('the early flush restarts the 30 s cadence', () => {
  const { events, clock, batches } = tracker({ flushSize: 2 })
  events.open('intro', true)
  clock.advance(20_000)
  events.open('joins', true) // open + page(intro) + open: over the limit → flush now
  assert.equal(batches.length, 1)
  clock.advance(29_999)
  assert.equal(batches.length, 1)
  clock.advance(1)
  assert.equal(batches.length, 2)
})

test('failed sends are dropped silently, sync or async, and reading goes on', async () => {
  const unhandled = []
  const onUnhandled = (reason) => unhandled.push(reason)
  process.on('unhandledRejection', onUnhandled)
  try {
    let calls = 0
    const failing = tracker({ send: () => { calls++; return calls === 1 ? Promise.reject(new Error('offline')) : (() => { throw new Error('boom') })() } })
    failing.events.open('intro', true)
    failing.clock.advance(30_000)
    failing.clock.advance(30_000)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(calls, 2)
    assert.deepEqual(unhandled, [])
  } finally {
    process.off('unhandledRejection', onUnhandled)
  }
})

test('dispose sends the last batch in hide mode and silences the tracker', () => {
  const { events, clock, batches, kinds } = tracker()
  events.open('intro', true)
  clock.advance(4_000)
  events.dispose()
  assert.deepEqual(batches.map((b) => b.mode), ['hide'])
  assert.deepEqual(kinds(), ['open:intro:0', 'page:intro:4'])
  events.open('joins', true)
  events.flush('hide')
  clock.advance(120_000)
  assert.equal(batches.length, 1)
})

const event = { bookSlug: 'sql', chapterSlug: 'joins', kind: 'page', seconds: 30 }

test('batches are POSTed as JSON with the anon id and exactly the contract fields', async () => {
  let request
  globalThis.fetch = async (url, init) => { request = { url, init }; return new Response(null, { status: 204 }) }
  await postEvents('anon-1234', [{ ...event, seconds: 29.87, userId: 'u1', title: 'never sent' }, { ...event, bookSlug: '' }])
  assert.equal(request.url, '/api/v1/events')
  assert.equal(request.init.method, 'POST')
  assert.equal(request.init.credentials, 'same-origin')
  assert.equal(request.init.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(request.init.body), { anonId: 'anon-1234', events: [{ bookSlug: 'sql', chapterSlug: 'joins', kind: 'page', seconds: 30 }] })
  request = undefined
  await postEvents('anon-1234', [])
  await postEvents('anon-1234', [{ ...event, bookSlug: '' }])
  assert.equal(request, undefined, 'an empty batch is not sent')
})

test('page hide uses sendBeacon with a JSON blob and falls back to fetch with keepalive', async () => {
  const beacons = []
  let fetched = 0
  globalThis.fetch = async (_url, init) => { fetched++; assert.equal(init.keepalive, true); return new Response(null, { status: 204 }) }
  globalThis.navigator.sendBeacon = (url, blob) => { beacons.push({ url, blob }); return true }
  await postEvents('anon-1234', [event], true)
  assert.equal(fetched, 0)
  assert.equal(beacons[0].url, '/api/v1/events')
  assert.equal(beacons[0].blob.type, 'application/json')
  assert.deepEqual(JSON.parse(await beacons[0].blob.text()), { anonId: 'anon-1234', events: [event] })
  globalThis.navigator.sendBeacon = () => false // the browser refused to queue it
  await postEvents('anon-1234', [event], true)
  assert.equal(fetched, 1)
  globalThis.navigator.sendBeacon = () => { throw new Error('blocked') }
  await postEvents('anon-1234', [event], true)
  assert.equal(fetched, 2)
  delete globalThis.navigator.sendBeacon
  await postEvents('anon-1234', [event], true)
  assert.equal(fetched, 3)
})

test('sending events never rejects', async () => {
  globalThis.fetch = async () => { throw new TypeError('offline') }
  await postEvents('anon-1234', [event])
  globalThis.fetch = async () => new Response('{"error":{"code":"forbidden","message":"admin"}}', { status: 403 })
  await postEvents('anon-1234', [event], true)
})

test('anon id: created once, kept under dehub.anon, replaced when it does not fit the API rule', () => {
  const store = new Map()
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v) } }
  const id = getAnonId(storage)
  assert.match(id, ANON_ID_PATTERN)
  assert.equal(store.get(ANON_ID_KEY), id)
  assert.equal(ANON_ID_KEY, 'dehub.anon')
  assert.equal(getAnonId(storage), id)
  store.set(ANON_ID_KEY, 'bad id!')
  const replaced = getAnonId(storage)
  assert.match(replaced, ANON_ID_PATTERN)
  assert.notEqual(replaced, 'bad id!')
  assert.equal(store.get(ANON_ID_KEY), replaced)
  // storage blocked: still one valid id for the whole visit
  const blocked = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
  const inMemory = getAnonId(blocked)
  assert.match(inMemory, ANON_ID_PATTERN)
  assert.equal(getAnonId(blocked), inMemory)
  assert.equal(getAnonId(null), inMemory)
})
