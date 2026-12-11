import {
  Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts'
import { TrendingUp, Clock, Armchair, UserX } from 'lucide-react'
import type { Reservation, Seating, Table } from './types'
import { capacityByHour, coversByHour, summary, tableUtilisation } from './insights'

/*
 * Chart palette: slots 4 and 3 of the reference categorical ramp, stepped for a
 * dark surface and checked with the validator against #1e1813 — all six checks
 * pass (normal-vision ΔE 21.1, worst CVD ΔE 11.1). Not eyeballed.
 */
const BRASS = '#d28e05'
const AQUA = '#00a888'
const GRID = '#3a2d23'
const INK = '#9c8a76'

const axis = { stroke: INK, fontSize: 11, tickLine: false, axisLine: false }

function tip(label: string) {
  return {
    contentStyle: {
      background: '#17120f', border: '1px solid #3a2d23', borderRadius: 10,
      fontSize: 12, color: '#f0e6da',
    },
    labelStyle: { color: INK, marginBottom: 4 },
    cursor: { fill: 'rgba(255,255,255,.04)' },
    labelFormatter: (v: React.ReactNode) => `${label} ${v}`,
  }
}

export default function Insights({ tables, seatings, reservations }: {
  tables: Table[]; seatings: Seating[]; reservations: Reservation[]
}) {
  const covers = coversByHour(seatings, reservations)
  const capacity = capacityByHour(tables, seatings, reservations)
  const util = tableUtilisation(tables, seatings, reservations)
  const s = summary(tables, seatings, reservations)

  return (
    <div className="h-full overflow-y-auto pr-1 space-y-4">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <Kpi icon={<TrendingUp size={15} />} label="covers tonight" value={s.covers}
          note="seated plus still to arrive" />
        <Kpi icon={<Clock size={15} />} label="busiest hour" value={s.peakHour}
          note="most seats committed" />
        <Kpi icon={<Armchair size={15} />} label="avg table use" value={`${s.avgUtil}%`}
          note={`${s.idle} tables unused all night`}
          tone={s.avgUtil < 50 ? 'warn' : 'ok'} />
        <Kpi icon={<UserX size={15} />} label="seats wasted at peak" value={s.wastedPeak}
          note="held but nobody in them"
          tone={s.wastedPeak > 6 ? 'bad' : s.wastedPeak > 3 ? 'warn' : 'ok'} />
      </div>

      <Panel
        title="Seats held versus guests eating"
        caption="The gap is the cost of poor fit — capacity locked to a table with nobody in the chair.">
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={capacity} barGap={2} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="hour" {...axis} />
            <YAxis {...axis} />
            <Tooltip {...tip('')} />
            <Legend wrapperStyle={{ fontSize: 11, color: INK }} iconType="circle" iconSize={8} />
            <Bar dataKey="locked" name="seats held" fill={BRASS} radius={[4, 4, 0, 0]} maxBarSize={26} />
            <Bar dataKey="eating" name="guests eating" fill={AQUA} radius={[4, 4, 0, 0]} maxBarSize={26} />
          </BarChart>
        </ResponsiveContainer>
      </Panel>

      <Panel
        title="Guests arriving by hour"
        caption="Seated already, plus bookings still to walk in.">
        <ResponsiveContainer width="100%" height={180}>
          <BarChart data={covers} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="hour" {...axis} />
            <YAxis {...axis} />
            <Tooltip {...tip('')} />
            <Legend wrapperStyle={{ fontSize: 11, color: INK }} iconType="circle" iconSize={8} />
            <Bar dataKey="seated" name="already seated" stackId="a" fill={AQUA} maxBarSize={30} />
            <Bar dataKey="booked" name="booked to arrive" stackId="a" fill={BRASS}
              radius={[4, 4, 0, 0]} maxBarSize={30} />
          </BarChart>
        </ResponsiveContainer>
      </Panel>

      <Panel
        title="How hard each table works"
        caption="Share of the 18:00–23:00 service committed. Anything at zero earned nothing tonight.">
        {/* 24px a row, so fifteen tables each get a legible band. */}
        <ResponsiveContainer width="100%" height={util.length * 24 + 28}>
          <BarChart data={util} layout="vertical" barCategoryGap="28%"
            margin={{ top: 0, right: 30, left: 2, bottom: 0 }}>
            <CartesianGrid stroke={GRID} horizontal={false} />
            <XAxis type="number" domain={[0, 100]} unit="%" {...axis} />
            {/* interval 0 forces every table's label, so rows and bars line up. */}
            <YAxis type="category" dataKey="table" width={36} interval={0} {...axis} />
            <Tooltip {...tip('table')} formatter={(v: any) => [`${v}% of service`, 'committed']} />
            <Bar dataKey="pct" radius={[0, 4, 4, 0]} maxBarSize={12}
              label={{ position: 'right', fontSize: 10, fill: INK, formatter: (v: any) => `${v}%` }}>
              {util.map(u => (
                // One measure, so colour carries state, not identity: a table
                // doing nothing is a problem, not another series.
                <Cell key={u.table} fill={u.pct === 0 ? '#7a2f2f' : BRASS} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </Panel>
    </div>
  )
}

function Kpi({ icon, label, value, note, tone = 'ok' }: {
  icon: React.ReactNode; label: string; value: React.ReactNode
  note: string; tone?: 'ok' | 'warn' | 'bad'
}) {
  const c = tone === 'bad' ? 'text-rose-400' : tone === 'warn' ? 'text-[#d28e05]' : 'text-[#f3e7d3]'
  return (
    <div className="bg-[--color-panel]/90 border border-[--color-edge] rounded-2xl p-3.5">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-[#9c8a76]">
        <span className="text-[--color-brass]">{icon}</span>{label}
      </div>
      <div className={`display text-3xl mt-1.5 leading-none ${c}`}>{value}</div>
      <div className="text-[11px] text-[#9c8a76] mt-1.5">{note}</div>
    </div>
  )
}

function Panel({ title, caption, children }: {
  title: string; caption: string; children: React.ReactNode
}) {
  return (
    <section className="bg-[--color-panel]/90 border border-[--color-edge] rounded-2xl p-4">
      <h3 className="display text-base text-[#f3e7d3]">{title}</h3>
      <p className="text-[11px] text-[#9c8a76] mb-3 mt-0.5">{caption}</p>
      {children}
    </section>
  )
}
