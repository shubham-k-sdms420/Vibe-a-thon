export type TableState = 'free' | 'seated' | 'dirty' | 'held'

export interface Table {
  id: string
  name: string
  seats: number
  section: 'Window' | 'Main' | 'Patio' | 'Bar'
  x: number            // floor-plan position, % of width
  y: number            // floor-plan position, % of height
  combinesWith?: string[]  // adjacent tables that can be pushed together
}

export interface Party {
  id: string
  name: string
  size: number
  phone?: string | null
  notes?: string | null
  tags: string[]
}

/** A party currently eating. */
export interface Seating {
  id: string
  tableIds: string[]
  party: Party
  seatedAt: number      // minutes since midnight
  predictedTurn: number // minutes
}

export interface Reservation {
  id: string
  party: Party
  time: number          // minutes since midnight
  status: 'booked' | 'seated' | 'noshow' | 'cancelled'
  tableIds?: string[]
}

export interface WaitEntry {
  id: string
  party: Party
  addedAt: number       // minutes since midnight
  quotedWait: number    // minutes quoted at the door
}
