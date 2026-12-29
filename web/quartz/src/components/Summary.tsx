import { tr } from "@/i18n"
import { ArrowDown, ArrowUp } from "lucide-react"

import { isStressed } from "@/components/NodeCard"
import { speedHistory, type Node } from "@/lib/api"
import { bytes, deployed, fleetParts, rate } from "@/lib/format"
import { cn } from "@/lib/utils"

function Spark({ series }: { series: { values: number[]; className: string }[] }) {
  const top = Math.max(...series.flatMap((s) => s.values), 1)
  const width = Math.max(...series.map((s) => s.values.length), 2) - 1
  return (
    <svg viewBox="0 0 120 32" preserveAspectRatio="none" className="h-8 w-28 shrink-0" aria-hidden>
      {series.map((s, i) => (
        <polyline
          key={i}
          className={s.className}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          points={s.values.map((v, x) => `${(x / width) * 120},${29 - (v / top) * 26}`).join(" ")}
        />
      ))}
    </svg>
  )
}

export function Summary({ nodes, group }: { nodes: Node[]; group: string | null }) {
  const online = nodes.filter((n) => n.online)
  const offline = nodes.filter((n) => !n.online && deployed(n))
  const stressed = online.filter(isStressed)
  const sum = (pick: (n: Node) => number) => nodes.reduce((total, n) => total + pick(n), 0)

  const history = speedHistory.get(group) ?? []
  const now = history.at(-1) ?? {
    rx: sum((n) => (n.online && n.metrics ? n.metrics.net_rx : 0)),
    tx: sum((n) => (n.online && n.metrics ? n.metrics.net_tx : 0)),
  }

  // A newly registered node is neither healthy nor an outage until its first report.
  const allOnline = nodes.length > 0 && online.length === nodes.length
  const state = offline.length > 0 ? "down" : stressed.length > 0 ? "warn" : allOnline ? "ok" : "idle"
  const details = allOnline ? [] : fleetParts(nodes)
  if (stressed.length > 0) details.push(tr("{0} 台偏高", stressed.length))
  const headline = details.length > 0
    ? details.join(" · ")
    : online.length === 1 ? tr("服务器运行正常") : tr("全部 {0} 台服务器运行正常", online.length)

  return (
    <section className="qz-enter flex flex-col justify-between gap-4 pt-2 pb-1 lg:flex-row lg:items-end">
      <div className="min-w-0">
        <div className="flex items-center gap-2.5">
          <span
            className={cn(
              "size-2.5 shrink-0 rounded-full",
              state === "down"
                ? "bg-down"
                : state === "warn"
                  ? "bg-warn"
                  : state === "ok"
                    ? "bg-online"
                    : "bg-muted-foreground/45",
            )}
          />
          <h1 className="min-w-0 break-words text-2xl font-semibold tracking-[-0.025em] sm:text-[28px]">
            {headline}
          </h1>
        </div>
        <div className="tnum mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
          <span>
            <strong className="font-semibold text-foreground">{online.length}</strong> / {nodes.length} {tr("在线")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            {tr("实时网速")}
            <span className="inline-flex items-center gap-0.5 font-medium text-foreground">
              <ArrowDown className="size-3 text-chart-1" />
              {rate(now.rx)}
            </span>
            <span className="inline-flex items-center gap-0.5 text-muted-foreground">
              <ArrowUp className="size-3 text-chart-2" />
              {rate(now.tx)}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            {tr("今日流量")}
            <span className="font-medium text-foreground">↓ {bytes(sum((n) => n.day_rx))}</span>
            <span>↑ {bytes(sum((n) => n.day_tx))}</span>
          </span>
        </div>
      </div>

      {history.length > 1 && (
        <div className="hidden lg:block">
          <Spark
            series={[
              { values: history.map((s) => s.rx), className: "text-chart-1" },
              { values: history.map((s) => s.tx), className: "text-muted-foreground/50" },
            ]}
          />
        </div>
      )}
    </section>
  )
}
