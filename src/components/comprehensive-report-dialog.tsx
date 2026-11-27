"use client"

import { useEffect, useId, useMemo, useState } from "react"
import { Check, Copy, FileText, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { REPORT_TIME_ZONE } from "@/lib/behaviour-report"
import { REPORT_CHAR_LIMIT, buildComprehensiveReport, type PairLookup } from "@/lib/comprehensive-report"
import { loadTokenPairs } from "@/lib/token-pairs"
import type { PoolView, Trade } from "@/lib/types"

type Props = {
  open: boolean
  onClose: () => void
  pool: PoolView
  trades: Trade[]
  timeZone?: string
}

export function ComprehensiveReportDialog({
  open,
  onClose,
  pool,
  trades,
  timeZone = REPORT_TIME_ZONE,
}: Props) {
  const titleId = useId()
  const [copied, setCopied] = useState(false)
  const [lookup, setLookup] = useState<PairLookup>({ status: "loading", pairs: [] })

  useEffect(() => {
    if (!open) return
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, onClose])

  useEffect(() => {
    if (!open) {
      setCopied(false)
      return
    }
    let cancelled = false
    setLookup({ status: "loading", pairs: [] })
    loadTokenPairs(pool.chainId, pool.baseAddress)
      .then((pairs) => {
        if (!cancelled) setLookup({ status: "ready", pairs })
      })
      .catch(() => {
        if (!cancelled) setLookup({ status: "unavailable", pairs: [] })
      })
    return () => {
      cancelled = true
    }
  }, [open, pool.chainId, pool.baseAddress])

  const text = useMemo(() => {
    if (!open) return ""
    return buildComprehensiveReport(trades, pool, lookup, timeZone)
  }, [open, trades, pool, lookup, timeZone])

  async function copyReport() {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[min(44rem,92vh)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-card shadow-xl ring-1 ring-foreground/10"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 id={titleId} className="flex items-center gap-2 text-base font-semibold tracking-tight">
              <FileText className="size-4 shrink-0 text-primary" aria-hidden />
              Comprehensive report
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {pool.baseSymbol} / {pool.quoteSymbol} · {pool.dex}
              {text
                ? ` · ${text.length.toLocaleString("en-US")} / ${REPORT_CHAR_LIMIT.toLocaleString("en-US")} characters`
                : ""}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1.5"
              disabled={!text}
              onClick={() => void copyReport()}
              title="Copy the report"
            >
              {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
              {copied ? "Copied" : "Copy"}
            </Button>
            <Button type="button" size="icon" variant="ghost" aria-label="Close report" onClick={onClose}>
              <X className="size-4" />
            </Button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {!text ? (
            <p className="text-sm text-muted-foreground">Load swaps first, then generate a report.</p>
          ) : (
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">{text}</p>
          )}
        </div>

        <div className="flex justify-end border-t border-border px-4 py-3 sm:px-5">
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  )
}
