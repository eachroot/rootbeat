import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

type Props = {
  label: ReactNode
  pct: number | null
  foot: ReactNode
  empty?: ReactNode
  warnAt?: number
}

/**
 * Compact full-width horizontal metric row: label on the left, raw value and
 * percentage on the right, hairline progress bar underneath.
 */
export function Meter({ label, pct, foot, empty = "—", warnAt }: Props) {
  // null means the metric has no ceiling to fill, so the bar stays empty rather
  // than reporting 0%. What replaces the percentage depends on the reason:
  // unknown for a node with no metrics, ∞ for a plan with no limit. The bar stops
  // at full while the figure does not, so a plan past its quota reads 209%.
  const filled = pct === null ? 0 : Math.min(100, Math.max(0, pct))
  const hot = pct !== null && warnAt !== undefined && pct >= warnAt
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="shrink-0 text-muted-foreground">{label}</span>
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="tnum truncate text-[11px] text-muted-foreground">{foot}</span>
          <span className={cn("tnum w-9 shrink-0 text-right font-semibold", hot ? "text-warn" : "text-foreground")}>
            {pct === null ? empty : `${pct < 10 ? pct.toFixed(1) : pct.toFixed(0)}%`}
          </span>
        </div>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
        {/* Moved rather than resized: a width transition lays the whole page out
            again on every animation frame of its half second, which with four
            bars to a card would cost the list 365 ms per frame against 57 at 200
            nodes in desktop Chromium. Shifted left by what it lacks, the
            full-width bar keeps its rounded end, and the track's rounding clips
            the start as before. Hidden when empty, where the edge it is moved
            out past would otherwise antialias into a sliver; visibility is
            transitioned too, so the hiding waits for the slide to finish. */}
        <div
          className={cn(
            "h-full rounded-full transition-[transform,visibility] duration-500",
            hot ? "bg-warn" : "bg-primary",
            filled === 0 && "invisible",
          )}
          style={{ transform: `translateX(${filled - 100}%)` }}
        />
      </div>
    </div>
  )
}
