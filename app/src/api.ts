import type { Reservation, Seating, Table, WaitEntry } from './types'

export interface FloorState {
  tables: Table[]
  seatings: Seating[]
  reservations: Reservation[]
  waitlist: WaitEntry[]
  serviceStart: number
  assigned?: string[] | null
}

async function post(path: string, body: unknown): Promise<FloorState> {
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const j = await r.json()
  // The server's refusal message is the useful one — surface it, don't mask it.
  if (!r.ok) throw new Error(j.error ?? `request failed (${r.status})`)
  return j
}

export const api = {
  async state(): Promise<FloorState> {
    const r = await fetch('/api/state')
    if (!r.ok) throw new Error('floor api unreachable')
    return r.json()
  },
  seat: (entryId: string, tableIds: string[], now: number) =>
    post('/api/seat', { entryId, tableIds, now }),
  clear: (seatingId: string) => post('/api/clear', { seatingId }),
  addWalkIn: (party: unknown, now: number, quotedWait = 20) =>
    post('/api/waitlist', { party, now, quotedWait }),
  book: (party: unknown, time: number) => post('/api/reservations', { party, time }),
  noShow: (id: string) => post(`/api/reservations/${id}/noshow`, {}),
  reset: () => post('/api/reset', {}),
  async brief(now: number): Promise<{ brief: string[]; facts: string[] }> {
    const r = await fetch('/api/brief', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ now }),
    })
    const j = await r.json()
    if (!r.ok) throw new Error(j.error ?? 'brief failed')
    return j
  },
  async parse(text: string) {
    const r = await fetch('/api/parse', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
    })
    const j = await r.json()
    if (!r.ok) throw new Error(j.error ?? 'parse failed')
    return j
  },
}
