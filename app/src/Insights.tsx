import {
  Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts'
import { TrendingUp, Clock, Armchair, UserX } from 'lucide-react'
import type { Reservation, Seating, Table } from './types'
import { capacityByHour, coversByHour, summary, tableUtilisation } from './insights'

/*
 * Chart palette: forest green and the brand terracotta, checked with the
 * validator against the #FAFAF7 surface — all six checks pass. The literal
 * brand green (#174D3A) failed the chroma floor, so it is stepped to #0b8457
 * for marks only; the darker green stays for text and chrome.
 */
const GREEN = '#0b8457'
const CLAY = '#D98262'
const GRID = '#E7E2D8'
const INK = '#6E6A62'

const axis = { stroke: INK, fontSize: 11, tickLine: false, axisLine: false }

function tip(label: string) {
  return {
    contentStyle: {
      background: '#FFFFFF', border: '1px solid #E7E2D8', borderRadius: 10,
      fontSize: 12, color: '#252525',
      boxShadow: '0 8px 24px -12px rgba(37,37,37,.3)',
    },
    labelStyle: { color: INK, marginBottom: 4 },
    cursor: { fill: 'rgba(23,77,58,.05)' },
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
  const idle = util.filter(u => u.pct === 0).map(u => u.table)
  const idleSeats = tables.filter(t => idle.includes(t.id)).reduce((a, t) => a + t.seats, 0)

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

      {/* The two hour-by-hour charts read as a pair, so they sit as one. */}
      <div className="grid xl:grid-cols-2 gap-4">
      <Panel
        title="Seats held versus guests eating"
        caption="The gap is the cost of poor fit — capacity locked to a table with nobody in the chair.">
        <ResponsiveContainer width="100%" height={210}>
          <BarChart data={capacity} barGap={2} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="hour" {...axis} />
            <YAxis {...axis} />
            <Tooltip {...tip('')} />
            <Legend wrapperStyle={{ fontSize: 11, color: INK }} iconType="circle" iconSize={8} />
            <Bar dataKey="locked" name="seats held" fill={GREEN} radius={[4, 4, 0, 0]} maxBarSize={40} />
            <Bar dataKey="eating" name="guests eating" fill={CLAY} radius={[4, 4, 0, 0]} maxBarSize={40} />
          </BarChart>
        </ResponsiveContainer>
      </Panel>

      <Panel
        title="Guests arriving by hour"
        caption="Seated already, plus bookings still to walk in.">
        <ResponsiveContainer width="100%" height={210}>
          <BarChart data={covers} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="hour" {...axis} />
            <YAxis {...axis} />
            <Tooltip {...tip('')} />
            <Legend wrapperStyle={{ fontSize: 11, color: INK }} iconType="circle" iconSize={8} />
            <Bar dataKey="seated" name="already seated" stackId="a" fill={CLAY} maxBarSize={44} />
            <Bar dataKey="booked" name="booked to arrive" stackId="a" fill={GREEN}
              radius={[4, 4, 0, 0]} maxBarSize={44} />
          </BarChart>
        </ResponsiveContainer>
      </Panel>
      </div>

      <Panel
        title="How hard each table works"
        caption="Share of the 18:00–23:00 service committed. Anything at zero earned nothing tonight.">
        {/* 30px a row, so every table gets a legible band whatever the count. */}
        <ResponsiveContainer width="100%" height={util.length * 30 + 30}>
          <BarChart data={util} layout="vertical" barCategoryGap="28%"
            margin={{ top: 0, right: 30, left: 2, bottom: 0 }}>
            <CartesianGrid stroke={GRID} horizontal={false} />
            <XAxis type="number" domain={[0, 100]} unit="%" {...axis} />
            {/* interval 0 forces every table's label, so rows and bars line up. */}
            <YAxis type="category" dataKey="table" width={36} interval={0} {...axis} />
            <Tooltip {...tip('table')} formatter={(v: any) => [`${v}% of service`, 'committed']} />
            {/* A table at zero draws no bar, and that table is the whole point
                of the chart — so the value is labelled, and a zero says why. */}
            <Bar dataKey="pct" radius={[0, 4, 4, 0]} maxBarSize={16} label={PctLabel}>
              {util.map(u => (
                // One measure, so colour carries state, not identity: a table
                // doing nothing is a problem, not another series.
                <Cell key={u.table} fill={u.pct === 0 ? '#D9534F' : GREEN} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>

        {/* A bar of zero width draws nothing, and those are the tables worth
            naming — so they are called out in words under the chart. */}
        {idle.length > 0 && (
          <p className="text-[11px] text-bad font-medium mt-2 pt-2 border-t border-line">
            {idle.join(' and ')} {idle.length > 1 ? 'took' : 'took'} nobody all night
            — {idleSeats} seats that earned nothing.
          </p>
        )}
      </Panel>
    </div>
  )
}

function PctLabel({ x, y, width, height, value }: any) {
  const zero = value === 0
  return (
    <text
      x={x + width + 6} y={y + height / 2} dy={4}
      fontSize={10} fontWeight={zero ? 600 : 400}
      fill={zero ? '#D9534F' : INK}>
      {zero ? '0% — earned nothing tonight' : `${value}%`}
    </text>
  )
}

function Kpi({ icon, label, value, note, tone = 'ok' }: {
  icon: React.ReactNode; label: string; value: React.ReactNode
  note: string; tone?: 'ok' | 'warn' | 'bad'
}) {
  const c = tone === 'bad' ? 'text-bad' : tone === 'warn' ? 'text-warn' : 'text-ink'
  return (
    <div className="card p-3.5 lift">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-muted">
        <span className="text-forest">{icon}</span>{label}
      </div>
      <div className={`display text-3xl mt-1.5 leading-none ${c}`}>{value}</div>
      <div className="text-[11px] text-muted mt-1.5">{note}</div>
    </div>
  )
}

function Panel({ title, caption, children }: {
  title: string; caption: string; children: React.ReactNode
}) {
  return (
    <section className="card p-4">
      <h3 className="display text-base text-ink">{title}</h3>
      <p className="text-[11px] text-muted mb-3 mt-0.5">{caption}</p>
      {children}
    </section>
  )
}
