import Database from 'better-sqlite3'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { TABLES, SEATINGS, RESERVATIONS, WAITLIST } from './seed-data.js'

const here = dirname(fileURLToPath(import.meta.url))
export const db = new Database(resolve(here, 'floor.db'))
db.pragma('journal_mode = WAL')

/**
 * Party details are stored as JSON on the row. A party has no life of its own
 * outside the booking or the queue entry it belongs to, so a separate table
 * would buy normalisation we never query on.
 */
db.exec(`
  CREATE TABLE IF NOT EXISTS tables (
    id TEXT PRIMARY KEY, name TEXT, seats INTEGER, section TEXT,
    x REAL, y REAL, combines TEXT
  );
  CREATE TABLE IF NOT EXISTS seatings (
    id TEXT PRIMARY KEY, table_ids TEXT, party TEXT,
    seated_at INTEGER, predicted_turn INTEGER
  );
  CREATE TABLE IF NOT EXISTS reservations (
    id TEXT PRIMARY KEY, party TEXT, time INTEGER, status TEXT, table_ids TEXT
  );
  CREATE TABLE IF NOT EXISTS waitlist (
    id TEXT PRIMARY KEY, party TEXT, added_at INTEGER, quoted_wait INTEGER
  );
`)

export function seedIfEmpty(force = false) {
  const n = db.prepare('SELECT COUNT(*) c FROM tables').get() as { c: number }
  if (n.c > 0 && !force) return

  db.exec('DELETE FROM tables; DELETE FROM seatings; DELETE FROM reservations; DELETE FROM waitlist;')
  const t = db.prepare('INSERT INTO tables VALUES (?,?,?,?,?,?,?)')
  for (const x of TABLES)
    t.run(x.id, x.name, x.seats, x.section, x.x, x.y, JSON.stringify(x.combinesWith ?? []))

  const s = db.prepare('INSERT INTO seatings VALUES (?,?,?,?,?)')
  for (const x of SEATINGS)
    s.run(x.id, JSON.stringify(x.tableIds), JSON.stringify(x.party), x.seatedAt, x.predictedTurn)

  const r = db.prepare('INSERT INTO reservations VALUES (?,?,?,?,?)')
  for (const x of RESERVATIONS)
    r.run(x.id, JSON.stringify(x.party), x.time, x.status, JSON.stringify(x.tableIds ?? []))

  const w = db.prepare('INSERT INTO waitlist VALUES (?,?,?,?)')
  for (const x of WAITLIST)
    w.run(x.id, JSON.stringify(x.party), x.addedAt, x.quotedWait)
}

export function readState() {
  return {
    tables: (db.prepare('SELECT * FROM tables').all() as any[]).map(r => ({
      id: r.id, name: r.name, seats: r.seats, section: r.section,
      x: r.x, y: r.y, combinesWith: JSON.parse(r.combines),
    })),
    seatings: (db.prepare('SELECT * FROM seatings').all() as any[]).map(r => ({
      id: r.id, tableIds: JSON.parse(r.table_ids), party: JSON.parse(r.party),
      seatedAt: r.seated_at, predictedTurn: r.predicted_turn,
    })),
    reservations: (db.prepare('SELECT * FROM reservations').all() as any[]).map(r => ({
      id: r.id, party: JSON.parse(r.party), time: r.time, status: r.status,
      tableIds: JSON.parse(r.table_ids),
    })),
    waitlist: (db.prepare('SELECT * FROM waitlist').all() as any[]).map(r => ({
      id: r.id, party: JSON.parse(r.party), addedAt: r.added_at, quotedWait: r.quoted_wait,
    })),
  }
}
