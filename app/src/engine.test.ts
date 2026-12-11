import test from 'node:test'
import assert from 'node:assert/strict'
import { bestTable, estimateWait, predictTurn, rankTables, RESET_MINUTES } from './engine.ts'
import type { Reservation, Seating, Table } from './types.ts'

const T = (id: string, seats: number, combinesWith: string[] = []): Table =>
  ({ id, name: id, seats, section: 'Main', x: 0, y: 0, combinesWith })

const party = (name: string, size: number) =>
  ({ id: name, name, size, tags: [], notes: null, phone: null })

const booking = (tableId: string, time: number, size = 2): Reservation =>
  ({ id: `r-${tableId}-${time}`, party: party('Booked', size), time, status: 'booked', tableIds: [tableId] })

const NOW = 19 * 60   // 19:00

test('prefers an exact fit over a bigger table', () => {
  const tables = [T('BIG', 8), T('FIT', 4)]
  const best = bestTable(4, NOW, tables, [], [])
  assert.equal(best?.tableIds[0], 'FIT', 'should not burn the 8-top on a party of 4')
})

test('a clashing booking excludes the table rather than ranking it lower', () => {
  // A party of 4 runs 80 min from 19:00 -> 20:20, plus 10 min reset -> 20:30.
  // A booking at 20:00 therefore collides.
  const tables = [T('A', 4)]
  const ranked = rankTables(4, NOW, tables, [], [booking('A', 20 * 60)])

  assert.equal(ranked.length, 1, 'the option is still listed, so the host can see why')
  assert.ok(ranked[0].blocked, 'but it must be marked blocked')
  assert.equal(bestTable(4, NOW, tables, [], [booking('A', 20 * 60)]), null,
    'and never returned as a recommendation, even as the only table in the room')
})

test('a booking after the party would have left is not a clash', () => {
  const tables = [T('A', 4)]
  const safe = NOW + predictTurn(4) + RESET_MINUTES + 5
  assert.ok(bestTable(4, NOW, tables, [], [booking('A', safe)]),
    'a later booking should leave the table usable now')
})

test('the reset buffer is respected, not just the meal', () => {
  const tables = [T('A', 4)]
  // Booking lands inside the reset window: meal ends 20:20, booking 20:25.
  const tight = NOW + predictTurn(4) + 5
  assert.equal(bestTable(4, NOW, tables, [], [booking('A', tight)]), null,
    'a table still being reset is not a free table')
})

test('an occupied table is never offered', () => {
  const tables = [T('A', 4)]
  const seatings: Seating[] = [{
    id: 's1', tableIds: ['A'], party: party('Sitting', 2),
    seatedAt: NOW - 10, predictedTurn: 60,
  }]
  assert.equal(bestTable(4, NOW, tables, seatings, []), null)
})

test('tables are combined only when no single table fits', () => {
  const tables = [T('S1', 4, ['S2']), T('S2', 4, ['S1']), T('ONE', 6)]
  assert.equal(bestTable(6, NOW, tables, [], [])?.tableIds.join('+'), 'ONE',
    'a single six-top beats pushing two tables together')

  const noSingle = [T('S1', 4, ['S2']), T('S2', 4, ['S1'])]
  assert.equal(bestTable(6, NOW, noSingle, [], [])?.tableIds.length, 2,
    'but combining is used when nothing else can hold the party')
})

test('a party larger than the whole floor gets no table', () => {
  assert.equal(bestTable(20, NOW, [T('A', 4)], [], []), null)
})

test('wait is zero when something is free right now', () => {
  const { minutes } = estimateWait(2, NOW, [T('A', 2)], [], [])
  assert.equal(minutes, 0)
})

test('wait is derived from when the current party actually leaves', () => {
  const tables = [T('A', 4)]
  const seatings: Seating[] = [{
    id: 's1', tableIds: ['A'], party: party('Sitting', 4),
    seatedAt: NOW, predictedTurn: 80,
  }]
  const { minutes } = estimateWait(4, NOW, tables, seatings, [])
  assert.equal(minutes, 80 + RESET_MINUTES, 'meal plus the time to reset the table')
})

test('bigger parties are given longer turn times', () => {
  assert.ok(predictTurn(2) < predictTurn(4))
  assert.ok(predictTurn(4) < predictTurn(8))
})
