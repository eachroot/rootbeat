import { tr } from "@/i18n"
import { ArrowDown, ArrowUp } from "lucide-react"

import { isStressed } from "@/components/NodeCard"
import { Card } from "@/components/ui/card"
import { speedHistory, type Node } from "@/lib/api"
import { bytes, deployed, fleetParts, rate } from "@/lib/format"
import { cn } from "@/lib/utils"

/**
 * Compact polyline sparkline for fleet throughput.
 */
function Spark({ series }: { series: { values: number[]; className: string }[] }) {
  const top = Math.max(...series.flatMap((s) => s.values), 1)
  const width = Math.max(...series.map((s) => s.values.length), 2) - 1
  return (
    <svg viewBox="0 0 100 22" preserveAspectRatio="none" className="h-5 w-20 shrink-0 sm:w-24" aria-hidden>
      {series.map((s, i) => (
        <polyline
          key={i}
          className={s.className}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.35}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          points={s.values.map((v, x) => `${(x / width) * 100},${20 - (v / top) * 18}`).join(" ")}
        />
      ))}
    </svg>
  )
}

/**
 * Global operational status banner paired with compact monospace telemetry.
 * `group` picks the throughput series: null for every node, else the tab's group.
 */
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
    <Card
      className={cn(
        "gap-0 overflow-hidden p-0",
        state === "down" && "border-l-[3px] border-l-down",
        state === "warn" && "border-l-[3px] border-l-warn",
        state === "ok" && "border-l-[3px] border-l-online",
      )}
    >
      <div className="flex flex-col divide-y lg:flex-row lg:items-center lg:divide-x lg:divide-y-0">
        {/* Global verdict on the left */}
        <div className="flex min-w-0 flex-1 items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={cn(
                "size-2 shrink-0 rounded-full",
                state === "down"
                  ? "bg-down"
                  : state === "warn"
                    ? "bg-warn"
                    : state === "ok"
                      ? "bg-online"
                      : "bg-muted-foreground/45",
              )}
            />
            <span
              className={cn(
                "truncate text-sm font-semibold tracking-[-0.01em]",
                state === "down" && "text-down",
                state === "warn" && "text-warn",
              )}
            >
              {headline}
            </span>
          </div>
          <span className="tnum shrink-0 text-xs text-muted-foreground">
            {online.length}/{nodes.length} {tr("在线")}
          </span>
        </div>

        {/* Compact live throughput + traffic telemetry on the right */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-xs sm:px-5 lg:shrink-0">
          <div className="flex items-center gap-3">
            <div>
              <div className="text-[11px] text-muted-foreground">{tr("实时网速")}</div>
              <div className="tnum mt-0.5 flex items-center gap-2.5 font-medium">
                <span className="inline-flex items-center gap-0.5">
                  <ArrowDown className="size-3 text-muted-foreground" />
                  {rate(now.rx)}
                </span>
                <span className="inline-flex items-center gap-0.5 text-muted-foreground">
                  <ArrowUp className="size-3" />
                  {rate(now.tx)}
                </span>
              </div>
            </div>
            <Spark
              series={[
                { values: history.map((s) => s.rx), className: "text-foreground" },
                { values: history.map((s) => s.tx), className: "text-muted-foreground/60" },
              ]}
            />
          </div>

          <div className="border-l pl-5">
            <div className="text-[11px] text-muted-foreground">{tr("今日流量")}</div>
            <div className="tnum mt-0.5 flex items-center gap-2.5 font-medium">
              <span className="inline-flex items-center gap-0.5">
                <ArrowDown className="size-3 text-muted-foreground" />
                {bytes(sum((n) => n.day_rx))}
              </span>
              <span className="inline-flex items-center gap-0.5 text-muted-foreground">
                <ArrowUp className="size-3" />
                {bytes(sum((n) => n.day_tx))}
              </span>
            </div>
          </div>
        </div>
      </div>
    </Card>
  )
}
