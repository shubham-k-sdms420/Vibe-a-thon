import type { Reservation, Seating, Table, WaitEntry } from './types'

/**
 * ───────────────────────────────────────────────────────────────────
 * The seating engine.
 *
 * The naive host-stand app seats a party at the first free table that
 * fits. That is wrong twice over:
 *
 *   1. It burns capacity. Put a couple on an 8-top at 19:00 and you have
 *      lost six seats for the whole of peak service.
 *   2. It ignores the future. A table that is free *now* may be booked in
 *      40 minutes; seating a party whose meal runs 75 minutes guarantees
 *      either a rushed table or a late, angry reservation.
 *
 * So every candidate table is scored against both: how much capacity it
 * wastes, and whether the party will still be sitting there when the next
 * booking walks in. Anything that collides with a booking is not ranked
 * lower — it is excluded outright, because a double-booked table is not a
 * trade-off, it is a failure.
 * ───────────────────────────────────────────────────────────────────
 */

/** Minutes a party of N occupies a table. Bigger parties linger. */
export function predictTurn(size: number): number {
  if (size <= 2) return 60
  if (size <= 4) return 80
  if (size <= 6) return 100
  return 120
}

/** Buffer between one party leaving and the next sitting down. */
export const RESET_MINUTES = 10

export interface Candidate {
  tableIds: string[]
  seats: number
  waste: number
  score: number
  reason: string
  blocked?: string
}

export function fmt(mins: number): string {
  const h = Math.floor(mins / 60) % 24
  const m = Math.floor(mins % 60)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** When does this table next have a booking after `from`? */
function nextBooking(tableId: string, from: number, reservations: Reservation[]): number | null {
  const times = reservations
    .filter(r => r.status === 'booked' && r.tableIds?.includes(tableId) && r.time >= from)
    .map(r => r.time)
    .sort((a, b) => a - b)
  return times.length ? times[0] : null
}

/**
 * Rank every way of seating a party of `size` at time `now`.
 * Returns best first. Blocked options are kept (with a reason) so the host
 * can see *why* an obvious-looking table was rejected.
 */
export function rankTables(
  size: number,
  now: number,
  tables: Table[],
  seatings: Seating[],
  reservations: Reservation[],
  opts: { preferSection?: string } = {},
): Candidate[] {
  const busy = new Set(seatings.flatMap(s => s.tableIds))
  const turn = predictTurn(size)
  const freeUntilNeeded = now + turn + RESET_MINUTES
  const out: Candidate[] = []

  const consider = (group: Table[]) => {
    const seats = group.reduce((a, t) => a + t.seats, 0)
    if (seats < size) return
    const ids = group.map(t => t.id)
    if (ids.some(id => busy.has(id))) return

    const waste = seats - size
    // Combining tables costs the floor flexibility, so only when it earns it.
    const combinePenalty = group.length > 1 ? 6 : 0

    // Hard constraint: will we still be here when the next booking arrives?
    let blocked: string | undefined
    for (const id of ids) {
      const nb = nextBooking(id, now, reservations)
      if (nb !== null && nb < freeUntilNeeded) {
        const t = tables.find(x => x.id === id)!
        blocked = `${t.name} is booked at ${fmt(nb)} — a party of ${size} runs to ${fmt(now + turn)}, plus ${RESET_MINUTES}m to reset`
        break
      }
    }

    const sectionBonus = opts.preferSection && group[0].section === opts.preferSection ? -4 : 0
    // Lower score is better. Wasted seats dominate; ties broken by section fit.
    const score = waste * 10 + combinePenalty + sectionBonus

    const label = group.map(t => t.name).join(' + ')
    const reason = blocked
      ? blocked
      : waste === 0
        ? `${label} is an exact fit for ${size}`
        : `${label} seats ${seats}, wasting ${waste} — frees at ~${fmt(now + turn)}`

    out.push({ tableIds: ids, seats, waste, score, reason, blocked })
  }

  for (const t of tables) consider([t])

  // Combinations, for parties no single table can take.
  for (const t of tables) {
    for (const otherId of t.combinesWith ?? []) {
      const o = tables.find(x => x.id === otherId)
      if (!o || o.id <= t.id) continue
      if (t.seats + o.seats >= size && t.seats < size) consider([t, o])
    }
  }

  return out.sort((a, b) => {
    if (!!a.blocked !== !!b.blocked) return a.blocked ? 1 : -1
    return a.score - b.score
  })
}

/** The single table the host should use, or null if the floor is full. */
export function bestTable(
  size: number, now: number, tables: Table[], seatings: Seating[], reservations: Reservation[],
): Candidate | null {
  return rankTables(size, now, tables, seatings, reservations).find(c => !c.blocked) ?? null
}

/**
 * Honest wait estimate for a walk-in: when does a table big enough actually
 * free up? Based on when current parties sat down and how long their party
 * size typically takes — not a flat "20 minutes" guess.
 */
export function estimateWait(
  size: number, now: number, tables: Table[], seatings: Seating[], reservations: Reservation[],
): { minutes: number; via: string } {
  const immediate = bestTable(size, now, tables, seatings, reservations)
  if (immediate) return { minutes: 0, via: `${immediate.tableIds.join('+')} is open now` }

  let best: { minutes: number; via: string } | null = null
  for (const s of seatings) {
    const seats = s.tableIds.reduce(
      (a, id) => a + (tables.find(t => t.id === id)?.seats ?? 0), 0)
    if (seats < size) continue
    const frees = s.seatedAt + s.predictedTurn + RESET_MINUTES
    const wait = Math.max(0, frees - now)
    const names = s.tableIds.map(id => tables.find(t => t.id === id)?.name ?? id).join('+')
    if (!best || wait < best.minutes) {
      best = { minutes: wait, via: `${names} should finish around ${fmt(frees)}` }
    }
  }
  return best ?? { minutes: 90, via: 'no table this size on the floor tonight' }
}

/** Live utilisation: seats occupied vs seats on the floor. */
export function occupancy(tables: Table[], seatings: Seating[]) {
  const total = tables.reduce((a, t) => a + t.seats, 0)
  const used = seatings.reduce((a, s) => a + s.party.size, 0)
  const held = seatings.reduce((a, s) =>
    a + s.tableIds.reduce((b, id) => b + (tables.find(t => t.id === id)?.seats ?? 0), 0), 0)
  return {
    total, used, held,
    seatPct: total ? Math.round((used / total) * 100) : 0,
    heldPct: total ? Math.round((held / total) * 100) : 0,
    // Seats locked up but not eating — the number that quietly kills a service.
    wasted: held - used,
  }
}

export function waitlistBoard(
  wait: WaitEntry[], now: number, tables: Table[], seatings: Seating[], reservations: Reservation[],
) {
  return wait.map(w => {
    const est = estimateWait(w.party.size, now, tables, seatings, reservations)
    const waited = now - w.addedAt
    return { ...w, est, waited, overQuote: waited > w.quotedWait }
  })
}
