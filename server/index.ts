import express from 'express'
import { db, readState, seedIfEmpty } from './db.js'
import { predictTurn, rankTables } from '../app/src/engine.js'
import { SERVICE_START } from '../app/src/seed.js'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const app = express()
app.use(express.json())
seedIfEmpty()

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
  const { entryId, tableIds, now } = req.body ?? {}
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
  db.prepare('DELETE FROM seatings WHERE id = ?').run(req.body?.seatingId)
  res.json({ ok: true, ...readState() })
})

app.post('/api/waitlist', (req, res) => {
  const { party, now, quotedWait } = req.body ?? {}
  db.prepare('INSERT INTO waitlist VALUES (?,?,?,?)').run(
    crypto.randomUUID(), JSON.stringify(party), now, quotedWait ?? 20)
  res.json({ ok: true, ...readState() })
})

/** Book ahead: pick a table that is free at the booking time, not right now. */
app.post('/api/reservations', (req, res) => {
  const { party, time } = req.body ?? {}
  const st = readState()
  const pick = rankTables(party.size, time, st.tables, st.seatings, st.reservations)
    .find(c => !c.blocked)
  db.prepare('INSERT INTO reservations VALUES (?,?,?,?,?)').run(
    crypto.randomUUID(), JSON.stringify(party), time, 'booked',
    JSON.stringify(pick?.tableIds ?? []))
  res.json({ ok: true, assigned: pick?.tableIds ?? null, ...readState() })
})

app.post('/api/reservations/:id/noshow', (req, res) => {
  db.prepare("UPDATE reservations SET status='noshow' WHERE id = ?").run(req.params.id)
  res.json({ ok: true, ...readState() })
})

/** Put the demo floor back to 19:20 so the next person sees a clean service. */
app.post('/api/reset', (_req, res) => {
  seedIfEmpty(true)
  res.json({ ok: true, ...readState() })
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

const PORT = 8787
app.listen(PORT, () => console.log(`floor api on http://localhost:${PORT}`))
