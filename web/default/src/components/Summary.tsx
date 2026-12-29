import { tr } from "@/i18n"
import { Fragment } from "react"
import { ArrowDown, ArrowDownUp, ArrowUp, Gauge, Server } from "lucide-react"

import { isStressed } from "@/components/NodeCard"
import { Card } from "@/components/ui/card"
import { speedHistory, type Node } from "@/lib/api"
import { bytes, deployed, fleetParts, rate } from "@/lib/format"
import { cn } from "@/lib/utils"

function Tile({
  icon: Icon,
  label,
  badge,
  tone = "default",
  className,
  children,
}: {
  icon: typeof Server
  label: string
  badge?: React.ReactNode
  tone?: "default" | "warn" | "down"
  className?: string
  children: React.ReactNode
}) {
  return (
    <Card
      className={cn(
        "rb-enter gap-0 p-4",
        tone === "down" && "border-down/35 bg-down-frost",
        tone === "warn" && "border-warn/35 bg-warn-frost",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "grid size-7 shrink-0 place-items-center rounded-lg",
              tone === "down"
                ? "bg-down/12 text-down"
                : tone === "warn"
                  ? "bg-warn/12 text-warn"
                  : "bg-accent text-accent-foreground",
            )}
          >
            <Icon className="size-3.5" />
          </span>
          <span className="truncate text-xs font-medium text-muted-foreground">{label}</span>
        </div>
        {badge}
      </div>
      {children}
    </Card>
  )
}

/**
 * In and out side by side, the form every traffic figure on this page takes.
 * Stacked below sm, where two tiles share a phone's width and "23.3 MB" has
 * roughly 70px available.
 */
function Flow({ down, up, className }: { down: string; up: string; className?: string }) {
  return (
    <div className={cn("tnum grid grid-cols-1 gap-x-2 gap-y-0.5 sm:grid-cols-2", className)}>
      <span className="inline-flex items-center gap-1">
        <ArrowDown className="size-3 shrink-0 text-primary" />
        <span className="truncate">{down}</span>
      </span>
      <span className="inline-flex items-center gap-1">
        <ArrowUp className="size-3 shrink-0 text-chart-2" />
        <span className="truncate">{up}</span>
      </span>
    </div>
  )
}

/**
 * A bare polyline with no axes or tooltips: at this size only the shape is
 * legible, and recharts would bring a full chart's machinery for it. Series share
 * one scale so the two throughput lines remain comparable.
 */
function Spark({ series }: { series: { values: number[]; className: string; fill?: boolean }[] }) {
  const top = Math.max(...series.flatMap((s) => s.values), 1)
  const width = Math.max(...series.map((s) => s.values.length), 2) - 1
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="h-8 w-full" aria-hidden>
      {series.map((s, i) => {
        const pts = s.values.map((v, x) => `${(x / width) * 100},${26 - (v / top) * 23}`).join(" ")
        return (
          <g key={i} className={s.className}>
            {s.fill && s.values.length > 1 && (
              <polygon points={`0,28 ${pts} 100,28`} fill="currentColor" fillOpacity={0.1} />
            )}
            <polyline
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              points={pts}
            />
          </g>
        )
      })}
    </svg>
  )
}

/** `group` picks the throughput series: null for every node, else the tab's group. */
export function Summary({ nodes, group }: { nodes: Node[]; group: string | null }) {
  const online = nodes.filter((n) => n.online)
  const offline = nodes.filter((n) => !n.online && deployed(n))
  const stressed = online.filter(isStressed)
  const sum = (pick: (n: Node) => number) => nodes.reduce((total, n) => total + pick(n), 0)

  // The same push produced `nodes` and this sample, so the figure above the line
  // is that line's last point.
  const history = speedHistory.get(group) ?? []
  const now = history.at(-1) ?? { rx: 0, tx: 0 }

  const heroClass =
    offline.length > 0 ? "rb-hero-down" : stressed.length > 0 ? "rb-hero-warn" : "rb-hero-card"
  const fleetLabel =
    offline.length > 0
      ? tr("{0} 个离线", offline.length)
      : stressed.length > 0
        ? tr("{0} 台偏高", stressed.length)
        : nodes.length > 0
          ? tr("全部在线")
          : tr("暂无节点")

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[1.25fr_1.05fr_1.2fr]">
      <Card className={cn("rb-enter relative gap-0 overflow-hidden p-4 sm:col-span-2 lg:col-span-1", heroClass)}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-white/14 text-current">
              <Server className="size-3.5" />
            </span>
            <span className="truncate text-xs font-medium text-white/80">{tr("节点")}</span>
          </div>
          <span className="tnum inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/14 px-2.5 py-0.5 text-[11px] font-medium text-white">
            <span className={cn("size-1.5 rounded-full", offline.length > 0 ? "bg-red-200" : stressed.length > 0 ? "bg-amber-200" : "bg-emerald-300")} />
            {fleetLabel}
          </span>
        </div>
        <div className="mt-3 flex items-baseline gap-1.5">
          <span className="tnum text-3xl font-bold tracking-tight">{online.length}</span>
          <span className="tnum text-sm text-white/70">/ {nodes.length}</span>
        </div>
        <div className="mt-auto pt-2 text-xs text-white/75">
          {fleetParts(nodes).map((part, i) => (
            <Fragment key={part}>
              {i > 0 && " · "}
              <span className="whitespace-nowrap">{part}</span>
            </Fragment>
          ))}
        </div>
      </Card>

      <Tile icon={ArrowDownUp} label={tr("今日流量")}>
        <Flow
          down={bytes(sum((n) => n.day_rx))}
          up={bytes(sum((n) => n.day_tx))}
          className="mt-3 text-sm font-semibold"
        />
        <div className="mt-2.5 text-[11px] text-muted-foreground">{tr("总流量")}</div>
        <Flow down={bytes(sum((n) => n.total_rx))} up={bytes(sum((n) => n.total_tx))} className="mt-0.5 text-xs text-muted-foreground" />
      </Tile>

      <Tile icon={Gauge} label={tr("实时网速")}>
        <Flow down={rate(now.rx)} up={rate(now.tx)} className="mt-3 text-sm font-semibold" />
        <div className="mt-auto pt-2">
          <Spark
            series={[
              { values: history.map((s) => s.rx), className: "text-primary", fill: true },
              { values: history.map((s) => s.tx), className: "text-chart-2" },
            ]}
          />
        </div>
      </Tile>
    </div>
  )
}
