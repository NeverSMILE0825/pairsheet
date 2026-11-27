import { sameAddress } from "./decode"
import { fetchJson } from "./http"
import { DEXSCREENER_SLUG } from "./pool"

/** Another indexed pool that trades the same token contract. */
export type RelatedPair = {
  chainId: string
  dexId: string
  pairAddress: string
  baseSymbol: string
  quoteSymbol: string
  baseAddress: string
  quoteAddress: string
  /** True when the loaded token is the quote side of this pool. */
  tokenIsQuote: boolean
  liquidityUsd: number | null
  volumeH24: number | null
  fdvUsd: number | null
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  return null
}

function tokenOf(value: unknown): { address: string; symbol: string } | null {
  if (!value || typeof value !== "object") return null
  const row = value as { address?: unknown; symbol?: unknown }
  if (typeof row.address !== "string" || !row.address.trim()) return null
  return {
    address: row.address.trim(),
    symbol: typeof row.symbol === "string" && row.symbol.trim() ? row.symbol.trim() : "?",
  }
}

function asPairRows(body: unknown): Record<string, unknown>[] {
  if (Array.isArray(body)) return body.filter((row): row is Record<string, unknown> => !!row && typeof row === "object")
  if (!body || typeof body !== "object") return []
  const pairs = (body as { pairs?: unknown }).pairs
  if (!Array.isArray(pairs)) return []
  return pairs.filter((row): row is Record<string, unknown> => !!row && typeof row === "object")
}

/** Pools from a DexScreener token-pairs payload that trade `tokenAddress`. */
export function parseDexTokenPairs(body: unknown, tokenAddress: string): RelatedPair[] {
  const out: RelatedPair[] = []
  for (const row of asPairRows(body)) {
    const base = tokenOf(row.baseToken)
    const quote = tokenOf(row.quoteToken)
    if (!base || !quote) continue
    const tokenIsBase = sameAddress(base.address, tokenAddress)
    const tokenIsQuote = sameAddress(quote.address, tokenAddress)
    if (!tokenIsBase && !tokenIsQuote) continue
    const pairAddress = typeof row.pairAddress === "string" ? row.pairAddress.trim() : ""
    if (!pairAddress) continue
    const liquidity = row.liquidity && typeof row.liquidity === "object" ? (row.liquidity as { usd?: unknown }).usd : null
    const volume = row.volume && typeof row.volume === "object" ? (row.volume as { h24?: unknown }).h24 : null
    out.push({
      chainId: typeof row.chainId === "string" ? row.chainId : "",
      dexId: typeof row.dexId === "string" ? row.dexId : "",
      pairAddress,
      baseSymbol: base.symbol,
      quoteSymbol: quote.symbol,
      baseAddress: base.address,
      quoteAddress: quote.address,
      tokenIsQuote,
      liquidityUsd: num(liquidity),
      volumeH24: num(volume),
      fdvUsd: num(row.fdv),
    })
  }
  out.sort((a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1))
  return out
}

/** Indexed pools for this token contract on the pair's chain. */
export async function loadTokenPairs(chainId: string, tokenAddress: string): Promise<RelatedPair[]> {
  const slug = DEXSCREENER_SLUG[chainId]
  if (!slug || !tokenAddress.trim()) return []
  const url = `https://api.dexscreener.com/token-pairs/v1/${slug}/${tokenAddress.trim()}`
  const body = await fetchJson(url, undefined, 12000, 2)
  return parseDexTokenPairs(body, tokenAddress)
}
