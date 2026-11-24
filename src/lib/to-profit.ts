import { shortAddress } from "./format"
import { UNKNOWN_FUNDER_KEY, summarizeAddressGroups, type FunderProfitSummary } from "./funder-profit"

/** Names for contracts that commonly appear as a swap's To address. */
const KNOWN_TO: Record<string, string> = {
  "0x66a9893cc07d91d95644aedd05d03f95e1dba8af": "Uniswap Universal Router",
  "0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad": "Uniswap Universal Router",
  "0xef1c6e67703c7bd7107eed8303fbe6ec2554bf6b": "Uniswap Universal Router",
  "0x7a250d5630b4cf539739df2c5dacb4c659f2488d": "Uniswap V2 Router",
  "0xe592427a0aece92de3edee1f18e0157c05861564": "Uniswap V3 Router",
  "0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45": "Uniswap V3 Router 02",
  "0x881d40237659c251811cec9c364ef91dc08d300c": "MetaMask Swap",
  "0x1111111254eeb25477b68fb85ed929f73a960582": "1inch v5",
  "0x111111125421ca6dc452d289314280a0f8842a65": "1inch v6",
  "0xdef1c0ded9bec7f1a1670819833240f027b25eff": "0x Exchange",
}

export function toAddressKey(router: string | null | undefined): string {
  const address = router?.trim() ?? ""
  if (!address) return UNKNOWN_FUNDER_KEY
  if (/^0x[a-f0-9]+$/i.test(address)) return address.toLowerCase()
  return address
}

export function toAddressLabel(router: string | null | undefined): string {
  const key = toAddressKey(router)
  if (key === UNKNOWN_FUNDER_KEY) return "Unknown"
  return KNOWN_TO[key] ?? shortAddress(key)
}

/** Group the tape by each transaction's To address. Buys add quote. Sells subtract it. */
export function summarizeToProfit(
  trades: Array<{ type: string; quoteAmount: string; router: string | null }>,
  selected: ReadonlySet<string>,
): FunderProfitSummary {
  return summarizeAddressGroups(trades, selected, (trade) => {
    const key = toAddressKey(trade.router)
    return {
      key,
      label: toAddressLabel(trade.router),
      address: key === UNKNOWN_FUNDER_KEY ? null : key,
    }
  })
}
