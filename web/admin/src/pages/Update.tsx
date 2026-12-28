import { tr } from "@/i18n"
import { useCallback, useEffect, useState } from "react"
import { ChevronRight, Copy } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"

import { Command, copy, OptionRow } from "@/components/common"
import { api, behind, type Node } from "@/lib/api"
import { agentLabel, rattleUpdates, rattleVersion, upgradeCommand } from "@/lib/commands"

export type Versions = { hub: string; hub_latest: string; agent_latest: string; protocol?: string; notice: boolean }

// The local Hub reports its own build and bundled installer versions.
export function useVersions() {
  const [versions, setVersions] = useState<Versions | null>(null)
  const load = useCallback(() => api<Versions>("/version").then(setVersions).catch(() => {}), [])
  useEffect(() => { load() }, [load])
  return { versions, reload: load }
}

const releaseUrl = (version: string) => `https://github.com/eachroot/monitor/releases/tag/v${version}`

/** `v1.2.0 → v1.3.0` when something is published, the running version alone otherwise. */
function VersionPair({ current, latest }: { current: string; latest: string }) {
  if (!behind(current, latest)) {
    return <span className="text-xs text-muted-foreground">{latest ? tr("已是最新 v{0}", current) : tr("当前 v{0}", current)}</span>
  }
  return (
    <span className="text-xs text-muted-foreground">
      v{current} <span className="px-0.5">→</span>
      <span className="ml-0.5 font-medium text-foreground">v{latest}</span>
    </span>
  )
}

/** Outdated nodes grouped by the version they run, oldest first. */
function byVersion(nodes: Node[]): [string, Node[]][] {
  const groups = new Map<string, Node[]>()
  for (const n of nodes) groups.set(n.agent_version, [...(groups.get(n.agent_version) ?? []), n])
  return [...groups].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
}

/**
 * What is published for the hub and the agents. Its own route rather than a
 * banner on the node list; the dot in the navigation is what says there is
 * something here.
 *
 * The hub card names the release alone: how to take it depends on how the hub
 * was installed, script or container, which the hub cannot tell.
 */
export function Update({ versions, reload, nodes, site, refusal }: {
  versions: Versions | null
  reload: () => void
  nodes: Node[]
  site: string
  refusal: string
}) {
  const [saving, setSaving] = useState(false)
  if (!versions) return null
  const outdated = rattleUpdates(nodes)
  const offline = outdated.filter((n) => !n.online).length
  const upgrade = refusal ? "" : upgradeCommand(site)
  const unreachable = !versions.hub_latest

  // Applied on the spot: one switch, and the navigation changes with it.
  async function setNotice(on: boolean) {
    setSaving(true)
    try {
      await api("/settings", { method: "PUT", body: JSON.stringify({ update_notice: on ? "on" : "off" }) })
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      {unreachable && (
        <Card className="p-5">
          <p className="text-sm text-muted-foreground">
            {tr("暂时无法获取 Hub 的最新版本。Rattle Agent 仍可从本站安装。")}
          </p>
        </Card>
      )}

      <Card className="gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-medium">Rattle Hub</h3>
            {versions.protocol === "eachroot-monitor/1" && <Badge variant="secondary">EachRoot Monitor v1</Badge>}
          </div>
          <div className="flex items-center gap-3">
            <VersionPair current={versions.hub} latest="" />
            {behind(versions.hub, versions.hub_latest) && (
              <Button size="sm" variant="ghost" asChild>
                <a href={releaseUrl(versions.hub_latest)} target="_blank" rel="noreferrer">
                  {tr("发布说明")}
                </a>
              </Button>
            )}
          </div>
        </div>
        {versions.protocol === "eachroot-monitor/1" && (
          <p className="text-xs leading-relaxed text-muted-foreground">
            {tr("本站默认使用 EachRoot Monitor v1 协议，兼容 0.1.x Agent。升级时先更新 Hub，确认原有节点在线，再分批更新 Agent。")}
          </p>
        )}
      </Card>

      <Card className="gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium">Rattle Agent</h3>
          <span className="text-xs text-muted-foreground">
            {tr("本站版本 v")}{rattleVersion} · {outdated.length} {tr("台待升级")}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {tr("仅升级已安装的 Rattle Agent。以 root 执行，自动识别 AMD64 和 ARM64，保留凭证、网卡和上报间隔。")}
        </p>
        {upgrade ? (
          <>
            <Command>{upgrade}</Command>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => copy(upgrade)}>
                <Copy className="size-4" /> {tr("复制命令")}
              </Button>
            </div>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">{refusal}</p>
        )}
        {/* Collapsed until asked for, grouped by version, and bounded in height
            once open, so any number of nodes stays one line on the page. */}
        {outdated.length > 0 && (
          <details className="group border-t pt-3">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-md text-xs text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-1.5">
                <ChevronRight className="size-4 transition-transform group-open:rotate-90" />
                {tr("待升级的节点")}
              </span>
              {offline > 0 && <span>{tr("其中")} {offline} {tr("台离线")}</span>}
            </summary>
            <div className="mt-3 max-h-60 space-y-3 overflow-auto">
              {byVersion(outdated).map(([version, group]) => (
                <div key={version} className="space-y-1.5">
                  <div className="text-xs text-muted-foreground">{agentLabel(version)} · {tr("{0} 台", group.length)}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {group.map((n) => (
                      <Badge
                        key={n.id}
                        variant="secondary"
                        className={`font-normal ${n.online ? "" : "opacity-50"}`}
                        title={n.online ? undefined : tr("离线")}
                      >
                        {n.name}
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </details>
        )}
      </Card>

      <OptionRow
        title={tr("更新提醒")}
        hint={tr("有节点低于本站 Rattle Agent 版本时，在导航中提醒")}
        toggle
      >
        <Switch checked={versions.notice} disabled={saving} onCheckedChange={setNotice} />
      </OptionRow>
    </div>
  )
}
