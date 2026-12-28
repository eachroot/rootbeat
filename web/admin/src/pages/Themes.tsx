import { tr } from "@/i18n"
import { useEffect, useState } from "react"
import { SlidersHorizontal } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"

import { Field, OptionRow, TEXT_BOX } from "@/components/common"
import { api, type ConfigField, configFields, configForm, configOverrides, configSections, configValues, fits } from "@/lib/api"

type Theme = {
  name: string
  short: string
  description: string
  version: string
  author: string
  url: string
  selected: boolean
  // 内置主题在二进制里，没有目录可删。装上一份同名的会顶替它，那一份就是普通
  // 主题，删掉之后内置的重新顶上。
  builtin: boolean
  // theme.json 里声明的设置表单，原样转过来，由 configFields 挑出能画的字段。
  config?: unknown
  // 主题包是否带 preview.png，由 hub 告知，卡片的高度一次排定，不因图片晚到而改变。
  preview: boolean
}

// 主题在 theme.json 里声明的设置。hub 只存与默认值不同的项，其余由主题用自己的默认值补上，
// 所以主题作者日后改了某个默认值，没动过这一项的站点会跟着变。
//
// 字段不多时是一列；多了改成宽对话框：按分组标题分节，左侧切换，右侧两列，
// 否则几十项排成一条细长的列表。有改动的节在导航上带一个点。
function ThemeSettings({ theme, saved, onClose }: {
  theme: Theme
  saved: Record<string, unknown>
  onClose: () => void
}) {
  const form = configForm(theme.config)
  const fields = form.filter((entry): entry is ConfigField => entry.type !== "title")
  const sections = configSections(form)
  const large = fields.length > 6
  const paged = large && sections.length > 1
  const [current, setCurrent] = useState(0)
  const [values, setValues] = useState(() => configValues(fields, saved))
  // What the save builds on. Keys the form does not declare are kept, except
  // after 恢复默认: that also clears them, the only way from the panel to drop
  // a value, publicly readable, left by a field the theme has since removed.
  const [base, setBase] = useState(saved)
  const [saving, setSaving] = useState(false)
  const set = (key: string, value: unknown) => setValues((old) => ({ ...old, [key]: value }))
  const label = (field: ConfigField) => field.label ? tr(field.label) : field.key
  // A number box holds its text while being edited; an empty one holds no
  // number, where Number("") would read as 0.
  const typed = (f: ConfigField) =>
    f.type !== "number" ? values[f.key] : values[f.key] === "" ? NaN : Number(values[f.key])
  const differs = (f: ConfigField) => typed(f) !== f.default

  async function save(e: React.FormEvent) {
    e.preventDefault()
    // The browser checks required/min/max only on the boxes on screen; a
    // section switched away from is no longer rendered, so its numbers are
    // checked here and the offending one brought back into view.
    const invalid = fields.find((f) => f.type === "number" && !fits(f, typed(f)))
    if (invalid) {
      setCurrent(Math.max(0, sections.findIndex((section) => section.fields.includes(invalid))))
      const range =
        invalid.min !== undefined && invalid.max !== undefined ? tr("{0}–{1} 之间的", invalid.min, invalid.max)
        : invalid.min !== undefined ? tr("不小于 {0} 的", invalid.min)
        : invalid.max !== undefined ? tr("不大于 {0} 的", invalid.max) : ""
      return toast.error(tr("「{0}」要填{1}数字", label(invalid), range))
    }
    setSaving(true)
    try {
      await api(`/themes/${theme.short}/config`, {
        method: "PUT",
        body: JSON.stringify(configOverrides(fields, base, Object.fromEntries(fields.map((f) => [f.key, typed(f)])))),
      })
      toast.success(tr("主题设置已保存，公开页刷新后生效"))
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const input = (field: ConfigField) =>
    field.type === "boolean" ? (
      <OptionRow key={field.key} title={label(field)} hint={field.help && tr(field.help)} toggle>
        <Switch checked={values[field.key] as boolean} onCheckedChange={(v) => set(field.key, v)} />
      </OptionRow>
    ) : (
      <Field key={field.key} label={label(field)} hint={field.help && tr(field.help)} className={large && field.type === "text" ? "sm:col-span-2" : ""}>
        {field.type === "text" ? (
          <textarea
            rows={4}
            className={`${TEXT_BOX} text-sm`}
            value={values[field.key] as string}
            onChange={(e) => set(field.key, e.target.value)}
          />
        ) : field.type === "select" ? (
          <Select value={values[field.key] as string} onValueChange={(v) => set(field.key, v)}>
            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent position="popper">
              {field.options!.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label ? tr(o.label) : o.value}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : field.type === "number" ? (
          <Input
            type="number"
            required
            step="any"
            min={field.min}
            max={field.max}
            value={String(values[field.key])}
            onChange={(e) => set(field.key, e.target.value)}
          />
        ) : (
          <Input value={values[field.key] as string} onChange={(e) => set(field.key, e.target.value)} />
        )}
      </Field>
    )

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        className={large ? "flex h-[min(46rem,calc(100dvh-2rem))] flex-col overflow-hidden sm:max-w-4xl" : "sm:max-w-lg"}
      >
        <DialogHeader>
          <DialogTitle>{tr(theme.name)} {tr("设置")}</DialogTitle>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col gap-4" onSubmit={save}>
          <div className="flex min-h-0 flex-1 flex-col gap-4 sm:flex-row">
            {paged && (
              <nav className="-mx-1 flex shrink-0 gap-1 overflow-x-auto px-1 pb-1 sm:mx-0 sm:w-48 sm:flex-col sm:overflow-y-auto sm:px-0">
                {sections.map((section, index) => (
                  <button
                    key={index}
                    type="button"
                    aria-current={index === current}
                    onClick={() => setCurrent(index)}
                    className={`flex shrink-0 items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm transition-colors ${
                      index === current ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    }`}
                  >
                    <span className="whitespace-nowrap sm:whitespace-normal">{tr(section.label)}</span>
                    {section.fields.some(differs) && (
                      <span className="ml-auto size-1.5 shrink-0 rounded-full bg-primary" title={tr("有改动")} />
                    )}
                  </button>
                ))}
              </nav>
            )}
            {/* The scrollbar's width stays reserved, as a page of fields
                taller than the dialog is picked or left. */}
            <div className={`min-h-0 flex-1 ${large ? "overflow-y-auto pr-1 [scrollbar-gutter:stable]" : ""}`}>
              <div className={`grid items-start gap-4 ${large ? "sm:grid-cols-2" : ""}`}>
                {paged
                  ? sections[current].fields.map(input)
                  : form.map((entry, index) =>
                      entry.type === "title" ? (
                        <h3 key={`title-${index}`} className={`pt-2 text-sm font-semibold first:pt-0 ${large ? "sm:col-span-2" : ""}`}>
                          {tr(entry.label)}
                        </h3>
                      ) : (
                        input(entry)
                      ),
                    )}
              </div>
            </div>
          </div>
          {/* One row on a phone as well: stacked, the three buttons would take a
              third of the height the fields have. */}
          <DialogFooter className="flex-row items-center border-t pt-4">
            <Button
              type="button"
              variant="ghost"
              className="mr-auto"
              onClick={() => {
                setValues(Object.fromEntries(fields.map((f) => [f.key, f.default])))
                setBase({})
              }}
            >
              {paged ? tr("全部恢复默认") : tr("恢复默认")}
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>{tr("取消")}</Button>
            <Button type="submit" disabled={saving}>{tr("保存")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function Themes() {
  const [themes, setThemes] = useState<Theme[]>([])
  const [editing, setEditing] = useState<{ theme: Theme; saved: Record<string, unknown> }>()
  const [pending, setPending] = useState(false)
  useEffect(() => {
    api<{ themes: Theme[] }>("/themes").then(r => setThemes(r.themes)).catch(() => toast.error(tr("读取主题失败")))
  }, [])
  async function enable(theme: Theme) {
    setPending(true)
    try {
      await api("/settings", { method: "PUT", body: JSON.stringify({ theme: theme.short }) })
      setThemes(list => list.map(t => ({ ...t, selected: t.short === theme.short })))
      toast.success(tr("主题已切换，刷新状态页即可查看"))
    } catch (e) { toast.error((e as Error).message) }
    finally { setPending(false) }
  }
  async function configure(theme: Theme) {
    setPending(true)
    try {
      const saved = await api<Record<string, unknown>>(`/themes/${theme.short}/config`)
      setEditing({ theme, saved })
    } catch { toast.error(tr("读取主题配置失败")) }
    finally { setPending(false) }
  }
  return (
    <div className="space-y-4">
      {themes.map(theme => (
        <Card key={theme.short} className="gap-4 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-medium">{tr(theme.name)}</h3>
            <Badge variant="secondary">{tr("内置")}</Badge>
            {theme.selected && <Badge>{tr("使用中")}</Badge>}
            <span className="text-xs text-muted-foreground">v{theme.version} · {theme.author}</span>
          </div>
          <p className="text-sm text-muted-foreground">{tr(theme.description)}</p>
          <div className="flex flex-wrap items-center gap-2">
            {!theme.selected && <Button size="sm" disabled={pending} onClick={() => enable(theme)}>{tr("启用")}</Button>}
            {configFields(theme.config).length > 0 && (
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => configure(theme)}>
                <SlidersHorizontal /> {tr("主题设置")}
              </Button>
            )}
          </div>
        </Card>
      ))}
      {editing && <ThemeSettings {...editing} onClose={() => setEditing(undefined)} />}
    </div>
  )
}
