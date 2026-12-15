import assert from 'node:assert/strict'
import test from 'node:test'
import {
  addDays,
  dayLabel,
  daysBetween,
  formatCount,
  formatDuration,
  isDay,
  isStale,
  labelIndexes,
  longDayLabel,
  niceScale,
  planSlices,
  presetPeriod,
  share,
  timeScale,
  todayIn,
} from '../src/features/insights/format.ts'

test('formatDuration picks seconds, minutes or hours', () => {
  assert.equal(formatDuration(0), '0s')
  assert.equal(formatDuration(45), '45s')
  assert.equal(formatDuration(90), '1m 30s')
  assert.equal(formatDuration(600), '10m')
  assert.equal(formatDuration(659), '10m')
  assert.equal(formatDuration(3600), '1h 00m')
  assert.equal(formatDuration(5430), '1h 30m')
  assert.equal(formatDuration(-5), '0s')
})

test('formatCount writes small numbers in full and large ones compact', () => {
  assert.equal(formatCount(0), '0')
  assert.equal(formatCount(1284), '1,284')
  assert.equal(formatCount(12900), '12.9K')
})

test('days are calendar days, whatever the time zone of the machine', () => {
  assert.equal(dayLabel('2026-11-10'), '10 Nov')
  assert.equal(longDayLabel('2026-11-10'), 'Tue, 10 Nov 2026')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addDays('2026-03-01', -1), '2026-02-28')
  assert.equal(daysBetween('2026-11-01', '2026-11-30'), 30)
  assert.equal(daysBetween('2026-11-11', '2026-11-11'), 1)
  assert.equal(isDay('2026-11-10'), true)
  assert.equal(isDay('2026-13-10'), false)
  assert.equal(isDay('10/11/2026'), false)
})

test('todayIn follows the reporting time zone, not UTC', () => {
  const lateEveningUtc = new Date('2026-12-10T18:30:00Z') // already the 11th in Viet Nam
  assert.equal(todayIn('Asia/Ho_Chi_Minh', lateEveningUtc), '2026-12-11')
  assert.equal(todayIn('UTC', lateEveningUtc), '2026-12-10')
})

test('presetPeriod counts today as one of the days', () => {
  assert.deepEqual(presetPeriod(7, '2026-11-30'), { from: '2026-11-24', to: '2026-11-30' })
  assert.deepEqual(presetPeriod(30, '2026-11-30'), { from: '2026-11-01', to: '2026-11-30' })
})

test('isStale compares with the allowed age', () => {
  const now = new Date('2026-12-15T10:00:00Z')
  assert.equal(isStale('2026-12-15T09:50:00Z', now, 15 * 60_000), false)
  assert.equal(isStale('2026-12-15T09:40:00Z', now, 15 * 60_000), true)
  assert.equal(isStale('not a time', now, 15 * 60_000), true)
})

test('niceScale ends on a round number and never has more than six ticks', () => {
  assert.deepEqual(niceScale(0), { max: 1, ticks: [0, 0.5, 1] })
  assert.deepEqual(niceScale(0, true), { max: 1, ticks: [0, 1] })
  assert.deepEqual(niceScale(3, true), { max: 3, ticks: [0, 1, 2, 3] })
  assert.deepEqual(niceScale(145), { max: 150, ticks: [0, 50, 100, 150] })
  assert.deepEqual(niceScale(267), { max: 300, ticks: [0, 100, 200, 300] })
  for (const value of [1, 7, 13, 99, 1001, 123456]) {
    const scale = niceScale(value, true)
    assert.ok(scale.max >= value && scale.ticks.length <= 6, `${value}: ${JSON.stringify(scale)}`)
    assert.equal(scale.ticks.at(-1), scale.max)
  }
})

test('timeScale labels the axis in the unit that fits', () => {
  const seconds = timeScale(90)
  assert.deepEqual([seconds.max, seconds.label(seconds.max)], [100, '100s'])
  const minutes = timeScale(1500) // 25 minutes
  assert.deepEqual([minutes.max, minutes.label(minutes.max), minutes.label(600)], [1800, '30m', '10m'])
  const hours = timeScale(9000) // 2.5 hours
  assert.deepEqual([hours.max, hours.label(hours.max), hours.label(1800)], [10800, '3h', '0.5h'])
})

test('labelIndexes always keeps the first and the last day', () => {
  assert.deepEqual(labelIndexes(0, 5), [])
  assert.deepEqual(labelIndexes(1, 5), [0])
  assert.deepEqual(labelIndexes(30, 4), [0, 10, 20, 29])
  assert.deepEqual(labelIndexes(30, 13), [0, 3, 6, 9, 12, 15, 18, 21, 24, 29])
  assert.deepEqual(labelIndexes(7, 7), [0, 1, 2, 3, 4, 5, 6])
  assert.deepEqual(labelIndexes(3, 8), [0, 1, 2])
  assert.deepEqual(labelIndexes(30, 1), [0, 29])
})

test('share is a whole percentage and survives an empty total', () => {
  assert.equal(share(3, 12), '25%')
  assert.equal(share(0, 0), '0%')
})

test('planSlices gives a plan the same colour whatever its rank', () => {
  const before = planSlices([{ planCode: 'pro', users: 9 }, { planCode: 'free', users: 2 }, { planCode: 'none', users: 1 }])
  const after = planSlices([{ planCode: 'free', users: 20 }, { planCode: 'pro', users: 9 }])
  const slot = (slices, key) => slices.find((slice) => slice.key === key).slot
  assert.equal(slot(before, 'free'), 0)
  assert.equal(slot(before, 'pro'), 1)
  assert.equal(slot(after, 'free'), 0)
  assert.equal(slot(after, 'pro'), 1)
  assert.deepEqual(before.at(-1), { key: 'none', label: 'No plan', users: 1, slot: null, faded: false })
  const many = planSlices(['a', 'b', 'c', 'd', 'e', 'f'].map((planCode) => ({ planCode, users: 1 })))
  assert.equal(many.length, 5)
  assert.deepEqual(many.at(-1), { key: 'other plans', label: 'Other plans', users: 2, slot: null, faded: true })
})
