import { tr, locale } from "@/i18n"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Card } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { api, type Node } from "@/lib/api"
import { OptionRow } from "@/components/common"

type Event = { id: number; node: string; at: number; kind: "online" | "offline" }

export function Notify({ nodes, refresh }: { nodes: Node[]; refresh: () => void }) {
  const [events, setEvents] = useState<Event[]>([])
  const [pending, setPending] = useState(false)
  useEffect(() => {
    let active = true
    const load = () => api<Event[]>("/events")
      .then(rows => { if (active) setEvents(rows) })
      .catch(() => { if (active) toast.error(tr("读取事件失败")) })
    load()
    const timer = setInterval(load, 15000)
    return () => { active = false; clearInterval(timer) }
  }, [])
  async function change(id: number, notify: boolean) {
    setPending(true)
    try {
      await api(`/nodes/${id}`, { method: "PUT", body: JSON.stringify({ notify }) })
      refresh()
    } catch (e) { toast.error((e as Error).message) }
    finally { setPending(false) }
  }
  return (
    <div className="space-y-4">
      <Card className="gap-4 p-5">
        <h3 className="text-sm font-medium">{tr("节点状态记录")}</h3>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {tr("开启后，节点离线满 60 秒或恢复上报时，Hub 会在这里记录事件。记录仅保存在本站。")}
        </p>
        {nodes.map(n => (
          <OptionRow key={n.id} title={n.name} hint={n.online ? tr("在线") : tr("离线")} toggle>
            <Switch checked={!!n.notify} disabled={pending} onCheckedChange={v => change(n.id,v)} />
          </OptionRow>
        ))}
      </Card>
      <Card className="gap-3 p-5">
        <h3 className="text-sm font-medium">{tr("最近事件")}</h3>
        {!events.length && <p className="text-sm text-muted-foreground">{tr("暂无离线或恢复记录")}</p>}
        {events.map(e => (
          <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
            <span>{e.node} · {e.kind === "offline" ? tr("离线") : tr("恢复上报")}</span>
            <time className="text-xs text-muted-foreground">{new Date(e.at * 1000).toLocaleString(locale())}</time>
          </div>
        ))}
      </Card>
    </div>
  )
}
