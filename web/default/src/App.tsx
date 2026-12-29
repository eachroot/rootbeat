import { tr, useLanguage, hubError } from "@/i18n"
import { LanguagePicker } from "./components/LanguagePicker"
import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { AlertTriangle, ArrowDown, ArrowUp, LayoutGrid, List, Moon, Search, Sun, Wrench, X } from "lucide-react"

import { isStressed, NodeCard, NodeRow } from "@/components/NodeCard"
import { Summary } from "@/components/Summary"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { api, groupsOf, useNodes, type Node } from "@/lib/api"
import { loadConfig } from "@/lib/config"
import { deployed, percent } from "@/lib/format"

// `history_days` is absent from hubs predating the hourly tier, which kept a
// week for anonymous callers.
type Me = { authed: boolean; github: boolean; site_name: string; public_page: boolean; history_days?: number }

// Split out because recharts is most of this bundle and the list page draws no
// chart. The landing page is 288 kB rather than 678 kB (95 kB gzipped against
// 207 kB), with the rest fetched once the list has painted, or at once on a
// node's own page.
const loadDetail = () => import("@/components/NodeDetail").then((m) => ({ default: m.NodeDetail }))
const NodeDetail = lazy(loadDetail)

// `/node/{id}` is a real page: it survives a reload, can be linked to, and back
// leaves the detail view rather than the site. The hub serves index.html for any
// unknown path, so no server-side route is required.
function useNodeRoute() {
  const read = () => {
    const match = location.pathname.match(/^\/node\/(\d+)/)
    return match ? Number(match[1]) : null
  }
  const [id, setId] = useState(read)
  useEffect(() => {
    const sync = () => setId(read())
    addEventListener("popstate", sync)
    return () => removeEventListener("popstate", sync)
  }, [])
  // Stable, so the cards it is handed to can skip a frame that leaves them as they are.
  const go = useCallback((next: number | null) => {
    const path = next === null ? "/" : `/node/${next}`
    // The site name leads to the list from the list as well, and each repeat
    // would otherwise cost one more press of back.
    if (location.pathname !== path) history.pushState({}, "", path)
    setId(next)
    scrollTo(0, 0)
  }, [])
  return [id, go] as const
}

const DARK_MEDIA = matchMedia("(prefers-color-scheme: dark)")

/**
 * The visitor's own choice, or the system's while there is none. Only the toggle
 * writes the choice down: persisting the system's answer on load would pin it,
 * leaving a visitor who never touched the toggle in whichever mode their system
 * happened to be in that day. The panel at `/admin/` shares this key on one
 * origin, so it has to hold to the same rule -- one app writing on load pins the
 * others.
 *
 * The system's answer is subscribed to rather than copied into state: a flip
 * landing between the first render and the effect that would have attached the
 * listener is otherwise never heard, and the next one is a day away.
 */
function useTheme() {
  // Storage can be switched off for the site, and then even reading it throws.
  const [saved, setSaved] = useState(() => {
    try {
      return localStorage.getItem("theme")
    } catch {
      return null
    }
  })
  const system = useSyncExternalStore(
    (notify) => {
      DARK_MEDIA.addEventListener("change", notify)
      return () => DARK_MEDIA.removeEventListener("change", notify)
    },
    () => DARK_MEDIA.matches,
  )
  const dark = saved ? saved === "dark" : system

  // Switched with every transition held. Cards, buttons and badges fade their
  // colours over 150 ms while everything else changes at once, so a meter bar
  // already in the dark palette would vanish into a card still white.
  useEffect(() => {
    const hold = document.createElement("style")
    hold.textContent = "*,*::before,*::after{transition:none!important}"
    document.head.append(hold)
    document.documentElement.classList.toggle("dark", dark)
    // Resolves the new colours while transitions are off, so removing the
    // hold starts none.
    void document.body.offsetWidth
    hold.remove()
  }, [dark])

  return [
    dark,
    () => {
      const next = dark ? "light" : "dark"
      try {
        localStorage.setItem("theme", next)
      } catch {
        // The choice then lasts until the page is closed.
      }
      setSaved(next)
    },
  ] as const
}

export default function App() {
  useLanguage()
  const [dark, toggleTheme] = useTheme()
  const [me, setMe] = useState<Me | null>(null)
  const [meError, setMeError] = useState("")
  const [config, setConfig] = useState<Record<string, unknown> | null>(null)
  const { nodes, error, closed } = useNodes()
  const [open, go] = useNodeRoute()
  // The list's group tab, held here so it survives a visit to a node's page.
  const [group, setGroup] = useState<string | null>(null)
  const [view, setView] = useState<"cards" | "list">(() => {
    try {
      return localStorage.getItem("rb-view") === "list" ? "list" : "cards"
    } catch {
      return "cards"
    }
  })
  const switchView = (next: "cards" | "list") => {
    setView(next)
    try {
      localStorage.setItem("rb-view", next)
    } catch {
      // ignore storage failure
    }
  }

  const loadMe = useCallback(() => {
    return api<Me>("/me")
      .then((next) => { setMe(next); setMeError("") })
      .catch((e: Error) => setMeError(e.message))
  }, [])

  useEffect(() => {
    loadMe()
    // Requested alongside /me, not after it. It never rejects: any failure
    // yields the defaults.
    void loadConfig().then(setConfig)
  }, [loadMe])

  // Warmed rather than left to Suspense, which requests the chunk only once a
  // render reaches the detail view: without it the first node opened shows a
  // skeleton, 2.6s click-to-chart on 4G against 1.4s unsplit, 1.7s warm. On the
  // list, not before it is on screen: from a server that sends the chunk at
  // once, as one serving precompressed files does, all of it would arrive ahead
  // of /api/nodes on a slow link, 0.4s later to the list on 4G. A node's own
  // page needs the chunk to show anything, so it is fetched there at once.
  const listShown = !!me && !!nodes && !!config
  const onNode = open !== null
  useEffect(() => {
    if (listShown || onNode) void loadDetail()
  }, [listShown, onNode])

  // The status page was closed while this tab was open. `me` holds whatever it
  // reported at load, so it is re-queried; the effect below then directs an
  // anonymous visitor to the panel rather than leaving them on a list that
  // stopped updating with only a red line to explain it.
  useEffect(() => {
    if (closed) void loadMe()
  }, [closed, loadMe])

  useEffect(() => {
    if (me && !me.public_page && !me.authed) location.href = "/admin/"
  }, [me])

  const rank = (n: Node) => (!n.online && deployed(n) ? 0 : isStressed(n) ? 1 : 2)
  const sorted = [...(nodes ?? [])].sort((a, b) => rank(a) - rank(b) || a.sort - b.sort || a.id - b.id)
  const selected = sorted.find((n) => n.id === open)

  // `/node/{id}` is a page people bookmark and share, so the tab needs the node's
  // name. The site name rather than a fixed string, since the hub lets an operator
  // rename the site.
  useEffect(() => {
    document.title = [selected?.name, me?.site_name || "RootBeat"].filter(Boolean).join(" · ")
  }, [selected?.name, me?.site_name])

  // Only while there is nothing else to show. Once `me` has loaded, a later
  // failure belongs beside the page rather than over it.
  if (!me) return (
    <div className="grid min-h-svh place-items-center p-6 text-sm text-muted-foreground">
      <div className="absolute right-4 top-3"><LanguagePicker /></div>
      {meError ? <div className="space-y-3 text-center"><p role="alert">{tr("加载失败：")}{hubError(meError)}</p><Button onClick={loadMe}>{tr("重试")}</Button></div> : tr("加载中…")}
    </div>
  )

  // The status page is closed and nobody is signed in: redirect to the panel.
  if (!me.public_page && !me.authed) return null

  return (
    <div className="min-h-svh">
      <header className="sticky top-0 z-10 border-b bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1400px] items-center gap-1 px-4 py-3 max-[360px]:gap-0.5 max-[360px]:px-2 sm:gap-3 sm:px-6">
          {/* The site name is the way back to the list, so a node page needs
              no back button of its own. */}
          <button
            className="flex min-w-0 items-center gap-2 font-semibold tracking-[-0.02em] transition-opacity hover:opacity-75"
            onClick={() => go(null)}
          >
            <img src="/favicon.svg" alt="" className="size-6 shrink-0 object-contain sm:size-7" />
            <span className="truncate">{me.site_name || "RootBeat"}</span>
          </button>
          <div className="flex-1" />
          <LanguagePicker />
          {/* The panel is a separate app built into the hub, not part of this
              theme, so this is a navigation rather than a route. */}
          <Button variant="ghost" size="sm" asChild>
            <a href="/admin/">
              <Wrench /> {me.authed ? tr("进入后台") : tr("登录")}
            </a>
          </Button>
          <Button variant="ghost" size="icon" onClick={toggleTheme} title={tr("切换主题")}>
            {dark ? <Sun /> : <Moon />}
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] space-y-5 px-4 py-5 sm:px-6">
        {error && (
          <div role="alert" className="rounded-xl border border-down/35 bg-down-frost px-4 py-2.5 text-sm text-down">
            {hubError(error)}
          </div>
        )}

        {open !== null ? (
          !nodes ? (
            <Skeleton className="h-96" />
          ) : selected ? (
            <Suspense fallback={<Skeleton className="h-96" />}>
              <NodeDetail node={selected} historyDays={me.history_days ?? 7} onBack={() => go(null)} />
            </Suspense>
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">
              {tr("节点不存在或未公开。")}<button className="underline" onClick={() => go(null)}>{tr("返回列表")}</button>
            </p>
          )
        ) : !nodes || !config ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-72" />
            ))}
          </div>
        ) : (
          <NodeList
            nodes={sorted}
            group={group}
            view={view}
            summary={config.show_summary === true}
            onGroup={setGroup}
            onView={switchView}
            onOpen={go}
          />
        )}
      </main>
      <footer className="mx-auto max-w-[1400px] px-4 pb-5 text-xs text-muted-foreground sm:px-6">
        {tr("本站作者")} <a data-site-author href="https://github.com/eachroot/rootbeat" target="_blank"
          rel="noopener noreferrer" className="font-medium text-foreground hover:underline">EachRoot</a>
      </footer>
    </div>
  )
}

type SortKey = "cpu" | "mem" | "disk" | "net"

function metricOf(n: Node, key: SortKey): number {
  const m = n.metrics
  if (!n.online || !m) return -1
  switch (key) {
    case "cpu": return m.cpu
    case "mem": return percent(m.mem_used, m.mem_total)
    case "disk": return percent(m.disk_used, m.disk_total)
    case "net": return m.net_rx + m.net_tx
  }
}

// Group tabs appear only once the operator has grouped something, so a hub
// without groups keeps the page it always had. The summary follows the tab.
function NodeList({ nodes, group, view, summary, onGroup, onView, onOpen }: {
  nodes: Node[]
  /** null is every node, "" the ungrouped. */
  group: string | null
  view: "cards" | "list"
  /** The operator's `show_summary` setting. */
  summary: boolean
  onGroup: (group: string | null) => void
  onView: (view: "cards" | "list") => void
  onOpen: (id: number) => void
}) {
  const [issuesOnly, setIssuesOnly] = useState(false)
  const [query, setQuery] = useState("")
  const searchRef = useRef<HTMLInputElement>(null)
  const [sortBy, setSortBy] = useState<{ key: SortKey; dir: "desc" | "asc" } | null>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
      } else if (!typing && e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    addEventListener("keydown", onKey)
    return () => removeEventListener("keydown", onKey)
  }, [])
  const toggleSort = (key: SortKey) => {
    setSortBy((prev) =>
      prev?.key !== key ? { key, dir: "desc" }
      : prev.dir === "desc" ? { key, dir: "asc" }
      : null,
    )
  }
  const groups = groupsOf(nodes)
  const ungrouped = nodes.filter((n) => !n.group).length
  // A tab that has since emptied or been renamed -- 未分组 included -- falls back
  // to every node rather than to an empty page, and is forgotten, so a later
  // group of the same name does not take the page over.
  const current = group === null || (group === "" ? ungrouped > 0 : groups.includes(group)) ? group : null
  useEffect(() => {
    if (current !== group) onGroup(current)
  }, [current, group, onGroup])
  const scoped = current === null ? nodes : nodes.filter((n) => (n.group ?? "") === current)
  const isIssue = (n: Node) => (!n.online && deployed(n)) || isStressed(n)
  const issueCount = scoped.filter(isIssue).length
  const activeIssuesOnly = issuesOnly && issueCount > 0
  const needle = query.trim().toLowerCase()
  const byIssue = activeIssuesOnly ? scoped.filter(isIssue) : scoped
  const filtered = needle
    ? byIssue.filter((n) =>
        [n.name, n.country, n.group, n.os, n.arch].some((field) => field?.toLowerCase().includes(needle)),
      )
    : byIssue
  const shown =
    view === "list" && sortBy
      ? [...filtered].sort((a, b) => {
          const av = metricOf(a, sortBy.key)
          const bv = metricOf(b, sortBy.key)
          if (av === -1 && bv === -1) return 0
          if (av === -1) return 1
          if (bv === -1) return -1
          return sortBy.dir === "desc" ? bv - av : av - bv
        })
      : filtered
  const sortHeader = (key: SortKey, label: string) => {
    const active = sortBy?.key === key
    return (
      <button
        type="button"
        onClick={() => toggleSort(key)}
        aria-sort={active ? (sortBy.dir === "desc" ? "descending" : "ascending") : "none"}
        className={`inline-flex items-center justify-end gap-0.5 transition-colors hover:text-foreground ${active ? "font-semibold text-foreground" : ""}`}
      >
        {label}
        {active && (sortBy.dir === "desc" ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
      </button>
    )
  }
  const tabs = [
    [null, tr("全部"), nodes.length] as const,
    ...groups.map((g) => [g, g, nodes.filter((n) => n.group === g).length] as const),
    ...(ungrouped ? [["", tr("未分组"), ungrouped] as const] : []),
  ]
  return (
    <>
      {summary && <Summary nodes={scoped} group={current} />}
      {(groups.length > 0 || nodes.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            {groups.length > 0 && (
              <div role="group" aria-label={tr("分组")} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
                {tabs.map(([value, label, count]) => (
                  <Button
                    // Group names are free text, so they carry a prefix no key of
                    // the 全部 tab can share.
                    key={value === null ? "*" : `=${value}`}
                    aria-pressed={current === value}
                    size="sm"
                    variant={current === value ? "default" : "ghost"}
                    className={`shrink-0 rounded-full ${current === value ? "" : "bg-card/65 hover:bg-card"}`}
                    onClick={() => onGroup(value)}
                  >
                    {label}
                    <span className={`tnum ${current === value ? "text-primary-foreground/80" : "text-muted-foreground"}`}>{count}</span>
                  </Button>
                ))}
              </div>
            )}
          </div>
          {nodes.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground" />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setQuery("")
                      searchRef.current?.blur()
                    }
                  }}
                  placeholder={tr("搜索节点…")}
                  aria-label={tr("搜索节点…")}
                  className="h-8 w-36 rounded-full border bg-card/85 pl-8 pr-7 text-xs placeholder:text-muted-foreground focus:w-48 focus:border-ring focus:outline-none sm:w-44 sm:focus:w-52 transition-[width,border-color]"
                />
                {query ? (
                  <button
                    type="button"
                    aria-label={tr("清除筛选")}
                    onClick={() => { setQuery(""); searchRef.current?.focus() }}
                    className="absolute right-2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : (
                  <kbd className="tnum pointer-events-none absolute right-2 hidden rounded border bg-muted/80 px-1 text-[10px] text-muted-foreground sm:inline">
                    /
                  </kbd>
                )}
              </div>
              {issueCount > 0 && (
                <Button
                  size="sm"
                  variant={activeIssuesOnly ? "default" : "ghost"}
                  aria-pressed={activeIssuesOnly}
                  className={`rounded-full ${activeIssuesOnly ? "bg-warn text-white hover:bg-warn/90" : "bg-card/85 text-warn hover:bg-card"}`}
                  onClick={() => setIssuesOnly((v) => !v)}
                >
                  <AlertTriangle className="size-3.5" />
                  {tr("仅看异常")}
                  <span className="tnum">{issueCount}</span>
                </Button>
              )}
              <div className="inline-flex rounded-full border bg-card/85 p-0.5">
                <button
                  type="button"
                  aria-pressed={view === "cards"}
                  title={tr("卡片视图")}
                  onClick={() => onView("cards")}
                  className={`grid size-7 place-items-center rounded-full transition-colors ${view === "cards" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                  <LayoutGrid className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-pressed={view === "list"}
                  title={tr("列表视图")}
                  onClick={() => onView("list")}
                  className={`grid size-7 place-items-center rounded-full transition-colors ${view === "list" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                  <List className="size-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {nodes.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">{tr("还没有节点")}</p>
      ) : shown.length === 0 ? (
        <div className="py-16 text-center text-sm text-muted-foreground">
          <p>{tr("没有匹配的节点")}</p>
          <button
            type="button"
            className="mt-2 text-xs text-foreground underline underline-offset-4"
            onClick={() => { setQuery(""); setIssuesOnly(false) }}
          >
            {tr("清除筛选")}
          </button>
        </div>
      ) : view === "list" ? (
        <Card key={`${current === null ? "*" : `=${current}`}-list`} className="gap-0 overflow-hidden p-0">
          <div className="hidden grid-cols-[minmax(180px,1.5fr)_auto_88px_88px_88px_minmax(150px,1fr)] items-center gap-3 border-b bg-muted/45 px-4 py-2 text-[11px] font-medium text-muted-foreground md:grid">
            <span>{tr("服务器")}</span>
            <span className="text-right">{tr("状态")}</span>
            {sortHeader("cpu", "CPU")}
            {sortHeader("mem", tr("内存"))}
            {sortHeader("disk", tr("硬盘"))}
            {sortHeader("net", tr("实时网速"))}
          </div>
          {shown.map((n) => (
            <NodeRow key={n.id} node={n} onOpen={onOpen} />
          ))}
        </Card>
      ) : (
        // Keyed by the tab, so a group's cards mount with its nodes as they are
        // now rather than as each card last showed while it was off screen.
        // Prefixed like the tabs: a group named "*" would otherwise share the
        // 全部 tab's key and keep its cards.
        <div key={current === null ? "*" : `=${current}`} className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((n) => (
            <NodeCard key={n.id} node={n} onOpen={onOpen} />
          ))}
        </div>
      )}
    </>
  )
}
