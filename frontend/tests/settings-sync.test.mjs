import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { getSettings, parseSettings, putSettings, SettingsApiError, toSettingsInput } from '../src/features/settings/api.ts'
import { createSettingsSync, settingsKey } from '../src/features/settings/settings-sync.ts'

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

const DAY = { theme: 'day', font: 'serif', fontSize: 18, lineHeight: 1.7, margins: 'normal', layout: 'pages' }
const NIGHT = { theme: 'night', font: 'sans', fontSize: 20, lineHeight: 1.85, margins: 'wide', layout: 'scroll' }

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
/** Lets promise callbacks that are already due run. */
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }
/** A promise the test resolves or rejects by hand. */
function deferred() {
  let resolve, reject
  const promise = new Promise((a, b) => { resolve = a; reject = b })
  return { promise, resolve, reject }
}

/** A browser (its local settings) wired to a sync whose server the test controls. */
function harness({ local = DAY, stored = true, load, save } = {}) {
  const timers = fakeTimers()
  const state = { local: { ...local }, applied: [], saves: [] }
  const sync = createSettingsSync({
    load: load ?? (async () => null),
    save: save ?? (async (settings, keepalive) => { state.saves.push({ settings, keepalive }) }),
    getLocal: () => state.local,
    hasLocal: () => stored,
    // like the real store: applying notifies the listeners, and the sync is one of them
    applyRemote: (settings) => { state.applied.push(settings); state.local = { ...settings }; sync.changed() },
    delayMs: 800,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  })
  /** The reader changes something in the Display panel. */
  const change = (patch) => { state.local = { ...state.local, ...patch }; sync.changed() }
  return { sync, timers, state, change }
}

test('settings saved on the account win, are applied here and are not sent back', async () => {
  const h = harness({ local: DAY, load: async () => NIGHT })
  await h.sync.start()
  h.timers.advance(5000)
  await settle()
  assert.deepEqual(h.state.applied, [NIGHT])
  assert.deepEqual(h.state.local, NIGHT)
  assert.equal(h.state.saves.length, 0)
})

test('the same settings on both sides: nothing is applied, nothing is sent', async () => {
  const h = harness({ local: DAY, load: async () => ({ ...DAY }) })
  await h.sync.start()
  h.timers.advance(5000)
  assert.equal(h.state.applied.length, 0)
  assert.equal(h.state.saves.length, 0)
})

test('an account without settings takes the ones this browser holds', async () => {
  const h = harness({ local: NIGHT, stored: true })
  await h.sync.start()
  await settle()
  assert.deepEqual(h.state.saves, [{ settings: NIGHT, keepalive: false }])
  assert.equal(h.state.applied.length, 0)
})

test('a browser that only has the defaults does not write them to the account', async () => {
  const h = harness({ local: DAY, stored: false })
  await h.sync.start()
  h.timers.advance(5000)
  assert.equal(h.state.saves.length, 0)
})

test('a change made before the first answer is kept and sent, the answer is not applied over it', async () => {
  const answer = deferred()
  const h = harness({ local: DAY, load: () => answer.promise })
  const started = h.sync.start()
  h.change({ theme: 'sepia' })
  assert.equal(h.state.saves.length, 0, 'nothing is sent before the account is known')
  answer.resolve(NIGHT)
  await started
  await settle()
  assert.equal(h.state.applied.length, 0)
  assert.equal(h.state.local.theme, 'sepia')
  assert.deepEqual(h.state.saves.map((s) => s.settings.theme), ['sepia'])
})

test('changes are debounced: one save with the last set, and the same set is never sent twice', async () => {
  const h = harness({ local: DAY, load: async () => ({ ...DAY }) })
  await h.sync.start()
  h.change({ fontSize: 19 })
  h.timers.advance(500)
  h.change({ fontSize: 20 })
  h.timers.advance(500)
  h.change({ fontSize: 21 })
  h.timers.advance(799)
  assert.equal(h.state.saves.length, 0)
  h.timers.advance(1)
  await settle()
  assert.deepEqual(h.state.saves.map((s) => s.settings.fontSize), [21])
  h.sync.changed()
  h.timers.advance(5000)
  assert.equal(h.state.saves.length, 1)
})

test('going back to the saved set before the debounce ends sends nothing', async () => {
  const h = harness({ local: DAY, load: async () => ({ ...DAY }) })
  await h.sync.start()
  h.change({ theme: 'night' })
  h.timers.advance(300)
  h.change({ theme: 'day' })
  h.timers.advance(5000)
  assert.equal(h.state.saves.length, 0)
  assert.equal(h.timers.waiting, 0)
})

test('one request at a time: a change during a running save is sent after it ends', async () => {
  const first = deferred()
  const sent = []
  const h = harness({
    local: DAY,
    load: async () => ({ ...DAY }),
    save: (settings) => { sent.push(settings.fontSize); return sent.length === 1 ? first.promise : Promise.resolve() },
  })
  await h.sync.start()
  h.change({ fontSize: 20 })
  h.timers.advance(800)
  assert.deepEqual(sent, [20])
  h.change({ fontSize: 22 })
  h.timers.advance(800)
  assert.deepEqual(sent, [20], 'the second set waits for the first request')
  first.resolve()
  await settle()
  assert.deepEqual(sent, [20, 22])
})

test('a failed save is dropped and the next change sends the whole set again', async () => {
  let fail = true
  const sent = []
  const h = harness({
    local: DAY,
    load: async () => ({ ...DAY }),
    save: async (settings) => { sent.push(settings.theme); if (fail) throw new SettingsApiError(500, 'boom') },
  })
  await h.sync.start()
  h.change({ theme: 'night' })
  h.timers.advance(800)
  await settle()
  assert.deepEqual(sent, ['night'])
  fail = false
  h.sync.changed() // same set as the failed one: it was never stored, so it goes again
  h.timers.advance(800)
  await settle()
  assert.deepEqual(sent, ['night', 'night'])
})

test('401 or 403 on a save stops syncing', async () => {
  for (const status of [401, 403]) {
    const sent = []
    const h = harness({
      local: DAY,
      load: async () => ({ ...DAY }),
      save: async (settings) => { sent.push(settings.theme); throw new SettingsApiError(status, 'no') },
    })
    await h.sync.start()
    h.change({ theme: 'night' })
    h.timers.advance(800)
    await settle()
    h.change({ theme: 'sepia' })
    h.timers.advance(5000)
    await settle()
    assert.deepEqual(sent, ['night'], `status ${status}`)
  }
})

test('a failed first load applies nothing and writes nothing until the reader changes something', async () => {
  const h = harness({ local: NIGHT, stored: true, load: async () => { throw new SettingsApiError(0, 'offline') } })
  await h.sync.start()
  h.timers.advance(5000)
  assert.equal(h.state.applied.length, 0)
  assert.equal(h.state.saves.length, 0, 'unknown account state: this browser must not overwrite it')
  h.change({ theme: 'day' })
  h.timers.advance(800)
  await settle()
  assert.deepEqual(h.state.saves.map((s) => s.settings.theme), ['day'])
})

test('401 on the first load stops syncing', async () => {
  const h = harness({ local: NIGHT, load: async () => { throw new SettingsApiError(401, 'no') } })
  await h.sync.start()
  h.change({ theme: 'day' })
  h.timers.advance(5000)
  assert.equal(h.state.saves.length, 0)
})

test('flush sends a waiting change at once with keepalive, and does nothing when nothing waits', async () => {
  const h = harness({ local: DAY, load: async () => ({ ...DAY }) })
  await h.sync.start()
  h.sync.flush()
  assert.equal(h.state.saves.length, 0)
  h.change({ margins: 'wide' })
  h.sync.flush()
  await settle()
  assert.deepEqual(h.state.saves, [{ settings: { ...DAY, margins: 'wide' }, keepalive: true }])
  h.timers.advance(5000)
  assert.equal(h.state.saves.length, 1)
})

test('dispose cancels a waiting change', async () => {
  const h = harness({ local: DAY, load: async () => ({ ...DAY }) })
  await h.sync.start()
  h.change({ theme: 'night' })
  h.sync.dispose()
  h.timers.advance(5000)
  assert.equal(h.state.saves.length, 0)
})

test('settingsKey compares the six values only', () => {
  assert.equal(settingsKey(DAY), settingsKey({ ...DAY, updatedAt: '2026-12-14T00:00:00Z' }))
  assert.notEqual(settingsKey(DAY), settingsKey({ ...DAY, lineHeight: 1.75 }))
})

test('getSettings: 204 is null, 200 is the settings, a wrong body is null, an error status throws', async () => {
  globalThis.fetch = async () => new Response(null, { status: 204 })
  assert.equal(await getSettings(), null)
  globalThis.fetch = async (url, init) => {
    assert.equal(url, '/api/v1/me/settings')
    assert.equal(init.credentials, 'same-origin')
    return Response.json({ ...NIGHT, updatedAt: '2026-12-14T10:00:00Z' })
  }
  assert.deepEqual(await getSettings(), NIGHT)
  globalThis.fetch = async () => Response.json({ hello: 'world' })
  assert.equal(await getSettings(), null)
  globalThis.fetch = async () => new Response('<html>', { status: 200 })
  assert.equal(await getSettings(), null)
  for (const status of [401, 403, 500]) {
    globalThis.fetch = async () => new Response('{}', { status })
    await assert.rejects(getSettings(), (e) => e instanceof SettingsApiError && e.status === status)
  }
  globalThis.fetch = async () => { throw new TypeError('network') }
  await assert.rejects(getSettings(), (e) => e instanceof SettingsApiError && e.status === 0)
})

test('putSettings sends exactly the six values the API accepts', async () => {
  const calls = []
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return Response.json({ ...NIGHT, updatedAt: 'x' }) }
  await putSettings({ ...NIGHT, updatedAt: 'ignored', extra: 1 })
  await putSettings(DAY, true)
  assert.equal(calls[0].url, '/api/v1/me/settings')
  assert.equal(calls[0].init.method, 'PUT')
  assert.deepEqual(JSON.parse(calls[0].init.body), NIGHT)
  assert.equal(calls[0].init.keepalive, false)
  assert.equal(calls[1].init.keepalive, true)
  assert.deepEqual(Object.keys(toSettingsInput(DAY)), ['theme', 'font', 'fontSize', 'lineHeight', 'margins', 'layout'])
  globalThis.fetch = async () => new Response('{}', { status: 422 })
  await assert.rejects(putSettings(DAY), (e) => e instanceof SettingsApiError && e.status === 422)
})

test('parseSettings repairs out-of-range values instead of trusting them', () => {
  assert.equal(parseSettings(null), null)
  assert.equal(parseSettings('day'), null)
  const repaired = parseSettings({ theme: 'night', font: 'comic', fontSize: 99, lineHeight: 0, margins: 'wide', layout: 'scroll' })
  assert.deepEqual(repaired, { theme: 'night', font: 'serif', fontSize: 24, lineHeight: 1.4, margins: 'wide', layout: 'scroll' })
})
