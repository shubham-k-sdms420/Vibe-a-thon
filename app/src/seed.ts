import type { Reservation, Seating, Table, WaitEntry } from './types'
import { predictTurn } from './engine'

export const SERVICE_START = 19 * 60 + 20   // demo opens mid-service, 19:20

const t = (
  id: string, name: string, seats: number,
  section: Table['section'], x: number, y: number, combinesWith?: string[],
): Table => ({ id, name, seats, section, x, y, combinesWith })

/**
 * Ten tables, forty seats — a small room, laid out in four zones so the floor
 * reads at a glance. A bigger grid looked busier without making the seating
 * problem any harder.
 */
export const TABLES: Table[] = [
  t('W1', 'W1', 2, 'Window', 11, 18, ['W2']),
  t('W2', 'W2', 2, 'Window', 11, 46, ['W1']),
  t('W3', 'W3', 4, 'Window', 11, 74),

  t('M1', 'M1', 4, 'Main', 38, 18, ['M2']),
  t('M2', 'M2', 4, 'Main', 38, 46, ['M1']),
  t('M3', 'M3', 6, 'Main', 38, 74),

  t('M4', 'M4', 8, 'Main', 60, 18),
  t('B1', 'B1', 2, 'Bar', 60, 74),

  t('P1', 'P1', 4, 'Patio', 84, 18, ['P2']),
  t('P2', 'P2', 6, 'Patio', 84, 46, ['P1']),
]

const party = (name: string, size: number, tags: string[] = [], notes?: string) =>
  ({ id: crypto.randomUUID(), name, size, tags, notes: notes ?? null, phone: null })

/** Five tables working, five open — enough room to demonstrate a decision. */
export const SEATINGS: Seating[] = [
  { id: crypto.randomUUID(), tableIds: ['M1'], party: party('Nair', 4), seatedAt: 18 * 60 + 55, predictedTurn: predictTurn(4) },
  { id: crypto.randomUUID(), tableIds: ['M3'], party: party('Iyer', 5, ['birthday']), seatedAt: 19 * 60 + 5, predictedTurn: predictTurn(5) },
  { id: crypto.randomUUID(), tableIds: ['W1'], party: party('Dsouza', 2), seatedAt: 19 * 60 + 10, predictedTurn: predictTurn(2) },
  { id: crypto.randomUUID(), tableIds: ['M4'], party: party('Verma', 7, ['vip']), seatedAt: 19 * 60, predictedTurn: predictTurn(7) },
  { id: crypto.randomUUID(), tableIds: ['P2'], party: party('Khan', 6), seatedAt: 18 * 60 + 40, predictedTurn: predictTurn(6) },
]

export const RESERVATIONS: Reservation[] = [
  { id: crypto.randomUUID(), party: party('Mehta', 2, ['window']), time: 19 * 60 + 45, status: 'booked', tableIds: ['W2'] },
  { id: crypto.randomUUID(), party: party('Fernandes', 4, ['anniversary'], 'Prosecco on arrival'), time: 20 * 60, status: 'booked', tableIds: ['M2'] },
  { id: crypto.randomUUID(), party: party('Rao', 6), time: 20 * 60 + 15, status: 'booked', tableIds: ['M3'] },
  { id: crypto.randomUUID(), party: party('Banerjee', 4, ['highchair']), time: 20 * 60 + 45, status: 'booked', tableIds: ['P1'] },
  { id: crypto.randomUUID(), party: party('Shetty', 8), time: 21 * 60, status: 'booked', tableIds: ['M4'] },
  { id: crypto.randomUUID(), party: party('Joseph', 2), time: 21 * 60 + 15, status: 'booked', tableIds: ['W1'] },
]

export const WAITLIST: WaitEntry[] = [
  { id: crypto.randomUUID(), party: party('Kulkarni', 2), addedAt: 19 * 60 + 8, quotedWait: 15 },
  { id: crypto.randomUUID(), party: party('Thomas', 4, ['outdoor']), addedAt: 19 * 60 + 14, quotedWait: 25 },
  { id: crypto.randomUUID(), party: party('Gupta', 6), addedAt: 19 * 60 + 18, quotedWait: 40 },
]
