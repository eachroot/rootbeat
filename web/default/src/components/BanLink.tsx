import { useEffect } from "react"
import { useLanguage } from "@/i18n"
import type { Node } from "@/lib/api"
import { banLabel, dismissBans, showBans } from "../../../shared/bans.ts"

export function BanLink({ node }: { node: Node }) {
  const lang = useLanguage()
  const { id, name, ssh_bans: summary } = node
  const admin = "hostname" in node
  useEffect(() => () => dismissBans(id), [id, name, summary?.rev, admin])
  if (!summary || !node.online) return null
  return (
    <button type="button" className="rb-ban-link" aria-haspopup="dialog"
      onClick={() => showBans(id, name, summary.rev, admin)}>
      {banLabel(summary.total, lang.locale)}
    </button>
  )
}
