import { tr, useLanguage, locale, hubError } from "@/i18n"
import { BanLink } from "./BanLink"
import { memo, useEffect, useMemo, useState } from "react"
import { ArrowDown, ArrowLeft, ArrowUp } from "lucide-react"
import {
  Area, AreaChart, Brush, CartesianGrid, ComposedChart, Line, ResponsiveContainer,
  Tooltip, XAxis, YAxis, type DotItemDotProps,
} from "recharts"

import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Country, Status } from "@/components/NodeCard"
import { api, type Node } from "@/lib/api"
import {
  axisBytes, axisTop, baseOf, bytes, clockFor, cycle, despike, quarters, cpuName, FOREVER, money, osName, pair, percent, rate, RATE_FLOOR,
  rateAxis, tickClock, timeTicks, windows, withGaps,
} from "@/lib/format"
import { cn } from "@/lib/utils"

type Point = {
  ts: number
  cpu: number
  mem_used: number
  disk_used: number
  net_rx: number
  net_tx: number
  // The highest rate the agent measured over one report interval within the
  // bucket, never below its mean. Absent from hubs predating it.
  net_rx_max?: number
  net_tx_max?: number
}
// `latency` is the bucket's median round trip, null when every probe in it timed
// out. `band` is the range its answers spanned, absent when they spanned nothing.
// `loss` is the percentage that timed out, absent when none did.
type PingPoint = {
  task_id: number
  ts: number
  latency: number | null
  band?: [number, number]
  loss?: number
}
/** Probe names by id, sent alongside the samples they label. */
type Probes = Record<string, string>
/**
 * Proportion of the whole window each probe lost, by id, absent for probes that
 * lost nothing. Sent because it cannot be derived here: every bucket's `loss` is
 * already a percentage of that bucket, so the sample counts it was divided by are
 * unavailable. Averaging them would weight a bucket holding one sample equally
 * with one holding twelve, and the window's first and last buckets are partial
 * regardless of what the probe does.
 */
type Loss = Record<string, number>

type History = { metrics: Point[]; ping: PingPoint[]; probes: Probes; loss?: Loss }

const AXIS = { stroke: "currentColor", fontSize: 11, tickLine: false, axisLine: false }

// No grow-in animation: it would spend 1.5 s drawing a line across the panel on
// every range change, on a page meant to be read at a glance, and on the latency
// chart across seven hundred points per probe.
const SERIES = { dot: false as const, strokeWidth: 1.5, isAnimationActive: false }

// A resource chart's series. A row with a gap on either side has no neighbour to
// draw a line to, so it is marked with a dot; without one, a node back for a
// single bucket after a stretch offline would not show at all.
const RESOURCE_SERIES = {
  ...SERIES,
  dot: ({ cx, cy, index, points, stroke }: DotItemDotProps) =>
    cy == null || points[index - 1]?.y != null || points[index + 1]?.y != null ? null : (
      <circle cx={cx} cy={cy} r={2} fill={stroke} />
    ),
}

// Nor does the tooltip slide. Entering a chart at its right edge, it appears
// beside the cursor first and would glide 400 ms back within the chart,
// overhanging the page by up to 140 px and flashing a horizontal scrollbar.
//
// Painted in the card's colours: recharts draws a white box, on which the dark
// palette's near-white series would measure 1.2:1. `backgroundColor` rather
// than the shorthand, so it replaces recharts' own key instead of sitting beside
// it. The entries take the text colour rather than their series' grey, the
// lighter of which fall short of 4.5:1 as text; where a chart has several
// series, `swatched` puts each line's mark beside its entry instead.
const TOOLTIP = {
  isAnimationActive: false,
  labelFormatter: (ts: unknown) => new Date(Number(ts)).toLocaleString(locale()),
  contentStyle: {
    fontSize: 12,
    backgroundColor: "var(--color-card)",
    color: "var(--color-card-foreground)",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius)",
    boxShadow: "var(--shadow-card-hover)",
  },
  itemStyle: { color: "var(--color-card-foreground)" },
}

/** A short stroke in a line's shade and dash, the mark every legend and tooltip entry uses. */
function Swatch({ stroke, dash, className }: { stroke: string; dash?: string; className?: string }) {
  return (
    <svg
      width="14"
      height="6"
      fill="none"
      stroke={stroke}
      strokeDasharray={dash}
      strokeWidth="2"
      className={cn("inline-block shrink-0 align-middle", className)}
      aria-hidden
    >
      <line x1="0" y1="3" x2="14" y2="3" />
    </svg>
  )
}

/**
 * A tooltip entry led by its line's mark. recharts draws a name only when it is
 * plain text, so the mark, name and value travel together as the value.
 */
function swatched(text: string, name: unknown, stroke: unknown, dash?: string): [React.ReactNode, undefined] {
  return [
    <span key="entry" className="inline-flex items-center gap-1.5">
      <Swatch stroke={String(stroke)} dash={dash} />
      {String(name)} : {text}
    </span>,
    undefined,
  ]
}

// One width for every stacked panel's value axis. Sized to their own labels --
// 40px under "100%", 68px under "172 MB" -- the four plot areas would be offset by
// 28px, placing a CPU spike and the network spike that caused it at different x.
//
// Every listed tick is drawn: the lists are spaced to fit, while recharts' own
// collision pass would nudge the top label 5 px inward, drop the tick beneath it,
// and thin the gridlines separately -- the CPU axis would lose its 30% gridline,
// and a rate axis of 1 KB/s to 100 MB/s its 10 MB/s label and two gridlines.
const VALUE_AXIS = { ...AXIS, width: 68, interval: 0 }

// The palette is greyscale, so lightness alone is exhausted after two or three
// series and the dash pattern carries the rest.
// ponytail: the dash period is shorter than the jitter once every ping in the
// window is on the chart, so at the day range a dotted line and a dashed one both
// read as texture and only lightness separates them. A muted colour palette was
// built and measured but not adopted; restoring it means five oklch pairs and
// dropping `dash`.
const PALETTE = [
  { stroke: "var(--color-chart-1)", dash: undefined },
  { stroke: "var(--color-chart-3)", dash: "6 3" },
  { stroke: "var(--color-chart-2)", dash: "2 3" },
  { stroke: "var(--color-chart-4)", dash: "10 4 2 4" },
  { stroke: "var(--color-chart-5)", dash: "1 4" },
]

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="min-w-0 gap-0 p-4 sm:p-5">
      <h4 className="mb-3 text-xs font-semibold tracking-wide text-muted-foreground">{title}</h4>
      <div className="h-44 w-full min-w-0 text-muted-foreground">{children}</div>
    </Card>
  )
}

// `narrow` tightens the padding on a phone, so the seven windows of a year of
// history fit one row of a 360px screen.
function Tab({ active, onClick, narrow = false, children }: {
  active: boolean
  onClick: () => void
  narrow?: boolean
  children: string
}) {
  return (
    <button
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full py-1 text-xs font-medium transition-colors ${narrow ? "px-2 sm:px-3" : "px-3"} ${
        active ? "bg-primary text-primary-foreground" : "bg-card/70 text-muted-foreground hover:bg-card hover:text-foreground"
      }`}
    >
      {children}
    </button>
  )
}

/**
 * How many samples of a probe's own series make up seven minutes of neighbours.
 *
 * The window the filter judges against has to be a duration, not a count: the
 * hub buckets a window to the `points` asked for below, so the same day arrives
 * as one-minute buckets on a desktop and two-minute ones on a phone, and a fixed
 * count would clip a five-minute stall on the first while keeping it on the
 * second. The smallest gap between the probe's samples is its spacing, the
 * bucket or its own interval if longer; a wider one is the node being offline.
 * Odd, so the window has a middle, and bounded so a sparse probe still has
 * neighbours and a dense one does not pay for a wide sort.
 */
function despikeWindow(points: { ts: number }[]): number {
  let step = Infinity
  for (let i = 1; i < points.length; i++) step = Math.min(step, points[i].ts - points[i - 1].ts)
  return Math.min(15, Math.max(3, Math.round(420 / step) | 1))
}

function Fact({ label, value }: { label: string; value?: string | number | null }) {
  if (value === null || value === undefined || value === "") return null
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate text-sm">{value}</dd>
    </div>
  )
}

export function NodeDetail({ node, historyDays, onBack }: { node: Node; historyDays: number; onBack?: () => void }) {
  const m = node.metrics
  const live = node.online && !!m
  const cpuPct = live ? m.cpu : null
  const memPct = live ? percent(m.mem_used, m.mem_total) : null
  const diskPct = live ? percent(m.disk_used, m.disk_total) : null
  return (
    <div className="rb-enter space-y-5">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          {tr("返回列表")}
        </button>
      )}
      <Card className="gap-4 p-5">
        {/* Wraps below the name on a phone, where the badges beside it would
            leave a 320px screen two characters of it. */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <Country node={node} />
            <h2 className="truncate text-lg font-semibold tracking-[-0.02em]" title={node.name}>{node.name}</h2>
          </div>
          <Status node={node} />
          {node.ssh_bans && <BanLink node={node} />}
          {node.agent_version && (
            <Badge className="bg-muted/70 font-normal text-muted-foreground">
              agent {node.agent_version}
            </Badge>
          )}
        </div>

        {/* Live telemetry strip so the visitor sees current health before scrolling to history charts. */}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <div className="rounded-xl bg-muted/50 px-3.5 py-2.5">
            <div className="text-[11px] text-muted-foreground">{tr("CPU {0} 核", node.cpu_cores)}</div>
            <div className={cn("tnum mt-1 text-lg font-bold tracking-tight", cpuPct !== null && cpuPct >= 95 && "text-warn")}>
              {cpuPct === null ? "—" : `${cpuPct < 10 ? cpuPct.toFixed(1) : cpuPct.toFixed(0)}%`}
            </div>
            <div className="tnum mt-0.5 truncate text-[11px] text-muted-foreground">
              {live ? m.load.map((n) => n.toFixed(2)).join(" ") : "—"}
            </div>
          </div>
          <div className="rounded-xl bg-muted/50 px-3.5 py-2.5">
            <div className="text-[11px] text-muted-foreground">{tr("内存")}</div>
            <div className={cn("tnum mt-1 text-lg font-bold tracking-tight", memPct !== null && memPct >= 95 && "text-warn")}>
              {memPct === null ? "—" : `${memPct < 10 ? memPct.toFixed(1) : memPct.toFixed(0)}%`}
            </div>
            <div className="tnum mt-0.5 truncate text-[11px] text-muted-foreground">
              {live ? pair(m.mem_used, m.mem_total) : bytes(node.mem_total)}
            </div>
          </div>
          <div className="rounded-xl bg-muted/50 px-3.5 py-2.5">
            <div className="text-[11px] text-muted-foreground">{tr("硬盘")}</div>
            <div className={cn("tnum mt-1 text-lg font-bold tracking-tight", diskPct !== null && diskPct >= 90 && "text-warn")}>
              {diskPct === null ? "—" : `${diskPct < 10 ? diskPct.toFixed(1) : diskPct.toFixed(0)}%`}
            </div>
            <div className="tnum mt-0.5 truncate text-[11px] text-muted-foreground">
              {live ? pair(m.disk_used, m.disk_total) : bytes(node.disk_total)}
            </div>
          </div>
          <div className="rounded-lg bg-muted/55 px-3.5 py-2.5">
            <div className="text-[11px] text-muted-foreground">{tr("实时网速")}</div>
            <div className="tnum mt-1 flex items-center gap-1 text-sm font-semibold">
              <ArrowDown className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{live ? rate(m.net_rx) : "—"}</span>
            </div>
            <div className="tnum mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
              <ArrowUp className="size-3 shrink-0 text-muted-foreground/75" />
              <span className="truncate">{live ? rate(m.net_tx) : "—"}</span>
            </div>
          </div>
        </div>

        {/* One flat grid of facts: one machine's spec sheet, where a box around
            a single topic would be just a box. Three across at lg, two at md, one
            on a phone -- a kernel version or a CPU model needs about 270px to
            stay whole. */}
        <dl className="grid gap-x-6 gap-y-3 border-t pt-4 md:grid-cols-2 lg:grid-cols-3">
          <Fact label={tr("系统")} value={[osName(node.os), node.kernel].filter(Boolean).join(" · ")} />
          <Fact
            label="CPU"
            value={node.cpu_name ? `${cpuName(node.cpu_name)} × ${node.cpu_cores}` : tr("{0} 核", node.cpu_cores)}
          />
          <Fact label={tr("内存 / 硬盘")} value={`${bytes(node.mem_total)} / ${bytes(node.disk_total)}`} />
          <Fact
            label={tr("架构")}
            value={[node.arch, node.virt !== "none" ? node.virt : "", m ? tr("{0} 进程", m.procs) : ""]
              .filter(Boolean)
              .join(" · ")}
          />
          <Fact label={tr("今日流量")} value={`↓ ${bytes(node.day_rx, undefined, baseOf(node))} · ↑ ${bytes(node.day_tx, undefined, baseOf(node))}`} />
          <Fact
            label={tr("续费")}
            value={[
              node.price > 0
                ? `${money(node.price, node.currency)} / ${cycle(node.billing_cycle)}`
                : tr("免费"),
              node.expires_at ? tr("{0} 到期", node.expires_at) : FOREVER,
            ].join(" · ")}
          />
        </dl>

        {node.remark && (
          <p className="rounded-xl bg-muted/65 px-3.5 py-2.5 text-sm whitespace-pre-wrap">{node.remark}</p>
        )}
      </Card>

      <NodeHistory nodeId={node.id} historyDays={historyDays} memTotal={node.mem_total} diskTotal={node.disk_total} />
    </div>
  )
}

/**
 * A node's history: the two tabs, their windows and their charts. Memoised on
 * plain values, so the live frame that replaces the node every two seconds
 * re-renders only the facts above it rather than the tabs and charts below,
 * whose data it leaves unchanged. Re-rendering them on every frame would cost the page 47 ms
 * per frame against 5.5 at 200 nodes in desktop Chromium, and 247 against 22
 * with its CPU slowed fourfold.
 *
 * `historyDays` is how far back the hub keeps history. Both tabs offer every
 * window within it: up to a day each ping is on the latency chart, and past it a
 * point is a bucket -- its median, the range its answers spanned and the share
 * lost -- which over a month shows a route's evening pattern a day cannot.
 */
const NodeHistory = memo(function NodeHistory({ nodeId, historyDays, memTotal, diskTotal }: {
  nodeId: number
  historyDays: number
  memTotal: number
  diskTotal: number
}) {
  const { locale: language } = useLanguage()
  const ranges = useMemo(() => windows(historyDays), [historyDays, language])
  const [hours, setHours] = useState(6)
  const [smooth, setSmooth] = useState(false)
  // Probes switched off. Hiding a slow one is what makes the fast ones readable,
  // as the axis rescales to what remains.
  const [hiddenProbes, setHiddenProbes] = useState<number[]>([])
  const [attempt, setAttempt] = useState(0)
  const query = `${nodeId}/${hours}/${attempt}`
  const [answer, setAnswer] = useState<{ query: string; data: History; failed: string } | null>(null)
  const data = answer?.query === query ? answer.data : null
  const failed = answer?.query === query ? answer.failed : ""
  const [zoomed, setZoomed] = useState<{ query: string; range: [number, number] } | null>(null)
  const zoom = zoomed?.query === query ? zoomed.range : null

  useEffect(() => {
    let active = true
    const points = Math.round(globalThis.innerWidth * (globalThis.devicePixelRatio || 1))
    Promise.all([
      api<History>(`/nodes/${nodeId}/metrics?hours=${hours}&points=${points}&series=metrics`),
      api<History>(`/nodes/${nodeId}/metrics?hours=${hours}&points=${points}&series=ping`),
    ])
      .then(([resMetrics, resPing]) => {
        if (!active) return
        setAnswer({
          query,
          data: {
            metrics: resMetrics.metrics ?? [],
            ping: resPing.ping ?? [],
            probes: resPing.probes ?? {},
            loss: resPing.loss,
          },
          failed: "",
        })
      })
      .catch((e: Error) => {
        if (active) setAnswer({ query, data: { metrics: [], ping: [], probes: {} }, failed: e.message })
      })
    return () => { active = false }
  }, [query, nodeId, hours])

  // One series per probe that reported, labelled from the names the samples
  // arrived with. Memoised, as are the two below: rebuilding the chart's data
  // array on a render that leaves the data as it was would reset the brush.
  const pingSeries = useMemo(
    () =>
      [...new Set((data?.ping ?? []).map((p) => p.task_id))]
        .map((id) => {
          // Timeouts are retained: dropping them would draw a probe losing half
          // its packets as an unbroken line, and one that never answered not at
          // all.
          const points = (data?.ping ?? []).filter((p) => p.task_id === id)
          // Taken from the hub rather than summed from the buckets above, each of
          // which is already a percentage of its own bucket, so averaging them
          // would report one lost round in thirteen as 50%. Left unrounded, since
          // `Math.round` would render 0.28% and 0.00% as the same badge, and the
          // absence of a badge denotes no loss.
          const loss = data?.loss?.[id] ?? 0
          return { id, name: data?.probes?.[id] ?? tr("探测 {0}", id), points, loss }
        })
        .filter((s) => s.points.length > 0),
    [data, language],
  )

  // The hub answers in seconds; the time axis requires milliseconds. Each rate
  // also spans from its mean to its peak, which is the band drawn behind the
  // line; without a peak the band has no height. The rates drawn are lifted to
  // the floor of their log axis, which has no zero, while `net_rx` and `net_tx`
  // keep the hub's figures for the tooltip.
  const metricRows = useMemo(() => {
    const lift = (v: number) => Math.max(v, RATE_FLOOR)
    return (data?.metrics ?? []).map((p) => ({
      ...p,
      ts: p.ts * 1_000,
      rx: lift(p.net_rx),
      tx: lift(p.net_tx),
      rx_band: [lift(p.net_rx), lift(p.net_rx_max ?? p.net_rx)],
      tx_band: [lift(p.net_tx), lift(p.net_tx_max ?? p.net_tx)],
    }))
  }, [data])
  // What the four panels draw: the rows above, broken where the node was silent.
  // The axes are fitted to the rows alone.
  const chartRows = useMemo(() => withGaps(metricRows), [metricRows])
  // The window's highest rate each way, or null from a hub that sends no peak:
  // a maximum of the means would be labelled a peak it is not.
  const peak = useMemo(() => {
    const rows = data?.metrics ?? []
    if (!rows.some((m) => m.net_rx_max !== undefined)) return null
    const max = (pick: (m: Point) => number | undefined) => rows.reduce((hi, m) => Math.max(hi, pick(m) ?? 0), 0)
    return { rx: max((m) => m.net_rx_max), tx: max((m) => m.net_tx_max) }
  }, [data])

  // Axes for the two panels with no capacity to measure against. CPU and a
  // transfer rate do not express fullness: against a fixed 0-100, a machine
  // sitting at 0.4% draws as a line along the panel's floor. Memory and disk keep
  // their totals as tops, where fullness is the entire question.
  const axes = useMemo(() => {
    const max = (pick: (m: (typeof metricRows)[number]) => number) =>
      metricRows.reduce((hi, m) => Math.max(hi, pick(m)), 0)
    // A floor of 4%, or a machine that never exceeds 0.4% would get an axis of
    // 0-0.4 and render every scheduler blip as a peak. Capped at 100.
    const cpu = axisTop(max((m) => m.cpu), 4, 100)
    return {
      cpu: { domain: [0, cpu], ticks: quarters(cpu) },
      // From the slowest rate drawn to the highest peak, so the band stays
      // within the panel.
      rate: rateAxis(
        metricRows.reduce((lo, m) => Math.min(lo, m.rx, m.tx), Infinity),
        max((m) => Math.max(m.rx_band[1], m.tx_band[1])),
      ),
    }
  }, [metricRows])

  const shownProbes = useMemo(
    () => pingSeries.filter((s) => !hiddenProbes.includes(s.id)),
    [pingSeries, hiddenProbes],
  )
  // Keyed on the full list, so a line keeps its shade when others are hidden.
  const style = (id: number) => PALETTE[pingSeries.findIndex((p) => p.id === id) % PALETTE.length]

  // The hub stamps every sample with its bucket rather than the second the probe
  // finished, so probes reporting at the bucket's rate share rows instead of each
  // contributing its own: a day of four probes is 717 rows rather than 2,868. A
  // slower probe leaves gaps in its own column, which is what `connectNulls`
  // addresses.
  //
  // Every probe and both versions of every sample are held here whether or not
  // they are on screen: recharts resets the brush when the data array changes
  // identity, and re-reads a controlled selection only when the index props
  // change, which they do not. Hiding a probe or enabling despiking therefore
  // selects a `dataKey` rather than rebuilding the array.
  const pingRows = useMemo(() => {
    type Row = { ts: number } & Record<string, number | [number, number] | null>
    const rows = new Map<number, Row>()
    for (const s of pingSeries) {
      const windowSize = despikeWindow(s.points)
      const smoothed = despike(s.points.map((p) => p.latency), windowSize)
      // The band spans the same outliers as the line, and with one probe on
      // screen it is what the axis is fitted to, so it is clipped alongside it
      // rather than left to pull the axis back open. The latency fills the
      // buckets that carry no band, keeping each filter's window dense.
      const lo = despike(s.points.map((p) => p.band?.[0] ?? p.latency), windowSize)
      const hi = despike(s.points.map((p) => p.band?.[1] ?? p.latency), windowSize)
      s.points.forEach((p, i) => {
        const row: Row = rows.get(p.ts) ?? { ts: p.ts * 1_000 }
        row[`t${s.id}`] = p.latency
        row[`s${s.id}`] = smoothed[i]
        row[`l${s.id}`] = p.loss ?? 0
        // A bucket with a single answer carries no band and spans only that
        // answer. Left null, `connectNulls` would bridge the hours between the
        // few buckets that have one: 2 to 10 of 1,440 in a day, the widest gap
        // 803 minutes, drawn as one large wedge.
        row[`b${s.id}`] = p.band ?? (p.latency === null ? null : [p.latency, p.latency])
        // Taken as the span of three filtered series rather than a pair: the two
        // edges are filtered independently, so a bucket that answered slightly
        // faster than usual can trip the low edge alone and come back above the
        // high one -- [180, 178] against a line of 176, drawn backwards with the
        // line outside it.
        const [low, high] = [lo[i], hi[i]]
        row[`c${s.id}`] =
          low === null || high === null
            ? null
            : [Math.min(low, high, smoothed[i] ?? low), Math.max(low, high, smoothed[i] ?? high)]
        rows.set(p.ts, row)
      })
    }
    return [...rows.values()].sort((a, b) => a.ts - b.ts)
  }, [pingSeries])

  // A real time axis rather than the category axis recharts defaults to: on a
  // category axis ticks are selected by index, so a period the agent was offline
  // for collapses to nothing.
  const timeAxis = (rows: { ts: number }[], from = 0, to = rows.length - 1) => {
    // Explicit, or recharts places them at 05:14 and 10:22. Any that still collide
    // are dropped by `minTickGap`.
    const ticks = rows.length ? timeTicks(rows[from].ts, rows[to].ts) : []
    return {
      dataKey: "ts",
      type: "number" as const,
      domain: ["dataMin", "dataMax"] as const,
      ticks,
      tickFormatter: tickClock(ticks, hours),
      minTickGap: hours > 24 ? 72 : 40,
      ...AXIS,
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {ranges.map((r) => (
          <Tab
            key={r.hours}
            narrow
            active={hours === r.hours}
            onClick={() => setHours(r.hours)}
          >
            {r.label}
          </Tab>
        ))}
      </div>

      {!data ? (
        <Skeleton className="h-44 w-full rounded-[20px]" />
      ) : failed ? (
        <p className="py-8 text-center text-sm text-destructive" role="alert">
          {tr("读取历史数据失败：")}{hubError(failed)}
          <button className="ml-2 underline" onClick={() => setAttempt((n) => n + 1)}>{tr("重试")}</button>
        </p>
      ) : (
        <div className="space-y-5">
          {data.metrics.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{tr("这段时间没有历史数据")}</p>
          ) : (
            <>
              <Panel title="CPU">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <AreaChart data={chartRows} syncId="rb-metrics">
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
                    <XAxis {...timeAxis(chartRows)} />
                    <YAxis {...axes.cpu} unit="%" {...VALUE_AXIS} />
                    <Tooltip {...TOOLTIP} formatter={(v) => [`${Number(v).toFixed(1)}%`, "CPU"]} />
                    <Area dataKey="cpu" stroke="var(--color-chart-1)" fill="var(--color-chart-1)" fillOpacity={0.14} {...RESOURCE_SERIES} />
                  </AreaChart>
                </ResponsiveContainer>
              </Panel>

              <Panel title={tr("内存 · {0}", bytes(memTotal))}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <AreaChart data={chartRows} syncId="rb-metrics">
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
                    <XAxis {...timeAxis(chartRows)} />
                    <YAxis domain={[0, memTotal]} ticks={quarters(memTotal)} tickFormatter={axisBytes} {...VALUE_AXIS} />
                    <Tooltip {...TOOLTIP} formatter={(v) => bytes(Number(v))} />
                    <Area dataKey="mem_used" name={tr("内存")} stroke="var(--color-chart-2)" fill="var(--color-chart-2)" fillOpacity={0.14} {...RESOURCE_SERIES} />
                  </AreaChart>
                </ResponsiveContainer>
              </Panel>

              <Panel title={peak ? tr("网络速率 · 峰值 ↓ {0} · ↑ {1}", rate(peak.rx), rate(peak.tx)) : tr("网络速率")}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <ComposedChart data={chartRows} syncId="rb-metrics">
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
                    <XAxis {...timeAxis(chartRows)} />
                    <YAxis scale="log" {...axes.rate} tickFormatter={axisBytes} unit="/s" {...VALUE_AXIS} />
                    <Tooltip
                      {...TOOLTIP}
                      formatter={(_, name, item) => {
                        const mean = item?.payload?.[`net_${item.dataKey}`]
                        const top = item?.payload?.[`net_${item.dataKey}_max`]
                        return swatched(top === undefined ? rate(mean) : tr("均值 {0} · 峰值 {1}", rate(mean), rate(top)), name, item?.color)
                      }}
                    />
                    {[
                      { key: "rx", stroke: "var(--color-ok)" },
                      { key: "tx", stroke: "var(--color-chart-2)" },
                    ].map((s) => (
                      <Area
                        key={s.key}
                        dataKey={`${s.key}_band`}
                        stroke={s.stroke}
                        strokeWidth={1}
                        strokeDasharray="2 2"
                        fill={s.stroke}
                        fillOpacity={0.14}
                        isAnimationActive={false}
                        tooltipType="none"
                        legendType="none"
                      />
                    ))}
                    <Line dataKey="rx" name={tr("下行")} stroke="var(--color-ok)" {...RESOURCE_SERIES} />
                    <Line dataKey="tx" name={tr("上行")} stroke="var(--color-chart-2)" {...RESOURCE_SERIES} />
                  </ComposedChart>
                </ResponsiveContainer>
              </Panel>

              <Panel title={tr("硬盘 · {0}", bytes(diskTotal))}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <AreaChart data={chartRows} syncId="rb-metrics">
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
                    <XAxis {...timeAxis(chartRows)} />
                    <YAxis domain={[0, diskTotal]} ticks={quarters(diskTotal)} tickFormatter={axisBytes} {...VALUE_AXIS} />
                    <Tooltip {...TOOLTIP} formatter={(v) => bytes(Number(v))} />
                    <Area dataKey="disk_used" name={tr("硬盘")} stroke="var(--color-chart-3)" fill="var(--color-chart-3)" fillOpacity={0.14} {...RESOURCE_SERIES} />
                  </AreaChart>
                </ResponsiveContainer>
              </Panel>
            </>
          )}

          {/* Network latency section rendered directly on the same page */}
          <Card className="min-w-0 gap-3 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h4 className="text-xs font-semibold tracking-wide text-muted-foreground">{tr("网络延迟")}</h4>
              {pingSeries.length > 0 && (
                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={smooth}
                    onChange={(e) => setSmooth(e.target.checked)}
                    className="accent-primary"
                  />
                  {tr("削峰")}
                </label>
              )}
            </div>

            {pingSeries.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">{tr("这段时间没有延迟数据")}</p>
            ) : shownProbes.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">{tr("没有选中任何探测")}</p>
            ) : (
              <div className="h-64 w-full min-w-0 text-muted-foreground">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <ComposedChart data={pingRows}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
                    <XAxis
                      {...timeAxis(
                        pingRows,
                        Math.min(zoom?.[0] ?? 0, pingRows.length - 1),
                        Math.min(zoom?.[1] ?? pingRows.length - 1, pingRows.length - 1),
                      )}
                    />
                    <YAxis unit="ms" width={52} domain={["auto", "auto"]} {...AXIS} />
                    <Tooltip
                      {...TOOLTIP}
                      formatter={(v, name, item) => {
                        const loss = Number(item?.payload?.[`l${String(item.dataKey).slice(1)}`] ?? 0)
                        const dash = style(Number(String(item.dataKey).slice(1))).dash
                        return swatched(`${Math.round(Number(v))} ms${loss > 0 ? tr(" · 丢 {0}%", loss) : ""}`, name, item?.color, dash)
                      }}
                    />
                    {shownProbes.length === 1 &&
                      shownProbes.map((s) => (
                        <Area
                          key={`band${s.id}`}
                          dataKey={`${smooth ? "c" : "b"}${s.id}`}
                          stroke="none"
                          fill={style(s.id).stroke}
                          fillOpacity={0.16}
                          isAnimationActive={false}
                          tooltipType="none"
                          legendType="none"
                          connectNulls
                        />
                      ))}
                    {shownProbes.map((s) => (
                      <Line
                        key={s.id}
                        dataKey={`${smooth ? "s" : "t"}${s.id}`}
                        name={s.name}
                        stroke={style(s.id).stroke}
                        strokeDasharray={style(s.id).dash}
                        {...SERIES}
                        connectNulls
                      />
                    ))}
                    <Brush
                      dataKey="ts"
                      height={22}
                      travellerWidth={8}
                      tickFormatter={clockFor(hours)}
                      className="fill-muted"
                      stroke="var(--color-muted-foreground)"
                      onChange={(r) => setZoomed({ query, range: [r.startIndex ?? 0, r.endIndex ?? pingRows.length - 1] })}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}

            {(pingSeries.length > 1 || pingSeries.some((s) => s.loss > 0)) && (
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {pingSeries.map((s) => {
                  const shown = !hiddenProbes.includes(s.id)
                  return (
                    <button
                      key={s.id}
                      aria-pressed={shown}
                      onClick={() =>
                        setHiddenProbes((h) => (shown ? [...h, s.id] : h.filter((id) => id !== s.id)))
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors",
                        !shown && "text-muted-foreground",
                      )}
                    >
                      <Swatch stroke={style(s.id).stroke} dash={style(s.id).dash} className={cn(!shown && "opacity-40")} />
                      {s.name}
                      {s.loss > 0 && (
                        <span className="tnum text-muted-foreground">
                          {tr("丢")} {s.loss < 1 ? "<1" : Math.round(s.loss)}%
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </Card>
        </div>
      )}
    </>
  )
})
