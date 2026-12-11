import express from 'express'
import { db, readState, seedIfEmpty } from './db.js'
import { bestTable, estimateWait, fmt, occupancy, predictTurn, rankTables } from '../app/src/engine.js'
import { SERVICE_START } from '../app/src/seed.js'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const app = express()
app.use(express.json({ limit: '64kb' }))
seedIfEmpty()

/** One line per write, so a wrong floor can be traced after service. */
app.use((req, _res, next) => {
  if (req.method !== 'GET') console.log(`${new Date().toISOString()} ${req.method} ${req.path}`)
  next()
})

class BadRequest extends Error {
  status: number
  constructor(msg: string, status = 400) { super(msg); this.status = status }
}

/** Validate at the edge: nothing past this point handles a malformed party. */
function asParty(v: any) {
  if (!v || typeof v !== 'object') throw new BadRequest('party is required')
  const size = Number(v.size)
  if (!Number.isInteger(size) || size < 1 || size > 30)
    throw new BadRequest('party size must be a whole number between 1 and 30')
  const name = String(v.name ?? 'Guest').trim().slice(0, 60) || 'Guest'
  return {
    id: String(v.id ?? crypto.randomUUID()),
    name, size,
    phone: v.phone ? String(v.phone).slice(0, 30) : null,
    notes: v.notes ? String(v.notes).slice(0, 300) : null,
    tags: Array.isArray(v.tags) ? v.tags.slice(0, 10).map((t: any) => String(t).slice(0, 24)) : [],
  }
}

/** Minutes since midnight. Rejects NaN, negatives and times past the day. */
function asMinutes(v: any, field: string) {
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0 || n > 24 * 60)
    throw new BadRequest(`${field} must be minutes since midnight (0-1440)`)
  return Math.round(n)
}

function asTableIds(v: any) {
  if (!Array.isArray(v) || v.length === 0 || v.length > 4)
    throw new BadRequest('tableIds must be a list of 1 to 4 table ids')
  return v.map(x => String(x))
}

function asId(v: any, field: string) {
  const s = String(v ?? '').trim()
  if (!s) throw new BadRequest(`${field} is required`)
  return s
}

/** .env lives at the repo root and never leaves this process. */
function env(): Record<string, string> {
  try {
    return Object.fromEntries(
      readFileSync(resolve(here, '../.env'), 'utf8').split('\n')
        .filter(l => l.trim() && !l.trim().startsWith('#') && l.includes('='))
        .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()] }))
  } catch { return {} }
}

app.get('/api/state', (_req, res) => {
  res.json({ ...readState(), serviceStart: SERVICE_START })
})

/**
 * Seat a waiting party.
 *
 * The check is repeated here even though the browser already ran it. Two host
 * stands can be looking at the same floor; whoever taps first wins, and the
 * second must be told why they lost rather than silently double-booking a
 * table. The client decides what to suggest — the server decides what is true.
 */
app.post('/api/seat', (req, res) => {
  const entryId = asId(req.body?.entryId, 'entryId')
  const tableIds = asTableIds(req.body?.tableIds)
  const now = asMinutes(req.body?.now, 'now')
  const st = readState()
  const entry = st.waitlist.find(w => w.id === entryId)
  if (!entry) return res.status(404).json({ error: 'that party is no longer waiting' })

  const taken = new Set(st.seatings.flatMap(s => s.tableIds))
  const clash = (tableIds as string[]).find(id => taken.has(id))
  if (clash) return res.status(409).json({ error: `${clash} was just taken by someone else` })

  const options = rankTables(entry.party.size, now, st.tables, st.seatings, st.reservations)
  const chosen = options.find(o => o.tableIds.join() === (tableIds as string[]).join())
  // Not in the ranked list at all means it cannot hold this party.
  if (!chosen) {
    const seats = (tableIds as string[]).reduce(
      (a, id) => a + (st.tables.find(t => t.id === id)?.seats ?? 0), 0)
    return res.status(409).json({
      error: seats < entry.party.size
        ? `those tables seat ${seats}, the party is ${entry.party.size}`
        : 'those tables are not available',
    })
  }
  if (chosen.blocked) return res.status(409).json({ error: chosen.blocked })

  const id = crypto.randomUUID()
  db.prepare('INSERT INTO seatings VALUES (?,?,?,?,?)').run(
    id, JSON.stringify(tableIds), JSON.stringify(entry.party), now, predictTurn(entry.party.size))
  db.prepare('DELETE FROM waitlist WHERE id = ?').run(entryId)
  res.json({ ok: true, ...readState() })
})

app.post('/api/clear', (req, res) => {
  const id = asId(req.body?.seatingId, 'seatingId')
  const r = db.prepare('DELETE FROM seatings WHERE id = ?').run(id)
  if (r.changes === 0) throw new BadRequest('that table is already clear', 404)
  res.json({ ok: true, ...readState() })
})

app.post('/api/waitlist', (req, res) => {
  const party = asParty(req.body?.party)
  const now = asMinutes(req.body?.now, 'now')
  const quoted = asMinutes(req.body?.quotedWait ?? 20, 'quotedWait')
  db.prepare('INSERT INTO waitlist VALUES (?,?,?,?)').run(
    crypto.randomUUID(), JSON.stringify(party), now, quoted)
  res.json({ ok: true, ...readState() })
})

/** Book ahead: pick a table that is free at the booking time, not right now. */
app.post('/api/reservations', (req, res) => {
  const party = asParty(req.body?.party)
  const time = asMinutes(req.body?.time, 'time')
  const st = readState()
  const pick = rankTables(party.size, time, st.tables, st.seatings, st.reservations)
    .find(c => !c.blocked)
  db.prepare('INSERT INTO reservations VALUES (?,?,?,?,?)').run(
    crypto.randomUUID(), JSON.stringify(party), time, 'booked',
    JSON.stringify(pick?.tableIds ?? []))
  res.json({ ok: true, assigned: pick?.tableIds ?? null, ...readState() })
})

app.post('/api/reservations/:id/noshow', (req, res) => {
  const r = db.prepare("UPDATE reservations SET status='noshow' WHERE id = ?").run(req.params.id)
  if (r.changes === 0) throw new BadRequest('no such booking', 404)
  res.json({ ok: true, ...readState() })
})

/** Put the demo floor back to 19:20 so the next person sees a clean service. */
app.post('/api/reset', (_req, res) => {
  seedIfEmpty(true)
  res.json({ ok: true, ...readState() })
})

/**
 * The shift brief.
 *
 * The model is never handed the raw floor and asked to work it out — it would
 * invent numbers, and a host acting on an invented number is worse than no
 * brief at all. The engine computes every fact first; the model's only job is
 * to decide which two or three matter right now and say them like a person.
 */
app.post('/api/brief', async (req, res) => {
  const e = env()
  const key = e.OPENROUTER_API_KEY
  if (!key) throw new BadRequest('OPENROUTER_API_KEY missing in .env', 500)
  const now = asMinutes(req.body?.now, 'now')
  const st = readState()

  const occ = occupancy(st.tables, st.seatings)
  const facts: string[] = []

  facts.push(`Time is ${fmt(now)}. ${occ.used} guests are eating. ` +
    `${occ.held} seats are tied up, so ${occ.wasted} seats are held but empty.`)

  const overdue = st.seatings.filter(s => now >= s.seatedAt + s.predictedTurn)
  for (const s of overdue) {
    facts.push(`${s.tableIds.join('+')} (${s.party.name}) is past its expected ` +
      `finish of ${fmt(s.seatedAt + s.predictedTurn)} and needs clearing.`)
  }

  for (const w of st.waitlist) {
    const est = estimateWait(w.party.size, now, st.tables, st.seatings, st.reservations)
    const waited = now - w.addedAt
    facts.push(`${w.party.name}, party of ${w.party.size}, has waited ${waited} min ` +
      `against a ${w.quotedWait} min quote. ` +
      (est.minutes === 0 ? `Can be seated now: ${est.via}.` : `Next option in ~${est.minutes} min (${est.via}).`) +
      (waited > w.quotedWait ? ' This is over the quote.' : ''))
  }

  const soon = st.reservations
    .filter(r => r.status === 'booked' && r.time >= now && r.time - now <= 45)
    .sort((a, b) => a.time - b.time)
  for (const r of soon) {
    const held = r.tableIds?.length ? r.tableIds.join('+') : 'no table assigned'
    facts.push(`${r.party.name} (${r.party.size}) arrives ${fmt(r.time)} in ` +
      `${r.time - now} min on ${held}.`)
  }

  const late = st.reservations.filter(r => r.status === 'booked' && now - r.time > 10)
  for (const r of late) {
    facts.push(`${r.party.name} was due at ${fmt(r.time)} and is ${now - r.time} min late — possible no-show.`)
  }

  const idle = st.tables.filter(t =>
    !st.seatings.some(s => s.tableIds.includes(t.id)) &&
    !st.reservations.some(r => r.status === 'booked' && r.tableIds?.includes(t.id)))
  if (idle.length) {
    facts.push(`${idle.length} tables have nothing on them all night: ` +
      `${idle.map(t => `${t.id} (${t.seats} seats)`).join(', ')}.`)
  }

  const stuck = st.waitlist.filter(w =>
    !bestTable(w.party.size, now, st.tables, st.seatings, st.reservations))
  for (const w of stuck) {
    facts.push(`Nothing on the floor can take ${w.party.name}'s party of ` +
      `${w.party.size} right now without breaking a booking.`)
  }

  const system = `You are briefing a restaurant host mid-service. You will be given facts already calculated from the live floor.
Rules:
- Use ONLY the facts given. Never invent a table, a name, a time or a number.
- Reply with 2 to 4 bullet points, each one short sentence, each starting with "- ".
- Lead with whatever costs money or upsets a guest soonest.
- Say what to DO, not what is true. "Clear M3 now, Rao arrives 20:15" beats "M3 is overdue".
- No preamble, no sign-off, no headings. Bullets only.`

  try {
    const r = await fetch(`${e.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1'}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: e.OPENROUTER_MODEL || 'anthropic/claude-haiku-5.5',
        // Reasoning off: this model will otherwise spend the whole budget
        // thinking and return empty content. The thinking is not wanted here —
        // the engine already did the reasoning, the model is only phrasing it.
        reasoning: { enabled: false },
        max_tokens: 600, temperature: 0.2,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: facts.join('\n') },
        ],
      }),
    })
    const j: any = await r.json()
    const raw = j?.choices?.[0]?.message?.content ?? ''
    if (!raw) {
      console.error('brief: model returned nothing ->', JSON.stringify(j).slice(0, 500))
      throw new BadRequest(j?.error?.message || 'no content from model', 502)
    }
    const lines = raw.split('\n').map((l: string) => l.replace(/^[-*\u2022]\s*/, '').trim())
      .filter((l: string) => l.length > 0).slice(0, 4)
    res.json({ brief: lines, facts })
  } catch (err: any) {
    if (err instanceof BadRequest) throw err
    throw new BadRequest(String(err?.message || err), 502)
  }
})

/** Plain English -> structured booking. The API key stays on this side. */
app.post('/api/parse', async (req, res) => {
  const e = env()
  const key = e.OPENROUTER_API_KEY
  if (!key) return res.status(500).json({ error: 'OPENROUTER_API_KEY missing in .env' })
  const text = String(req.body?.text ?? '').trim()
  if (!text) return res.status(400).json({ error: 'empty text' })

  const system = `You turn a restaurant host's shorthand into JSON. Reply with ONLY a JSON object, no prose, no markdown fences.
Schema:
{"guestName":string,"partySize":number,"time":"HH:MM" (24h) or null,"phone":string|null,"notes":string|null,"tags":string[]}
Rules:
- partySize: digits only. "couple"=2, "a few"=3.
- time: 24h, dinner service, so "8" or "8pm" = "20:00", "6:30" = "18:30". null if the guest is here now with no booking time.
- tags: any of ["birthday","anniversary","wheelchair","highchair","window","quiet","allergy","vip","outdoor"] that clearly apply, else [].
- notes: anything important not captured elsewhere, else null.
- guestName: "Guest" if none given.`

  try {
    const r = await fetch(`${e.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1'}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: e.OPENROUTER_MODEL || 'anthropic/claude-haiku-5.5',
        max_tokens: 400, temperature: 0,
        messages: [{ role: 'system', content: system }, { role: 'user', content: text }],
      }),
    })
    const j: any = await r.json()
    const raw = j?.choices?.[0]?.message?.content ?? ''
    if (!raw) return res.status(502).json({ error: j?.error?.message || 'no content from model' })
    const m = raw.match(/\{[\s\S]*\}/)
    if (!m) return res.status(502).json({ error: 'model did not return JSON' })
    res.json(JSON.parse(m[0]))
  } catch (err: any) {
    res.status(502).json({ error: String(err?.message || err) })
  }
})

/**
 * Every failure leaves here as JSON with a message a host could read. An
 * unhandled throw would otherwise return Express's HTML error page, which the
 * front end would show as a parse error instead of the real cause.
 */
app.use((err: any, _req: any, res: any, _next: any) => {
  const status = err?.status ?? 500
  if (status >= 500) console.error('unhandled:', err)
  res.status(status).json({ error: err?.message ?? 'something went wrong' })
})

const PORT = 8787
app.listen(PORT, () => console.log(`floor api on http://localhost:${PORT}`))
