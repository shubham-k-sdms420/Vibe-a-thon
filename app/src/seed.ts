import type { Reservation, Seating, Table, WaitEntry } from './types'
import { predictTurn } from './engine'

export const SERVICE_START = 19 * 60 + 20   // demo opens mid-service, 19:20

const t = (
  id: string, name: string, seats: number,
  section: Table['section'], x: number, y: number, combinesWith?: string[],
): Table => ({ id, name, seats, section, x, y, combinesWith })

export const TABLES: Table[] = [
  t('W1', 'W1', 2, 'Window', 8, 14),
  t('W2', 'W2', 2, 'Window', 8, 36, ['W3']),
  t('W3', 'W3', 2, 'Window', 8, 58, ['W2']),
  t('W4', 'W4', 4, 'Window', 8, 80),
  t('M1', 'M1', 4, 'Main', 32, 16, ['M2']),
  t('M2', 'M2', 4, 'Main', 32, 40, ['M1']),
  t('M3', 'M3', 6, 'Main', 32, 66),
  t('M4', 'M4', 4, 'Main', 54, 16),
  t('M5', 'M5', 2, 'Main', 54, 40),
  t('M6', 'M6', 8, 'Main', 54, 66),
  t('P1', 'P1', 4, 'Patio', 78, 18, ['P2']),
  t('P2', 'P2', 4, 'Patio', 78, 42, ['P1']),
  t('P3', 'P3', 6, 'Patio', 78, 68),
  t('B1', 'B1', 2, 'Bar', 91, 14),
  t('B2', 'B2', 2, 'Bar', 91, 34),
]

const party = (name: string, size: number, tags: string[] = [], notes?: string) =>
  ({ id: crypto.randomUUID(), name, size, tags, notes: notes ?? null, phone: null })

export const SEATINGS: Seating[] = [
  { id: crypto.randomUUID(), tableIds: ['M1'], party: party('Nair', 4), seatedAt: 18 * 60 + 55, predictedTurn: predictTurn(4) },
  { id: crypto.randomUUID(), tableIds: ['M3'], party: party('Iyer', 5, ['birthday']), seatedAt: 19 * 60 + 5, predictedTurn: predictTurn(5) },
  { id: crypto.randomUUID(), tableIds: ['W1'], party: party('Dsouza', 2), seatedAt: 19 * 60 + 10, predictedTurn: predictTurn(2) },
  { id: crypto.randomUUID(), tableIds: ['P3'], party: party('Khan', 6), seatedAt: 18 * 60 + 40, predictedTurn: predictTurn(6) },
  { id: crypto.randomUUID(), tableIds: ['M6'], party: party('Verma', 7, ['vip']), seatedAt: 19 * 60, predictedTurn: predictTurn(7) },
  { id: crypto.randomUUID(), tableIds: ['W4'], party: party('Pillai', 3), seatedAt: 19 * 60 + 15, predictedTurn: predictTurn(3) },
]

export const RESERVATIONS: Reservation[] = [
  { id: crypto.randomUUID(), party: party('Mehta', 2, ['window']), time: 19 * 60 + 45, status: 'booked', tableIds: ['W2'] },
  { id: crypto.randomUUID(), party: party('Fernandes', 4, ['anniversary'], 'Prosecco on arrival'), time: 20 * 60, status: 'booked', tableIds: ['M4'] },
  { id: crypto.randomUUID(), party: party('Rao', 6), time: 20 * 60 + 15, status: 'booked', tableIds: ['M3'] },
  { id: crypto.randomUUID(), party: party('Chawla', 2), time: 20 * 60 + 30, status: 'booked', tableIds: ['M5'] },
  { id: crypto.randomUUID(), party: party('Banerjee', 4, ['highchair']), time: 20 * 60 + 45, status: 'booked', tableIds: ['P1'] },
  { id: crypto.randomUUID(), party: party('Shetty', 8), time: 21 * 60, status: 'booked', tableIds: ['M6'] },
  { id: crypto.randomUUID(), party: party('Joseph', 2), time: 21 * 60 + 15, status: 'booked', tableIds: ['W1'] },
]

export const WAITLIST: WaitEntry[] = [
  { id: crypto.randomUUID(), party: party('Kulkarni', 2), addedAt: 19 * 60 + 8, quotedWait: 15 },
  { id: crypto.randomUUID(), party: party('Thomas', 4, ['outdoor']), addedAt: 19 * 60 + 14, quotedWait: 25 },
  { id: crypto.randomUUID(), party: party('Gupta', 6), addedAt: 19 * 60 + 18, quotedWait: 40 },
]
