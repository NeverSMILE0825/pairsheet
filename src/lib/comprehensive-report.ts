import { formatReportNumber, formatReportUsd, REPORT_TIME_ZONE } from "./behaviour-report"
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

function series(trades: Trade[], read: (trade: Trade) => number | null, acceptZero = false): Point[] {
  const out: Point[] = []
  for (const trade of sortByTime(trades)) {
    const t = Date.parse(trade.timestamp)
    const v = read(trade)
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

function pick(voice: number, options: readonly string[]): string {
  const index = ((voice % options.length) + options.length) % options.length
  return options[index]
}

/** Same token keeps the same voice. A different contract gets a different one. */
export function reportVoice(pool: Pick<PoolView, "chainId" | "baseAddress" | "baseSymbol">): number {
  const key = `${pool.chainId}|${pool.baseAddress}|${pool.baseSymbol}`.toLowerCase()
  let hash = 2166136261
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) % 6
}

function clock(iso: string, timeZone: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short",
  }).format(date)
}

function later(point: Point, t0: number): string {
  const sec = Math.max(0, (point.t - t0) / 1000)
  if (sec < 90) return "right at the start"
  if (sec < 3600) {
    const minutes = Math.max(1, Math.round(sec / 60))
    return minutes === 1 ? "about a minute in" : `about ${minutes} minutes in`
  }
  if (sec < 36 * 3600) {
    const hours = Math.max(1, Math.round(sec / 3600))
    return hours === 1 ? "about an hour in" : `about ${hours} hours in`
  }
  const days = Math.max(1, Math.round(sec / 86400))
  return days === 1 ? "about a day in" : `about ${days} days in`
}

function spokenDuration(sec: number): string {
  if (sec < 90) return "about a minute"
  if (sec < 3600) return `about ${Math.max(1, Math.round(sec / 60))} minutes`
  const hours = Math.floor(sec / 3600)
  const minutes = Math.round((sec % 3600) / 60)
  if (hours < 48) {
    const hourWord = hours === 1 ? "an hour" : `${hours} hours`
    if (minutes < 3) return `about ${hourWord}`
    return `about ${hourWord} and ${minutes} minutes`
  }
  const days = Math.max(1, Math.round(sec / 86400))
  return days === 1 ? "about a day" : `about ${days} days`
}

function changeWords(from: number, to: number): string {
  if (!(from > 0)) return "hard to compare"
  const pct = Math.round(((to - from) / from) * 100)
  const size = Math.abs(pct)
  if (size < 8) return "pretty much flat"
  if (pct > 0) return `up about ${size}%`
  return `down about ${size}%`
}

function timesWord(from: number, to: number): string {
  if (!(from > 0) || !(to > 0)) return "a different size"
  const times = to / from
  if (times < 1.15 && times > 0.85) return "about the same"
  return `about ${formatReportNumber(times)} times`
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
  if (!id) return "a DEX"
  return id
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

function amount(value: number, unit: string): string {
  return `${formatReportNumber(value)} ${unit}`
}

function mcapReport(trades: Trade[], pool: PoolView, t0: number, timeZone: string, voice: number): string {
  const name = pool.baseSymbol || "This token"
  const points = series(trades, (trade) => num(trade.marketCapUsd))
  if (points.length === 0) {
    return capReport(
      pick(voice, [
        `I don't have a market cap for ${name} on these trades.`,
        `There's no market cap filled in for ${name} yet.`,
        `${name} never got a price on the rows we loaded, so I can't talk about the cap.`,
        `The cap is blank for ${name} here.`,
        `No cap numbers came through for ${name}.`,
        `I can't say where ${name}'s cap went, because none of these trades have one.`,
      ]),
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
  const open = usdCompact(first.v)
  const high = usdCompact(peak.v)
  const now = usdCompact(last.v)
  const whenHigh = later(peak, t0)
  const grew = timesWord(first.v, peak.v)
  const fromOpen = changeWords(first.v, last.v)
  const still = peak.v > 0 ? `about ${Math.round((last.v / peak.v) * 100)}% of that high` : "hard to line up with the high"
  const at = timeZone ? clock(peak.iso, timeZone) : ""

  let rebound = ""
  let trough: Point | null = null
  let bounce: Point | null = null
  for (const point of points) {
    if (point.t <= peak.t) continue
    if (!trough || point.v < trough.v) {
      trough = point
      bounce = null
    } else if (!bounce || point.v > bounce.v) bounce = point
  }
  if (trough && bounce && trough.v <= peak.v * 0.5 && bounce.v >= peak.v * 0.8 && bounce.t > trough.t) {
    const low = usdCompact(trough.v)
    const back = usdCompact(bounce.v)
    rebound =
      " " +
      pick(voice, [
        `It did fall to ${low}, and then it climbed back to ${back}.`,
        `After ${low}, it came back to ${back}.`,
        `There was a second push, from ${low} back up to ${back}.`,
        `Don't miss the bounce. ${low}, then ${back} again.`,
        `It slipped to ${low} and fought back to ${back}.`,
        `${name} dipped to ${low} and then got back to ${back}.`,
      ])
  }

  let body: string
  if (flat) {
    body = pick(voice, [
      `${name} barely moved. It opened near ${open} and finished near ${now}. The high was only ${high}.`,
      `The cap just sat there. Open ${open}, high ${high}, last price ${now}.`,
      `Nothing dramatic in the cap. ${name} started at ${open} and is still around ${now}.`,
      `If you blink you miss it. ${name} opened at ${open} and ended at ${now}.`,
      `The cap didn't really go anywhere. ${open} at the start, ${now} at the end.`,
      `${name}'s cap stayed quiet. About ${open} to start, about ${now} now, and ${high} was as high as it got.`,
    ])
  } else if (grind) {
    body = pick(voice, [
      `${name} kept climbing. It opened near ${open}, and the latest cap, ${now}, is also the high. That's ${grew} the open.`,
      `Still going up. Started at ${open}. The last number, ${now}, is the top so far.`,
      `This one ground higher instead of spiking. ${open} at the start, ${now} on the last trade.`,
      `The high is the latest trade. ${name} went from ${open} to ${now} and hasn't given it back.`,
      `You can see it stair-step up. ${open} first, and ${now} is where it is now. That's the high.`,
      `${name} didn't pop and die. It opened at ${open} and the last cap, ${now}, is the best one on these trades.`,
    ])
  } else if (early && gaveBack) {
    body = pick(voice, [
      `${name} started around ${open}. ${cap(whenHigh)}, it was up at ${high}, ${grew} the open. It didn't stay there. The last cap is ${now}.`,
      `Started near ${open}. Hit ${high} ${whenHigh}. Now it's ${now}. It popped early and gave most of it back.`,
      `This one popped early and then faded. The high was ${high} ${whenHigh}, after opening near ${open}, and the last cap is ${now}.`,
      `What jumps out is how fast ${name} ran. It went from ${open} to ${high} ${whenHigh}, then gave most of that back and finished near ${now}.`,
      `If you look at the cap, it opens near ${open}, touches ${high} ${whenHigh}, and ends around ${now}. Most of that early high is gone.`,
      `${name} had a quick run. ${cap(whenHigh)} it was about ${high}, up from ${open}. That didn't hold. The last number is ${now}. That was around ${at}.`,
    ])
  } else if (early && nearHigh) {
    body = pick(voice, [
      `${name} jumped early and it's still up there. The high was ${high} ${whenHigh}, from an open of ${open}, and the latest is ${now}.`,
      `Early pop, and it held. Open ${open}, high ${high} ${whenHigh}, still ${now}.`,
      `It ran to ${high} ${whenHigh} and didn't really come back. Latest is ${now}, after opening at ${open}.`,
      `${name} found its high early, ${high}, and the last trade is still close at ${now}.`,
      `The early high stuck. ${open} to ${high} ${whenHigh}, and we're still around ${now}.`,
      `${name} got to ${high} ${whenHigh} and is still hanging around ${now}. It opened at ${open}.`,
    ])
  } else if (gaveBack) {
    body = pick(voice, [
      `${name} did get up to ${high} ${whenHigh}, but most of that is gone. It opened at ${open} and the last cap is ${now}.`,
      `The high was ${high}. It's ${now} now. Most of the run got given back.`,
      `It had a real high at ${high} ${whenHigh}, then faded to ${now}. The open was ${open}.`,
      `Don't let the high fool you. ${high} ${whenHigh}, and then it bled down to ${now}.`,
      `From ${open} it reached ${high}, and now it's ${now}. The high didn't last.`,
      `${name} touched ${high} and gave it back. Last cap is ${now}, from an open of ${open}.`,
    ])
  } else if (nearHigh && last.v >= first.v * 2) {
    body = pick(voice, [
      `${name} is still up a lot. It opened at ${open}, got to ${high}, and the latest ${now} is still close to that high.`,
      `Still near the top. Open ${open}, high ${high}, last ${now}.`,
      `The run is mostly intact. ${high} was the high ${whenHigh}, and ${now} is still right there. It opened at ${open}.`,
      `${name} held its gains. ${open} at the start, ${now} now, and the high was ${high}.`,
      `You're still looking at a token near its high. ${now} versus a high of ${high}, from ${open}.`,
      `${name} opened at ${open} and is sitting at ${now}, close to the ${high} high.`,
    ])
  } else {
    body = pick(voice, [
      `${name} opened at ${open}, reached ${high} ${whenHigh}, and the latest is ${now}. That's ${fromOpen} from the open, and ${still}.`,
      `Open ${open}. High ${high} ${whenHigh}. Last ${now}. ${cap(fromOpen)} from the start.`,
      `The cap went from ${open} to a high of ${high}, and it's ${now} on the last trade. That's ${still}.`,
      `${name} is ${fromOpen} from where it opened. High was ${high} ${whenHigh}. Latest is ${now}.`,
      `Here's the path. ${open}, then ${high} ${whenHigh}, then ${now}. ${cap(still)}.`,
      `${name} started at ${open}. The best it did was ${high}. Right now it's ${now}, which is ${fromOpen}.`,
    ])
  }
  return capReport(body + rebound)
}

function cap(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text
}

function poolReport(trades: Trade[], pool: PoolView, t0: number, timeZone: string, voice: number): string {
  const quote = quoteLabel(pool.quoteSymbol)
  const name = pool.baseSymbol || "This token"
  const points = series(trades, (trade) => num(trade.quoteReserve), true)
  if (points.length === 0) {
    return capReport(
      pick(voice, [
        `I don't have pooled ${quote} on these trades.`,
        `The ${quote} in the pool isn't filled in.`,
        `No pool size came through, so I can't say how much ${quote} was sitting there.`,
        `Pooled ${quote} is blank here.`,
        `There's no ${quote} balance on the rows we loaded.`,
        `I can't tell you how much ${quote} was in the pool.`,
      ]),
    )
  }
  let peak = points[0]
  for (const point of points) if (point.v > peak.v) peak = point
  const first = points[0]
  const last = points[points.length - 1]
  const open = amount(first.v, quote)
  const high = amount(peak.v, quote)
  const now = amount(last.v, quote)
  const whenHigh = later(peak, t0)
  const caps = series(trades, (trade) => num(trade.marketCapUsd))
  const capUp = caps.length >= 2 && caps[caps.length - 1].v > caps[0].v * 1.15
  const capDown = caps.length >= 2 && caps[caps.length - 1].v < caps[0].v * 0.85
  const poolUp = first.v > 0 && last.v > first.v * 1.15
  const poolDown = first.v > 0 && last.v < first.v * 0.85
  const drained = peak.v > 0 && last.v <= peak.v * 0.15

  let link = ""
  if (capUp && poolDown) {
    link =
      " " +
      pick(voice, [
        `The cap went up, but the pool got thinner. Less ${quote} is in there now.`,
        `Odd mix. Price up, pool thinner.`,
        `People paid up while the pool got thinner.`,
        `Here's the weird bit. The cap rose and the ${quote} pool got thinner.`,
        `You can see the pool getting thinner even as the cap climbed.`,
        `${name} got more expensive while the pool got thinner.`,
      ])
  } else if (capDown && poolUp) {
    link =
      " " +
      pick(voice, [
        `The cap fell, but more ${quote} showed up in the pool.`,
        `Price down, and the pool actually got thicker.`,
        `Someone added ${quote} while the cap was falling.`,
        `The pool got deeper even though the cap dropped.`,
        `More ${quote} is in the pool now, and the cap is lower.`,
        `${name}'s cap fell while the pool filled up.`,
      ])
  } else if (capUp && poolUp) {
    link =
      " " +
      pick(voice, [
        `The cap and the ${quote} in the pool both went up.`,
        `Price and pool size rose together.`,
        `It got more expensive and the pool got deeper. Those moved together.`,
        `Both the cap and the pooled ${quote} climbed.`,
        `You're seeing the cap and the pool rise at the same time.`,
        `${name} went up, and so did the ${quote} sitting in the pool.`,
      ])
  } else if (capDown && poolDown) {
    link =
      " " +
      pick(voice, [
        `The cap and the pooled ${quote} both fell.`,
        `Price down, pool down. They fell together.`,
        `The pool shrank while the cap was falling.`,
        `Both the cap and the ${quote} in the pool headed lower.`,
        `Cap and pool dropped on the same stretch.`,
        `${name} got cheaper and the pool got smaller.`,
      ])
  }

  let sharp = ""
  let drop = 0
  let at: Point | null = null
  for (let i = 1; i < points.length; i += 1) {
    const delta = points[i - 1].v - points[i].v
    if (delta > drop) {
      drop = delta
      at = points[i]
    }
  }
  if (at && peak.v > 0 && drop >= peak.v * 0.3) {
    const hit = amount(drop, quote)
    const when = clock(at.iso, timeZone)
    sharp =
      " " +
      pick(voice, [
        `The biggest drop in one go was ${hit}, around ${when}.`,
        `One move pulled ${hit} out, around ${when}.`,
        `The pool lost ${hit} in a single step around ${when}.`,
        `Sharpest hit was ${hit}, around ${when}.`,
        `You can see one big drop of ${hit} around ${when}.`,
        `${name}'s pool lost ${hit} all at once, around ${when}.`,
      ])
  }

  const body = drained
    ? pick(voice, [
        `The pool is basically drained compared with its high. It had ${high} ${whenHigh} and the last row only has ${now}. It started at ${open}.`,
        `Drained. High was ${high}. Now there's ${now}.`,
        `Almost all the ${quote} left. The pool touched ${high} and finished at ${now}.`,
        `There isn't much ${quote} left. Peak was ${high}, and now it's ${now}.`,
        `Look at the pool. ${high} at the fattest point, ${now} now. That's drained.`,
        `${name}'s pool went from ${open} up to ${high}, and now it's down at ${now}. Most of the ${quote} is gone.`,
      ])
    : pick(voice, [
        `The pool started with ${open}. It got as high as ${high} ${whenHigh}, and the last row has ${now}.`,
        `Pool size: ${open} at the start, ${high} at the top, ${now} now.`,
        `There was ${open} in the pool at first. The most we saw was ${high}, and it's ${now} on the last trade.`,
        `${quote} in the pool went ${open}, then ${high}, then ${now}.`,
        `You're looking at ${now} in the pool now. It opened at ${open} and peaked at ${high}.`,
        `${name}'s pool held ${open} first, ${high} at the biggest point, and ${now} at the end.`,
      ])
  return capReport(body + sharp + link)
}

function holdersReport(trades: Trade[], pool: PoolView, t0: number, voice: number): string {
  const name = pool.baseSymbol || "This token"
  const points = series(trades, (trade) => (trade.holders != null && trade.holders > 0 ? trade.holders : null))
  if (points.length === 0) {
    return capReport(
      pick(voice, [
        `Holders aren't filled in. Turn on Look up Holders and load again if you want to see whether wallets grew with the cap or against it.`,
        `No holder counts yet. Look up Holders, then load the pair again.`,
        `I can't talk about holders until you turn on Look up Holders and reload.`,
        `Holder column is empty. Use Look up Holders next time you load.`,
        `We don't have holder numbers. Check Look up Holders and load once more.`,
        `${name} doesn't have holder counts on these rows. Turn on Look up Holders if you want them.`,
      ]),
    )
  }
  let peak = points[0]
  for (const point of points) if (point.v > peak.v) peak = point
  const first = points[0]
  const last = points[points.length - 1]
  const open = formatReportNumber(first.v)
  const high = formatReportNumber(peak.v)
  const now = formatReportNumber(last.v)
  const whenHigh = later(peak, t0)
  const caps = series(trades, (trade) => num(trade.marketCapUsd))
  const holderUp = last.v > first.v * 1.15
  const holderDown = last.v < first.v * 0.85
  const capUp = caps.length >= 2 && caps[caps.length - 1].v > caps[0].v * 1.15
  const capDown = caps.length >= 2 && caps[caps.length - 1].v < caps[0].v * 0.85

  let link: string
  if (caps.length < 2) {
    link = pick(voice, [
      `I don't have enough cap numbers to say if that lined up with price.`,
      `Not enough priced trades to compare this with the cap.`,
      `The cap isn't there, so this is just the wallet count.`,
      `Can't line this up with the cap.`,
      `Price is missing, so I'm only talking about wallets.`,
      `${name}'s holder count is here, but the cap isn't, so that's all I can say.`,
    ])
  } else if (holderUp && capDown) {
    link = pick(voice, [
      `More wallets showed up while the market cap fell. That's the part that stands out.`,
      `Holders up, cap down. People kept arriving while the price fell.`,
      `Wallets grew even though the cap was falling.`,
      `The crowd got bigger while the market cap fell.`,
      `You picked up holders while the cap was falling.`,
      `${name} added holders while the market cap fell.`,
    ])
  } else if (holderDown && capUp) {
    link = pick(voice, [
      `Wallets left while the cap was rising.`,
      `Fewer holders, higher cap.`,
      `The cap went up and the holder count went down.`,
      `People left even as the price rose.`,
      `Holder count shrank while the cap climbed.`,
      `${name} got more expensive with fewer holders.`,
    ])
  } else if (holderUp && capUp) {
    link = pick(voice, [
      `Holders and the cap rose together.`,
      `More wallets, higher cap. They moved together.`,
      `The crowd grew while the price was rising.`,
      `Both the cap and the holder count went up.`,
      `You're seeing more holders and a higher cap.`,
      `${name} gained holders while the cap was going up.`,
    ])
  } else if (holderDown && capDown) {
    link = pick(voice, [
      `Holders left as the cap fell.`,
      `Fewer wallets, lower cap.`,
      `People cleared out while the price was dropping.`,
      `The crowd thinned as the cap fell.`,
      `Holder count and the cap both headed down.`,
      `${name} lost holders while the cap was falling.`,
    ])
  } else if (!holderUp && !holderDown) {
    link = pick(voice, [
      `The holder count stayed in a pretty tight range while the price moved.`,
      `Wallets didn't really change, even with the price moving.`,
      `Holder count just sat there.`,
      `Not many wallets came or went.`,
      `The crowd size barely moved.`,
      `${name}'s holder count stayed about the same.`,
    ])
  } else {
    link = pick(voice, [
      `Holders ended ${changeWords(first.v, last.v)} from the first count.`,
      `From the first count to the last, holders are ${changeWords(first.v, last.v)}.`,
      `The wallet count is ${changeWords(first.v, last.v)}.`,
      `That's ${changeWords(first.v, last.v)} in holders.`,
      `Holder change from start to finish is ${changeWords(first.v, last.v)}.`,
      `${name}'s holders are ${changeWords(first.v, last.v)} versus the first row.`,
    ])
  }

  const body = pick(voice, [
    `We started with ${open} holders. The most we saw was ${high} ${whenHigh}, and the last count is ${now}.`,
    `${open} holders at the start. Peak ${high}. Now ${now}.`,
    `Holder count went from ${open} to a high of ${high}, and it's ${now} on the last row.`,
    `First count was ${open}. It touched ${high}, and now it's ${now}.`,
    `You're at ${now} holders now. It opened at ${open} and peaked at ${high}.`,
    `${name} had ${open} holders first, ${high} at the busiest count, and ${now} at the end.`,
  ])
  return capReport(`${body} ${link}`)
}

function flowReport(trades: Trade[], pool: PoolView, timeZone: string, voice: number): string {
  const name = pool.baseSymbol || "This token"
  const quote = quoteLabel(pool.quoteSymbol)
  const swaps = sortByTime(trades).filter((trade) => trade.type === "BUY" || trade.type === "SELL")
  if (swaps.length === 0) {
    return capReport(
      pick(voice, [
        `There aren't any buys or sells on these rows.`,
        `No buys and no sells here.`,
        `I only see liquidity changes, not buys and sells.`,
        `Nothing to say on buys and sells. There aren't any.`,
        `These rows don't have buys or sells.`,
        `${name} doesn't have buy or sell trades in what we loaded.`,
      ]),
    )
  }
  const buys = swaps.filter((trade) => trade.type === "BUY")
  const sells = swaps.filter((trade) => trade.type === "SELL")
  const sum = (rows: Trade[]) => rows.reduce((total, trade) => total + (num(trade.quoteAmount) ?? 0), 0)
  const buyQ = sum(buys)
  const sellQ = sum(sells)
  const net = buyQ - sellQ
  const counts = pick(voice, [
    `There were ${formatReportNumber(buys.length)} buys and ${formatReportNumber(sells.length)} sells.`,
    `${formatReportNumber(buys.length)} buys, ${formatReportNumber(sells.length)} sells.`,
    `I count ${formatReportNumber(buys.length)} buys and ${formatReportNumber(sells.length)} sells.`,
    `Buys: ${formatReportNumber(buys.length)}. Sells: ${formatReportNumber(sells.length)}.`,
    `You're looking at ${formatReportNumber(buys.length)} buys against ${formatReportNumber(sells.length)} sells.`,
    `${name} had ${formatReportNumber(buys.length)} buys and ${formatReportNumber(sells.length)} sells.`,
  ])
  const came = amount(buyQ, quote)
  const left = amount(sellQ, quote)
  const moved =
    Math.abs(net) <= (buyQ + sellQ) * 0.15 && buyQ + sellQ > 0
      ? pick(voice, [
          `Buys brought in ${came} and sells took out ${left}, so it pretty much balanced.`,
          `In ${came}, out ${left}. Close to a wash.`,
          `About the same ${quote} came in as went out. ${came} bought, ${left} sold.`,
          `${came} in on buys, ${left} out on sells. Roughly even.`,
          `The ${quote} in and the ${quote} out are close. ${came} versus ${left}.`,
          `${name} took in ${came} and paid out ${left}. That's close.`,
        ])
      : net >= 0
        ? pick(voice, [
            `Buys brought in ${came} and sells took out ${left}, so about ${amount(net, quote)} stayed in.`,
            `More came in than left. ${came} bought, ${left} sold.`,
            `Buying was heavier. ${came} in, ${left} out.`,
            `${came} came in on buys. ${left} left on sells. The pool kept some.`,
            `You had more buying. ${came} in versus ${left} out.`,
            `${name} saw ${came} bought and only ${left} sold.`,
          ])
        : pick(voice, [
            `Buys brought in ${came} and sells took out ${left}, so about ${amount(Math.abs(net), quote)} left.`,
            `More went out than came in. ${left} sold, ${came} bought.`,
            `Selling was heavier. ${left} out, ${came} in.`,
            `${left} left on sells. Only ${came} came in on buys.`,
            `You had more selling. ${left} out versus ${came} in.`,
            `${name} paid out ${left} and only took in ${came}.`,
          ])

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
    if (beforeNet > 0 && afterNet < 0) {
      split =
        " " +
        pick(voice, [
          `Before the high, ${quote} was still coming in. After the high it flipped, and selling took over.`,
          `Buys led into the high. Then it flipped. Selling took over.`,
          `The switch is the story. It flipped after the high, and selling took over from there.`,
          `Once the cap topped, selling took over. Before that, buys had the lead. It flipped.`,
          `You can see it flip. Buying into the high, then selling took over.`,
          `${name} was getting bought up to the high. After that it flipped, and selling took over.`,
        ])
    } else {
      const beforeWords = beforeNet >= 0 ? `${amount(beforeNet, quote)} came in before the high` : `${amount(Math.abs(beforeNet), quote)} left before the high`
      const afterWords = afterNet >= 0 ? `${amount(afterNet, quote)} came in after it` : `${amount(Math.abs(afterNet), quote)} left after it`
      split =
        " " +
        pick(voice, [
          `${cap(beforeWords)}, and ${afterWords}.`,
          `Before the high: ${beforeWords}. After: ${afterWords}.`,
          `Split it at the high. ${cap(beforeWords)}. ${cap(afterWords)}.`,
          `Up to the high, ${beforeWords}. Later, ${afterWords}.`,
          `If you cut it at the high, ${beforeWords}, and ${afterWords}.`,
          `On ${name}, ${beforeWords}. Then ${afterWords}.`,
        ])
    }
  }

  const sellSizes = sells.map((trade) => num(trade.quoteAmount)).filter((value): value is number => value != null && value > 0).sort((a, b) => a - b)
  let outlier = ""
  if (sellSizes.length >= 4) {
    const med = sellSizes[Math.floor((sellSizes.length - 1) / 2)]
    const max = sellSizes[sellSizes.length - 1]
    if (med > 0 && max >= med * 4) {
      outlier =
        " " +
        pick(voice, [
          `One sell was way bigger than the rest, ${amount(max, quote)}, about ${formatReportNumber(max / med)} times a normal sell.`,
          `Biggest sell was ${amount(max, quote)}. That's about ${formatReportNumber(max / med)} times the usual one.`,
          `Most sells were small. One was ${amount(max, quote)}.`,
          `There's a standout sell of ${amount(max, quote)}.`,
          `You can spot one huge sell, ${amount(max, quote)}.`,
          `${name} had one sell of ${amount(max, quote)} that dwarfs the others.`,
        ])
    }
  }

  let quiet = ""
  let longest = 0
  let quietStart = ""
  let quietEnd = ""
  for (let i = 1; i < swaps.length; i += 1) {
    const gap = (Date.parse(swaps[i].timestamp) - Date.parse(swaps[i - 1].timestamp)) / 1000
    if (gap > longest) {
      longest = gap
      quietStart = swaps[i - 1].timestamp
      quietEnd = swaps[i].timestamp
    }
  }
  if (longest >= 30 * 60) {
    const span = spokenDuration(longest)
    const from = clock(quietStart, timeZone)
    const to = clock(quietEnd, timeZone)
    quiet =
      " " +
      pick(voice, [
        `The longest quiet stretch was ${span}, from ${from} to ${to}.`,
        `It went quiet for ${span}. That ran from ${from} to ${to}.`,
        `There was a long quiet stretch, ${span}, between ${from} and ${to}.`,
        `Nothing traded for ${span}. That quiet stretch was ${from} to ${to}.`,
        `Trading goes quiet for ${span}, ${from} until ${to}.`,
        `${name} sat quiet for ${span}, from ${from} to ${to}.`,
      ])
  }

  const marked = swaps.filter((trade) => trade.dextoolsBot === true || trade.dextoolsBot === false)
  let bots = ""
  if (marked.length > 0) {
    const botCount = marked.filter((trade) => trade.dextoolsBot === true).length
    const share = (botCount / marked.length) * 100
    const count = `${formatReportNumber(botCount)} of ${formatReportNumber(marked.length)}`
    bots =
      " " +
      (share >= 50
        ? pick(voice, [
            `Most of the swaps are marked as a bot or a smart contract. That's ${count}.`,
            `Bots and smart contracts did most of these trades. ${count}.`,
            `You'll see a bot or smart contract mark on most swaps. ${count}.`,
            `A lot of this is bots. ${count} are marked bot or smart contract, and that's the majority.`,
            `The bot marks are everywhere. Most swaps, ${count}, carry a bot or smart contract flag.`,
            `If you count the bot and smart contract marks, they're the majority. ${count}.`,
          ])
        : share >= 15
          ? pick(voice, [
              `Some of these are bots or smart contracts, ${count}, but not most of them.`,
              `${count} swaps are marked bot or smart contract. That's a real slice, not the whole thing.`,
              `Bots show up, ${count}, and plenty of swaps are still unmarked.`,
              `You'll find bot or smart contract marks on ${count} swaps.`,
              `Bot marks are mixed in. ${count}.`,
              `${name} has bot or smart contract marks on ${count} swaps.`,
            ])
          : pick(voice, [
              `Bot or smart contract marks are rare. Only ${count}.`,
              `Almost none of these are marked as bots. ${count}.`,
              `A bot mark is unusual here. Just ${count}.`,
              `Hardly any bot or smart contract marks. ${count}.`,
              `You won't see many bot flags. ${count}.`,
              `${name} only has ${count} swaps marked bot or smart contract.`,
            ]))
  }

  const parts = [counts, moved + split, outlier, quiet, bots].filter((part) => part.trim())
  if (voice === 1 || voice === 3) parts.reverse()
  if (voice === 2) {
    const lead = parts.find((part) => /flipped|quiet|bot|bigger/.test(part))
    if (lead) {
      const rest = parts.filter((part) => part !== lead)
      return capReport(`${lead} ${rest.join(" ")}`.replace(/\s+/g, " ").trim())
    }
  }
  return capReport(parts.join(" ").replace(/\s+/g, " ").trim())
}

function exchangeReport(trades: Trade[], pool: PoolView, voice: number): string {
  const name = pool.baseSymbol || "This token"
  const quote = quoteLabel(pool.quoteSymbol)
  const where = `${name}/${quote} on ${pool.dex}, ${pool.chainName}`
  const pair = shortAddress(pool.address)
  const swaps = trades.filter((trade) => trade.type === "BUY" || trade.type === "SELL")
  const counts = new Map<string, number>()
  for (const trade of swaps) {
    const label = toAddressLabel(trade.router)
    if (label === "Unknown") continue
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1])
  const known = ranked.reduce((total, [, count]) => total + count, 0)
  let path: string
  if (known === 0 || ranked.length === 0) {
    path = pick(voice, [
      `We don't have the To address on these swaps, so all I can say is they happened on ${pool.dex}.`,
      `No router showed up on the trades. It's just ${pool.dex}.`,
      `The contract these swaps were sent to isn't filled in.`,
      `I can't see which router people used.`,
      `To addresses are blank, so the exchange is just ${pool.dex}.`,
      `${name}'s swaps don't say which contract they were sent to.`,
    ])
  } else {
    const [topLabel, topCount] = ranked[0]
    const share = Math.round((topCount / known) * 100)
    const next = ranked.length > 1 ? ranked[1] : null
    path =
      share >= 70
        ? pick(voice, [
            `Almost everything went through ${topLabel}. That's ${formatReportNumber(topCount)} of ${formatReportNumber(known)} swaps, about ${share}%.`,
            `${topLabel} did the heavy lifting. About ${share}% of the swaps went there.`,
            `People mostly used ${topLabel}. ${formatReportNumber(topCount)} swaps, about ${share}%.`,
            `One router dominates. ${topLabel}, about ${share}% of the swaps we can see.`,
            `If you look at where the swaps were sent, it's ${topLabel} about ${share}% of the time.`,
            `${name} mostly traded through ${topLabel}. About ${share}%.`,
          ])
        : pick(voice, [
            `The swaps were spread around. The busiest stop was ${topLabel}, about ${share}% of them.`,
            `No single router owns this. ${topLabel} leads with about ${share}%.`,
            `People used ${formatReportNumber(ranked.length)} different contracts. ${topLabel} was the most common, about ${share}%.`,
            `It's mixed. ${topLabel} is first at about ${share}%, and the rest is scattered.`,
            `You won't find one router doing all of it. ${topLabel} has about ${share}%.`,
            `${name}'s trades bounced around. ${topLabel} was the busiest, about ${share}%.`,
          ])
    if (next && share >= 70) {
      path += pick(voice, [
        ` Next up was ${next[0]}.`,
        ` ${next[0]} was a distant second.`,
        ` After that, ${next[0]}.`,
        ` ${next[0]} picked up the leftovers.`,
        ` Then ${next[0]}.`,
        ` ${next[0]} was next.`,
      ])
    }
  }
  const born = pool.createdAt
    ? " " +
      pick(voice, [
        `The pool showed up ${clock(pool.createdAt, REPORT_TIME_ZONE)}.`,
        `Created around ${clock(pool.createdAt, REPORT_TIME_ZONE)}.`,
        `It was created ${clock(pool.createdAt, REPORT_TIME_ZONE)}.`,
        `Birthday is ${clock(pool.createdAt, REPORT_TIME_ZONE)}.`,
        `This pool started ${clock(pool.createdAt, REPORT_TIME_ZONE)}.`,
        `${name}'s pool was created ${clock(pool.createdAt, REPORT_TIME_ZONE)}.`,
      ])
    : ""
  const intro = pick(voice, [
    `This is ${where}. The pair is ${pair}.`,
    `${where}. Pair ${pair}.`,
    `We're on ${where}, pair ${pair}.`,
    `${name} here is ${quote} on ${pool.dex}. ${pool.chainName}. Pair ${pair}.`,
    `The market is ${where}. Pair address ends in ${pair}.`,
    `${name}/${quote} lives on ${pool.dex}, ${pool.chainName}. Pair ${pair}.`,
  ])
  return capReport(`${intro}${born} ${path}`)
}

function samePair(pair: RelatedPair, pool: PoolView): boolean {
  return pair.pairAddress.toLowerCase() === pool.address.toLowerCase()
}

function describeOther(pair: RelatedPair, pool: PoolView, voice: number): string {
  const label = pair.tokenIsQuote
    ? `${pair.baseSymbol}/${pair.quoteSymbol}, where ${pool.baseSymbol} is the quote side`
    : `${pair.baseSymbol}/${pair.quoteSymbol}`
  const dex = dexName(pair.dexId)
  const liq = usdCompact(pair.liquidityUsd)
  const vol = pair.volumeH24 != null ? ` About ${usdCompact(pair.volumeH24)} traded there in the last day.` : ""
  return pick(voice, [
    `There's also ${label} on ${dex}, with about ${liq} in the pool.${vol}`,
    `${label} on ${dex} has about ${liq} pooled.${vol}`,
    `Another one is ${label} on ${dex}, around ${liq}.${vol}`,
    `You can also find ${label} on ${dex}. That pool is about ${liq}.${vol}`,
    `${dex} has ${label} with about ${liq} sitting in it.${vol}`,
    `Look at ${label} on ${dex} too. About ${liq} is pooled there.${vol}`,
  ])
}

function pairsReport(pool: PoolView, lookup: PairLookup, voice: number): string {
  const name = pool.baseSymbol || "This token"
  const contract = pool.baseAddress
  if (lookup.status === "loading") {
    return capReport(
      pick(voice, [
        `Still checking other pools for ${contract}.`,
        `Hang on, I'm still looking up other pools for this contract.`,
        `Other pools for ${name} are still loading.`,
        `Give me a second. I'm checking where else ${contract} trades.`,
        `Looking up the other pools now.`,
        `I'm still fetching the other markets for ${name}.`,
      ]),
    )
  }
  if (lookup.status === "unavailable") {
    return capReport(
      pick(voice, [
        `I couldn't load the other pools for ${contract} from DexScreener.`,
        `DexScreener didn't answer, so I can't see the other pools for this contract.`,
        `The other-pool lookup failed for ${contract}.`,
        `No luck reaching DexScreener for ${name}'s other pools.`,
        `I tried to find other pools for ${contract} and DexScreener didn't come back.`,
        `${name}'s other pools didn't load.`,
      ]),
    )
  }
  const pairs = lookup.pairs
  if (pairs.length === 0) {
    return capReport(
      pick(voice, [
        `DexScreener doesn't show a pool for ${contract}.`,
        `No other market turned up for ${contract}.`,
        `I couldn't find a listed pool for this contract.`,
        `Nothing came back for ${contract}.`,
        `DexScreener has no pool on file for ${name}.`,
        `${name} doesn't show a listed pool under ${contract}.`,
      ]),
    )
  }
  const here = pairs.find((pair) => samePair(pair, pool)) ?? null
  const others = pairs.filter((pair) => !samePair(pair, pool))
  const totalLiq = pairs.reduce((sum, pair) => sum + (pair.liquidityUsd ?? 0), 0)
  const hereLiq = here?.liquidityUsd ?? null
  const share = hereLiq != null && totalLiq > 0 ? Math.round((hereLiq / totalLiq) * 100) : null
  const deeper = others.find((pair) => (pair.liquidityUsd ?? 0) > (hereLiq ?? 0))
  let role: string
  if (!here) {
    role = pick(voice, [
      `This pair isn't in the DexScreener list. It did find ${formatReportNumber(pairs.length)} other pools for ${contract}.`,
      `DexScreener doesn't list this exact pair. It lists ${formatReportNumber(pairs.length)} others for ${contract}.`,
      `Our pair is missing from the index. ${formatReportNumber(pairs.length)} other pools came back for ${contract}.`,
      `I can't see this pair in the list. ${contract} does have ${formatReportNumber(pairs.length)} other pools.`,
      `This market isn't in what DexScreener sent. There are ${formatReportNumber(pairs.length)} other pools for ${contract}.`,
      `The pair we loaded isn't on DexScreener's list. They still show ${formatReportNumber(pairs.length)} pools for ${contract}.`,
    ])
  } else if (others.length === 0) {
    role = pick(voice, [
      `This is the only pool DexScreener shows for ${contract}. It's ${here.baseSymbol}/${here.quoteSymbol} on ${dexName(here.dexId)}, with about ${usdCompact(here.liquidityUsd)} in it.`,
      `${contract} has one home. The only pool is this ${here.baseSymbol}/${here.quoteSymbol} market, about ${usdCompact(here.liquidityUsd)}.`,
      `Nowhere else. This is the only pool DexScreener has for ${contract}, about ${usdCompact(here.liquidityUsd)}.`,
      `Just this one. ${here.baseSymbol}/${here.quoteSymbol} on ${dexName(here.dexId)} is the only pool for ${contract}.`,
      `You won't find a second pool. This is the only pool for ${contract}, with about ${usdCompact(here.liquidityUsd)}.`,
      `This is the only pool ${name} has on DexScreener. Contract ${contract}, about ${usdCompact(here.liquidityUsd)}.`,
    ])
  } else if (deeper) {
    const bigger = deeper.tokenIsQuote
      ? `${deeper.baseSymbol}/${deeper.quoteSymbol}, where ${name} is the quote`
      : `${deeper.baseSymbol}/${deeper.quoteSymbol}`
    const pct = share != null ? ` This one is about ${share}% of the liquidity they list.` : ""
    role = pick(voice, [
      `Contract ${contract} trades in more than one pool, and this is a side pool. ${bigger} on ${dexName(deeper.dexId)} is bigger, about ${usdCompact(deeper.liquidityUsd)} versus ${usdCompact(hereLiq)} here.${pct}`,
      `This is a side pool. The real size is ${bigger} on ${dexName(deeper.dexId)}, about ${usdCompact(deeper.liquidityUsd)}. We're at ${usdCompact(hereLiq)}. Contract ${contract}.${pct}`,
      `Don't treat this as the main pool. ${bigger} on ${dexName(deeper.dexId)} has about ${usdCompact(deeper.liquidityUsd)}, and this side pool has ${usdCompact(hereLiq)}. Contract ${contract}.${pct}`,
      `Bigger money is elsewhere. ${bigger} on ${dexName(deeper.dexId)} holds about ${usdCompact(deeper.liquidityUsd)}. This side pool has ${usdCompact(hereLiq)}. That's contract ${contract}.${pct}`,
      `If you're comparing pools, this is a side pool. ${bigger} is deeper at about ${usdCompact(deeper.liquidityUsd)}, against ${usdCompact(hereLiq)} here. Contract ${contract}.${pct}`,
      `${name} has a bigger pool than this one. ${bigger} on ${dexName(deeper.dexId)} has about ${usdCompact(deeper.liquidityUsd)}. This side pool has ${usdCompact(hereLiq)}. Contract ${contract}.${pct}`,
    ])
  } else {
    const pct = share != null ? ` That's about ${share}% of ${usdCompact(totalLiq)} across ${formatReportNumber(pairs.length)} pools.` : ""
    role = pick(voice, [
      `This is the main pool for ${contract}. About ${usdCompact(hereLiq)} sits here.${pct}`,
      `Deepest market is this one. ${usdCompact(hereLiq)} for ${contract}.${pct}`,
      `Most of the liquidity is here. About ${usdCompact(hereLiq)} in this pool for ${contract}.${pct}`,
      `This is where the size is. ${usdCompact(hereLiq)} on this pair, contract ${contract}.${pct}`,
      `If you want the deep pool, you're already on it. About ${usdCompact(hereLiq)}. Contract ${contract}.${pct}`,
      `${name}'s biggest pool is this one, about ${usdCompact(hereLiq)}. Contract ${contract}.${pct}`,
    ])
  }

  const listed = others.slice(0, 5).map((pair) => describeOther(pair, pool, voice))
  const extra =
    others.length > listed.length
      ? pick(voice, [
          ` ${formatReportNumber(others.length - listed.length)} more pools aren't written out.`,
          ` There are ${formatReportNumber(others.length - listed.length)} more I didn't spell out.`,
          ` Plus ${formatReportNumber(others.length - listed.length)} smaller ones.`,
          ` I'm leaving ${formatReportNumber(others.length - listed.length)} more off this note.`,
          ` Another ${formatReportNumber(others.length - listed.length)} pools exist beyond these.`,
          ` ${name} has ${formatReportNumber(others.length - listed.length)} more pools than the ones above.`,
        ])
      : ""
  const truncated =
    pairs.length >= 30
      ? pick(voice, [
          ` DexScreener only sent 30 pools, so some quieter ones might be missing.`,
          ` That's the top of a 30-pool list. Smaller markets might be left out.`,
          ` We got 30 pools back. There could be more that didn't make the list.`,
          ` Thirty pools is the cutoff we received.`,
          ` DexScreener stopped at 30, so don't assume that's every pool.`,
          ` ${name} may have more pools than these 30.`,
        ])
      : ""
  const body = listed.length ? ` ${listed.join(" ")}` : ""
  return capReport(`${role}${body}${extra}${truncated}`)
}

function moveBeats(points: Point[], voice: number, tell: (from: Point, to: Point, up: boolean) => string): string[] {
  if (points.length < 2) return []
  const out: string[] = []
  let anchor = points[0]
  for (let i = 1; i < points.length; i += 1) {
    const point = points[i]
    if (!(anchor.v > 0)) {
      anchor = point
      continue
    }
    const ratio = point.v / anchor.v
    if (ratio >= 1.2 || ratio <= 0.8) {
      out.push(tell(anchor, point, point.v > anchor.v))
      anchor = point
    }
  }
  return out
}

function sliceBeats(points: Point[], t0: number, voice: number, tell: (point: Point) => string): string[] {
  if (points.length < 4) return []
  const end = points[points.length - 1].t
  if (end <= t0) return []
  const seen = new Set<number>()
  const out: string[] = []
  for (let step = 1; step < 8; step += 1) {
    const target = t0 + ((end - t0) * step) / 8
    let best = points[0]
    for (const point of points) {
      if (Math.abs(point.t - target) < Math.abs(best.t - target)) best = point
    }
    if (seen.has(best.t)) continue
    seen.add(best.t)
    out.push(tell(best))
  }
  return out
}

function clipBeats(trades: Trade[], kind: "BUY" | "SELL", voice: number, timeZone: string, quote: string): string[] {
  const rows = trades
    .filter((trade) => trade.type === kind)
    .map((trade) => ({ trade, size: num(trade.quoteAmount) ?? 0 }))
    .filter((row) => row.size > 0)
    .sort((a, b) => b.size - a.size)
    .slice(0, 4)
  const word = kind === "BUY" ? "buy" : "sell"
  return rows.map((row) => {
    const when = clock(row.trade.timestamp, timeZone)
    const size = amount(row.size, quote)
    return pick(voice, [
      `One of the bigger ${word}s was ${size} around ${when}.`,
      `A large ${word} landed around ${when}, ${size}.`,
      `Around ${when} someone ${kind === "BUY" ? "bought" : "sold"} ${size}.`,
      `There's a ${size} ${word} around ${when}.`,
      `You can pick out a ${size} ${word} around ${when}.`,
      `That ${word} around ${when} was ${size}.`,
    ])
  })
}

function fillNearLimit(base: string, sentences: string[]): string {
  let text = base.trim()
  let extra = ""
  for (const sentence of sentences) {
    const candidate = extra ? `${extra} ${sentence}` : sentence
    if (text.length + 2 + candidate.length > REPORT_CHAR_LIMIT) break
    extra = candidate
  }
  if (extra) text = `${text}\n\n${extra}`
  return capReport(text)
}

/**
 * One spoken report for this token. The voice follows the contract.
 * Key factors come first. Extra turns from the tape fill the piece out toward 5,000 characters.
 * Filters do not apply.
 */
export function buildComprehensiveReport(
  trades: Trade[],
  pool: PoolView,
  lookup: PairLookup,
  timeZone = REPORT_TIME_ZONE,
): string {
  const voice = reportVoice(pool)
  const name = pool.baseSymbol || "This token"
  const quote = quoteLabel(pool.quoteSymbol)
  const timed = trades.filter((trade) => Number.isFinite(Date.parse(trade.timestamp)))
  const t0 = timed.length ? Math.min(...timed.map((trade) => Date.parse(trade.timestamp))) : Date.now()
  const t1 = timed.length ? Math.max(...timed.map((trade) => Date.parse(trade.timestamp))) : t0
  const sections = [
    mcapReport(timed, pool, t0, timeZone, voice),
    poolReport(timed, pool, t0, timeZone, voice),
    holdersReport(timed, pool, t0, voice),
    flowReport(timed, pool, timeZone, voice),
    exchangeReport(timed, pool, voice),
    pairsReport(pool, lookup, voice),
  ]
  const order = [
    [0, 1, 2, 3, 4, 5],
    [3, 0, 1, 4, 5, 2],
    [1, 0, 3, 5, 2, 4],
    [0, 3, 1, 2, 5, 4],
    [5, 0, 1, 3, 4, 2],
    [2, 0, 1, 3, 4, 5],
  ][voice]
  const span = t1 > t0 ? spokenDuration((t1 - t0) / 1000) : "a very short stretch"
  const from = clock(new Date(t0).toISOString(), timeZone)
  const to = clock(new Date(t1).toISOString(), timeZone)
  const wallets = new Set(timed.map((trade) => trade.maker.trim().toLowerCase()).filter(Boolean)).size
  const who =
    wallets > 1
      ? `${formatReportNumber(wallets)} different wallets show up`
      : wallets === 1
        ? "it looks like one wallet did the trading"
        : "the wallets aren't filled in"
  const opening = pick(voice, [
    `So this is ${name}. We've got ${formatReportNumber(timed.length)} trades on ${pool.dex}, from ${from} to ${to}, ${span} in all. ${cap(who)}.`,
    `${name}/${quote} on ${pool.dex}. ${formatReportNumber(timed.length)} trades, ${from} through ${to}. ${cap(who)}.`,
    `Let me walk you through ${name}. ${formatReportNumber(timed.length)} trades over ${span}, ${from} to ${to}. ${cap(who)}.`,
    `Alright, ${name}. ${pool.dex}, ${pool.chainName}. ${formatReportNumber(timed.length)} trades from ${from} to ${to}. ${cap(who)}.`,
    `Here's ${name} in plain words. ${formatReportNumber(timed.length)} trades, about ${span}, ${from} to ${to}. ${cap(who)}.`,
    `${name} on ${pool.dex}. The trades run ${span}, ${from} to ${to}, ${formatReportNumber(timed.length)} of them. ${cap(who)}.`,
  ])
  const base = [opening, ...order.map((index) => sections[index])].filter((part) => part.trim()).join("\n\n")

  const caps = series(timed, (trade) => num(trade.marketCapUsd))
  const pools = series(timed, (trade) => num(trade.quoteReserve), true)
  const holders = series(timed, (trade) => (trade.holders != null && trade.holders > 0 ? trade.holders : null))
  const sentences = [
    ...moveBeats(caps, voice, (fromPoint, toPoint, up) => {
      const when = clock(toPoint.iso, timeZone)
      const before = usdCompact(fromPoint.v)
      const after = usdCompact(toPoint.v)
      return up
        ? pick(voice, [
            `Around ${when} the cap climbed from ${before} to ${after}.`,
            `The cap stepped up to ${after} around ${when}, from ${before}.`,
            `${cap(later(toPoint, t0))} the cap was ${after}, up from ${before}.`,
            `It pushed from ${before} to ${after} around ${when}.`,
            `You get a lift to ${after} around ${when}. It had been ${before}.`,
            `${name} went from ${before} to ${after} around ${when}.`,
          ])
        : pick(voice, [
            `Around ${when} the cap fell from ${before} to ${after}.`,
            `The cap came down to ${after} around ${when}, from ${before}.`,
            `${cap(later(toPoint, t0))} the cap was ${after}, down from ${before}.`,
            `It slipped from ${before} to ${after} around ${when}.`,
            `You get a drop to ${after} around ${when}. It had been ${before}.`,
            `${name} went from ${before} down to ${after} around ${when}.`,
          ])
    }),
    ...moveBeats(pools, voice, (fromPoint, toPoint, up) => {
      const when = clock(toPoint.iso, timeZone)
      const before = amount(fromPoint.v, quote)
      const after = amount(toPoint.v, quote)
      return up
        ? pick(voice, [
            `The pool grew from ${before} to ${after} around ${when}.`,
            `Around ${when} there was ${after} in the pool, up from ${before}.`,
            `${cap(later(toPoint, t0))} the pool held ${after}. Before that it was ${before}.`,
            `More ${quote} showed up around ${when}: ${before} to ${after}.`,
            `Pool size rose to ${after} around ${when}.`,
            `${name}'s pool went from ${before} to ${after} around ${when}.`,
          ])
        : pick(voice, [
            `The pool shrank from ${before} to ${after} around ${when}.`,
            `Around ${when} the pool was down to ${after}, from ${before}.`,
            `${cap(later(toPoint, t0))} the pool held ${after}. It had been ${before}.`,
            `${quote} left the pool around ${when}: ${before} down to ${after}.`,
            `Pool size fell to ${after} around ${when}.`,
            `${name}'s pool went from ${before} down to ${after} around ${when}.`,
          ])
    }),
    ...moveBeats(holders, voice, (fromPoint, toPoint, up) => {
      const when = clock(toPoint.iso, timeZone)
      const before = formatReportNumber(fromPoint.v)
      const after = formatReportNumber(toPoint.v)
      return up
        ? pick(voice, [
            `Holders went from ${before} to ${after} around ${when}.`,
            `Around ${when} the holder count was ${after}, up from ${before}.`,
            `The crowd grew to ${after} around ${when}.`,
            `${after} holders around ${when}, from ${before} before that.`,
            `More wallets by ${when}: ${before} to ${after}.`,
            `${name} picked up holders, ${before} to ${after}, around ${when}.`,
          ])
        : pick(voice, [
            `Holders fell from ${before} to ${after} around ${when}.`,
            `Around ${when} holders were down to ${after}, from ${before}.`,
            `The crowd thinned to ${after} around ${when}.`,
            `${after} holders around ${when}. It had been ${before}.`,
            `Wallets dropped by ${when}: ${before} to ${after}.`,
            `${name} lost holders, ${before} to ${after}, around ${when}.`,
          ])
    }),
    ...clipBeats(timed, "BUY", voice, timeZone, quote),
    ...clipBeats(timed, "SELL", voice, timeZone, quote),
    ...sliceBeats(caps, t0, voice, (point) => {
      const when = later(point, t0)
      const value = usdCompact(point.v)
      return pick(voice, [
        `${cap(when)}, the cap was ${value}.`,
        `The cap was ${value} ${when}.`,
        `${cap(when)} you're looking at a ${value} cap.`,
        `Cap check ${when}: ${value}.`,
        `${value} was the cap ${when}.`,
        `${name} was about ${value} ${when}.`,
      ])
    }),
    ...sliceBeats(pools, t0, voice, (point) => {
      const when = later(point, t0)
      const value = amount(point.v, quote)
      return pick(voice, [
        `${cap(when)}, the pool held ${value}.`,
        `The pool had ${value} ${when}.`,
        `${cap(when)} there was ${value} pooled.`,
        `Pool check ${when}: ${value}.`,
        `${value} was sitting in the pool ${when}.`,
        `${name}'s pool was ${value} ${when}.`,
      ])
    }),
  ]
  return fillNearLimit(base, sentences)
}
