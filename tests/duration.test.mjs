import test from 'node:test'
import assert from 'node:assert/strict'
import { fmtDateTime, fmtDuration, fromLocalInput, heldTime, span, toLocalInput } from '../src/lib/util.ts'

const at = (h, m = 0) => new Date(Date.UTC(2027, 0, 1, h, m)).toISOString(), H = 3_600_000
const ev = (...list) => list.map(([status, t], id) => ({ id, status, created_at: t }))

test('total duration and time On Hold', () => {
  const e = ev(['todo', at(0)], ['in_progress', at(1)], ['on_hold', at(2)], ['in_progress', at(5)], ['on_hold', at(6)], ['completed', at(8)])
  assert.equal(span(at(1), at(8), 0), 7 * H); assert.equal(heldTime(e, at(1), at(8), 0), 5 * H)
  // still on hold: counts up to now; a hold before the start does not count
  assert.equal(heldTime(e.slice(0, 3), at(1), null, +new Date(at(4))), 2 * H)
  assert.equal(heldTime(ev(['on_hold', at(0)], ['in_progress', at(1)]), at(1), at(3), 0), 0)
  assert.equal(span(null, at(1), 0), null); assert.equal(span(at(5), null, +new Date(at(4))), null)
  assert.deepEqual([30_000, 5 * 60_000, 25 * H, 48 * H + 60_000].map(fmtDuration), ['30s', '5m 00s', '1d 1h', '2d 1m'])
})
test('start times are entered and shown in Sri Lanka time', () => {
  assert.equal(fromLocalInput('2027-01-01T13:12'), '2027-01-01T07:42:00.000Z')
  assert.equal(toLocalInput(new Date('2027-01-01T20:00:00Z')), '2027-01-02T01:30')
  assert.equal(fmtDateTime('2027-01-01T07:42:00Z'), '01 Jan 2027 · 01:12 PM')
})
