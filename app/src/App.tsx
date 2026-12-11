import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Clock, Sparkles, AlertTriangle, Check, Loader2, Plus, RotateCcw, WifiOff,
  LayoutGrid, BarChart3, X, Users, CalendarClock, Brush, DoorOpen, Megaphone,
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
  const [inspect, setInspect] = useState<string | null>(null)
  const [brief, setBrief] = useState<string[] | null>(null)
  const [briefing, setBriefing] = useState(false)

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
        <nav className="w-[72px] shrink-0 border-r border-line bg-cream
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
          onInspect={setInspect}
          onPick={ids => focus?.kind === 'wait' && seat(focus.id, ids)}
          picking={focus?.kind === 'wait'}
        />

        <aside className="flex flex-col gap-4 min-h-0 overflow-y-auto pr-1">
          <ShiftBrief
            lines={brief} busy={briefing}
            onRun={async () => {
              setBriefing(true)
              try { setBrief((await api.brief(now)).brief) }
              catch (e: any) { say(e.message) }
              finally { setBriefing(false) }
            }}
            onClear={() => setBrief(null)}
          />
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
            onBook={book}
            onNoShow={async id => {
              try { setState(await api.noShow(id)) } catch (e: any) { say(e.message) }
            }}
          />
        </aside>
        </main>
        )}
      </div>

      {inspect && (
        <TableDetail
          table={tables.find(t => t.id === inspect)!}
          seating={seatings.find(s => s.tableIds.includes(inspect)) ?? null}
          nextBooking={nextFor(inspect)}
          now={now}
          onClose={() => setInspect(null)}
          onClear={async id => { await clearTable(id); setInspect(null) }}
        />
      )}

      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 bg-forest text-white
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
    <header className="border-b border-line bg-surface
                       px-5 py-3 shadow-[0_1px_0_rgba(23,77,58,.08)]">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div>
          <h1 className="display text-2xl tracking-tight text-forest leading-none">
            Maître
          </h1>
          <p className="text-xs text-muted">
            {offline
              ? <span className="text-bad flex items-center gap-1">
                  <WifiOff size={11} /> floor api offline — run npm run dev:all
                </span>
              : `The host stand, thinking ahead · Friday dinner · ${state?.tables.length ?? 0} tables`}
          </p>
        </div>

        {/* The service clock. A host would watch it tick; for a demo you need
            to reach 21:00 without waiting an hour, so it is draggable. Every
            figure on screen is computed at this time, so moving it shows the
            floor as it will actually be. */}
        <div className="flex items-center gap-3">
          <Clock size={16} className="text-muted" />
          <span className="display text-3xl tabular-nums text-ink leading-none">
            {fmt(now)}
          </span>
          <div className="flex flex-col gap-0.5">
            <input
              type="range" min={state?.serviceStart ?? 0} max={23 * 60} step={5}
              value={now} onChange={e => setNow(+e.target.value)}
              className="w-52 accent-forest-2"
              title="Move the service clock — the whole floor recalculates"
            />
            <span className="text-[10px] text-muted leading-none">
              drag to jump ahead — the floor recalculates at that time
            </span>
          </div>
        </div>

        <div className="flex items-center gap-5 ml-auto text-sm flex-wrap justify-end">
          <Stat label="guests seated" value={`${occ.used}`} />
          <Stat label="seats locked" value={`${occ.heldPct}%`} />
          <Stat
            label="seats wasted" value={`${occ.wasted}`}
            tone={occ.wasted > 6 ? 'bad' : occ.wasted > 3 ? 'warn' : 'ok'}
          />
          <Stat label="tables overdue" value={`${overdue}`} tone={overdue ? 'warn' : 'ok'} />
          <ResetButton onReset={onReset} />
        </div>
      </div>
    </header>
  )
}

/**
 * The shift brief.
 *
 * Every number on this screen is already true — the problem is that a host
 * mid-service has no time to read fifteen tables, three waiting parties and
 * seven bookings and work out which one matters. The engine computes the
 * facts; the model picks the two or three worth acting on and says them in a
 * sentence. It is given only computed facts, so it cannot invent a table.
 */
function ShiftBrief({ lines, busy, onRun, onClear }: {
  lines: string[] | null; busy: boolean
  onRun: () => void; onClear: () => void
}) {
  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-sm flex items-center gap-2">
          <Megaphone size={15} className="text-forest" />
          What needs me right now
        </h2>
        {lines
          ? <button onClick={onClear} className="text-xs text-muted hover:text-ink">clear</button>
          : (
            <button onClick={onRun} disabled={busy}
              className="bg-forest text-white text-xs font-semibold px-3 py-1.5 rounded-lg
                         hover:brightness-125 disabled:opacity-50 flex items-center gap-1.5">
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
              {busy ? 'reading the floor' : 'Brief me'}
            </button>
          )}
      </div>

      {!lines && !busy && (
        <p className="text-xs text-muted mt-1.5">
          Reads the live floor and tells you the two or three things to do next.
        </p>
      )}

      {lines && (
        <ul className="mt-3 space-y-2">
          {lines.map((l, i) => (
            <li key={i} className="flex gap-2 text-sm leading-snug">
              <span className="text-forest font-bold shrink-0">{i + 1}.</span>
              <span>{l}</span>
            </li>
          ))}
          <li className="text-[10px] text-muted pt-1 border-t border-line">
            Written from figures the engine calculated — not from the model's guess.
          </li>
        </ul>
      )}
    </Card>
  )
}

/**
 * Tapping a table opens this rather than acting straight away. Clearing a
 * table is destructive — if the host taps the wrong one, a party is wiped off
 * the floor — so it asks first and shows what it is about to remove.
 */
function TableDetail({ table, seating, nextBooking, now, onClose, onClear }: {
  table: Table
  seating: Seating | null
  nextBooking: Reservation | null
  now: number
  onClose: () => void
  onClear: (seatingId: string) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const frees = seating ? seating.seatedAt + seating.predictedTurn : 0
  const over = seating ? now >= frees : false

  const status = seating
    ? over ? { label: 'Needs clearing', cls: 'bg-warn/20 text-[#8a5a00] border-warn' }
      : { label: 'Occupied', cls: 'bg-bad/12 text-bad border-bad/60' }
    : nextBooking && nextBooking.time - now <= 60
      ? { label: 'Reserved soon', cls: 'bg-blue/12 text-blue border-blue/60' }
      : { label: 'Available', cls: 'bg-ok/12 text-ok border-ok/60' }

  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-ink/25" onClick={onClose}>
      <div
        onClick={e => e.stopPropagation()}
        className="w-[360px] h-full bg-surface border-l border-line p-5 overflow-y-auto
                   shadow-2xl">
        <div className="flex items-start justify-between">
          <div>
            <div className="display text-3xl leading-none">{table.name}</div>
            <div className="text-xs text-muted mt-1">{table.section} · seats {table.seats}</div>
          </div>
          <button onClick={onClose} className="text-muted hover:text-ink p-1" aria-label="close">
            <X size={18} />
          </button>
        </div>

        <span className={`inline-block mt-3 text-xs font-semibold px-2.5 py-1
                          rounded-full border ${status.cls}`}>
          {status.label}
        </span>

        <dl className="mt-5 space-y-3 text-sm">
          {seating ? (
            <>
              <Row icon={<Users size={14} />} k="Party" v={`${seating.party.name} · ${seating.party.size} guests`} />
              <Row icon={<DoorOpen size={14} />} k="Sat down" v={fmt(seating.seatedAt)} />
              <Row icon={<CalendarClock size={14} />} k="Expected to leave"
                v={`${fmt(frees)}${over ? ' — overdue' : ''}`} />
              {seating.party.tags.length > 0 && (
                <Row icon={<Sparkles size={14} />} k="Notes" v={seating.party.tags.join(', ')} />
              )}
            </>
          ) : (
            <p className="text-sm text-muted">Nobody is sitting here.</p>
          )}

          <Row icon={<CalendarClock size={14} />} k="Next booking"
            v={nextBooking
              ? `${fmt(nextBooking.time)} · ${nextBooking.party.name} (${nextBooking.party.size})`
              : 'none tonight'} />
        </dl>

        <div className="mt-6 space-y-2">
          {seating && !confirming && (
            <button onClick={() => setConfirming(true)}
              className="w-full flex items-center justify-center gap-2 bg-forest text-white
                         text-sm font-semibold py-2.5 rounded-lg hover:brightness-125">
              <Brush size={15} /> Party has left — free this table
            </button>
          )}

          {seating && confirming && (
            <div className="border border-bad/50 bg-bad/8 rounded-lg p-3">
              <p className="text-sm font-medium">
                Clear {table.name} and remove {seating.party.name}?
              </p>
              <p className="text-xs text-muted mt-1">
                This takes the party off the floor. It cannot be undone.
              </p>
              <div className="flex gap-2 mt-3">
                <button onClick={() => onClear(seating.id)}
                  className="flex-1 bg-bad text-white text-sm font-semibold py-2 rounded-lg
                             hover:brightness-110">
                  Yes, clear it
                </button>
                <button onClick={() => setConfirming(false)}
                  className="flex-1 border border-line text-sm py-2 rounded-lg hover:bg-cream">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function Row({ icon, k, v }: { icon: React.ReactNode; k: string; v: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="text-forest mt-0.5">{icon}</span>
      <div>
        <dt className="text-[10px] uppercase tracking-wide text-muted">{k}</dt>
        <dd className="text-sm">{v}</dd>
      </div>
    </div>
  )
}

function NavTab({ icon, label, active, onClick }: {
  icon: React.ReactNode; label: string; active: boolean; onClick: () => void
}) {
  return (
    <button onClick={onClick}
      className={`w-full flex flex-col items-center gap-1 py-2.5 text-[10px] transition
        border-l-2 ${active
          ? 'border-forest text-forest bg-white'
          : 'border-transparent text-muted hover:text-forest'}`}>
      {icon}{label}
    </button>
  )
}

/**
 * Reset throws away the whole service, so it asks first — the same bar the
 * single-table clear has to clear. A stray tap mid-service should not be able
 * to wipe the floor.
 */
function ResetButton({ onReset }: { onReset: () => void }) {
  const [asking, setAsking] = useState(false)

  if (!asking) {
    return (
      <button
        onClick={() => setAsking(true)}
        title="put the demo floor back to the start of service"
        className="flex items-center gap-1 text-xs text-muted hover:text-ink
                   border border-line rounded-lg px-2 py-1.5 bg-white">
        <RotateCcw size={12} /> reset
      </button>
    )
  }

  return (
    <div className="flex items-center gap-2 border border-bad/50 bg-bad/8
                    rounded-lg pl-3 pr-2 py-1.5">
      <span className="text-xs text-ink">
        Wipe the whole floor and start the service again?
      </span>
      <button
        onClick={() => { onReset(); setAsking(false) }}
        className="text-xs font-semibold bg-bad text-white px-2.5 py-1 rounded
                   hover:brightness-110">
        Yes, reset
      </button>
      <button
        onClick={() => setAsking(false)}
        className="text-xs px-2 py-1 rounded hover:bg-cream">
        Cancel
      </button>
    </div>
  )
}

function Stat({ label, value, tone = 'ok' }: {
  label: string; value: string; tone?: 'ok' | 'warn' | 'bad'
}) {
  const c = tone === 'bad' ? 'text-bad'
    : tone === 'warn' ? 'text-warn' : 'text-ink'
  return (
    <div className="text-right">
      <div className={`display text-2xl tabular-nums leading-none ${c}`}>{value}</div>
      <div className="text-[10px] uppercase tracking-wide text-muted mt-1">{label}</div>
    </div>
  )
}

/* ───────────────────────── floor plan ───────────────────────── */

function FloorPlan({
  tables, seatings, now, busyIds, suggested, candidates, nextFor, onInspect, onPick, picking,
}: {
  tables: Table[]; seatings: Seating[]; now: number; busyIds: Set<string>
  suggested: string[]; candidates: ReturnType<typeof rankTables>
  nextFor: (id: string) => Reservation | null
  onInspect: (tableId: string) => void
  onPick: (ids: string[]) => void
  picking: boolean
}) {
  const blockedMap = new Map(
    candidates.filter(c => c.blocked && c.tableIds.length === 1)
      .map(c => [c.tableIds[0], c.blocked!]),
  )
  // A table the ranker never offered is not seatable either — usually it is
  // simply too small. Without this it looks tappable and the server refuses.
  const offered = new Set(
    candidates.filter(c => !c.blocked && c.tableIds.length === 1)
      .map(c => c.tableIds[0]),
  )
  // Ten tables in a 5x2 grid: every cell the same size, every gap the same.
  // Zone lives on the card, because a column per zone leaves ragged rows when
  // the zones hold different numbers of tables.
  return (
    <section className="floor bg-surface border border-line rounded-2xl
                        relative overflow-hidden h-full min-h-[560px]
                        shadow-[0_1px_2px_rgba(37,37,37,.04)] flex flex-col">
      <div className="flex-1 grid grid-cols-5 grid-rows-2 gap-6 p-6 min-h-0">
        {tables.map(t => {
          const seating = seatings.find(x => x.tableIds.includes(t.id))
          const isSuggested = suggested.includes(t.id)
          const blockedWhy = blockedMap.get(t.id)
          const free = !busyIds.has(t.id)
          const nb = nextFor(t.id)
          const over = !!seating && now >= seating.seatedAt + seating.predictedTurn
          const frees = seating ? seating.seatedAt + seating.predictedTurn : 0
          const reservedSoon = !seating && !!nb && nb.time - now <= 60

          const tone = seating
            ? over
              ? { bar: 'bg-warn', card: 'bg-warn/12 border-warn/70', txt: 'text-warn',
                  chip: 'bg-warn/20 text-warn', ring: 'border-warn/60 bg-warn/15' }
              : { bar: 'bg-bad', card: 'bg-bad/8 border-bad/55', txt: 'text-bad',
                  chip: 'bg-bad/15 text-bad', ring: 'border-bad/50 bg-bad/10' }
            : reservedSoon
              ? { bar: 'bg-blue', card: 'bg-blue/8 border-blue/50', txt: 'text-blue',
                  chip: 'bg-blue/15 text-blue', ring: 'border-blue/45 bg-blue/10' }
              : { bar: 'bg-ok', card: 'bg-ok/8 border-ok/50', txt: 'text-ok',
                  chip: 'bg-ok/15 text-ok', ring: 'border-ok/45 bg-ok/10' }

          const ring = isSuggested
            ? 'ring-[3px] ring-forest border-forest bg-forest/12'
            : blockedWhy ? 'border-bad/70 bg-bad/5' : ''
          const pickable = free && !blockedWhy && offered.has(t.id)
          const dim = picking && !pickable ? 'opacity-35' : ''
          const clickable = picking ? pickable : true

          return (
            <button
              key={t.id}
              disabled={picking && !pickable}
              onClick={() => {
                if (picking && pickable) return onPick([t.id])
                if (!picking) return onInspect(t.id)
              }}
              title={blockedWhy ?? 'tap for table details'}
              className={`relative overflow-hidden rounded-xl border text-left
                          h-full w-full pl-4 pr-3 py-3 flex flex-col transition-all lift
                          ${tone.card} ${ring} ${dim}
                          ${clickable ? 'cursor-pointer' : ''}`}>
              <span className={`absolute left-0 inset-y-0 w-1.5 ${tone.bar}`} />

              {/* Header, then the room's own picture of the table, then its
                  state: the three things a host looks for, in that order. */}
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="display font-semibold text-2xl leading-none">{t.name}</div>
                  <div className="text-[9px] uppercase tracking-[0.14em] text-muted/80 mt-1">
                    {t.section}
                  </div>
                </div>
                <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full
                                  ${tone.chip}`}>
                  {t.seats} seats
                </span>
              </div>

              <div className="flex-1 flex items-center justify-center py-2">
                <SeatRing seats={t.seats} filled={seating?.party.size ?? 0} tone={tone.ring} />
              </div>

              <div>
                {seating ? (
                  <>
                    <div className="text-[13px] truncate font-medium">
                      {seating.party.name}
                      <span className="text-muted font-normal"> · {seating.party.size}</span>
                    </div>
                    <div className={`text-[11px] ${over ? tone.txt + ' font-semibold' : 'text-muted'}`}>
                      {over ? 'needs clearing' : `till ${fmt(frees)}`}
                    </div>
                  </>
                ) : (
                  <>
                    <div className={`text-[13px] font-semibold ${tone.txt}`}>
                      {reservedSoon ? 'reserved soon' : 'available'}
                    </div>
                    <div className="text-[11px] text-muted truncate">
                      {nb ? `${fmt(nb.time)} · ${nb.party.name}` : 'free all night'}
                    </div>
                  </>
                )}
              </div>
            </button>
          )
        })}
      </div>

      <div className="flex items-center justify-center gap-4 px-3 py-2 text-[11px]
                      bg-cream border-t border-line">
        <Key swatch="bg-ok/18 border-ok" label="available" />
        <Key swatch="bg-bad/15 border-bad" label="occupied" />
        <Key swatch="bg-warn/20 border-warn" label="needs clearing" />
        <Key swatch="bg-forest/15 border-forest" label="suggested" />
        <Key swatch="bg-blue/15 border-blue" label="reserved soon" />
      </div>

      {picking && (
        <div className="bg-forest text-white text-xs font-medium text-center py-2">
          tap a highlighted table, or press Seat on the right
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
          <Sparkles size={16} className="text-forest mt-0.5 shrink-0" />
          <div className="text-sm text-ink">
            Tap a party in the queue below.
            <div className="text-xs text-muted mt-0.5">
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
          <Sparkles size={15} className="text-forest" />
          Seat {party.name} · {party.size} guests
        </h2>
        <button onClick={onCancel} className="text-xs text-muted hover:text-ink">
          cancel
        </button>
      </div>

      {suggested ? (
        <div className="rounded-xl border border-ok/45 bg-ok/10 p-3.5 mb-3">
          <div className="flex items-center justify-between">
            <span className="display text-2xl text-ink">{suggested.tableIds.join(' + ')}</span>
            <button
              onClick={() => onSeat(suggested.tableIds)}
              className="bg-forest text-white text-sm font-bold px-4 py-2
                         rounded-lg hover:brightness-110 active:scale-95 transition
                         flex items-center gap-1.5 shadow-lg">
              <Check size={16} /> Seat here
            </button>
          </div>
          <p className="text-xs text-forest mt-2">{suggested.reason}</p>
        </div>
      ) : (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 mb-3 text-xs
                        text-rose-200 flex gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          Nothing can take {party.size} right now without breaking a booking.
        </div>
      )}

      <div className="text-[10px] uppercase tracking-wide text-muted mb-1.5">
        other options · why they rank lower
      </div>
      <ul className="space-y-1">
        {candidates.filter(c => c !== suggested).map(c => (
          <li key={c.tableIds.join()}
            className="flex items-start gap-2 text-xs py-1 border-t border-line">
            <span className={`font-mono shrink-0 w-16
                              ${c.blocked ? 'text-bad' : 'text-ink'}`}>
              {c.tableIds.join('+')}
            </span>
            <span className="text-muted leading-snug">{c.reason}</span>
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
        <span className="text-[11px] text-muted">
          {board.length} waiting{board.filter(b => b.est.minutes === 0).length > 0
            && ` · ${board.filter(b => b.est.minutes === 0).length} can sit now`}
        </span>
      </div>

      <div className="flex gap-1.5 mb-1">
        <input
          value={text} onChange={e => setText(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && parse()}
          placeholder='"Sharma, 4, 8pm, birthday" or "couple, no booking"'
          className="flex-1 bg-white border border-line rounded px-2 py-1.5
                     text-xs placeholder:text-muted focus:outline-none
                     focus:border-forest"
        />
        <button onClick={parse} disabled={busy}
          className="bg-forest text-white hover:brightness-125 rounded px-2.5 text-xs
                     flex items-center gap-1 disabled:opacity-50">
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} add
        </button>
      </div>
      <p className="text-[10px] text-muted mb-3">
        plain English — a time makes it a booking, no time makes it a walk-in
      </p>
      {err && <p className="text-[11px] text-bad mb-2">{err}</p>}

      <ul className="space-y-1.5">
        {board.length === 0 && (
          <li className="text-xs text-muted border border-dashed border-line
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
                  ? 'border-forest bg-cream'
                  : 'border-line hover:border-forest/40 bg-white'}`}>
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-cream border border-line text-[10px]
                                   grid place-items-center text-ink shrink-0">
                    {i + 1}
                  </span>
                  {w.party.name}
                  <span className="text-muted">· {w.party.size} guests</span>
                </span>
                <span className={`text-xs font-mono
                  ${w.est.minutes === 0 ? 'text-ok font-semibold'
                    : w.overQuote ? 'text-bad' : 'text-ink'}`}>
                  {w.est.minutes === 0 ? 'ready' : `~${w.est.minutes}m`}
                </span>
              </div>
              <div className="flex items-center justify-between mt-0.5">
                <span className="text-[10px] text-muted truncate pr-2">{w.est.via}</span>
                <span className={`text-[10px] shrink-0
                  ${w.overQuote ? 'text-bad' : 'text-muted'}`}>
                  waited {w.waited}m / quoted {w.quotedWait}m
                </span>
              </div>
              {w.party.tags.length > 0 && (
                <div className="flex gap-1 mt-1">
                  {w.party.tags.map(t => (
                    <span key={t} className="text-[9px] bg-cream border border-line text-forest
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

function Bookings({ reservations, now, onNoShow, onBook }: {
  reservations: Reservation[]; now: number
  onNoShow: (id: string) => void
  onBook: (party: any, at: number) => void
}) {
  const upcoming = reservations
    .filter(r => r.status === 'booked')
    .sort((a, b) => a.time - b.time)

  return (
    <Card>
      <div className="flex items-baseline justify-between mb-2">
        <h2 className="font-semibold text-sm">Tonight's bookings</h2>
        <span className="text-[11px] text-muted">{upcoming.length} booked</span>
      </div>

      <NewBooking now={now} onBook={onBook} />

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
              <span className="font-mono text-ink w-11">{fmt(r.time)}</span>
              <span className="flex-1 truncate">
                {r.party.name} <span className="text-muted">· {r.party.size}</span>
              </span>
              <span className="font-mono text-muted w-8">{r.tableIds?.join('+')}</span>
              <span className={`w-16 text-right
                ${late ? 'text-bad' : soon ? 'text-amber-300' : 'text-muted'}`}>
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

/**
 * Taking a booking over the phone: three fields, because a host on a handset
 * has a name, a number and a time and nothing else. The table is not chosen
 * here — the engine holds one that is genuinely free at that time, or says it
 * cannot.
 */
function NewBooking({ now, onBook }: { now: number; onBook: (p: any, at: number) => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [size, setSize] = useState('2')
  const [time, setTime] = useState('20:30')

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="w-full mb-2 text-xs font-medium text-forest border border-dashed
                   border-forest/40 rounded-lg py-1.5 hover:bg-forest/5 transition">
        + take a booking
      </button>
    )
  }

  const m = /^(\d{1,2}):(\d{2})$/.exec(time)
  const at = m ? (+m[1]) * 60 + (+m[2]) : null
  const ok = name.trim() !== '' && +size > 0 && at !== null && at > now

  return (
    <form
      onSubmit={e => {
        e.preventDefault()
        if (!ok || at === null) return
        onBook({
          id: crypto.randomUUID(), name: name.trim(), size: +size,
          tags: [], notes: null, phone: null,
        }, at)
        setName(''); setSize('2'); setOpen(false)
      }}
      className="mb-2 p-2 rounded-lg bg-cream border border-line space-y-2">
      <div className="flex gap-2">
        <input
          autoFocus value={name} onChange={e => setName(e.target.value)}
          placeholder="guest name"
          className="flex-1 min-w-0 bg-surface border border-line rounded px-2 py-1 text-xs" />
        <input
          type="number" min={1} max={12} value={size}
          onChange={e => setSize(e.target.value)}
          className="w-14 bg-surface border border-line rounded px-2 py-1 text-xs" />
        <input
          type="time" step={300} value={time} onChange={e => setTime(e.target.value)}
          className="w-24 bg-surface border border-line rounded px-2 py-1 text-xs" />
      </div>
      <div className="flex items-center gap-2">
        <button
          type="submit" disabled={!ok}
          className="text-xs font-medium bg-forest text-white px-3 py-1 rounded
                     disabled:opacity-40">
          book it
        </button>
        <button
          type="button" onClick={() => setOpen(false)}
          className="text-xs text-muted hover:text-ink">cancel</button>
        {at !== null && at <= now && (
          <span className="text-[11px] text-bad">that time has passed</span>
        )}
      </div>
    </form>
  )
}

/**
 * The table drawn as the room has it: a top with one seat per cover around it,
 * filled seats solid. Reads as a table, and carries the count without a label.
 */
function SeatRing({ seats, filled, tone }: { seats: number; filled: number; tone: string }) {
  const r = seats <= 2 ? 30 : seats <= 4 ? 36 : seats <= 6 ? 42 : 48
  return (
    <div className="relative" style={{ width: r * 2 + 26, height: r * 2 + 26 }}>
      <div className={`absolute inset-[13px] rounded-${seats <= 2 ? 'full' : 'xl'}
                       border-2 ${tone}`} />
      {Array.from({ length: seats }).map((_, i) => {
        const a = (i / seats) * 2 * Math.PI - Math.PI / 2
        return (
          <span
            key={i}
            className={`absolute w-2.5 h-2.5 rounded-full border
                        ${i < filled ? 'bg-ink/70 border-ink/70' : 'bg-surface border-muted/45'}`}
            style={{
              left: r + 13 + Math.cos(a) * (r + 4) - 5,
              top: r + 13 + Math.sin(a) * (r + 4) - 5,
            }}
          />
        )
      })}
    </div>
  )
}

function Key({ swatch, label }: { swatch: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 text-muted">
      <span className={`w-3 h-3 rounded border ${swatch}`} />{label}
    </span>
  )
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <section className="card p-4">
      {children}
    </section>
  )
}
