import { tr, locale } from "@/i18n"
import { useEffect, useState } from "react"
import { Download } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"

import { ConfirmDialog } from "@/components/common"
import { api } from "@/lib/api"
import { bytes } from "@/lib/format"

type DbInfo = {
  path: string
  size: number
  wal: number
  free: number
  /** Seconds since the earliest history row on the hub's clock, null on a database with none. */
  oldest_ago: number | null
  retention: number
  rows: Record<string, number>
}

// The only tables whose row count indicates anything about size, each kind of
// history in both tiers. Every other holds one row per node or per key.
const DB_ROWS: [string, string][] = [
  ["metric", "历史明细"],
  ["metric_hour", "历史小时汇总"],
  ["ping_record", "延迟记录"],
  ["ping_hour", "延迟小时汇总"],
]

export function Data() {
  const [info, setInfo] = useState<DbInfo | null>(null)
  const [busy, setBusy] = useState("")
  const [confirm, setConfirm] = useState<"vacuum" | null>(null)
  const load = () => api<DbInfo>("/db").then(setInfo).catch((e: Error) => toast.error(e.message))
  useEffect(() => { load() }, [])

  async function vacuum() {
    setBusy("vacuum")
    try {
      const { pruned, freed } = await api<{ pruned: number; freed: number }>("/db/vacuum", { method: "POST" })
      toast.success(tr("已清理 {0} 行，回收 {1}", pruned, bytes(freed)))
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy("")
      setConfirm(null)
    }
  }

  if (!info) return null
  const stat = (label: string, value: string, className = "") => (
    <div key={label} className={className}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="tnum mt-0.5 text-sm">{value}</div>
    </div>
  )

  return (
    <div className="space-y-4">
      <Card className="gap-4 p-5">
        <h3 className="text-sm font-medium">{tr("数据库")}</h3>
        {/* Five columns: the file and the window on one row, the four row counts
            on the next. On two columns the free space takes a row of its own, so
            the window and each kind's two tiers still pair up. */}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          {stat(tr("文件大小"), bytes(info.size))}
          {stat(tr("预写日志"), bytes(info.wal))}
          {stat(tr("可回收空间"), bytes(info.free), "col-span-2 sm:col-span-1")}
          {stat(tr("保留天数"), tr("{0} 天", info.retention))}
          {/* 和保留天数并排：跨度小于保留期是还没攒够，大于保留期就是每小时
              那次 prune 没在跑。 */}
          {stat(tr("历史跨度"), info.oldest_ago !== null ? tr("{0} 天", Math.floor(info.oldest_ago / 86400)) : "—")}
          {DB_ROWS.map(([key, label]) => stat(tr(label), (info.rows[key] ?? 0).toLocaleString(locale())))}
        </div>
        <p className="truncate text-xs text-muted-foreground" title={info.path}>
          <code>{info.path}</code>
        </p>
      </Card>

      <Card className="gap-4 p-5">
        <div>
          <h3 className="text-sm font-medium">{tr("回收空间")}</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {tr("清掉超出保留天数的历史，再重建数据库文件把空出来的页还给磁盘（SQLite 的 VACUUM）。重建期间需要约为数据库两倍的空闲磁盘，过程中面板和上报会短暂变慢。")}
          </p>
        </div>
        <div>
          <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => setConfirm("vacuum")}>
            {busy === "vacuum" ? tr("回收中…") : tr("立即回收")}
          </Button>
        </div>
      </Card>

      <Card className="gap-4 p-5">
        <div>
          <h3 className="text-sm font-medium">{tr("备份")}</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {tr("导出的 SQLite 快照含节点凭证和登录密码哈希，请妥善保管。恢复时先停用目标 Hub，在服务器上离线操作。")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {/* The browser's own download: the file is streamed straight from
              the response, never held in the page. */}
          <Button size="sm" asChild>
            <a href="/api/db/backup" download>
              <Download /> {tr("导出备份")}
            </a>
          </Button>
        </div>
      </Card>

      {confirm === "vacuum" && (
        <ConfirmDialog
          title={tr("回收空间？")}
          description={tr("超出保留天数的历史会被删除，然后重建数据库文件。累计流量不受影响。")}
          confirmLabel={busy === "vacuum" ? tr("回收中…") : tr("开始回收")}
          busy={!!busy}
          onClose={() => setConfirm(null)}
          onConfirm={vacuum}
        />
      )}
    </div>
  )
}
