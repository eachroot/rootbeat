import { tr, locale } from "@/i18n"
import { useCallback, useEffect, useState } from "react"
import { Trash2 } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"

import { Field } from "@/components/common"
import { api } from "@/lib/api"
import { useSettings } from "@/lib/settings"

type Session = { id: string; current: boolean; created_at: number }

function useSessions() {
  const [rows, setRows] = useState<Session[] | null>(null)
  // A failed load leaves the list empty rather than absent: the security page
  // waits for it, and the password card must stay reachable.
  const load = useCallback(
    () =>
      api<Session[]>("/sessions")
        .then(setRows)
        .catch((e: Error) => {
          toast.error(e.message)
          setRows((rows) => rows ?? [])
        }),
    [],
  )
  useEffect(() => { load() }, [load])
  return { rows, load }
}

function Sessions({ rows, reload }: { rows: Session[]; reload: () => void }) {
  const [busy, setBusy] = useState("")

  async function remove(id: string) {
    setBusy(id)
    try {
      await api(`/sessions/${id}`, { method: "DELETE" })
      toast.success(tr("已删除会话"))
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy("")
    }
  }

  return (
    <Card className="gap-4 p-5">
      <div>
        <h3 className="text-sm font-medium">{tr("登录会话")}</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          {tr("每次登录一条，14 天后过期。删除后该设备下一次请求就被登出。")}
        </p>
      </div>
      <div className="divide-y">
        {rows.map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="tnum">{new Date(s.created_at * 1000).toLocaleString(locale())}</span>
              {s.current && <Badge variant="secondary">{tr("当前设备")}</Badge>}
            </div>
            {/* 当前会话没有删除按钮：右上角的退出登录做的就是这件事，而在这里删
                只会让已经渲染好的面板以为自己还登着。 */}
            {!s.current && (
              <Button size="icon" variant="ghost" title={tr("删除会话")} aria-label={tr("删除会话")} disabled={!!busy} onClick={() => remove(s.id)}>
                <Trash2 />
              </Button>
            )}
          </div>
        ))}
      </div>
    </Card>
  )
}

// The ways into this panel, on their own page: the sessions signed in, the
// GitHub identity it trusts and the password that works when GitHub does not.
export function Security() {
  const { s, save } = useSettings()
  const sessions = useSessions()
  const [password, setPassword] = useState("")
  // Drawn once both have arrived, so the list does not land late above the
  // cards and push them down.
  if (!s || !sessions.rows) return null
  return (
    <div className="space-y-4">
      <Sessions rows={sessions.rows} reload={sessions.load} />

      <Card className="gap-4 p-5">
        <div>
          <h3 className="text-sm font-medium">{tr("登录密码")}</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {tr("修改后其它设备登录立即失效，当前设备不受影响。")}
          </p>
        </div>
        <Field label={tr("新密码")} hint={tr("至少 12 位")}>
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </Field>
        <div>
          <Button
            size="sm"
            disabled={password.length < 12}
            // Every other session ends with the change, so the list is read again.
            onClick={() => save({ admin_password: password }, tr("密码已修改")).then((ok) => { if (ok) { setPassword(""); sessions.load() } })}
          >
            {tr("修改密码")}
          </Button>
        </div>
      </Card>
    </div>
  )
}
