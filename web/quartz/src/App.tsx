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

type Me = { authed: boolean; github: boolean; site_name: string; public_page: boolean; history_days?: number }

const loadDetail = () => import("@/components/NodeDetail").then((m) => ({ default: m.NodeDetail }))
const NodeDetail = lazy(loadDetail)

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
  const go = useCallback((next: number | null) => {
    const path = next === null ? "/" : `/node/${next}`
    if (location.pathname !== path) history.pushState({}, "", path)
    setId(next)
    scrollTo(0, 0)
  }, [])
  return [id, go] as const
}

const DARK_MEDIA = matchMedia("(prefers-color-scheme: dark)")

function useTheme() {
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

  useEffect(() => {
    const hold = document.createElement("style")
    hold.textContent = "*,*::before,*::after{transition:none!important}"
    document.head.append(hold)
    document.documentElement.classList.toggle("dark", dark)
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
        // ignore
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
  const [group, setGroup] = useState<string | null>(null)
  const [view, setView] = useState<"cards" | "list">(() => {
    try {
      return localStorage.getItem("qz-view") === "list" ? "list" : "cards"
    } catch {
      return "cards"
    }
  })
  const switchView = (next: "cards" | "list") => {
    setView(next)
    try {
      localStorage.setItem("qz-view", next)
    } catch {
      // ignore
    }
  }

  const loadMe = useCallback(() => {
    return api<Me>("/me")
      .then((next) => { setMe(next); setMeError("") })
      .catch((e: Error) => setMeError(e.message))
  }, [])

  useEffect(() => {
    loadMe()
    void loadConfig().then(setConfig)
  }, [loadMe])

  const listShown = !!me && !!nodes && !!config
  const onNode = open !== null
  useEffect(() => {
    if (listShown || onNode) void loadDetail()
  }, [listShown, onNode])

  useEffect(() => {
    if (closed) void loadMe()
  }, [closed, loadMe])

  useEffect(() => {
    if (me && !me.public_page && !me.authed) location.href = "/admin/"
  }, [me])

  const rank = (n: Node) => (!n.online && deployed(n) ? 0 : isStressed(n) ? 1 : 2)
  const sorted = [...(nodes ?? [])].sort((a, b) => rank(a) - rank(b) || a.sort - b.sort || a.id - b.id)
  const selected = sorted.find((n) => n.id === open)

  useEffect(() => {
    document.title = [selected?.name, me?.site_name || "RootBeat"].filter(Boolean).join(" · ")
  }, [selected?.name, me?.site_name])

  if (!me) return (
    <div className="grid min-h-svh place-items-center p-6 text-sm text-muted-foreground">
      <div className="absolute right-4 top-3"><LanguagePicker /></div>
      {meError ? (
        <div className="space-y-3 text-center">
          <p role="alert">{tr("加载失败：")}{hubError(meError)}</p>
          <Button onClick={loadMe}>{tr("重试")}</Button>
        </div>
      ) : tr("加载中…")}
    </div>
  )

  if (!me.public_page && !me.authed) return null

  return (
    <div className="min-h-svh">
      <header className="sticky top-0 z-10 border-b bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1320px] items-center gap-1 px-5 py-3 sm:gap-3 sm:px-8">
          <button
            className="flex min-w-0 items-center gap-2 font-semibold tracking-[-0.02em] transition-opacity hover:opacity-75"
            onClick={() => go(null)}
          >
            <img src="/favicon.svg" alt="" className="size-6 shrink-0 object-contain sm:size-7" />
            <span className="truncate">{me.site_name || "RootBeat"}</span>
          </button>
          <div className="flex-1" />
          <LanguagePicker />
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

      <main className="mx-auto max-w-[1320px] space-y-6 px-5 py-6 sm:px-8">
        {error && (
          <div role="alert" className="rounded-2xl bg-down/10 px-4 py-2.5 text-sm text-down">
            {hubError(error)}
          </div>
        )}

        {open !== null ? (
          !nodes ? (
            <Skeleton className="h-96 rounded-[20px]" />
          ) : selected ? (
            <Suspense fallback={<Skeleton className="h-96 rounded-[20px]" />}>
              <NodeDetail node={selected} historyDays={me.history_days ?? 7} onBack={() => go(null)} />
            </Suspense>
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">
              {tr("节点不存在或未公开。")}<button className="underline" onClick={() => go(null)}>{tr("返回列表")}</button>
            </p>
          )
        ) : !nodes || !config ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-64 rounded-[20px]" />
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
      <footer className="mx-auto max-w-[1320px] px-5 pb-8 text-xs text-muted-foreground sm:px-8">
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

function NodeList({ nodes, group, view, summary, onGroup, onView, onOpen }: {
  nodes: Node[]
  group: string | null
  view: "cards" | "list"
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            {groups.length > 0 && (
              <div role="group" aria-label={tr("分组")} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 py-0.5">
                {tabs.map(([value, label, count]) => (
                  <button
                    key={value === null ? "*" : `=${value}`}
                    type="button"
                    aria-pressed={current === value}
                    onClick={() => onGroup(value)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                      current === value
                        ? "bg-primary text-primary-foreground"
                        : "bg-card text-muted-foreground shadow-[var(--shadow-card)] hover:text-foreground"
                    }`}
                  >
                    {label}
                    <span className={`tnum ${current === value ? "opacity-75" : "opacity-60"}`}>{count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {nodes.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-3 size-3.5 text-muted-foreground" />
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
                  className="h-8 w-40 rounded-full bg-card pl-8 pr-7 text-xs shadow-[var(--shadow-card)] placeholder:text-muted-foreground focus:w-52 focus:ring-2 focus:ring-ring focus:outline-none sm:w-44 transition-[width,box-shadow]"
                />
                {query ? (
                  <button
                    type="button"
                    aria-label={tr("清除筛选")}
                    onClick={() => { setQuery(""); searchRef.current?.focus() }}
                    className="absolute right-2.5 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : (
                  <kbd className="tnum pointer-events-none absolute right-2.5 hidden rounded bg-muted px-1 text-[10px] text-muted-foreground sm:inline">
                    /
                  </kbd>
                )}
              </div>

              {issueCount > 0 && (
                <button
                  type="button"
                  aria-pressed={activeIssuesOnly}
                  onClick={() => setIssuesOnly((v) => !v)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
                    activeIssuesOnly
                      ? "bg-warn text-white"
                      : "bg-card text-warn shadow-[var(--shadow-card)] hover:bg-warn/10"
                  }`}
                >
                  <AlertTriangle className="size-3.5" />
                  {tr("仅看异常")}
                  <span className="tnum">{issueCount}</span>
                </button>
              )}

              <div className="inline-flex rounded-full bg-card p-0.5 shadow-[var(--shadow-card)]">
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
        <Card key={`${current === null ? "*" : `=${current}`}-list`} className="overflow-hidden">
          <div className="hidden grid-cols-[minmax(190px,1.5fr)_auto_96px_96px_96px_minmax(155px,1fr)] items-center gap-4 border-b px-5 py-2.5 text-[11px] font-medium text-muted-foreground md:grid">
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
        <div key={current === null ? "*" : `=${current}`} className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((n) => (
            <NodeCard key={n.id} node={n} onOpen={onOpen} />
          ))}
        </div>
      )}
    </>
  )
}
