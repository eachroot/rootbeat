import { tr, useLanguage } from "@/i18n"
import { memo, useEffect, useRef, useState, type CSSProperties, type Ref } from "react"
import { ArrowDown, ArrowUp, ServerOff } from "lucide-react"
import {
  siAlmalinux, siAlpinelinux, siArchlinux, siCentos, siDebian, siFedora, siLinux, siOpensuse, siRedhat,
  siRockylinux, siUbuntu, type SimpleIcon,
} from "simple-icons"

import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { BanLink } from "./BanLink"
import { Meter } from "@/components/Meter"
import { nodeCpuHistory, type Node } from "@/lib/api"
import { baseOf, bytes, daysUntil, deployed, FOREVER, osName, pair, percent, rate, sinceSeen, uptime } from "@/lib/format"
import { cn } from "@/lib/utils"

// Emitted as files and fetched on first use, so a page carries only the flags its
// nodes are in rather than all 265. vite.config.ts keeps them from being inlined
// into the bundle as data URLs. The simplified set, because this theme is
// embedded in the hub binary: flag-icons' detailed emblems total 1.95 MiB against
// 174 KiB here, a difference invisible at 18 by 12 pixels.
const FLAGS = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("/node_modules/country-flag-icons/3x2/*.svg", {
      query: "?url",
      import: "default",
      eager: true,
    }),
  ).map(([path, url]) => [path.match(/([\w-]+)\.svg$/)![1], url]),
)

// Matched against the whole release name, since "Red Hat Enterprise Linux" and
// "Raspbian GNU/Linux" do not lead with one word to key on. The distributions a
// VPS ships with; the rest take the penguin. Each logo costs 1-6 KB of entry
// bundle, so the list stays at what hosts offer.
const DISTROS: [string, SimpleIcon][] = [
  ["debian", siDebian], ["raspbian", siDebian], ["ubuntu", siUbuntu], ["alpine", siAlpinelinux],
  ["centos", siCentos], ["rocky", siRockylinux], ["almalinux", siAlmalinux], ["red hat", siRedhat],
  ["fedora", siFedora], ["arch", siArchlinux], ["opensuse", siOpensuse],
]

/**
 * This period's usage as the plan meters it. The hub computes it; the switch
 * below serves only a hub from before `month_used`.
 */
function monthUsage(node: Node): number {
  if (typeof node.month_used === "number") return node.month_used
  const { month_rx: rx, month_tx: tx } = node
  switch (node.traffic_mode) {
    case "up":
      return tx
    case "down":
      return rx
    case "max":
      return Math.max(rx, tx)
    default:
      return rx + tx
  }
}

export function isStressed(node: Node): boolean {
  const m = node.metrics
  if (!node.online || !m) return false
  return m.cpu >= 95 || percent(m.mem_used, m.mem_total) >= 95 || percent(m.disk_used, m.disk_total) >= 90
}

/**
 * The dot plus how long the machine has been up, or once it is gone, how long it
 * has been absent -- the first question asked of an offline node. Both are
 * durations, so the badge keeps its shape either way.
 */
export function Status({ node }: { node: Node }) {
  const down = sinceSeen(node)
  const stressed = isStressed(node)
  const label = node.online
    ? tr("在线 {0}", node.metrics ? uptime(node.metrics.uptime) : "")
    : deployed(node)
      ? tr("离线 {0}", down >= 60 ? uptime(down) : "")
      : tr("未接入")
  return (
    // Muted once it stops reporting: the figures on the page are genuine, merely
    // no longer current.
    <Badge
      className={cn(
        "tnum shrink-0 gap-1.5 font-normal",
        node.online
          ? stressed
            ? "border-warn/30 bg-warn/10 text-warn"
            : "border-border bg-transparent text-foreground"
          : deployed(node)
            ? "border-down/30 bg-down/10 text-down"
            : "border-border bg-transparent text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          node.online
            ? stressed
              ? "bg-warn"
              : "bg-online"
            : deployed(node)
              ? "bg-down"
              : "bg-muted-foreground/45",
        )}
      />
      {label.trim()}
    </Badge>
  )
}

/** Where the machine is: its flag, or the bare code for one the set lacks. */
export function Country({ node }: { node: Node }) {
  if (!node.country) return null
  const src = FLAGS[node.country]
  if (!src) {
    return (
      <Badge className="shrink-0 font-normal text-muted-foreground">
        {node.country}
      </Badge>
    )
  }
  return (
    <img
      src={src}
      alt={node.country}
      title={node.country}
      className="h-3 w-4.5 shrink-0 rounded-[2px] ring-1 ring-foreground/10"
    />
  )
}

/**
 * The distribution's logo in its brand colour, standing in for the name, which
 * shows on hover. Mixed toward white on the dark theme, where AlmaLinux's black
 * and CentOS's navy would otherwise vanish.
 */
function OsIcon({ os }: { os: string }) {
  const name = os.toLowerCase()
  const icon = DISTROS.find(([key]) => name.includes(key))?.[1] ?? siLinux
  return (
    <svg
      viewBox="0 0 24 24"
      role="img"
      style={{ "--brand": `#${icon.hex}` } as CSSProperties}
      className="size-3 shrink-0 fill-(--brand) dark:fill-[color-mix(in_oklab,var(--brand)_60%,white)]"
    >
      <title>{osName(os)}</title>
      <path d={icon.path} />
    </svg>
  )
}

// Traffic uses the plan's own counting rule, so the bar matches the quota the
// node is billed against.
function trafficFoot(node: Node) {
  return node.traffic_limit > 0
    ? pair(monthUsage(node), node.traffic_limit, baseOf(node))
    : `${bytes(monthUsage(node), undefined, baseOf(node))} / ${FOREVER}`
}

// No date means nothing expires: a permanent host, or one with no renewal set. A
// blank corner asserts neither. The days are the hub's count: it renews an online
// node by its own calendar, and counting on the visitor's would show the node
// expired for hours before that. Only a hub from before `expires_in` leaves the
// count to the browser.
function Expiry({ node }: { node: Node }) {
  const days = node.expires_in !== undefined ? node.expires_in : daysUntil(node.expires_at)
  if (days === null) return <span className="text-xs text-muted-foreground" title={tr("永不到期")}>{FOREVER}</span>
  const tone = days < 0 ? "text-destructive" : days <= 7 ? "text-warn" : "text-muted-foreground"
  return (
    <span className={cn("tnum text-xs", tone)}>
      {days < 0 ? tr("已过期 {0} 天", -days) : tr("{0} 天后到期", days)}
    </span>
  )
}

/**
 * A card that holds still while it is off screen. Every frame replaces every
 * node while a screen shows a dozen cards, and rendering all of them would cost
 * the list 204 ms per frame against 57 at 200 nodes in desktop Chromium, 847
 * against 228 with its CPU slowed fourfold. One outside the viewport, or the
 * half screen above and below it, keeps the node it last showed and catches up
 * as it nears. A jump rather than a scroll (Home, a find-in-page match) shows the
 * held data for the frame before the observer reports, and find-in-page, print
 * and a screen reader read it as it was when the card left.
 */
export function NodeCard({ node, onOpen }: { node: Node; onOpen: (id: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(true)
  const hasBans = node.online && !!node.ssh_bans
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const watch = new IntersectionObserver(
      // The last entry: a card that left and returned before a busy main thread
      // took the callback arrives as both, oldest first.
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

/** Tiny live CPU trend line for a single node. */
function NodeSpark({ id, hot }: { id: number; hot: boolean }) {
  const values = nodeCpuHistory.get(id)
  if (!values || values.length < 2) return null
  const top = Math.max(100, ...values)
  const w = values.length - 1
  const pts = values.map((v, i) => `${(i / w) * 48},${15 - (Math.min(v, top) / top) * 13}`).join(" ")
  return (
    <svg viewBox="0 0 48 16" className={cn("h-4 w-12 shrink-0", hot ? "text-warn" : "text-muted-foreground/75")} aria-hidden>
      <polyline fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinejoin="round" points={pts} />
    </svg>
  )
}

const LiveCard = memo(function LiveCard({ node, banNode, onOpen, ref }: {
  node: Node
  banNode: Node | null
  onOpen: (id: number) => void
  ref: Ref<HTMLDivElement>
}) {
  useLanguage()
  const m = node.metrics
  // A machine that reported and then stopped. One never connected has its own
  // short card below and is not an outage.
  const down = !node.online && deployed(node)
  const stressed = isStressed(node)
  const isDeployed = deployed(node)

  return (
    <Card
      ref={ref}
      className={cn(
        "min-w-0 gap-0 overflow-hidden p-0 transition-[border-color,box-shadow] duration-150 hover:border-foreground/25 hover:shadow-[var(--shadow-card-hover)]",
        stressed && "border-l-[3px] border-l-warn hover:border-l-warn",
        down && "border-l-[3px] border-l-down hover:border-l-down",
      )}
    >
      <div
        onClick={() => onOpen(node.id)}
        className="cursor-pointer p-4"
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen(node.id))}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-1.5">
              <Country node={node} />
              <h3 className="truncate font-semibold tracking-[-0.01em]" title={node.name}>{node.name}</h3>
            </div>
            <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              {node.os && <OsIcon os={node.os} />}
              <span className="truncate">
                {node.os
                  ? [node.virt !== "none" && node.virt, node.arch].filter(Boolean).join(" · ")
                  : tr("等待首次上报")}
              </span>
            </p>
          </div>
          {/* State right, identity left. */}
          <div className="shrink-0">
            <Status node={node} />
          </div>
        </div>

        {/* One layout for both states: a disconnected node still knows its
            cores, memory, disk size and traffic totals, so its card keeps the
            rows and height of its neighbours. */}
        {isDeployed ? (
          <div className="relative">
            {/* Offline, the figures are blurred and faded under the word: the
                list answers "is it up" at a glance, and the detail page has the
                totals in full. A filter on this block rather than a backdrop
                over the card leaves the name row and its stacking untouched. */}
            <div className={cn(down && "opacity-40 blur-[3px]")}>
              {/* Tier 1: Core health metrics stacked vertically so values never truncate and bars align for scanning. */}
              <div className="mt-3.5 space-y-2.5">
                <Meter
                  label={tr("CPU {0} 核", node.cpu_cores)}
                  pct={m ? m.cpu : null}
                  warnAt={95}
                  foot={m ? m.load.map((n) => n.toFixed(2)).join(" ") : "—"}
                />
                <Meter
                  label={tr("内存")}
                  pct={m ? percent(m.mem_used, m.mem_total) : null}
                  warnAt={95}
                  foot={m ? pair(m.mem_used, m.mem_total) : bytes(node.mem_total)}
                />
                <Meter
                  label={tr("硬盘")}
                  pct={m ? percent(m.disk_used, m.disk_total) : null}
                  warnAt={90}
                  foot={m ? pair(m.disk_used, m.disk_total) : bytes(node.disk_total)}
                />
              </div>

              {/* Tier 2: Secondary network speed, live CPU sparkline, and traffic quota. */}
              <div className="mt-3.5 space-y-1.5 rounded-lg bg-muted/50 px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="tnum flex items-center gap-3 font-medium">
                    <span className="inline-flex items-center gap-1">
                      <ArrowDown className="size-3 text-muted-foreground" />
                      {m ? rate(m.net_rx) : "—"}
                    </span>
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <ArrowUp className="size-3" />
                      {m ? rate(m.net_tx) : "—"}
                    </span>
                  </div>
                  {node.online && <NodeSpark id={node.id} hot={!!m && m.cpu >= 95} />}
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span className="truncate">{tr("流量")}</span>
                  <span className="tnum truncate">{trafficFoot(node)}</span>
                </div>
              </div>
            </div>
            {down && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 grid place-items-center"
              >
                {/* Backed in the card's own colour: a near-full traffic bar
                    blurred under the word would otherwise cut it to 2.7:1 on the dark theme.
                    Solid under the word and fading out from there, so no edge
                    cuts the blurred figures along a straight line. */}
                <div className="flex flex-col items-center gap-1.5 bg-[radial-gradient(closest-side,var(--color-down-frost)_60%,transparent)] px-10 py-8 text-down">
                  <ServerOff className="size-5" strokeWidth={1.75} />
                  <span className="text-sm font-medium tracking-wide">{tr("离线")}</span>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Never connected: nothing to plot, so the card stays short rather than
             padding out to match its neighbours. */
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {tr("还没有接入。在后台生成安装命令并执行一次。")}
          </p>
        )}
      </div>

      {/* Fixed-height footer keeps cards aligned whether or not SSH bans are enabled,
          and keeps BanLink an independent keyboard target outside the card button. */}
      {isDeployed && (
        <div className="flex min-h-9 items-center justify-between gap-2 border-t bg-muted/25 px-4 py-1">
          <Expiry node={node} />
          {banNode && <BanLink node={banNode} />}
        </div>
      )}
    </Card>
  )
})

function MiniBar({ pct, warnAt }: { pct: number | null; warnAt?: number }) {
  const filled = pct === null ? 0 : Math.min(100, Math.max(0, pct))
  const hot = pct !== null && warnAt !== undefined && pct >= warnAt
  return (
    <div className="flex items-center justify-end gap-2">
      <div className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-muted sm:block">
        <div
          className={cn("h-full rounded-full transition-[transform,visibility] duration-500", hot ? "bg-warn" : "bg-primary", filled === 0 && "invisible")}
          style={{ transform: `translateX(${filled - 100}%)` }}
        />
      </div>
      <span className={cn("tnum w-10 text-right text-xs font-medium", hot ? "text-warn" : "text-foreground")}>
        {pct === null ? "—" : `${pct < 10 ? pct.toFixed(1) : pct.toFixed(0)}%`}
      </span>
    </div>
  )
}

/** Compact single-row view for scanning larger fleets at a glance. */
export const NodeRow = memo(function NodeRow({ node, onOpen }: { node: Node; onOpen: (id: number) => void }) {
  useLanguage()
  const m = node.metrics
  const down = !node.online && deployed(node)
  const stressed = isStressed(node)
  return (
    <div
      className={cn(
        "group flex flex-col border-b last:border-b-0 transition-colors hover:bg-muted/35",
        down && "border-l-[3px] border-l-down",
        stressed && "border-l-[3px] border-l-warn",
      )}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpen(node.id)}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen(node.id))}
        className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 md:grid-cols-[minmax(180px,1.5fr)_auto_88px_88px_88px_minmax(150px,1fr)]"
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

        <div className="flex items-center justify-end gap-2">
          {node.online && node.ssh_bans && (
            <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
              <BanLink node={node} />
            </span>
          )}
          <Status node={node} />
        </div>

        <div className="hidden md:block">
          <MiniBar pct={m && node.online ? m.cpu : null} warnAt={95} />
        </div>
        <div className="hidden md:block">
          <MiniBar pct={m && node.online ? percent(m.mem_used, m.mem_total) : null} warnAt={95} />
        </div>
        <div className="hidden md:block">
          <MiniBar pct={m && node.online ? percent(m.disk_used, m.disk_total) : null} warnAt={90} />
        </div>

        <div className="tnum hidden items-center justify-end gap-3 text-xs md:flex">
          <span className="inline-flex items-center gap-1">
            <ArrowDown className="size-3 text-muted-foreground" />
            {m && node.online ? rate(m.net_rx) : "—"}
          </span>
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <ArrowUp className="size-3 text-muted-foreground/75" />
            {m && node.online ? rate(m.net_tx) : "—"}
          </span>
        </div>
      </div>
    </div>
  )
})
