import assert from "node:assert/strict"
import test from "node:test"
import {
  REPORT_CHAR_LIMIT,
  buildComprehensiveReport,
  capReport,
  reportVoice,
  type PairLookup,
} from "./comprehensive-report"
import type { PoolView, Trade } from "./types"
import { parseDexTokenPairs } from "./token-pairs"

function trade(partial: Partial<Trade> & Pick<Trade, "id" | "type" | "timestamp">): Trade {
  return {
    txNo: 0,
    blockNumber: 1,
    logIndex: 0,
    priceUsd: null,
    marketCapUsd: null,
    totalUsd: null,
    priceQuote: null,
    baseAmount: "0",
    quoteAmount: "0",
    baseReserve: null,
    quoteReserve: null,
    holders: null,
    maker: "0xabc",
    router: "",
    makerTxCount: 0,
    makerTags: [],
    txHash: "0x1",
    fundedBy: null,
    fundedByAddress: null,
    gasPriceGwei: null,
    gasFeeWei: null,
    gasFeeTotalEth: null,
    ...partial,
  }
}

const pool: PoolView = {
  chainId: "ether",
  chainName: "Ethereum",
  address: "0x80",
  dex: "Uniswap V4",
  baseSymbol: "EPE",
  quoteSymbol: "ETH",
  baseAddress: "0xbase",
  quoteAddress: "0x0",
  createdAt: null,
  priceUsd: null,
  reserveUsd: null,
  baseTotalSupply: null,
  dextoolsUrl: "",
  explorerTx: "",
  explorerAddress: "",
}

const ready: PairLookup = { status: "ready", pairs: [] }
const router = "0x66a9893cc07d91d95644aedd05d03f95e1dba8af"

test("capReport keeps a report inside the character limit and ends on a sentence", () => {
  const long = Array.from({ length: 120 }, (_, index) => `Sentence ${index} stays intact so the cut can land on a period.`).join(" ")
  assert.ok(long.length > REPORT_CHAR_LIMIT)
  const capped = capReport(long)
  assert.ok(capped.length <= REPORT_CHAR_LIMIT)
  assert.ok(capped.endsWith("."))
})

test("reports describe a launch spike, holder split, flow flip, and a side pool", () => {
  const trades = [
    trade({
      id: "b1",
      type: "BUY",
      timestamp: "2026-11-26T15:00:00.000Z",
      marketCapUsd: "100000",
      quoteReserve: "2",
      holders: 10,
      quoteAmount: "1",
      router,
      dextoolsBot: false,
    }),
    trade({
      id: "b2",
      type: "BUY",
      timestamp: "2026-11-26T15:10:00.000Z",
      marketCapUsd: "500000",
      quoteReserve: "3",
      holders: 40,
      quoteAmount: "1.2",
      router,
      dextoolsBot: false,
    }),
    trade({
      id: "s1",
      type: "SELL",
      timestamp: "2026-11-26T15:20:00.000Z",
      marketCapUsd: "800000",
      quoteReserve: "2.2",
      holders: 50,
      quoteAmount: "0.8",
      router,
      dextoolsBot: true,
    }),
    trade({
      id: "s2",
      type: "SELL",
      timestamp: "2026-11-26T17:00:00.000Z",
      marketCapUsd: "200000",
      quoteReserve: "1.4",
      holders: 80,
      quoteAmount: "4",
      router,
      dextoolsBot: true,
    }),
    trade({
      id: "s3",
      type: "SELL",
      timestamp: "2026-11-26T18:00:00.000Z",
      marketCapUsd: "50000",
      quoteReserve: "1.1",
      holders: 90,
      quoteAmount: "0.3",
      router,
      dextoolsBot: true,
    }),
  ]
  const lookup: PairLookup = {
    status: "ready",
    pairs: [
      {
        chainId: "ethereum",
        dexId: "uniswap-v4",
        pairAddress: "0x80",
        baseSymbol: "EPE",
        quoteSymbol: "ETH",
        baseAddress: "0xbase",
        quoteAddress: "0xeeee",
        tokenIsQuote: false,
        liquidityUsd: 80_000,
        volumeH24: 5_000,
        fdvUsd: 50_000,
      },
      {
        chainId: "ethereum",
        dexId: "uniswap-v3",
        pairAddress: "0x99",
        baseSymbol: "EPE",
        quoteSymbol: "USDC",
        baseAddress: "0xbase",
        quoteAddress: "0xusdc",
        tokenIsQuote: false,
        liquidityUsd: 200_000,
        volumeH24: 40_000,
        fdvUsd: 50_000,
      },
    ],
  }
  const text = buildComprehensiveReport(trades, pool, lookup)
  assert.ok(text.length > 0)
  assert.ok(text.length <= REPORT_CHAR_LIMIT)
  assert.match(text, /\$800K/)
  assert.match(text, /gave most|didn't stay|faded|didn't hold|early high is gone|popped early/i)
  assert.match(text, /while the market cap fell|while the price fell|cap was falling/i)
  assert.match(text, /flipped/i)
  assert.match(text, /selling took over/i)
  assert.match(text, /bot|smart contract/i)
  assert.match(text, /most|majority/i)
  assert.match(text, /quiet/i)
  assert.match(text, /Uniswap Universal Router/)
  assert.match(text, /side pool/i)
  assert.match(text, /USDC/)
  assert.match(text, /0xbase/)
})

test("a thinner pool is called out when market cap rises and pooled ETH falls", () => {
  const trades = [
    trade({
      id: "a",
      type: "BUY",
      timestamp: "2026-11-26T15:00:00.000Z",
      marketCapUsd: "100000",
      quoteReserve: "5",
      quoteAmount: "1",
    }),
    trade({
      id: "b",
      type: "BUY",
      timestamp: "2026-11-26T16:00:00.000Z",
      marketCapUsd: "250000",
      quoteReserve: "1",
      quoteAmount: "0.4",
    }),
  ]
  const text = buildComprehensiveReport(trades, pool, ready)
  assert.match(text, /thinner/)
  assert.match(text, /Look up Holders/)
})

test("the only indexed pool is reported as the sole market", () => {
  const trades = [
    trade({ id: "a", type: "BUY", timestamp: "2026-11-26T15:00:00.000Z", quoteAmount: "1", marketCapUsd: "1000" }),
  ]
  const text = buildComprehensiveReport(trades, pool, {
    status: "ready",
    pairs: [
      {
        chainId: "ethereum",
        dexId: "uniswap-v4",
        pairAddress: "0x80",
        baseSymbol: "EPE",
        quoteSymbol: "ETH",
        baseAddress: "0xbase",
        quoteAddress: "0x0",
        tokenIsQuote: false,
        liquidityUsd: 10_000,
        volumeH24: null,
        fdvUsd: null,
      },
    ],
  })
  assert.match(text, /only pool/i)
})

test("two tokens with the same trades are not written the same way", () => {
  const trades = [
    trade({
      id: "a",
      type: "BUY",
      timestamp: "2026-11-26T15:00:00.000Z",
      marketCapUsd: "100000",
      quoteReserve: "5",
      quoteAmount: "1",
    }),
    trade({
      id: "b",
      type: "BUY",
      timestamp: "2026-11-26T16:00:00.000Z",
      marketCapUsd: "250000",
      quoteReserve: "1",
      quoteAmount: "0.4",
    }),
  ]
  const voices = new Set<number>()
  const texts = new Set<string>()
  for (let i = 1; i <= 24; i += 1) {
    const next = { ...pool, baseAddress: `0x${i.toString(16).padStart(40, "0")}`, baseSymbol: "SAME" }
    voices.add(reportVoice(next))
    texts.add(buildComprehensiveReport(trades, next, ready))
  }
  assert.ok(voices.size >= 4)
  assert.ok(texts.size >= 4)
})

test("a long tape stays a story and does not repeat empty cap ticks", () => {
  const trades: Trade[] = []
  let cap = 100_000
  for (let i = 0; i < 70; i += 1) {
    cap = i % 2 === 0 ? cap * 1.45 : cap * 0.72
    trades.push(
      trade({
        id: `t${i}`,
        type: i % 2 === 0 ? "BUY" : "SELL",
        timestamp: new Date(Date.parse("2026-11-26T15:00:00.000Z") + i * 60 * 60 * 1000).toISOString(),
        marketCapUsd: String(Math.round(cap)),
        quoteReserve: String(1 + (i % 7) * 0.4),
        quoteAmount: String(0.15 + (i % 5) * 0.2),
        holders: 20 + i * 3,
        maker: `0x${(i % 9).toString(16).padStart(40, "b")}`,
      }),
    )
  }
  const text = buildComprehensiveReport(trades, pool, ready)
  assert.ok(text.length <= REPORT_CHAR_LIMIT)
  assert.ok(text.length >= 4000, `expected a full story, got ${text.length}`)
  assert.ok(text.length <= 4500)
  assert.doesNotMatch(text, /\$0 to \$0/)
  assert.doesNotMatch(text, /If the crowd|If the book stayed|Don't average|either real for more than a moment|easy to over-explain/)
  const sentences = text.split(/(?<=[.!?])\s+/)
  const seen = new Map<string, number>()
  for (const sentence of sentences) seen.set(sentence, (seen.get(sentence) ?? 0) + 1)
  for (const [sentence, count] of seen) assert.ok(count < 3, sentence)
  assert.match(text, /cap/i)
  assert.match(text, /pool/i)
  assert.match(text, /holder/i)
})

test("parseDexTokenPairs keeps pools of this contract and sorts by liquidity", () => {
  const pairs = parseDexTokenPairs(
    {
      pairs: [
        {
          chainId: "ethereum",
          dexId: "uniswap-v2",
          pairAddress: "0xsmall",
          baseToken: { address: "0xBase", symbol: "EPE" },
          quoteToken: { address: "0xWETH", symbol: "WETH" },
          liquidity: { usd: 1000 },
          volume: { h24: 10 },
        },
        {
          chainId: "ethereum",
          dexId: "uniswap-v3",
          pairAddress: "0xbig",
          baseToken: { address: "0xUSDC", symbol: "USDC" },
          quoteToken: { address: "0xbase", symbol: "EPE" },
          liquidity: { usd: 9000 },
          volume: { h24: 50 },
        },
        {
          chainId: "ethereum",
          dexId: "other",
          pairAddress: "0xnope",
          baseToken: { address: "0xother", symbol: "NO" },
          quoteToken: { address: "0xWETH", symbol: "WETH" },
          liquidity: { usd: 999999 },
        },
      ],
    },
    "0xbase",
  )
  assert.equal(pairs.length, 2)
  assert.equal(pairs[0].pairAddress, "0xbig")
  assert.equal(pairs[0].tokenIsQuote, true)
  assert.equal(pairs[1].pairAddress, "0xsmall")
})
