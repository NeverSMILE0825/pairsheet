import { formatDuration, formatReportNumber, formatReportTime, formatReportUsd, REPORT_TIME_ZONE } from "./behaviour-report"
import { shortAddress } from "./format"
import { toAddressLabel } from "./to-profit"
import type { RelatedPair } from "./token-pairs"
import type { PoolView, Trade } from "./types"

/** Clipboard text for one indicator stays within this many characters. */
export const REPORT_CHAR_LIMIT = 5000

export type PairLookup = {
  status: "loading" | "ready" | "unavailable"
  pairs: RelatedPair[]
}

export type TokenReport = {
  id: "mcap" | "pool" | "holders" | "flow" | "exchange" | "pairs"
  title: string
  text: string
}

type Point = { t: number; v: number; iso: string }

function num(value: string | null | undefined): number | null {
  if (value == null || value.trim() === "") return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function capReport(text: string): string {
  const trimmed = text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim()
  if (trimmed.length <= REPORT_CHAR_LIMIT) return trimmed
  const cut = trimmed.slice(0, REPORT_CHAR_LIMIT)
  const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"))
  if (sentence >= Math.floor(REPORT_CHAR_LIMIT * 0.6)) return cut.slice(0, sentence + 1).trim()
  return cut.trim()
}

function sortByTime(trades: Trade[]): Trade[] {
  return [...trades].sort((a, b) => {
    const ta = Date.parse(a.timestamp)
    const tb = Date.parse(b.timestamp)
    if (ta !== tb) return ta - tb
    return a.logIndex - b.logIndex
  })
}

function series(trades: Trade[], pick: (trade: Trade) => number | null, acceptZero = false): Point[] {
  const out: Point[] = []
  for (const trade of sortByTime(trades)) {
    const t = Date.parse(trade.timestamp)
    const v = pick(trade)
    if (!Number.isFinite(t) || v == null || !Number.isFinite(v)) continue
    if (v < 0) continue
    if (v === 0 && !acceptZero) continue
    out.push({ t, v, iso: new Date(t).toISOString() })
  }
  return out
}

function usdCompact(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "n/a"
  const abs = Math.abs(value)
  if (abs >= 1_000_000_000) return `$${formatReportNumber(value / 1_000_000_000)}B`
  if (abs >= 1_000_000) return `$${formatReportNumber(value / 1_000_000)}M`
  if (abs >= 1_000) return `$${formatReportNumber(value / 1_000)}K`
  return formatReportUsd(value)
}

function signedPct(from: number, to: number): string {
  if (!(from > 0)) return "n/a"
  const pct = ((to - from) / from) * 100
  const sign = pct > 0 ? "+" : ""
  return `${sign}${formatReportNumber(pct)}%`
}

function multiple(from: number, to: number): string {
  if (!(from > 0) || !(to >= 0)) return "n/a"
  return `${formatReportNumber(to / from)}×`
}

function signedAmount(value: number): string {
  const body = formatReportNumber(value)
  return value > 0 ? `+${body}` : body
}

function when(point: Point, t0: number, timeZone: string): string {
  return `${formatReportTime(point.iso, timeZone)} (+${formatDuration((point.t - t0) / 1000)} from the first loaded event)`
}

function quoteLabel(symbol: string): string {
  return symbol?.trim() || "quote"
}

function dexName(dexId: string): string {
  const id = dexId.trim()
  if (/uniswap/i.test(id) && /v4/i.test(id)) return "Uniswap V4"
  if (/uniswap/i.test(id) && /v3/i.test(id)) return "Uniswap V3"
  if (/uniswap/i.test(id) && /v2/i.test(id)) return "Uniswap V2"
  if (/uniswap/i.test(id)) return "Uniswap"
  if (!id) return "DEX"
  return id
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

function header(title: string, pool: PoolView): string {
  return `${title} — ${pool.baseSymbol}/${pool.quoteSymbol} on ${pool.dex}`
}

function mcapReport(trades: Trade[], pool: PoolView, t0: number, timeZone: string): string {
  const points = series(trades, (trade) => num(trade.marketCapUsd))
  if (points.length === 0) {
    return capReport(
      `${header("Market cap", pool)}\n\nNo priced market cap is on the loaded tape, so this indicator cannot be read yet.`,
    )
  }
  let peak = points[0]
  for (const point of points) if (point.v > peak.v) peak = point
  const first = points[0]
  const last = points[points.length - 1]
  const span = Math.max(last.t - t0, 1)
  const early = peak.t - t0 <= 30 * 60 * 1000 || (peak.t - t0) / span <= 0.1
  const gaveBack = last.v < peak.v * 0.4
  const nearHigh = last.v >= peak.v * 0.8
  const flat = last.v <= first.v * 1.15 && last.v >= first.v * 0.85 && peak.v <= first.v * 1.25
  const grind = peak.t === last.t && last.v >= first.v * 1.5

  let after = ""
  let trough: Point | null = null
  let rebound: Point | null = null
  for (const point of points) {
    if (point.t <= peak.t) continue
    if (!trough || point.v < trough.v) {
      trough = point
      rebound = null
    } else if (!rebound || point.v > rebound.v) rebound = point
  }
  if (trough && rebound && trough.v <= peak.v * 0.5 && rebound.v >= peak.v * 0.8 && rebound.t > trough.t) {
    after = ` After falling to ${usdCompact(trough.v)}, cap pushed back to ${usdCompact(rebound.v)} at ${when(rebound, t0, timeZone)}.`
  }

  let shape: string
  if (flat) shape = "Cap stayed near its open. The distinctive point is how little it moved."
  else if (grind) shape = "The high is the latest print, so the move on this tape is a grind up rather than a spike."
  else if (early && gaveBack) shape = "The high came early and most of it was given back. That is a launch spike."
  else if (early && nearHigh) shape = "The high came early and the latest print is still close to it."
  else if (gaveBack) shape = "Most of the high is gone by the end of the loaded tape."
  else if (nearHigh && last.v >= first.v * 2) shape = "Cap is still elevated, close to the high, and well above the open."
  else shape = `From open to latest the cap is ${signedPct(first.v, last.v)}, and it sits ${formatReportNumber((last.v / peak.v) * 100)}% of the high.`

  return capReport(
    `${header("Market cap", pool)}\n\n` +
      `Market cap opened at ${usdCompact(first.v)} (${when(first, t0, timeZone)}), reached ${usdCompact(peak.v)} (${when(peak, t0, timeZone)}, ${multiple(first.v, peak.v)} the open), and the latest print is ${usdCompact(last.v)} (${signedPct(peak.v, last.v)} from the high). ` +
      shape +
      after,
  )
}

function poolReport(trades: Trade[], pool: PoolView, t0: number, timeZone: string): string {
  const quote = quoteLabel(pool.quoteSymbol)
  const points = series(trades, (trade) => num(trade.quoteReserve), true)
  if (points.length === 0) {
    return capReport(`${header("Pooled " + quote, pool)}\n\nPooled ${quote} is missing on the loaded tape.`)
  }
  let peak = points[0]
  for (const point of points) if (point.v > peak.v) peak = point
  const first = points[0]
  const last = points[points.length - 1]
  const caps = series(trades, (trade) => num(trade.marketCapUsd))
  let link = ""
  if (caps.length >= 2 && first.v > 0) {
    const capUp = caps[caps.length - 1].v > caps[0].v * 1.15
    const capDown = caps[caps.length - 1].v < caps[0].v * 0.85
    const poolUp = last.v > first.v * 1.15
    const poolDown = last.v < first.v * 0.85
    if (capUp && poolDown) link = ` Market cap rose while pooled ${quote} fell, so the pool got thinner as the cap rose.`
    else if (capDown && poolUp) link = ` Market cap fell while pooled ${quote} rose, so liquidity thickened into a lower cap.`
    else if (capUp && poolUp) link = ` Pooled ${quote} and market cap rose together.`
    else if (capDown && poolDown) link = ` Pooled ${quote} and market cap fell together.`
  }

  let sharp = ""
  let drop = 0
  let at: Point | null = null
  for (let i = 1; i < points.length; i++) {
    const delta = points[i - 1].v - points[i].v
    if (delta > drop) {
      drop = delta
      at = points[i]
    }
  }
  if (at && peak.v > 0 && drop >= peak.v * 0.3) {
    sharp = ` The sharpest drop was ${formatReportNumber(drop)} ${quote} into the print at ${when(at, t0, timeZone)}.`
  }

  const drained = peak.v > 0 && last.v <= peak.v * 0.15
  const level = drained
    ? `The latest pool is ${formatReportNumber(last.v)} ${quote}, about ${formatReportNumber(peak.v > 0 ? (last.v / peak.v) * 100 : 0)}% of the peak. The pool was drained relative to its high.`
    : `The latest pool is ${formatReportNumber(last.v)} ${quote} (${signedPct(first.v, last.v)} from the open, ${formatReportNumber(peak.v > 0 ? (last.v / peak.v) * 100 : 0)}% of the peak).`

  return capReport(
    `${header("Pooled " + quote, pool)}\n\n` +
      `Pooled ${quote} opened at ${formatReportNumber(first.v)} (${when(first, t0, timeZone)}) and peaked at ${formatReportNumber(peak.v)} (${when(peak, t0, timeZone)}). ` +
      level +
      sharp +
      link,
  )
}

function holdersReport(trades: Trade[], pool: PoolView, t0: number, timeZone: string): string {
  const points = series(trades, (trade) => (trade.holders != null && trade.holders > 0 ? trade.holders : null))
  if (points.length === 0) {
    return capReport(
      `${header("Holders", pool)}\n\nHolders are empty on this tape. Turn on Look up Holders and load again to read whether wallets grew with the cap or against it.`,
    )
  }
  let peak = points[0]
  for (const point of points) if (point.v > peak.v) peak = point
  const first = points[0]
  const last = points[points.length - 1]
  const caps = series(trades, (trade) => num(trade.marketCapUsd))
  const holderUp = last.v > first.v * 1.15
  const holderDown = last.v < first.v * 0.85
  let link = "Holder count and market cap did not have enough priced rows to compare."
  if (caps.length >= 2) {
    const capUp = caps[caps.length - 1].v > caps[0].v * 1.15
    const capDown = caps[caps.length - 1].v < caps[0].v * 0.85
    if (holderUp && capDown) link = "Wallets kept growing while market cap fell. That split is the distinctive holder signal."
    else if (holderDown && capUp) link = "Wallets shrank while market cap rose."
    else if (holderUp && capUp) link = "Holders and market cap rose together."
    else if (holderDown && capDown) link = "Holders left as market cap fell."
    else if (!holderUp && !holderDown) link = "Holder count stayed in a tight band while price moved."
    else link = `Holders ended ${signedPct(first.v, last.v)} from the first counted row.`
  }
  return capReport(
    `${header("Holders", pool)}\n\n` +
      `Holders opened at ${formatReportNumber(first.v)} (${when(first, t0, timeZone)}), peaked at ${formatReportNumber(peak.v)} (${when(peak, t0, timeZone)}), and the latest count is ${formatReportNumber(last.v)} (${signedPct(first.v, last.v)} from the open). ` +
      link,
  )
}

function flowReport(trades: Trade[], pool: PoolView, t0: number, timeZone: string): string {
  const quote = quoteLabel(pool.quoteSymbol)
  const swaps = sortByTime(trades).filter((trade) => trade.type === "BUY" || trade.type === "SELL")
  if (swaps.length === 0) {
    return capReport(`${header("Buy / sell", pool)}\n\nThe loaded tape has no buys or sells.`)
  }
  const buys = swaps.filter((trade) => trade.type === "BUY")
  const sells = swaps.filter((trade) => trade.type === "SELL")
  const sum = (rows: Trade[]) => rows.reduce((total, trade) => total + (num(trade.quoteAmount) ?? 0), 0)
  const buyQ = sum(buys)
  const sellQ = sum(sells)
  const net = buyQ - sellQ
  const gross = buyQ + sellQ
  const balanced = gross > 0 && Math.abs(net) <= gross * 0.15
  const flowWord = balanced ? "balanced" : net >= 0 ? "net buying" : "net selling"
  const caps = series(trades, (trade) => num(trade.marketCapUsd))
  const peakPoint = caps.length ? caps.reduce((best, point) => (point.v > best.v ? point : best)) : null
  let split = ""
  if (
    peakPoint &&
    swaps.some((trade) => Date.parse(trade.timestamp) > peakPoint.t) &&
    swaps.some((trade) => Date.parse(trade.timestamp) <= peakPoint.t)
  ) {
    const before = swaps.filter((trade) => Date.parse(trade.timestamp) <= peakPoint.t)
    const after = swaps.filter((trade) => Date.parse(trade.timestamp) > peakPoint.t)
    const beforeNet = sum(before.filter((trade) => trade.type === "BUY")) - sum(before.filter((trade) => trade.type === "SELL"))
    const afterNet = sum(after.filter((trade) => trade.type === "BUY")) - sum(after.filter((trade) => trade.type === "SELL"))
    const flipped = beforeNet > 0 && afterNet < 0
    split = flipped
      ? ` Before the market-cap high, net flow was ${signedAmount(beforeNet)} ${quote}. After the high it flipped to ${signedAmount(afterNet)} ${quote}. Selling took over once the cap peaked.`
      : ` Before the market-cap high, net flow was ${signedAmount(beforeNet)} ${quote}. After the high it was ${signedAmount(afterNet)} ${quote}.`
  }

  const sellSizes = sells.map((trade) => num(trade.quoteAmount)).filter((value): value is number => value != null && value > 0)
  sellSizes.sort((a, b) => a - b)
  let outlier = ""
  if (sellSizes.length >= 4) {
    const med = sellSizes[Math.floor((sellSizes.length - 1) / 2)]
    const max = sellSizes[sellSizes.length - 1]
    if (med > 0 && max >= med * 4) {
      outlier = ` The largest sell was ${formatReportNumber(max)} ${quote}, about ${formatReportNumber(max / med)}× the typical sell.`
    }
  }

  let quiet = ""
  let longest = 0
  let quietStart = ""
  let quietEnd = ""
  for (let i = 1; i < swaps.length; i++) {
    const gap = (Date.parse(swaps[i].timestamp) - Date.parse(swaps[i - 1].timestamp)) / 1000
    if (gap > longest) {
      longest = gap
      quietStart = swaps[i - 1].timestamp
      quietEnd = swaps[i].timestamp
    }
  }
  if (longest >= 30 * 60) {
    quiet = ` The longest quiet stretch was ${formatDuration(longest)}, from ${formatReportTime(quietStart, timeZone)} to ${formatReportTime(quietEnd, timeZone)}.`
  }

  const marked = swaps.filter((trade) => trade.dextoolsBot === true || trade.dextoolsBot === false)
  let bots = ""
  if (marked.length > 0) {
    const botCount = marked.filter((trade) => trade.dextoolsBot === true).length
    const share = (botCount / marked.length) * 100
    bots =
      share >= 50
        ? ` Bot / Smart contract swaps are the majority (${formatReportNumber(botCount)} of ${formatReportNumber(marked.length)}, ${formatReportNumber(share)}%).`
        : share >= 15
          ? ` Bot / Smart contract marks are a real slice of the tape (${formatReportNumber(botCount)} of ${formatReportNumber(marked.length)}, ${formatReportNumber(share)}%).`
          : ` Bot / Smart contract marks are rare here (${formatReportNumber(botCount)} of ${formatReportNumber(marked.length)}).`
  }

  return capReport(
    `${header("Buy / sell", pool)}\n\n` +
      `${formatReportNumber(buys.length)} buys brought in ${formatReportNumber(buyQ)} ${quote} and ${formatReportNumber(sells.length)} sells took out ${formatReportNumber(sellQ)} ${quote}. ` +
      `Net flow is ${signedAmount(net)} ${quote} (${flowWord}).` +
      split +
      outlier +
      quiet +
      bots,
  )
}

function exchangeReport(trades: Trade[], pool: PoolView): string {
  const swaps = trades.filter((trade) => trade.type === "BUY" || trade.type === "SELL")
  const counts = new Map<string, number>()
  for (const trade of swaps) {
    const label = toAddressLabel(trade.router)
    if (label === "Unknown") continue
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1])
  const known = ranked.reduce((total, [, count]) => total + count, 0)
  let path = "Transaction To addresses were not stored on these swaps, so the path is the pool DEX itself."
  if (known > 0 && ranked.length > 0) {
    const [topLabel, topCount] = ranked[0]
    const share = (topCount / known) * 100
    path =
      share >= 70
        ? `${formatReportNumber(share)}% of swaps with a known To address (${formatReportNumber(topCount)} of ${formatReportNumber(known)}) went through ${topLabel}.`
        : `Swaps were spread across ${formatReportNumber(ranked.length)} contracts. The busiest was ${topLabel} at ${formatReportNumber(share)}% (${formatReportNumber(topCount)} of ${formatReportNumber(known)}).`
    if (ranked.length > 1 && share >= 70) {
      path += ` Next was ${ranked[1][0]} (${formatReportNumber(ranked[1][1])} swaps).`
    }
  }
  const created = pool.createdAt ? ` Pool created ${formatReportTime(pool.createdAt)}.` : ""
  return capReport(
    `${header("Exchange", pool)}\n\n` +
      `This tape is ${pool.baseSymbol}/${pool.quoteSymbol} on ${pool.dex}, ${pool.chainName}, pair ${shortAddress(pool.address)}.` +
      created +
      ` ${path}`,
  )
}

function samePair(pair: RelatedPair, pool: PoolView): boolean {
  return pair.pairAddress.toLowerCase() === pool.address.toLowerCase()
}

function pairsReport(pool: PoolView, lookup: PairLookup): string {
  const title = header("Other pools of this contract", pool)
  if (lookup.status === "loading") {
    return capReport(`${title}\n\nOther pools for contract ${pool.baseAddress} are still loading.`)
  }
  if (lookup.status === "unavailable") {
    return capReport(
      `${title}\n\nDexScreener did not return pools for contract ${pool.baseAddress}. The relationship to other pairs of this CA could not be read.`,
    )
  }
  const pairs = lookup.pairs
  if (pairs.length === 0) {
    return capReport(`${title}\n\nNo indexed pool was found for contract ${pool.baseAddress}.`)
  }
  const here = pairs.find((pair) => samePair(pair, pool)) ?? null
  const others = pairs.filter((pair) => !samePair(pair, pool))
  const totalLiq = pairs.reduce((sum, pair) => sum + (pair.liquidityUsd ?? 0), 0)
  const hereLiq = here?.liquidityUsd ?? null
  const share = hereLiq != null && totalLiq > 0 ? (hereLiq / totalLiq) * 100 : null
  const deeper = others.find((pair) => (pair.liquidityUsd ?? 0) > (hereLiq ?? 0))
  let role: string
  if (!here) {
    role = `The loaded pair ${shortAddress(pool.address)} is not in the indexed set. ${formatReportNumber(pairs.length)} other pools were returned for ${pool.baseAddress}.`
  } else if (others.length === 0) {
    role = `Contract ${pool.baseAddress} has one indexed pool: this ${here.baseSymbol}/${here.quoteSymbol} market on ${dexName(here.dexId)} with ${usdCompact(here.liquidityUsd)} liquidity.`
  } else if (deeper) {
    const side = deeper.tokenIsQuote ? `${deeper.baseSymbol}/${deeper.quoteSymbol} (this token is the quote)` : `${deeper.baseSymbol}/${deeper.quoteSymbol}`
    role = `Contract ${pool.baseAddress} trades in more than one pool, and this pair is a side pool. ${side} on ${dexName(deeper.dexId)} is deeper at ${usdCompact(deeper.liquidityUsd)} liquidity, versus ${usdCompact(hereLiq)} here${share != null ? ` (${formatReportNumber(share)}% of indexed liquidity)` : ""}.`
  } else {
    role = `This ${here.baseSymbol}/${here.quoteSymbol} pool on ${dexName(here.dexId)} is the deepest indexed market for ${pool.baseAddress}, with ${usdCompact(hereLiq)} liquidity${share != null ? ` (${formatReportNumber(share)}% of ${usdCompact(totalLiq)} across ${formatReportNumber(pairs.length)} pools)` : ""}.`
  }

  const listed = others.slice(0, 5)
  const lines = listed.map((pair) => {
    const side = pair.tokenIsQuote ? `${pair.baseSymbol}/${pair.quoteSymbol}, token is quote` : `${pair.baseSymbol}/${pair.quoteSymbol}`
    const vol = pair.volumeH24 != null ? `, 24h volume ${usdCompact(pair.volumeH24)}` : ""
    return `${side} on ${dexName(pair.dexId)} (${pair.chainId || pool.chainName}), ${usdCompact(pair.liquidityUsd)} liquidity${vol}, pair ${shortAddress(pair.pairAddress)}.`
  })
  const extra = others.length > listed.length ? ` ${formatReportNumber(others.length - listed.length)} more indexed pools are not listed here.` : ""
  const truncated = pairs.length >= 30 ? " DexScreener returned 30 pools, so quieter markets may be missing from this list." : ""
  const body = lines.length ? ` Other pools: ${lines.join(" ")}` : ""
  return capReport(`${title}\n\n${role}${body}${extra}${truncated}`)
}

/**
 * One short report per indicator. Each text is at most {@link REPORT_CHAR_LIMIT} characters.
 * Figures describe what is distinctive on this tape, using the full load (filters do not apply).
 */
export function buildComprehensiveReports(
  trades: Trade[],
  pool: PoolView,
  lookup: PairLookup,
  timeZone = REPORT_TIME_ZONE,
): TokenReport[] {
  const timed = trades.filter((trade) => Number.isFinite(Date.parse(trade.timestamp)))
  const t0 = timed.length ? Math.min(...timed.map((trade) => Date.parse(trade.timestamp))) : Date.now()
  return [
    { id: "mcap", title: "Market cap", text: mcapReport(timed, pool, t0, timeZone) },
    { id: "pool", title: `Pooled ${quoteLabel(pool.quoteSymbol)}`, text: poolReport(timed, pool, t0, timeZone) },
    { id: "holders", title: "Holders", text: holdersReport(timed, pool, t0, timeZone) },
    { id: "flow", title: "Buy / sell", text: flowReport(timed, pool, t0, timeZone) },
    { id: "exchange", title: "Exchange", text: exchangeReport(timed, pool) },
    { id: "pairs", title: "Same contract", text: pairsReport(pool, lookup) },
  ]
}
