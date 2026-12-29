import { getLanguage, subscribeLanguage } from "./locale.ts"
import "./bans.css"

export type BanSummary = { total: number, rev: string }
type Snapshot = BanSummary & { recent: number, unknown: number, rows: [string, number][] }

export function banLabel(total: number, locale: string) {
  return (locale === "zh-CN" ? "黑名单" : "Bans") + " · " + total
}

let active: { id: number, close: () => void } | undefined
export function dismissBans(id: number) {
  if (active?.id === id) active.close()
}

// The status themes and the admin list use the same short-lived, on-demand view.
// Never put an address in markup, a URL, browser storage or the node stream.
export function showBans(id: number, name: string, rev: string, admin: boolean) {
  active?.close()
  const locale = getLanguage().locale
  const t = (zh: string, en: string) => locale === "zh-CN" ? zh : en
  const request = new AbortController()
  const modal = document.createElement("dialog")
  modal.className = "rb-jail"
  modal.setAttribute("aria-labelledby", "rb-jail-name")
  const close = () => {
    if (request.signal.aborted) return
    request.abort()
    unsubscribe()
    modal.close()
    modal.remove()
    active = undefined
  }
  const unsubscribe = subscribeLanguage(close)
  active = { id, close }
  modal.onclose = close
  document.addEventListener("visibilitychange", close, { signal: request.signal })
  function el<K extends keyof HTMLElementTagNameMap>(host: HTMLElement, tag: K, text = "") {
    const child = document.createElement(tag)
    child.textContent = text
    host.appendChild(child)
    return child
  }
  function button(host: HTMLElement, text: string, action: () => void) {
    const b = el(host, "button", text)
    b.type = "button"
    b.onclick = action
    return b
  }
  const header = el(modal, "header")
  el(header, "strong", name + t(" · 黑名单", " · Bans")).id = "rb-jail-name"
  button(header, t("关闭", "Close"), close)
  const content = el(modal, "section")
  content.setAttribute("aria-live", "polite")
  document.body.appendChild(modal)
  modal.showModal()

  function render(data: Snapshot, full: boolean) {
    content.replaceChildren()
    if (!data.total) {
      el(content, "p", t("目前没有封禁的 IP。", "No IPs are currently banned."))
      return
    }
    el(content, "p", t("当前封禁 ", "Active bans ") + data.total +
      (data.unknown ? t(" · 部分时间未知", " · Some timestamps unavailable") :
        t(" · 其中近 24 小时新增 ", " · Added in the last 24h ") + data.recent))
    if (!full) el(content, "small", t("最近封禁的 IP 已脱敏，最多显示 4 条", "Up to 4 recent bans, IPs masked"))
    const search = full && data.total > 1 ? el(content, "input") : undefined
    const list = el(content, "ul")
    const nav = el(content, "footer")
    const date = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" })
    function page(start: number) {
      const q = search?.value.trim().toLowerCase()
      const rows = q ? data.rows.filter(([ip]) => ip.toLowerCase().includes(q)) : data.rows
      list.replaceChildren()
      nav.replaceChildren()
      if (!rows.length) el(list, "li", t("没有匹配的 IP", "No matching IPs"))
      for (const [ip, at] of rows.slice(start, start + 25)) {
        const item = el(list, "li")
        el(item, "code", ip)
        el(item, "time", at ? date.format(at * 1000) : "—")
      }
      list.scrollTop = 0
      if (full && rows.length > 25) {
        button(nav, t("上一页", "Previous"), () => page(start - 25)).disabled = start === 0
        el(nav, "span", (start / 25 + 1) + " / " + Math.ceil(rows.length / 25))
        button(nav, t("下一页", "Next"), () => page(start + 25)).disabled = start + 25 >= rows.length
      }
      if (!full && admin) button(nav, t("查看完整 IP", "View full IPs"), () => void load(true))
    }
    if (search) {
      search.type = "search"
      search.placeholder = t("搜索 IP", "Filter by IP")
      search.setAttribute("aria-label", search.placeholder)
      search.autocomplete = "off"
      search.spellcheck = false
      search.oninput = () => page(0)
    }
    page(0)
  }
  async function load(full: boolean) {
    content.textContent = t("读取中…", "Loading…")
    try {
      const res = await fetch("/api/nodes/" + id + "/ssh-bans" + (full ? "/full" : ""), {
        cache: "no-store", signal: request.signal, credentials: "same-origin",
      })
      if (!res.ok) throw new Error()
      const data: Snapshot = await res.json()
      if (data.rev !== rev) throw new Error()
      if (!request.signal.aborted) render(data, full)
    } catch {
      if (!request.signal.aborted) content.textContent = t("列表暂不可用，请重新打开。", "List unavailable. Reopen to refresh.")
    }
  }
  void load(false)
}
