import { formatReportNumber, formatReportUsd, REPORT_TIME_ZONE } from "./behaviour-report"
import { shortAddress } from "./format"
import { toAddressLabel } from "./to-profit"
import type { RelatedPair } from "./token-pairs"
import type { PoolView, Trade } from "./types"

/** One story stays within this many characters. */
export const REPORT_CHAR_LIMIT = 4500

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

function displayedCapMove(points: Point[]): "none" | "flat" | "up" | "down" {
  if (points.length < 2) return "none"
  let peak = points[0]
  for (const point of points) if (point.v > peak.v) peak = point
  const open = usdCompact(points[0].v)
  const high = usdCompact(peak.v)
  const last = usdCompact(points[points.length - 1].v)
  if (open === high && high === last) return "flat"
  const first = points[0].v
  const end = points[points.length - 1].v
  if (end > first * 1.15) return "up"
  if (first > 0 && end < first * 0.85) return "down"
  return "flat"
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

  if (open === high && high === now) {
    return capReport(
      pick(voice, [
        `${name}'s market cap stayed around ${open} the whole way. There isn't a rise and a fall to walk through.`,
        `The cap never really left ${open}. Open, high, and the last trade all read the same.`,
        `${name} didn't give us a cap story. It sat around ${open} from the first trade to the last.`,
        `No swing in the cap. It was ${open} at the start and ${open} at the end.`,
        `You won't find a peak above the open here. The cap stayed ${open}.`,
        `${name} held around ${open}. The high and the ending are the same number.`,
      ]),
    )
  }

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
  const capMove = displayedCapMove(caps)
  const capUp = capMove === "up"
  const capDown = capMove === "down"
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
  const capMove = displayedCapMove(caps)
  const capUp = capMove === "up"
  const capDown = capMove === "down"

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
  const capWasFlat = displayedCapMove(caps) === "flat"
  let split = ""
  if (
    !capWasFlat &&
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

  const rest = others.filter((pair) => pair !== deeper)
  const shown = rest.slice(0, 4)
  const listed = shown.map((pair) => describeOther(pair, pool, voice))
  const hidden = rest.length - shown.length
  const extra =
    hidden > 0
      ? pick(voice, [
          ` ${formatReportNumber(hidden)} more pools aren't written out.`,
          ` There are ${formatReportNumber(hidden)} more I didn't spell out.`,
          ` Plus ${formatReportNumber(hidden)} smaller ones.`,
          ` I'm leaving ${formatReportNumber(hidden)} more off this note.`,
          ` Another ${formatReportNumber(hidden)} pools exist beyond these.`,
          ` ${name} has ${formatReportNumber(hidden)} more pools than the ones above.`,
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

function read(voice: number, lines: readonly string[]): string {
  return pick(voice, lines)
}

function capShape(points: Point[], t0: number): "blank" | "flat" | "spike" | "grind" | "held" | "down" | "up" {
  if (points.length === 0) return "blank"
  if (displayedCapMove(points) === "flat") return "flat"
  const first = points[0]
  const last = points[points.length - 1]
  let peak = points[0]
  for (const point of points) if (point.v > peak.v) peak = point
  const span = Math.max(last.t - t0, 1)
  const early = peak.t - t0 <= 30 * 60 * 1000 || (peak.t - t0) / span <= 0.1
  const gaveBack = last.v < peak.v * 0.4
  const nearHigh = last.v >= peak.v * 0.8
  const grind = peak.t === last.t && last.v >= first.v * 1.5
  if (grind) return "grind"
  if (early && gaveBack) return "spike"
  if (nearHigh && last.v >= first.v * 1.15) return "held"
  if (last.v < first.v * 0.85 || gaveBack) return "down"
  return "up"
}

function dayStory(trades: Trade[], pool: PoolView, t0: number, timeZone: string, voice: number): { cap: string; pool: string; holders: string; flow: string; door: string; end: string } {
  const name = pool.baseSymbol || "This token"
  const quote = quoteLabel(pool.quoteSymbol)
  const caps = series(trades, (trade) => num(trade.marketCapUsd))
  const shape = capShape(caps, t0)
  const cap =
    shape === "spike"
      ? pick(voice, [
          `${name} had its moment early, and then the moment was over. The top arrived before the tape had any age to it, and the last trade is what was left after that top got handed back. Someone at the open saw a spike. Someone at the end never did. They would describe two different tokens, and both of them would be telling the truth about the hour they were actually there. The high is the memory. The ending is the token. The prints in between only walk you from one to the other.`,
          `The price plot of ${name} is a pop that did not get to grow old. It made its high while the tape was still young, and by the last trade most of that high was gone. The open, the top, and the ending are three different afternoons. Remember the top if you want to know what people got excited about. Remember the ending if you want to know what ${name} is.`,
          `That early high is the whole price story. It showed up, it did not stay, and the rest of the tape is the market giving it back. ${name} at the start and ${name} at the end share a name and not much else. The last trade is the one that is still true.`,
        ])
      : shape === "flat" || shape === "blank"
        ? pick(voice, [
            shape === "blank"
              ? `There is no price plot, because the cap was never filled in. ${name} has to be understood from the pool and the trading, not from a chart.`
              : `${name}'s price never became a plot. The cap sat on the same figure from the first trade to the last. There is no spike to brag about and no crash to blame. A still price can still have a busy tape. It just means the market never decided this token was worth a different headline, so whatever changed, it changed somewhere other than the market cap.`,
            shape === "blank"
              ? `${name} never got a cap, so the story cannot be a rise or a fall.`
              : `Nothing happened to the headline price. Open and ending are the same kind of number. ${name} was not marked up and it was not marked down. If you came looking for a chart story, it is not here. The life of this tape is in the pool, the wallets, and whether anyone was actually trading.`,
            shape === "blank"
              ? `No cap numbers, so ${name}'s price stays out of the story.`
              : `The cap refused to move. That is the price story, and it is a short one on purpose. ${name} kept the same figure the whole way. A flat cap is not a missing chapter. It is a chapter in which the price stood still while everything else either stood with it or didn't.`,
          ])
        : shape === "grind"
          ? pick(voice, [
              `${name} climbed, and the climb was still intact at the last trade. There is no famous early top sitting in the past. The best price is the current one. This is a grind that did not die before the tape ended. You are looking at a gain that was still there, not at the leftovers of a gain.`,
              `The high and the ending are the same moment. ${name} walked up and did not hand it back. Whatever the pool did beside it, the price itself kept the move through the last trade.`,
              `This is not a spike that already failed. ${name} is more expensive at the end than at the start, and the ending is the top. The price story stops on its best number.`,
            ])
          : shape === "held"
            ? pick(voice, [
                `${name} made a high and kept it. The last trade still lives in that neighborhood. This is not a flicker that vanished, and it is not a chart that only looked good for a few minutes. The gain was still the gain when the tape stopped.`,
                `The move held. ${name} reached a high and the ending did not walk away from it. Someone who arrived late still found the rally, not the wreckage of one.`,
                `The cap of ${name} got expensive and stayed expensive. The last trade still looks like the high. That is a rally with a life, not a print that came and went.`,
              ])
            : shape === "down"
              ? pick(voice, [
                  `${name} ended lower than it once was. The high is behind it. What is left is the lower number, and that lower number is the token now. The earlier strength is part of the history. It is not the market you are looking at.`,
                  `The price gave ground. ${name} had a better number and did not keep it. The ending is the cheaper one. That is the cap you would actually be buying if you showed up at the last trade.`,
                  `${name} is cheaper at the end than at its best. The high can stay in the story as the place it fell from. The last trade is the place it landed.`,
                ])
              : pick(voice, [
                  `${name} finished higher than it opened. The gain is real, and the last trade is not a collapse back to the start. It also is not a chart that closed on the exact top. The rise is the story. The small step off the high is just how the tape ended. Someone who bought the open is ahead. Someone who bought the exact high is not, and that is an ordinary ending for a token that spent the tape getting more expensive. You do not need the prints in the middle to know which of those you are. The open, the best point, and the last trade already say it. ${name} made a higher price and kept a real piece of it.`,
                  `The cap is up from the open, and a good part of that rise was still there at the end. ${name} made its money without the last print having to be the very best one. The climb had a life. It was not a single candle that vanished, and it was not a chart that only looked good at the close. Between the open and the end the price got ahead of itself at least once, and the ending is what survived that. Hold onto that. A higher close with the high somewhere behind it is still a win for the open, and it is a loss for anyone who paid the top.`,
                  `${name} is a higher token at the end than at the start. The climb happened. The ending gave a little of it back and kept the rest. That is a rise with a normal close, not a blow-off that already failed. The tape's job was to get from a cheaper open to a richer ending, and it did that. The best print is part of the memory. The last print is the market you would actually be standing in. Both of them are above the open. That is the price story, said once.`,
                ])

  const pools = series(trades, (trade) => num(trade.quoteReserve), true)
  let poolText = `The ${quote} balance never showed up, so the book under ${name} is a blank. You can talk about the price. You cannot talk about whether anyone left inventory behind it.`
  if (pools.length) {
    let peak = pools[0]
    for (const point of pools) if (point.v > peak.v) peak = point
    const first = pools[0]
    const last = pools[pools.length - 1]
    const capMove = displayedCapMove(caps)
    const closeEnough = (a: number, b: number) => (a === 0 ? b === 0 : Math.abs(a - b) / Math.abs(a) < 0.15)
    const flat = closeEnough(first.v, last.v) && closeEnough(first.v, peak.v)
    const drained = peak.v > 0 && last.v <= peak.v * 0.15
    const poolDown = first.v > 0 && last.v < first.v * 0.85
    const poolUp = first.v > 0 && last.v > first.v * 1.15
    poolText = flat
      ? pick(voice, [
          `The pool did not join the plot. The ${quote} sat where it sat. ${name}'s book did not grow up under the price and it did not get pulled out from under it. Inventory was the quiet part of the tape. It was there, and it stayed the same kind of size.`,
          `Pooled ${quote} barely moved. A still book next to a moving price means the price was doing its work without the inventory changing its mind. Next to a still price, it means the whole market was quiet, not just the chart.`,
          `${name}'s pool held steady. The ${quote} did not become a second story. Whatever people paid, the amount sitting in the pool was the same kind of number at the end as at the start.`,
        ])
      : drained
        ? pick(voice, [
            `The pool was used up. Most of the ${quote} that once sat there is gone. A price on top of an empty book is a different token from a price with the inventory still under it. ${name} kept a chart and lost the ${quote}.`,
            `The fullest the pool ever looked is not the pool you have now. The ${quote} left. ${name} ended with a book that is a scrap of the one it had.`,
            `Almost all the ${quote} walked out. The inventory is the part of ${name} that did not survive the tape. The price can say whatever it says. The pool says the money is gone.`,
          ])
        : capMove === "up" && poolDown
          ? pick(voice, [
              `Here the price and the pool disagreed, and the disagreement is the point. ${name} got more expensive while the ${quote} got thinner. A louder cap on a smaller book is a fragile price. The chart can look strong while the inventory is walking out the door. That is a different token from one whose pool grew up with it.`,
              `People paid up against a book that was getting smaller. The rise in ${name} did not come with more ${quote}. It came with less. That is the mix that fools you, because the cap is the number everyone repeats and the pool is the number that says whether the number can stand.`,
              `Less ${quote} was holding up a higher price by the end. ${name} looks richer on a thinner book than the one it opened with. Believe the thinner book. It is the part that has to pay the next seller.`,
            ])
          : capMove === "down" && poolUp
            ? pick(voice, [
                `The cap fell and the pool got thicker. Someone was willing to add ${quote} while ${name} was being marked down. The inventory grew up in a market that had stopped believing the higher price. That is not a drain. It is ${quote} arriving into a cheaper token.`,
                `More ${quote} showed up as the price gave up. The pool did not follow ${name} down. It went the other way. The book got heavier while the headline got cheaper.`,
                `${name}'s price sank and the pool filled. The ${quote} did not flee the decline. It showed up during it. The ending is a cheaper token with a deeper book than it opened with.`,
              ])
            : capMove === "down" && poolDown
              ? pick(voice, [
                  `The ${quote} left along with the price. This is not a cap rising on a thinner book. Both of them got smaller. ${name} lost value and lost inventory on the same stretch. The decline had company. The pool agreed with it.`,
                  `Price down, pool down. ${name} got cheaper and the book got smaller together. Nobody was refilling the pool to catch the fall. The ${quote} was leaving with the cap.`,
                  `${name} was not marked down on a fatter book. The inventory left with the price. Value and size came off together, which is a plain decline, the kind where the pool agrees with the chart instead of arguing with it.`,
                ])
              : capMove === "up" && poolUp
                ? pick(voice, [
                    `The cap and the pool rose together. The higher price had more ${quote} under it than the open did. ${name} was not being marked up on a book that was walking out. The inventory stayed for the rise.`,
                    `${quote} and the price kept the same company. The pool got deeper while ${name} got more expensive. This is a climb with something underneath it.`,
                    `${name} got more expensive and the book got deeper. The ${quote} did not leave during the rise. It was still there, and there was more of it.`,
                  ])
                : poolDown
                  ? pick(voice, [
                      `The price did not make a move you can see, and the pool still lost ${quote}. ${name}'s book thinned without a matching price story. The inventory changed. The headline did not.`,
                      `Pooled ${quote} fell while the cap stood still. The book got lighter and the price refused to narrate it. That is a quiet drain, not a crash.`,
                      `${name}'s pool ended lighter. The ${quote} left even though the cap never became a plot. The change in this tape is the inventory, not the market cap.`,
                    ])
                  : poolUp
                    ? pick(voice, [
                        `The cap stayed still and the pool grew. Someone added ${quote} without the price leaving the neighborhood it opened in. The book got heavier while the headline stood there.`,
                        `More ${quote} is in the pool, and the cap did not run with it. ${name} collected inventory without collecting a higher price.`,
                        `The pool is the part that actually changed. ${quote} was added. The price of ${name} did not go with it.`,
                      ])
                    : pick(voice, [
                        `The pool moved around without a clean moral. It was fuller at one point than it was at the end, and it did not finish where it started. That is the inventory of ${name}: a fullest moment, a last moment, and a walk between them. Not a drain, and not a straight fill. The ${quote} came and went in the middle, and the ending is just where that stopped. You do not get to call this a pool that backed a rally or a pool that fled one. You get to call it a book that had its own afternoon. The fullest it got and the last row are the two pictures that matter.`,
                        `${quote} had a life of its own beside the cap. The book swelled and eased. ${name}'s inventory is that path, not a single number. Sometimes the pool is the thing that explains the price. Here the pool is its own character. It was not empty at the end, and it was not sitting on its high either. The ${quote} moved. The story of the book is that movement, once, from the open through the fullest point to the last trade.`,
                        `The pool did not sit still, and it did not tell a one-direction story either. ${name}'s ${quote} balance wandered, and the ending is simply where that wander stopped. A wandering book is easy to over-read. It is not a drain unless the ending is a scrap of the high, and it is not a fill unless the ending is the fullest it got. Neither of those is this. The inventory changed hands with the afternoon and finished in between.`,
                      ])
  }

  const holders = series(trades, (trade) => (trade.holders != null && trade.holders > 0 ? trade.holders : null))
  const capMove = displayedCapMove(caps)
  let holderText = `Holders were never looked up, so the crowd is missing. The price and the pool have to stand without knowing whether new wallets showed up for ${name}. Turn on Look up Holders if you want that chapter.`
  if (holders.length) {
    const up = holders[holders.length - 1].v > holders[0].v * 1.15
    const down = holders[holders.length - 1].v < holders[0].v * 0.85
    holderText =
      up && capMove === "down"
        ? pick(voice, [
            `The wallets arrived late. The holder count was still climbing after the cap had already turned down. These were not the people who caught the high. They walked in during the give-back. A bigger crowd in a falling market is a crowd that missed the top and showed up anyway.`,
            `Holders grew while the price fell. The busiest the crowd got was on the way down, not on the way up. ${name} collected people after its best moment was already over.`,
            `New wallets showed up on the way down. ${name} added holders while the market cap was falling. That is a late crowd. They did not get the high. They got what came after it.`,
          ])
        : down && capMove === "up"
          ? pick(voice, [
              `Wallets left while the cap was rising. The price went up without them. ${name} got more expensive and the crowd got smaller. The move did not collect people. It shed them.`,
              `The holder count shrank into the rise. People were leaving while ${name} climbed. A higher price with a thinner crowd is a rally that did not spread.`,
              `${name} got more expensive and lost holders. The climb happened inside a crowd that was getting smaller, not inside a crowd that was arriving for it.`,
            ])
          : !up && !down
            ? pick(voice, [
                `The crowd barely changed. The price may have moved. The number of wallets did not. This was a price story for people who were already holding ${name}, not a wave of new ones.`,
                `Holder count sat in a tight range. ${name} did not collect a new crowd and it did not lose one. The same kind of room, from the first count to the last.`,
                `Same crowd at the end as at the start. ${name}'s price had to do its work without a rush of new wallets. Whoever was there mostly stayed the cast.`,
              ])
            : up && capMove === "flat"
              ? pick(voice, [
                  `Holders grew, and the cap did not. New wallets showed up for ${name} without the price leaving the figure it opened on. They did not get a markup for arriving. The crowd changed. The headline did not.`,
                  `The crowd got bigger while the market cap stayed put. ${name} collected wallets and did not collect a higher price. Showing up was not the same thing as a rally.`,
                  `${name} added holders on a cap that never became a different number. The new wallets joined a price that was standing still.`,
                ])
              : up
                ? pick(voice, [
                    `The crowd grew with the token. New wallets showed up while ${name} was alive, not only after it was over. By the last row the room was bigger than the one that started the tape. That is a different life from a price moving inside the same few wallets. ${name} was picking up people as it went. The first count is the room at the open. The last count is the room that inherited whatever the price had become. More wallets at the end means the story spread.`,
                    `Holders climbed. ${name} was collecting people, not just reprinting a price for the same few wallets. The cast got larger as the tape went on. A rally, or even a quiet tape, feels different when the crowd is growing. These holders were not a fixed audience watching a number change. They were new seats. The busiest count and the last count are the proof. The room ended bigger than it began.`,
                    `${name}'s holder count rose. A bigger crowd by the end means the token did not stay inside the wallets that found it first. Somebody new showed up. Whether they were early or late depends on the cap, and the cap's own chapter says which. What the wallets themselves say is simpler: the cast grew. ${name} finished with more holders than it opened with, and that growth is the crowd's whole story.`,
                  ])
                : capMove === "flat"
                  ? pick(voice, [
                      `Holders fell, and the cap did not move with them. Wallets left a price that was standing still. The exit was about the crowd, not about a chart breaking.`,
                      `The crowd shrank while the cap stayed where it was. People left ${name} without a price crash to point at.`,
                      `${name} lost holders, and the market cap never left its opening figure. The story of the exit is the wallets, not the chart.`,
                    ])
                  : pick(voice, [
                      `The crowd got smaller. Fewer wallets at the end than at the start. ${name} was not gathering people as it went. Some of the room cleared out.`,
                      `Holders fell over the tape. ${name} ended with a thinner crowd than the one it opened with.`,
                      `${name} lost holders. By the last row, part of the opening crowd was gone.`,
                    ])
  }

  const swaps = sortByTime(trades).filter((trade) => trade.type === "BUY" || trade.type === "SELL")
  let flowText = `There were no buys or sells, so ${name} has no trading mood. Nothing changed hands.`
  if (swaps.length) {
    const buys = swaps.filter((trade) => trade.type === "BUY")
    const sells = swaps.filter((trade) => trade.type === "SELL")
    const sum = (rows: Trade[]) => rows.reduce((total, trade) => total + (num(trade.quoteAmount) ?? 0), 0)
    const net = sum(buys) - sum(sells)
    const gross = sum(buys) + sum(sells)
    let kind: "flip" | "sells" | "buys" | "even" = "even"
    const peakPoint = caps.length ? caps.reduce((best, point) => (point.v > best.v ? point : best)) : null
    if (capMove !== "flat" && peakPoint && swaps.some((trade) => Date.parse(trade.timestamp) > peakPoint.t) && swaps.some((trade) => Date.parse(trade.timestamp) <= peakPoint.t)) {
      const before = swaps.filter((trade) => Date.parse(trade.timestamp) <= peakPoint.t)
      const after = swaps.filter((trade) => Date.parse(trade.timestamp) > peakPoint.t)
      const beforeNet = sum(before.filter((trade) => trade.type === "BUY")) - sum(before.filter((trade) => trade.type === "SELL"))
      const afterNet = sum(after.filter((trade) => trade.type === "BUY")) - sum(after.filter((trade) => trade.type === "SELL"))
      if (beforeNet > 0 && afterNet < 0) kind = "flip"
    }
    if (kind !== "flip") kind = Math.abs(net) <= gross * 0.15 || gross === 0 ? "even" : net < 0 ? "sells" : "buys"
    let quiet = ""
    let longest = 0
    for (let i = 1; i < swaps.length; i += 1) {
      const gap = (Date.parse(swaps[i].timestamp) - Date.parse(swaps[i - 1].timestamp)) / 1000
      if (gap > longest) longest = gap
    }
    if (longest >= 30 * 60) quiet = ` There was a real quiet stretch in it, ${spokenDuration(longest)} when the market actually stopped.`
    const marked = swaps.filter((trade) => trade.dextoolsBot === true || trade.dextoolsBot === false)
    let bots = ""
    if (marked.length) {
      const botCount = marked.filter((trade) => trade.dextoolsBot === true).length
      bots =
        botCount / marked.length >= 0.5
          ? ` A lot of the swaps were bots or smart contracts, so a good part of that conversation was automatic.`
          : botCount === 0
            ? ` The marked swaps were not bots. This was people, or at least it was not flagged as a machine.`
            : ` Bot or smart contract marks were rare. Most of the tape was not flagged.`
    }
    flowText =
      kind === "flip"
        ? pick(voice, [
            `The mood changed at the top. Before the high, ${quote} was still coming in. After the high, selling took over. ${name} is two stretches sharing a name: the buying into the top, and the selling after it.${quiet}${bots} That turn is the trading story. It was not one mood from the first swap to the last.`,
            `${name} flipped. Buys led into the high, and then selling took the room. The tape changes character at the top.${quiet}${bots} You can feel the break even without reading every fill.`,
            `Up to the high, the buys were in charge. After it, the sells were. ${name} did not keep the same mood.${quiet}${bots} The second half of the tape is a different market from the first.`,
          ])
        : kind === "sells"
          ? pick(voice, [
              `Selling had the room. More ${quote} left than arrived. ${name}'s tape was paying the pool out, not filling it.${quiet}${bots} The heavier hand was the sell.`,
              `The trading mood was people taking ${quote} out. Buys never matched the sells.${quiet}${bots} ${name} spent the tape on the way out of the pool.`,
              `${name} was sold harder than it was bought. The flow paid ${quote} out.${quiet}${bots} That is the whole mood: a market that was exiting.`,
            ])
          : kind === "buys"
            ? pick(voice, [
                `Buying had the room. More ${quote} came in than left. ${name}'s tape was putting inventory in, not taking it out.${quiet}${bots} The heavier hand was the buy.`,
                `The mood stayed on the buy side. Sells never caught up to the ${quote} coming in.${quiet}${bots} ${name} spent the tape being accumulated.`,
                `${name} was bought harder than it was sold. The flow kept adding ${quote}.${quiet}${bots} Nobody turned the tape into an exit.`,
              ])
            : pick(voice, [
                `Buys and sells roughly cancelled. ${name} changed hands without a side clearly winning the ${quote}.${quiet}${bots} The tape can be long and still go nowhere in net terms. People traded. The pool did not end up owing the story to the buyers or to the sellers. A balanced book feels different from a book that paid ${quote} out after a top, and it feels different from a book that only accumulated. This one stayed in the middle. The argument happened. It did not get settled.`,
                `The book was close to even. Nobody took the room for long. ${quote} in and ${quote} out were the same kind of size.${quiet}${bots} ${name} was a market that swapped, not a market that chose. You can have a lot of trades and still have no winner. That is this tape. The buys showed up, the sells showed up, and by the end the ${quote} had mostly changed pockets rather than left the building or filled it.`,
                `${name}'s buys and sells balanced. The trading did not crown a side.${quiet}${bots} It was a market that swapped and went nowhere in net ${quote}. That balance is the mood. Not a flip, not a rush in, not a rush out. Just two sides doing about the same amount of work. If the price moved anyway, it moved on a book that was not being drained by one side or fed by the other.`,
              ])
  }

  const swapsForDoor = trades.filter((trade) => trade.type === "BUY" || trade.type === "SELL")
  const doorCounts = new Map<string, number>()
  for (const trade of swapsForDoor) {
    const label = toAddressLabel(trade.router)
    if (label === "Unknown") continue
    doorCounts.set(label, (doorCounts.get(label) ?? 0) + 1)
  }
  const ranked = [...doorCounts.entries()].sort((a, b) => b[1] - a[1])
  const known = ranked.reduce((total, [, count]) => total + count, 0)
  const doorText =
    known === 0
      ? pick(voice, [
          `${name} changed hands on ${pool.dex}, ${pool.chainName}, and the trades never name the router. The room is clear. The door is not. You know where it traded. You do not know which app the crowd was standing in. A named router would tell you whether everyone was using the same button. Without it, ${name} is just a pool on ${pool.dex}. The habit, if the traders had one, did not get written down on these rows. The exchange is the part you can stand in. The path is blank.`,
          `The exchange is ${pool.dex} on ${pool.chainName}. The router was never filled in, so ${name} has a room and no front door to point at. That missing door matters less than the price and the pool, and it still leaves a hole. You cannot say the crowd shared an app, and you cannot say they wandered in from everywhere. You can only say the swaps happened here. ${pool.dex} is the setting. The rest of the route is offstage.`,
          `We can place ${name} on ${pool.dex}, ${pool.chainName}. We cannot say which contract the swaps were sent to. The habit, if there was one, is invisible. Some tokens are a pool plus a favorite router, and that favorite router becomes part of the character. This tape does not give ${name} that character. It gives the exchange and then it stops. The trades are real. The doorway is not filled in.`,
        ])
      : Math.round((ranked[0][1] / known) * 100) >= 70
        ? pick(voice, [
            `${name} had a habit. Almost every swap walked through ${ranked[0][0]} on ${pool.dex}. One door, used over and over, means people were reaching this pool the same way. The path is part of how the token lived. It was not a crowd wandering in from every app at once. It was a shared door.`,
            `The crowd used ${ranked[0][0]}. On ${pool.dex}, ${pool.chainName}, that contract is the way in. ${name} was found through one path, and a shared path is a kind of culture. The same button, the same route, trade after trade.`,
            `${ranked[0][0]} carried ${name}. On ${pool.dex}, that contract is the front door. A token everyone reaches the same way feels tighter than a token people stumble into from all over. This one had the tight version.`,
          ])
        : pick(voice, [
            `No single router owned ${name}. The busiest was ${ranked[0][0]}, and it did not take the crowd. People came through different doors on ${pool.dex}. The token never grew one habit for how you reach it.`,
            `The swaps were scattered across routers, with ${ranked[0][0]} only in the lead. ${name} on ${pool.dex} was a pool people found from more than one place. There is no front door. There are several.`,
            `${name} did not have a favorite door. ${ranked[0][0]} was the most common, and the rest was mixed. The exchange is ${pool.dex}. The path was not one path.`,
          ])

  const end = pick(voice, [
    `That is the life of ${name} on this tape. One price path, one pool, one crowd, one mood of buying and selling, and one way of reaching the pool. The other markets of the same contract say whether this pair is even the deep one. The small prints are only the walk between those facts. If you remember the open, the fullest point, and the last trade, for the cap and for the pool and for the holders, you have the story. The rows in the middle are how a market spends an afternoon. They are not extra chapters. ${name} on ${pool.dex} is that afternoon: what the price became, what the ${quote} did beside it, who held it by the end, and how the buying and selling felt on the way. If another pool of this contract is deeper, this was a side room with a real afternoon. If this is the deep one, the afternoon is the market.`,
    `So that is ${name}. The price took the path it took, the ${quote} did what the pool chapter says, the wallets did what the holder chapter says, and the trading kept the mood it kept. That is the story the tape adds up to. More trades would only change it if they changed the ending. They do not each deserve their own line. ${name} is the ending, the high it came from, the ${quote} left in the pool, and the crowd that was there for it, on ${pool.dex}, ${pool.chainName}. Another pool of this contract, if it holds more, is the real table. If nothing else is deeper, ${name}'s table is the one in this story.`,
    `Leave ${name} there. The cap, the ${quote} behind it, the holders, the turn or the balance in the trading, and the door they used. The rest of the rows are how it got from the open to the last trade. The ending is the token you would be buying now. The high is where that ending came from, when the ending and the high are not the same moment. Who showed up, and whether they were on time, is the human part. ${pool.dex} is just where all of that happened. Put the other pools of this contract next to it and you know if this room was the deep market or a side room. A deeper pool somewhere else means this chart can sound loud while the real inventory sits next door. A quieter map, or no other pool at all, means the afternoon you just read is the market itself. That is ${name}: the price it earned, the ${quote} that stayed or left, the people who held it, the mood of the buys and sells, and the room on ${pool.dex} where it all happened.`,
  ])
  const capExtra =
    shape === "spike"
      ? pick(voice, [
          `People who remember ${name} will remember that early top. People holding it at the end are holding what the top left behind. Those are not the same afternoon.`,
          `The spike is the memory. The last trade is the job. ${name} did the exciting part first and spent the rest of the tape undoing it.`,
          `Call it a launch that did not stick. ${name} showed its best price while the tape was young, and the ending is the quieter, cheaper token.`,
        ])
      : shape === "flat" || shape === "blank"
        ? pick(voice, [
            `${name} did not have a high that came and went. The figure at the open is the figure at the end. The chart declined to become the story.`,
            `There is no peak to nostalgize. ${name} kept one number, and that stillness is the price chapter in full.`,
            `A cap that sits still is allowed to be a short chapter. ${name}'s price did not rise, and it did not fall. The other chapters have to earn the rest of the story.`,
          ])
        : shape === "down"
          ? pick(voice, [
              `The better price is history. ${name} at the last trade is the cheaper one, and that cheaper one is what the tape leaves you with.`,
              `${name} had its strength and did not keep it. The landing is the story now. The high is only where it fell from.`,
              `If you met ${name} at the end, you met the lower number. The higher one is earlier in the same tape, and it did not survive.`,
            ])
          : shape === "grind" || shape === "held"
            ? pick(voice, [
                `The good news survived to the end. ${name} did not spend the tape giving the move back. The last trade still belongs to the rise.`,
                `${name}'s best prices and its last prices are the same neighborhood. This rally was still standing when the trades stopped.`,
                `You can describe ${name} by the ending, because the ending did not betray the high. The climb is still the token.`,
              ])
            : pick(voice, [
                `${name} is richer at the end than at the open, and the very top is a little behind that ending. The rise is real. The close is just not the peak itself.`,
                `Anyone who bought the open is in a better price than they started. Anyone who paid the exact high is not. ${name} kept the gain and gave back the froth.`,
                `The climb is what ${name} did. The last trade is a step off the best print, still well clear of the open. That is a normal, successful close.`,
              ])
  const flowKind = flowText.includes("flipped") || flowText.includes("selling took") || flowText.includes("sells were")
    ? "flip"
    : flowText.includes("Selling had") || flowText.includes("sold harder") || flowText.includes("taking")
      ? "sells"
      : flowText.includes("Buying had") || flowText.includes("bought harder") || flowText.includes("buy side")
        ? "buys"
        : flowText.includes("no buys")
          ? "none"
          : "even"
  const flowExtra =
    flowKind === "flip"
      ? pick(voice, [
          `Before the high and after the high are two markets. ${name} was being bought into the top and sold once the top was in. The quiet, if the tape went quiet, is the pause between those two moods.`,
          `The turn is the scene. ${name} did not keep one mood from the first swap to the last. Buying built the high. Selling inherited it.`,
          `You can split ${name} at the high and get two stories. The first is accumulation. The second is the exit. The pause in the middle, when there is one, is the market holding its breath between them.`,
        ])
      : flowKind === "sells"
        ? pick(voice, [
            `${name}'s heavier hand was the sell. ${quote} was leaving. The tape was an exit, not a build.`,
            `More ${quote} went out than came in. ${name} spent the session paying the pool down.`,
            `The mood never flipped into buying. ${name} was being sold, and the sells were the ones that set the tone.`,
          ])
        : flowKind === "buys"
          ? pick(voice, [
              `${name}'s heavier hand was the buy. ${quote} was arriving. The tape was a build, not an exit.`,
              `More ${quote} came in than left. ${name} spent the session being accumulated.`,
              `The sells never took the room. ${name} was being bought, and that buying is the mood of the whole tape.`,
            ])
          : flowKind === "none"
            ? pick(voice, [
                `Without buys and sells, ${name} has no mood to describe. The tape is liquidity, or it is empty.`,
                `Nothing changed hands, so there is no buy-and-sell chapter for ${name}.`,
                `${name} did not trade in the way a story about flow needs. There were no swaps.`,
              ])
            : pick(voice, [
                `Neither side took ${name}. The ${quote} that came in and the ${quote} that left were the same kind of size, so the trading itself did not pick a winner.`,
                `${name} changed hands and the pool did not end up owing the day to buyers or to sellers. The argument happened. It settled in the middle.`,
                `A balanced tape can still be a long tape. ${name}'s buys and sells did about the same work, and the net ${quote} is the proof that nobody won.`,
              ])
  const holderExtra = /way down|arrived late|market cap was falling/i.test(holderText)
    ? pick(voice, [
        `They were late, and lateness is the point. ${name}'s new holders did not catch the high. They arrived while it was already being given back, so the bigger crowd is not a sign the top was healthy.`,
        `A rising holder count on a falling cap is a crowd walking in after the movie. ${name} got more wallets and a worse price in the same stretch.`,
        `The holders and the price were on different clocks. ${name} was collecting people on the way down. The top had already happened without them.`,
      ])
    : /cap did not|stayed put|standing still|never became a different/i.test(holderText)
      ? pick(voice, [
          `The new wallets did not get a story from the price, because the price did not move. ${name} changed its crowd and kept its number.`,
          `More holders, same cap. ${name} spread to more wallets without ever becoming a more expensive token.`,
          `Showing up was the event. ${name}'s price refused to celebrate it. The crowd grew inside a number that stood still.`,
        ])
      : /grew|climbed|rose|bigger crowd|collecting people/i.test(holderText)
        ? pick(voice, [
            `The room got bigger while ${name} was still alive. That is a public tape, not a private one. The last count is a larger cast than the first.`,
            `${name} did not keep its price move inside the original wallets. New ones joined, and the holder count at the end is the proof.`,
            `More wallets by the last row means ${name} spread. The crowd is part of the rise, not a footnote after it.`,
          ])
        : pick(voice, [
            `The crowd did not become the plot. ${name}'s wallet count at the end is the same kind of room it opened with, or a smaller one. The price had to do its work without a wave of new people.`,
            `Holders are the quiet line on ${name}. They did not surge into a new story of their own. The cast stayed, or it thinned.`,
            `${name}'s wallets did not rewrite the tape. Whatever the price did, it did it without a rush of new holders piling in at the end.`,
          ])
  const doorExtra = /never name|never filled|invisible|not the router/i.test(doorText)
    ? pick(voice, [
        `So ${name} has an exchange and not a habit. ${pool.dex} is where it happened. Which button people pressed is not in the tape.`,
        `You can stand in the room, ${pool.dex} on ${pool.chainName}, and still not know the door. ${name}'s path in was not recorded.`,
        `The missing router is a blank, not a mystery worth inventing. ${name} traded on ${pool.dex}. That is the setting we actually have.`,
      ])
    : /front door|habit|carried|shared door|way in/i.test(doorText)
      ? pick(voice, [
          `One door, over and over, means ${name} had a custom. People were not wandering in from every app. They were using the same path onto ${pool.dex}.`,
          `That shared router is part of ${name}'s character. The pool had a front door, and the tape shows the crowd knew it.`,
          `${name} was reached the same way, trade after trade. On ${pool.dex}, the habit is as real as the price.`,
        ])
      : pick(voice, [
          `No favorite door. ${name} on ${pool.dex} was found from more than one place, and the tape never settled on a single path.`,
          `The routers were mixed. ${name} did not grow a custom. People arrived however they arrived.`,
          `${pool.dex} is the room. The doors were several. ${name} has a market and not a single way into it.`,
        ])
  const poolExtra = /did not join|held steady|barely moved|same kind of size/i.test(poolText)
    ? pick(voice, [
        `The ${quote} was the quiet character. ${name}'s book did not grow a plot of its own. It sat there, the same kind of size, while the trades went by.`,
        `Inventory did not argue with the tape. The ${quote} in ${name}'s pool finished the way it started, near enough that the book is not the twist.`,
        `${name}'s pool stayed a steady amount of ${quote}. The price chapter does not get a surprise from the inventory.`,
      ])
    : /thinner|getting smaller|less ${quote}|smaller book/i.test(poolText)
      ? pick(voice, [
          `Read that thinner book carefully. ${name} got more expensive on less ${quote}. The chart is the loud part. The pool is the part that has to pay the next seller.`,
          `A higher price on a smaller pool is the fragile kind. ${name}'s cap can look strong while the ${quote} underneath is leaving.`,
          `The disagreement is the scene. ${name}'s price rose. The ${quote} did not stay to support it. Believe the thinner book.`,
        ])
      : /left with the price|came off together|agrees with the chart|both of them/i.test(poolText)
        ? pick(voice, [
            `Price and inventory told the same story. ${name} got cheaper and the ${quote} got smaller. Nobody was refilling the pool to catch the fall.`,
            `This decline had company. The ${quote} left while ${name} was being marked down, so the ending is a smaller token and a smaller book.`,
            `${name} did not get cheaper on a deeper pool. The ${quote} agreed with the drop and went with it.`,
          ])
        : /deeper|rose together|same company|still there/i.test(poolText)
          ? pick(voice, [
              `The rise had something under it. ${name} got more expensive and the pool got deeper, so the higher price was not standing on a book that was walking out.`,
              `${quote} stayed for the climb. ${name}'s more expensive ending has more inventory under it than a thin markup would.`,
              `Price and pool moved together. ${name} was marked up with ${quote} still in the book, and more of it, not less.`,
            ])
          : pick(voice, [
              `The ${quote} had its own afternoon. ${name}'s pool was fuller at one moment than at the last, and the ending is simply where that stopped.`,
              `Not a straight fill and not a drain. ${name}'s inventory wandered, and the last balance is the picture you are left with.`,
              `The book moved. ${name}'s ${quote} swelled and eased, and the story of the pool is that path rather than a single moral.`,
            ])
  return {
    cap: `${cap} ${capExtra}`,
    pool: `${poolText} ${poolExtra}`,
    holders: `${holderText} ${holderExtra}`,
    flow: `${flowText} ${flowExtra}`,
    door: `${doorText} ${doorExtra}`,
    end,
  }
}

/**
 * One spoken story for this token. The voice follows the contract.
 * It tells the cap, the pool, holders, how people traded, the exchange, and other pools of the same contract.
 * It does not repeat ticks to fill space. Filters do not apply.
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
  const span = t1 > t0 ? spokenDuration((t1 - t0) / 1000) : "a very short stretch"
  const from = clock(new Date(t0).toISOString(), timeZone)
  const to = clock(new Date(t1).toISOString(), timeZone)
  const wallets = new Set(timed.map((trade) => trade.maker.trim().toLowerCase()).filter(Boolean)).size
  const who =
    wallets > 1
      ? `${formatReportNumber(wallets)} different wallets show up in the trades`
      : wallets === 1
        ? "one wallet did the trading"
        : "the wallet names aren't filled in"
  const opening = read(voice, [
    `This is the story of ${name}. The trades we have run from ${from} to ${to}, ${span} on ${pool.dex}. ${cap(who)}. What follows is the shape of the cap, the ${quote} in the pool, the holders, the way people bought and sold, and whether this pair is the real market for the contract.`,
    `Let me tell you ${name} the way it actually played out. ${formatReportNumber(timed.length)} trades, ${from} through ${to}, on ${pool.dex}. ${cap(who)}. I'll stay with the cap, the pool, the holders, the buying and selling, and the other pools of this same contract.`,
    `${name}, from the start of these trades to the end. That's ${span}, ${from} to ${to}, on ${pool.chainName}. ${cap(who)}. The story is the market cap, how much ${quote} sat in the pool, who held it, how the buys and sells felt, and where else this contract trades.`,
    `Here's ${name} as one story, not a pile of rows. ${pool.dex}, ${span}, ${from} to ${to}. ${cap(who)}. Watch the cap first, then the pool, then the holders, then the trading, then the other markets.`,
    `If you only remember a few things about ${name}, let them be these. The trades cover ${span}, from ${from} to ${to}. ${cap(who)}. The cap, the pooled ${quote}, the holders, the buy and sell mood, and the other pools of the contract are the parts that matter.`,
    `${name} on ${pool.dex}. ${formatReportNumber(timed.length)} trades over ${span}, ${from} to ${to}. ${cap(who)}. I'm going to tell it in order: what the cap did, what the pool did, what the holders did, how the trading turned, and whether a bigger pool of this contract exists somewhere else.`,
  ])
  const day = dayStory(timed, pool, t0, timeZone, voice)
  const capStory = mcapReport(timed, pool, t0, timeZone, voice)
  const poolStory = poolReport(timed, pool, t0, timeZone, voice)
  const holderStory = holdersReport(timed, pool, t0, voice)
  const flowStory = flowReport(timed, pool, timeZone, voice)
  const exchangeStory = exchangeReport(timed, pool, voice)
  const pairStory = pairsReport(pool, lookup, voice)
  const text = [opening, capStory, day.cap, poolStory, day.pool, holderStory, day.holders, flowStory, day.flow, exchangeStory, day.door, pairStory, day.end].filter((part) => part.trim())
  return capReport(text.join("\n\n"))
}
