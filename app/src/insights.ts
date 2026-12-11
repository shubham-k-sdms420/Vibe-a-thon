import type { Reservation, Seating, Table } from './types'
import { predictTurn } from './engine'

export const SERVICE_FROM = 18 * 60
export const SERVICE_TO = 23 * 60

/**
 * Everything here is derived from the same floor the host is looking at —
 * no separate analytics store, no numbers that can disagree with the room.
 */

const hours = () => {
  const out: number[] = []
  for (let h = SERVICE_FROM; h < SERVICE_TO; h += 60) out.push(h)
  return out
}

const label = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:00`

/** Guests arriving each hour — seated parties plus bookings still to come. */
export function coversByHour(seatings: Seating[], reservations: Reservation[]) {
  return hours().map(h => {
    const seated = seatings
      .filter(s => s.seatedAt >= h && s.seatedAt < h + 60)
      .reduce((a, s) => a + s.party.size, 0)
    const booked = reservations
      .filter(r => r.status === 'booked' && r.time >= h && r.time < h + 60)
      .reduce((a, r) => a + r.party.size, 0)
    return { hour: label(h), seated, booked, total: seated + booked }
  })
}

/**
 * The chart this whole app exists for: seats *locked up* by a party versus
 * guests actually eating. The gap between the two lines is revenue sitting
 * empty at an occupied table.
 */
export function capacityByHour(tables: Table[], seatings: Seating[], reservations: Reservation[]) {
  const seatsOf = (ids: string[]) =>
    ids.reduce((a, id) => a + (tables.find(t => t.id === id)?.seats ?? 0), 0)

  return hours().map(h => {
    const mid = h + 30
    let locked = 0, eating = 0

    for (const s of seatings) {
      if (mid >= s.seatedAt && mid < s.seatedAt + s.predictedTurn) {
        locked += seatsOf(s.tableIds); eating += s.party.size
      }
    }
    for (const r of reservations) {
      if (r.status !== 'booked' || !r.tableIds?.length) continue
      if (mid >= r.time && mid < r.time + predictTurn(r.party.size)) {
        locked += seatsOf(r.tableIds); eating += r.party.size
      }
    }
    return { hour: label(h), locked, eating, wasted: Math.max(0, locked - eating) }
  })
}

/** Share of the service each table is actually working. */
export function tableUtilisation(tables: Table[], seatings: Seating[], reservations: Reservation[]) {
  const span = SERVICE_TO - SERVICE_FROM
  return tables.map(t => {
    let busy = 0
    for (const s of seatings) if (s.tableIds.includes(t.id)) busy += s.predictedTurn
    for (const r of reservations) {
      if (r.status === 'booked' && r.tableIds?.includes(t.id)) busy += predictTurn(r.party.size)
    }
    return { table: t.name, seats: t.seats, pct: Math.min(100, Math.round((busy / span) * 100)) }
  }).sort((a, b) => b.pct - a.pct)
}

/** Headline numbers for the stat row. */
export function summary(tables: Table[], seatings: Seating[], reservations: Reservation[]) {
  const covers = seatings.reduce((a, s) => a + s.party.size, 0)
    + reservations.filter(r => r.status === 'booked').reduce((a, r) => a + r.party.size, 0)
  const cap = capacityByHour(tables, seatings, reservations)
  const peak = cap.reduce((a, b) => (b.locked > a.locked ? b : a), cap[0])
  const util = tableUtilisation(tables, seatings, reservations)
  const avgUtil = Math.round(util.reduce((a, u) => a + u.pct, 0) / (util.length || 1))
  const wastedPeak = peak?.wasted ?? 0
  const noShows = reservations.filter(r => r.status === 'noshow').length
  const idle = util.filter(u => u.pct === 0).length
  return { covers, peakHour: peak?.hour ?? '—', avgUtil, wastedPeak, noShows, idle }
}
