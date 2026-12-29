import { tr, useLanguage } from "@/i18n"
import { memo, useEffect, useRef, useState, type CSSProperties, type Ref } from "react"
import { ArrowDown, ArrowUp, ServerOff } from "lucide-react"
import {
  siAlmalinux, siAlpinelinux, siArchlinux, siCentos, siDebian, siFedora, siLinux, siOpensuse, siRedhat,
  siRockylinux, siUbuntu, type SimpleIcon,
} from "simple-icons"

import { Card } from "@/components/ui/card"
import { BanLink } from "./BanLink"
import { RingMetric } from "./RingMetric"
import type { Node } from "@/lib/api"
import { bytes, daysUntil, deployed, FOREVER, osName, pair, percent, rate, sinceSeen, uptime } from "@/lib/format"
import { cn } from "@/lib/utils"

const FLAGS = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("/node_modules/country-flag-icons/3x2/*.svg", {
      query: "?url",
      import: "default",
      eager: true,
    }),
  ).map(([path, url]) => [path.match(/([\w-]+)\.svg$/)![1], url]),
)

const DISTROS: [string, SimpleIcon][] = [
  ["debian", siDebian], ["raspbian", siDebian], ["ubuntu", siUbuntu], ["alpine", siAlpinelinux],
  ["centos", siCentos], ["rocky", siRockylinux], ["almalinux", siAlmalinux], ["red hat", siRedhat],
  ["fedora", siFedora], ["arch", siArchlinux], ["opensuse", siOpensuse],
]

export function isStressed(node: Node): boolean {
  const m = node.metrics
  if (!node.online || !m) return false
  return m.cpu >= 95 || percent(m.mem_used, m.mem_total) >= 95 || percent(m.disk_used, m.disk_total) >= 90
}

export function Status({ node }: { node: Node }) {
  const down = sinceSeen(node)
  const stressed = isStressed(node)
  const label = node.online
    ? tr("在线 {0}", node.metrics ? uptime(node.metrics.uptime) : "")
    : deployed(node)
      ? tr("离线 {0}", down >= 60 ? uptime(down) : "")
      : tr("未接入")
  return (
    <span
      className={cn(
        "tnum inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
        node.online
          ? stressed
            ? "bg-warn/12 text-warn"
            : "bg-online/10 text-online"
          : deployed(node)
            ? "bg-down/12 text-down"
            : "bg-muted text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          node.online ? (stressed ? "bg-warn" : "bg-online") : deployed(node) ? "bg-down" : "bg-muted-foreground/50",
        )}
      />
      {label.trim()}
    </span>
  )
}

export function Country({ node }: { node: Node }) {
  if (!node.country) return null
  const src = FLAGS[node.country]
  if (!src) {
    return (
      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
        {node.country}
      </span>
    )
  }
  return (
    <img
      src={src}
      alt={node.country}
      title={node.country}
      className="h-3.5 w-5 shrink-0 rounded-[3px] ring-1 ring-foreground/10"
    />
  )
}

function OsIcon({ os }: { os: string }) {
  const name = os.toLowerCase()
  const icon = DISTROS.find(([key]) => name.includes(key))?.[1] ?? siLinux
  return (
    <svg
      viewBox="0 0 24 24"
      role="img"
      style={{ "--brand": `#${icon.hex}` } as CSSProperties}
      className="size-3 shrink-0 fill-(--brand) dark:fill-[color-mix(in_oklab,var(--brand)_65%,white)]"
    >
      <title>{osName(os)}</title>
      <path d={icon.path} />
    </svg>
  )
}

function Expiry({ node }: { node: Node }) {
  const days = node.expires_in !== undefined ? node.expires_in : daysUntil(node.expires_at)
  if (days === null) return <span className="text-[11px] text-muted-foreground" title={tr("永不到期")}>{FOREVER}</span>
  const tone = days < 0 ? "text-down" : days <= 7 ? "text-warn" : "text-muted-foreground"
  return (
    <span className={cn("tnum text-[11px]", tone)}>
      {days < 0 ? tr("已过期 {0} 天", -days) : tr("{0} 天后到期", days)}
    </span>
  )
}

export function NodeCard({ node, onOpen }: { node: Node; onOpen: (id: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(true)
  const hasBans = node.online && !!node.ssh_bans
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const watch = new IntersectionObserver(
      (entries) => setNear(entries[entries.length - 1].isIntersecting),
      { rootMargin: "50% 0px" },
    )
    watch.observe(el)
    return () => watch.disconnect()
  }, [hasBans])
  const [shown, setShown] = useState(node)
  if (near && shown !== node) setShown(node)
  return <LiveCard ref={ref} node={shown} banNode={hasBans ? node : null} onOpen={onOpen} />
}

const LiveCard = memo(function LiveCard({ node, banNode, onOpen, ref }: {
  node: Node
  banNode: Node | null
  onOpen: (id: number) => void
  ref: Ref<HTMLDivElement>
}) {
  useLanguage()
  const m = node.metrics
  const down = !node.online && deployed(node)
  const isDeployed = deployed(node)

  return (
    <Card
      ref={ref}
      className="min-w-0 overflow-hidden transition-shadow duration-200 hover:shadow-[var(--shadow-card-hover)]"
    >
      <div
        onClick={() => onOpen(node.id)}
        className="cursor-pointer px-5 pt-5 pb-4"
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen(node.id))}
      >
        {/* Layer 1: Identity & Status */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <Country node={node} />
              <h3 className="truncate text-[15px] font-semibold tracking-[-0.015em]" title={node.name}>
                {node.name}
              </h3>
            </div>
            <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              {node.os && <OsIcon os={node.os} />}
              <span className="truncate">
                {node.os
                  ? [node.virt !== "none" && node.virt, node.arch, node.cpu_cores ? tr("{0} 核", node.cpu_cores) : ""].filter(Boolean).join(" · ")
                  : tr("等待首次上报")}
              </span>
            </p>
          </div>
          <Status node={node} />
        </div>

        {/* Layer 2: Three clean circular gauges */}
        {isDeployed ? (
          <div className="relative mt-5">
            <div className={cn("grid grid-cols-3 gap-3", down && "opacity-30 blur-[3px]")}>
              <RingMetric
                label="CPU"
                pct={m ? m.cpu : null}
                warnAt={95}
                accentClass="text-chart-1"
                sub={m ? m.load[0].toFixed(2) : "—"}
              />
              <RingMetric
                label={tr("内存")}
                pct={m ? percent(m.mem_used, m.mem_total) : null}
                warnAt={95}
                accentClass="text-chart-2"
                sub={m ? pair(m.mem_used, m.mem_total) : bytes(node.mem_total)}
              />
              <RingMetric
                label={tr("硬盘")}
                pct={m ? percent(m.disk_used, m.disk_total) : null}
                warnAt={90}
                accentClass="text-chart-3"
                sub={m ? pair(m.disk_used, m.disk_total) : bytes(node.disk_total)}
              />
            </div>

            {down && (
              <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
                <div className="flex items-center gap-1.5 rounded-full bg-card/90 px-3.5 py-1.5 text-xs font-medium text-down shadow-xs ring-1 ring-down/20">
                  <ServerOff className="size-3.5" />
                  <span>{tr("离线")}</span>
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            {tr("还没有接入。在后台生成安装命令并执行一次。")}
          </p>
        )}
      </div>

      {/* Single hairline footer — fixed height, zero wrapping */}
      {isDeployed && (
        <div className="flex h-10 items-center justify-between gap-3 border-t px-5 text-[11px] text-muted-foreground">
          <div className="tnum flex min-w-0 items-center gap-3 whitespace-nowrap">
            <span className="inline-flex items-center gap-0.5 font-medium text-foreground">
              <ArrowDown className="size-3 shrink-0 text-chart-1" />
              {m && node.online ? rate(m.net_rx) : "—"}
            </span>
            <span className="inline-flex items-center gap-0.5">
              <ArrowUp className="size-3 shrink-0 text-chart-2" />
              {m && node.online ? rate(m.net_tx) : "—"}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-3 whitespace-nowrap">
            {banNode && <BanLink node={banNode} />}
            <Expiry node={node} />
          </div>
        </div>
      )}
    </Card>
  )
})

function MiniBar({ pct, warnAt, colorClass }: { pct: number | null; warnAt?: number; colorClass: string }) {
  const filled = pct === null ? 0 : Math.min(100, Math.max(0, pct))
  const hot = pct !== null && warnAt !== undefined && pct >= warnAt
  return (
    <div className="flex items-center justify-end gap-2">
      <div className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-muted sm:block">
        <div
          className={cn("h-full rounded-full transition-[transform,visibility] duration-500", hot ? "bg-warn" : colorClass, filled === 0 && "invisible")}
          style={{ transform: `translateX(${filled - 100}%)` }}
        />
      </div>
      <span className={cn("tnum w-10 text-right text-xs font-medium", hot ? "text-warn" : "text-foreground")}>
        {pct === null ? "—" : `${pct < 10 ? pct.toFixed(1) : pct.toFixed(0)}%`}
      </span>
    </div>
  )
}

export const NodeRow = memo(function NodeRow({ node, onOpen }: { node: Node; onOpen: (id: number) => void }) {
  useLanguage()
  const m = node.metrics
  return (
    <div className="border-b last:border-b-0 transition-colors hover:bg-muted/45">
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpen(node.id)}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen(node.id))}
        className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 py-3.5 md:grid-cols-[minmax(190px,1.5fr)_auto_96px_96px_96px_minmax(155px,1fr)]"
      >
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <Country node={node} />
            <span className="truncate text-sm font-semibold tracking-[-0.01em]" title={node.name}>{node.name}</span>
          </div>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
            {node.os && <OsIcon os={node.os} />}
            <span className="truncate">
              {node.os
                ? [node.virt !== "none" && node.virt, node.arch, node.cpu_cores ? `${node.cpu_cores}C` : ""].filter(Boolean).join(" · ")
                : tr("等待首次上报")}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5">
          {node.online && node.ssh_bans && (
            <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
              <BanLink node={node} />
            </span>
          )}
          <Status node={node} />
        </div>

        <div className="hidden md:block">
          <MiniBar pct={m && node.online ? m.cpu : null} warnAt={95} colorClass="bg-chart-1" />
        </div>
        <div className="hidden md:block">
          <MiniBar pct={m && node.online ? percent(m.mem_used, m.mem_total) : null} warnAt={95} colorClass="bg-chart-2" />
        </div>
        <div className="hidden md:block">
          <MiniBar pct={m && node.online ? percent(m.disk_used, m.disk_total) : null} warnAt={90} colorClass="bg-chart-3" />
        </div>

        <div className="tnum hidden items-center justify-end gap-3 text-xs md:flex">
          <span className="inline-flex items-center gap-0.5 font-medium">
            <ArrowDown className="size-3 text-chart-1" />
            {m && node.online ? rate(m.net_rx) : "—"}
          </span>
          <span className="inline-flex items-center gap-0.5 text-muted-foreground">
            <ArrowUp className="size-3 text-chart-2" />
            {m && node.online ? rate(m.net_tx) : "—"}
          </span>
        </div>
      </div>
    </div>
  )
})
