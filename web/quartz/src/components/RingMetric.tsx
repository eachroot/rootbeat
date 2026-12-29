import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

type Props = {
  label: ReactNode
  pct: number | null
  sub: ReactNode
  warnAt?: number
  accentClass?: string
}

const R = 17
const C = 2 * Math.PI * R

export function RingMetric({ label, pct, sub, warnAt, accentClass = "text-chart-1" }: Props) {
  const clamped = pct === null ? 0 : Math.min(100, Math.max(0, pct))
  const hot = pct !== null && warnAt !== undefined && pct >= warnAt
  const offset = C * (1 - clamped / 100)
  return (
    <div className="flex min-w-0 flex-col items-center text-center">
      <div className="relative grid size-12 place-items-center">
        <svg viewBox="0 0 42 42" className="size-12 -rotate-90" aria-hidden>
          <circle
            cx="21"
            cy="21"
            r={R}
            fill="none"
            stroke="currentColor"
            strokeWidth="3.2"
            className="text-muted"
          />
          {pct !== null && (
            <circle
              cx="21"
              cy="21"
              r={R}
              fill="none"
              stroke="currentColor"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={offset}
              className={cn(
                "transition-[stroke-dashoffset] duration-500 ease-out",
                hot ? "text-warn" : accentClass,
              )}
            />
          )}
        </svg>
        <span className={cn("tnum absolute text-[11px] font-semibold tracking-tight", hot ? "text-warn" : "text-foreground")}>
          {pct === null ? "—" : `${pct < 10 ? pct.toFixed(1) : Math.round(pct)}%`}
        </span>
      </div>
      <div className="mt-2 truncate text-xs font-medium text-foreground">{label}</div>
      <div className="tnum mt-0.5 w-full truncate text-[11px] text-muted-foreground">{sub}</div>
    </div>
  )
}
