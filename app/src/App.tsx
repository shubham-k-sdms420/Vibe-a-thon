import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Clock, Sparkles, AlertTriangle, Check, Loader2, Plus, RotateCcw, WifiOff,
  LayoutGrid, BarChart3,
} from 'lucide-react'
import Insights from './Insights'
import type { Reservation, Seating, Table, WaitEntry } from './types'
import {
  fmt, occupancy, rankTables, waitlistBoard,
} from './engine'
import { api, type FloorState } from './api'

type Focus = { kind: 'wait'; id: string } | { kind: 'table'; id: string } | null

export default function App() {
  const [state, setState] = useState<FloorState | null>(null)
  const [now, setNow] = useState(0)
  const [focus, setFocus] = useState<Focus>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [offline, setOffline] = useState(false)
  const [view, setView] = useState<'floor' | 'insights'>('floor')

  // The server owns the floor. Poll so a second host stand shows up here.
  const refresh = useCallback(async (first = false) => {
    try {
      const s = await api.state()
      setState(s)
      if (first) setNow(s.serviceStart)
      setOffline(false)
    } catch { setOffline(true) }
  }, [])

  useEffect(() => { refresh(true) }, [refresh])
  useEffect(() => {
    const t = setInterval(() => refresh(), 2500)
    return () => clearInterval(t)
  }, [refresh])

  const tables: Table[] = state?.tables ?? []
  const seatings: Seating[] = state?.seatings ?? []
  const reservations: Reservation[] = state?.reservations ?? []
  const waitlist: WaitEntry[] = state?.waitlist ?? []

  // Parties whose predicted turn has elapsed — the table is probably free.
  const overdue = seatings.filter(s => now >= s.seatedAt + s.predictedTurn)
  const busyIds = new Set(seatings.flatMap(s => s.tableIds))
  const occ = occupancy(tables, seatings)
  const board = useMemo(
    () => waitlistBoard(waitlist, now, tables, seatings, reservations),
    [waitlist, now, tables, seatings, reservations],
  )

  const focusedParty =
    focus?.kind === 'wait' ? waitlist.find(w => w.id === focus.id)?.party ?? null : null

  const candidates = useMemo(
    () => focusedParty
      ? rankTables(focusedParty.size, now, tables, seatings, reservations).slice(0, 6)
      : [],
    [focusedParty, now, tables, seatings, reservations],
  )
  const suggested = candidates.find(c => !c.blocked) ?? null

  function say(m: string) { setToast(m); setTimeout(() => setToast(null), 3200) }

  async function seat(entryId: string, tableIds: string[]) {
    const w = waitlist.find(x => x.id === entryId)
    if (!w) return
    try {
      // The server re-checks and can refuse — another host stand may have
      // taken this table a second ago.
      setState(await api.seat(entryId, tableIds, now))
      setFocus(null)
      say(`${w.party.name} seated at ${tableIds.join('+')}`)
    } catch (e: any) { say(`refused — ${e.message}`) }
  }

  /**
   * A future time in the text means a booking, not a walk-in. Reuse the same
   * engine, but evaluate the floor *at the reservation time* rather than now —
   * so the table we hold is one that is genuinely free then.
   */
  async function book(party: any, at: number) {
    try {
      const r = await api.book(party, at)
      setState(r)
      say(r.assigned
        ? `${party.name} booked ${fmt(at)} on ${r.assigned.join('+')}`
        : `${party.name} booked ${fmt(at)} — no table free, needs a manual fix`)
    } catch (e: any) { say(e.message) }
  }

  async function clearTable(seatingId: string) {
    const s = seatings.find(x => x.id === seatingId)
    try {
      setState(await api.clear(seatingId))
      if (s) say(`${s.party.name} left — ${s.tableIds.join('+')} free`)
    } catch (e: any) { say(e.message) }
  }

  // Next booking per table, used for the "booked at" warning on the floor.
  function nextFor(id: string) {
    const r = reservations
      .filter(x => x.status === 'booked' && x.tableIds?.includes(id) && x.time >= now)
      .sort((a, b) => a.time - b.time)[0]
    return r ?? null
  }

  return (
    <div className="h-screen flex flex-col overflow-hidden">
      <Header
        now={now} setNow={setNow} occ={occ} overdue={overdue.length}
        state={state} offline={offline}
        onReset={async () => {
          try { const s = await api.reset(); setState(s); setNow(s.serviceStart); say('floor reset') }
          catch (e: any) { say(e.message) }
        }}
      />

      <div className="flex-1 flex min-h-0">
        <nav className="w-[72px] shrink-0 border-r border-[--color-edge] bg-[--color-panel]/60
                        flex flex-col items-center gap-1 py-4">
          <NavTab icon={<LayoutGrid size={19} />} label="Floor"
            active={view === 'floor'} onClick={() => setView('floor')} />
          <NavTab icon={<BarChart3 size={19} />} label="Insights"
            active={view === 'insights'} onClick={() => setView('insights')} />
        </nav>

        {view === 'insights' ? (
          <main className="flex-1 p-4 min-h-0">
            <Insights tables={tables} seatings={seatings} reservations={reservations} />
          </main>
        ) : (
        <main className="flex-1 grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-4 p-4 min-h-0">
        <FloorPlan
          tables={tables} seatings={seatings} now={now} busyIds={busyIds}
          suggested={suggested?.tableIds ?? []}
          candidates={candidates}
          nextFor={nextFor}
          onClear={clearTable}
          onPick={ids => focus?.kind === 'wait' && seat(focus.id, ids)}
          picking={focus?.kind === 'wait'}
        />

        <aside className="flex flex-col gap-4 min-h-0 overflow-y-auto pr-1">
          <SmartSeat
            party={focusedParty} candidates={candidates} suggested={suggested}
            onSeat={ids => focus?.kind === 'wait' && seat(focus.id, ids)}
            onCancel={() => setFocus(null)}
          />
          <Waitlist
            board={board} activeId={focus?.kind === 'wait' ? focus.id : null}
            onFocus={id => setFocus({ kind: 'wait', id })}
            onAdd={async (p, q) => {
              try { setState(await api.addWalkIn(p, now, q)) }
              catch (e: any) { say(e.message) }
            }}
            onBook={book}
            now={now}
          />
          <Bookings
            reservations={reservations} now={now}
            onNoShow={async id => {
              try { setState(await api.noShow(id)) } catch (e: any) { say(e.message) }
            }}
          />
        </aside>
        </main>
        )}
      </div>

      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 bg-emerald-500 text-black
                        font-medium px-4 py-2 rounded-lg shadow-xl text-sm">{toast}</div>
      )}
    </div>
  )
}

/* ───────────────────────── header ───────────────────────── */

function Header({ now, setNow, occ, overdue, state, offline, onReset }: {
  now: number; setNow: (n: number) => void
  occ: ReturnType<typeof occupancy>; overdue: number
  state: FloorState | null; offline: boolean; onReset: () => void
}) {
  return (
    <header className="border-b border-[--color-edge] bg-[--color-panel]/80 backdrop-blur
                       px-5 py-3 shadow-[0_1px_0_rgba(201,162,39,.18)]">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div>
          <h1 className="display text-2xl tracking-tight text-[--color-brass] leading-none">
            Tablekeeper
          </h1>
          <p className="text-xs text-slate-400">
            {offline
              ? <span className="text-rose-400 flex items-center gap-1">
                  <WifiOff size={11} /> floor api offline — run npm run dev:all
                </span>
              : `Host stand · Friday dinner · ${state?.tables.length ?? 0} tables`}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Clock size={16} className="text-slate-400" />
          <span className="display text-3xl tabular-nums text-[#f3e7d3] leading-none">
            {fmt(now)}
          </span>
          <input
            type="range" min={state?.serviceStart ?? 0} max={23 * 60} step={5}
            value={now} onChange={e => setNow(+e.target.value)}
            className="w-44 accent-[--color-brass]"
            title="Scrub the service clock"
          />
          <span className="text-xs text-slate-500 w-28">drag to run the service</span>
        </div>

        <div className="flex items-center gap-5 ml-auto text-sm flex-wrap justify-end">
          <Stat label="guests seated" value={`${occ.used}`} />
          <Stat label="seats locked" value={`${occ.heldPct}%`} />
          <Stat
            label="seats wasted" value={`${occ.wasted}`}
            tone={occ.wasted > 6 ? 'bad' : occ.wasted > 3 ? 'warn' : 'ok'}
          />
          <Stat label="tables overdue" value={`${overdue}`} tone={overdue ? 'warn' : 'ok'} />
          <button
            onClick={onReset}
            title="put the demo floor back to the start of service"
            className="flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200
                       border border-[--color-edge] rounded px-2 py-1.5">
            <RotateCcw size={12} /> reset
          </button>
        </div>
      </div>
    </header>
  )
}

function NavTab({ icon, label, active, onClick }: {
  icon: React.ReactNode; label: string; active: boolean; onClick: () => void
}) {
  return (
    <button onClick={onClick}
      className={`w-full flex flex-col items-center gap-1 py-2.5 text-[10px] transition
        border-l-2 ${active
          ? 'border-[--color-brass] text-[--color-brass] bg-[--color-brass]/8'
          : 'border-transparent text-[#9c8a76] hover:text-[#f0e6da]'}`}>
      {icon}{label}
    </button>
  )
}

function Stat({ label, value, tone = 'ok' }: {
  label: string; value: string; tone?: 'ok' | 'warn' | 'bad'
}) {
  const c = tone === 'bad' ? 'text-rose-400'
    : tone === 'warn' ? 'text-[--color-brass]' : 'text-[#f3e7d3]'
  return (
    <div className="text-right">
      <div className={`display text-2xl tabular-nums leading-none ${c}`}>{value}</div>
      <div className="text-[10px] uppercase tracking-wide text-slate-500 mt-1">{label}</div>
    </div>
  )
}

/* ───────────────────────── floor plan ───────────────────────── */

function FloorPlan({
  tables, seatings, now, busyIds, suggested, candidates, nextFor, onClear, onPick, picking,
}: {
  tables: Table[]; seatings: Seating[]; now: number; busyIds: Set<string>
  suggested: string[]; candidates: ReturnType<typeof rankTables>
  nextFor: (id: string) => Reservation | null
  onClear: (id: string) => void
  onPick: (ids: string[]) => void
  picking: boolean
}) {
  const blockedMap = new Map(
    candidates.filter(c => c.blocked && c.tableIds.length === 1)
      .map(c => [c.tableIds[0], c.blocked!]),
  )

  return (
    <section className="floor bg-[--color-panel] border border-[--color-edge] rounded-2xl
                        relative overflow-hidden h-full min-h-[480px]
                        shadow-[inset_0_0_120px_rgba(0,0,0,.55)]">
      <div className="absolute inset-0 px-2 pt-4 pb-12">
        {(['Window', 'Main', 'Patio', 'Bar'] as const).map((s, i) => (
          <div key={s}
            className="absolute top-2 text-[10px] uppercase tracking-widest text-slate-600"
            style={{ left: `${[5, 28, 72, 88][i]}%` }}>{s}</div>
        ))}

        {tables.map(t => {
          const seating = seatings.find(x => x.tableIds.includes(t.id))
          const isSuggested = suggested.includes(t.id)
          const blockedWhy = blockedMap.get(t.id)
          const free = !busyIds.has(t.id)
          const nb = nextFor(t.id)
          const over = seating && now >= seating.seatedAt + seating.predictedTurn
          const frees = seating ? seating.seatedAt + seating.predictedTurn : 0

          const base = seating
            ? over
              ? 'bg-[#c2410c]/20 border-[#f97316]/70'
              : 'bg-[#c9a227]/12 border-[#c9a227]/55'
            : 'bg-black/25 border-[#5b4a3a]'
          const ring = isSuggested
            ? 'ring-[3px] ring-[#8fb996] border-[#8fb996] bg-[#8fb996]/20 scale-105 glow-brass'
            : blockedWhy ? 'border-rose-500/60 bg-rose-500/8' : ''
          // While choosing a table, fade everything that is not a real option
          // so the eye lands on the handful that are.
          const dim = picking && (!free || blockedWhy) ? 'opacity-40' : ''
          const clickable = (picking && free && !blockedWhy) || (!picking && seating)

          return (
            <button
              key={t.id}
              disabled={picking ? (!free || !!blockedWhy) : !seating}
              onClick={() => {
                if (picking && free) return onPick([t.id])
                if (!picking && seating) return onClear(seating.id)
              }}
              title={blockedWhy ?? (seating ? 'click to clear this table'
                : nb ? `next booking ${fmt(nb.time)} · ${nb.party.name}` : 'open')}
              style={{ left: `${t.x}%`, top: `${t.y}%` }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-xl border-2
                          px-3 py-2.5 w-[124px] text-left transition-all
                          ${base} ${ring} ${dim}
                          ${clickable ? 'cursor-pointer hover:brightness-150' : ''}`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="display font-semibold text-lg leading-none">{t.name}</span>
                <SeatDots seats={t.seats} filled={seating?.party.size ?? 0} />
              </div>

              {seating ? (
                <>
                  <div className="text-xs truncate text-[#f3e7d3] font-medium">
                    {seating.party.name}
                  </div>
                  <div className={`text-[11px] ${over ? 'text-orange-300 font-medium' : 'text-[#c9a227]/80'}`}>
                    {over ? 'overdue — tap to clear' : `till ${fmt(frees)}`}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs text-[#8fb996] font-medium">open</div>
                  <div className="text-[11px] text-[#9c8a76] truncate">
                    {nb ? `${fmt(nb.time)} ${nb.party.name}` : 'free all night'}
                  </div>
                </>
              )}
            </button>
          )
        })}
      </div>

      <div className="absolute bottom-0 inset-x-0 flex items-center justify-center gap-4
                      px-3 py-2 text-[11px] bg-black/40 border-t border-[--color-edge]">
        <Key swatch="bg-black/40 border-[#5b4a3a]" label="open" />
        <Key swatch="bg-[#c9a227]/25 border-[#c9a227]" label="eating" />
        <Key swatch="bg-[#c2410c]/30 border-[#f97316]" label="overdue · tap to clear" />
        <Key swatch="bg-[#8fb996]/30 border-[#8fb996]" label="suggested" />
        <Key swatch="bg-rose-500/15 border-rose-500" label="would clash with a booking" />
      </div>

      {picking && (
        <div className="absolute bottom-14 left-1/2 -translate-x-1/2 text-xs font-medium
                        bg-[#8fb996] text-[#14110e] px-4 py-2 rounded-full shadow-xl">
          tap a green table, or press Seat on the right
        </div>
      )}
    </section>
  )
}

/* ───────────────────────── smart seat panel ───────────────────────── */

function SmartSeat({ party, candidates, suggested, onSeat, onCancel }: {
  party: { name: string; size: number; tags: string[] } | null
  candidates: ReturnType<typeof rankTables>
  suggested: ReturnType<typeof rankTables>[number] | null
  onSeat: (ids: string[]) => void
  onCancel: () => void
}) {
  if (!party) {
    return (
      <Card>
        <div className="flex items-start gap-2.5">
          <Sparkles size={16} className="text-[--color-brass] mt-0.5 shrink-0" />
          <div className="text-sm text-slate-300">
            Tap a party in the queue below.
            <div className="text-xs text-slate-500 mt-0.5">
              You'll get the best table, and the reason the others were rejected.
            </div>
          </div>
        </div>
      </Card>
    )
  }

  return (
    <Card>
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-semibold flex items-center gap-2 text-sm">
          <Sparkles size={15} className="text-[--color-brass]" />
          Seat {party.name} · {party.size} guests
        </h2>
        <button onClick={onCancel} className="text-xs text-slate-500 hover:text-slate-300">
          cancel
        </button>
      </div>

      {suggested ? (
        <div className="rounded-xl border border-[#8fb996]/50 bg-[#8fb996]/12 p-3.5 mb-3">
          <div className="flex items-center justify-between">
            <span className="display text-2xl text-[#f3e7d3]">{suggested.tableIds.join(' + ')}</span>
            <button
              onClick={() => onSeat(suggested.tableIds)}
              className="bg-[#8fb996] text-[#14110e] text-sm font-bold px-4 py-2
                         rounded-lg hover:brightness-110 active:scale-95 transition
                         flex items-center gap-1.5 shadow-lg">
              <Check size={16} /> Seat here
            </button>
          </div>
          <p className="text-xs text-[#cfe0d1] mt-2">{suggested.reason}</p>
        </div>
      ) : (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 mb-3 text-xs
                        text-rose-200 flex gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          Nothing can take {party.size} right now without breaking a booking.
        </div>
      )}

      <div className="text-[10px] uppercase tracking-wide text-slate-500 mb-1.5">
        other options · why they rank lower
      </div>
      <ul className="space-y-1">
        {candidates.filter(c => c !== suggested).map(c => (
          <li key={c.tableIds.join()}
            className="flex items-start gap-2 text-xs py-1 border-t border-[--color-edge]/70">
            <span className={`font-mono shrink-0 w-16
                              ${c.blocked ? 'text-rose-400' : 'text-slate-300'}`}>
              {c.tableIds.join('+')}
            </span>
            <span className="text-slate-400 leading-snug">{c.reason}</span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/* ───────────────────────── waitlist ───────────────────────── */

function Waitlist({ board, activeId, onFocus, onAdd, onBook, now }: {
  board: ReturnType<typeof waitlistBoard>
  activeId: string | null
  onFocus: (id: string) => void
  onAdd: (p: any, quoted: number) => void
  onBook: (p: any, at: number) => void
  now: number
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function parse() {
    if (!text.trim()) return
    setBusy(true); setErr(null)
    try {
      const r = await fetch('/api/parse', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'parse failed')
      const party = {
        id: crypto.randomUUID(), name: j.guestName || 'Guest',
        size: Number(j.partySize) || 2, tags: j.tags ?? [],
        notes: j.notes ?? null, phone: j.phone ?? null,
      }
      // "8pm" is a booking; no time, or a time already upon us, is a walk-in.
      const m = /^(\d{1,2}):(\d{2})$/.exec(String(j.time ?? ''))
      const at = m ? (+m[1]) * 60 + (+m[2]) : null
      if (at !== null && at > now + 20) onBook(party, at)
      else onAdd(party, 20)
      setText('')
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }

  return (
    <Card>
      <div className="flex items-baseline justify-between mb-2">
        <h2 className="font-semibold text-sm">Walk-in queue</h2>
        <span className="text-[11px] text-slate-500">
          {board.length} waiting{board.filter(b => b.est.minutes === 0).length > 0
            && ` · ${board.filter(b => b.est.minutes === 0).length} can sit now`}
        </span>
      </div>

      <div className="flex gap-1.5 mb-1">
        <input
          value={text} onChange={e => setText(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && parse()}
          placeholder='"Sharma, 4, 8pm, birthday" or "couple, no booking"'
          className="flex-1 bg-black/30 border border-[--color-edge] rounded px-2 py-1.5
                     text-xs placeholder:text-slate-600 focus:outline-none
                     focus:border-[--color-brass]/70"
        />
        <button onClick={parse} disabled={busy}
          className="bg-slate-700 hover:bg-slate-600 rounded px-2.5 text-xs
                     flex items-center gap-1 disabled:opacity-50">
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} add
        </button>
      </div>
      <p className="text-[10px] text-slate-600 mb-3">
        plain English — a time makes it a booking, no time makes it a walk-in
      </p>
      {err && <p className="text-[11px] text-rose-400 mb-2">{err}</p>}

      <ul className="space-y-1.5">
        {board.length === 0 && (
          <li className="text-xs text-slate-500 border border-dashed border-[--color-edge]
                         rounded-lg py-4 text-center">
            Nobody waiting. Type a walk-in above to add one.
          </li>
        )}
        {board.map((w, i) => (
          <li key={w.id}>
            <button
              onClick={() => onFocus(w.id)}
              className={`w-full text-left rounded-lg border px-2.5 py-2 transition
                ${activeId === w.id
                  ? 'border-[#8fb996]/60 bg-[#8fb996]/12'
                  : 'border-[--color-edge] hover:border-[#6b5a48] bg-black/25'}`}>
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-slate-700 text-[10px]
                                   grid place-items-center text-slate-300 shrink-0">
                    {i + 1}
                  </span>
                  {w.party.name}
                  <span className="text-slate-500">· {w.party.size} guests</span>
                </span>
                <span className={`text-xs font-mono
                  ${w.est.minutes === 0 ? 'text-[#8fb996]'
                    : w.overQuote ? 'text-rose-400' : 'text-slate-300'}`}>
                  {w.est.minutes === 0 ? 'ready' : `~${w.est.minutes}m`}
                </span>
              </div>
              <div className="flex items-center justify-between mt-0.5">
                <span className="text-[10px] text-slate-500 truncate pr-2">{w.est.via}</span>
                <span className={`text-[10px] shrink-0
                  ${w.overQuote ? 'text-rose-400' : 'text-slate-600'}`}>
                  waited {w.waited}m / quoted {w.quotedWait}m
                </span>
              </div>
              {w.party.tags.length > 0 && (
                <div className="flex gap-1 mt-1">
                  {w.party.tags.map(t => (
                    <span key={t} className="text-[9px] bg-slate-700/70 text-slate-300
                                             px-1.5 py-0.5 rounded">{t}</span>
                  ))}
                </div>
              )}
            </button>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/* ───────────────────────── bookings ───────────────────────── */

function Bookings({ reservations, now, onNoShow }: {
  reservations: Reservation[]; now: number
  onNoShow: (id: string) => void
}) {
  const upcoming = reservations
    .filter(r => r.status === 'booked')
    .sort((a, b) => a.time - b.time)

  return (
    <Card>
      <h2 className="font-semibold text-sm mb-2">Tonight's bookings</h2>
      <ul className="space-y-1">
        {upcoming.map(r => {
          const mins = r.time - now
          const soon = mins <= 15 && mins >= -10
          const late = mins < -10
          return (
            <li key={r.id}
              className={`flex items-center gap-2 text-xs py-1.5 px-2 rounded border
                ${soon ? 'border-amber-500/50 bg-amber-500/10'
                  : late ? 'border-rose-500/40 bg-rose-500/10'
                  : 'border-transparent'}`}>
              <span className="font-mono text-slate-300 w-11">{fmt(r.time)}</span>
              <span className="flex-1 truncate">
                {r.party.name} <span className="text-slate-500">· {r.party.size}</span>
              </span>
              <span className="font-mono text-slate-500 w-8">{r.tableIds?.join('+')}</span>
              <span className={`w-16 text-right
                ${late ? 'text-rose-400' : soon ? 'text-amber-300' : 'text-slate-600'}`}>
                {late ? `${-mins}m late` : soon ? `in ${mins}m` : `in ${mins}m`}
              </span>
              {late && (
                <button
                  onClick={() => onNoShow(r.id)}
                  className="text-[10px] text-rose-300 hover:text-rose-200 underline">
                  no-show
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

/** Capacity at a glance: one dot per seat, filled ones are bums on seats. */
function SeatDots({ seats, filled }: { seats: number; filled: number }) {
  return (
    <span className="flex gap-[3px]" title={`${seats} seats`}>
      {Array.from({ length: seats }).map((_, i) => (
        <span key={i}
          className={`w-[5px] h-[5px] rounded-full
            ${i < filled ? 'bg-sky-300' : 'bg-slate-500/50'}`} />
      ))}
    </span>
  )
}

function Key({ swatch, label }: { swatch: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 text-slate-400">
      <span className={`w-3 h-3 rounded border ${swatch}`} />{label}
    </span>
  )
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <section className="bg-[--color-panel]/90 border border-[--color-edge] rounded-2xl p-4
                        shadow-[0_10px_30px_-18px_rgba(0,0,0,.9)]">
      {children}
    </section>
  )
}
