import { Languages } from "lucide-react"
import { tr, useLanguage } from "@/i18n"
import { setLanguage } from "../../../shared/locale.ts"
import "../../../shared/language.css"

export function LanguagePicker() {
  const { locale, preference } = useLanguage()
  return (
    <label className="language-picker" title={tr("语言")}>
      <Languages size={16} aria-hidden="true" />
      <span aria-hidden="true">{locale === "zh-CN" ? "中" : "EN"}</span>
      <select aria-label={tr("语言")} value={preference} onChange={e => setLanguage(e.target.value)}>
        <option value="auto">{tr("跟随浏览器")}</option>
        <option value="zh">简体中文</option>
        <option value="en">English</option>
      </select>
    </label>
  )
}
