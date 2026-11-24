import assert from "node:assert/strict"
import test from "node:test"
import { UNKNOWN_FUNDER_KEY } from "./funder-profit"
import { summarizeToProfit, toAddressKey, toAddressLabel } from "./to-profit"

const ROUTER = "0x66a9893cc07d91d95644aedd05d03f95e1dba8af"
const OTHER = "0x1111111111111111111111111111111111111111"

test("To profit groups by the transaction To address and names known routers", () => {
  assert.equal(toAddressKey(ROUTER.toUpperCase()), ROUTER)
  assert.equal(toAddressLabel(ROUTER), "Uniswap Universal Router")
  assert.equal(toAddressLabel(""), "Unknown")
  const summary = summarizeToProfit(
    [
      { type: "BUY", quoteAmount: "1.5", router: ROUTER },
      { type: "SELL", quoteAmount: "0.25", router: ` ${ROUTER.toUpperCase()} ` },
      { type: "ADD", quoteAmount: "9", router: ROUTER },
      { type: "BUY", quoteAmount: "0.4", router: OTHER },
      { type: "SELL", quoteAmount: "0.1", router: "" },
    ],
    new Set([ROUTER]),
  )
  const universal = summary.rows.find((row) => row.key === ROUTER)
  const other = summary.rows.find((row) => row.key === OTHER)
  const unknown = summary.rows.find((row) => row.key === UNKNOWN_FUNDER_KEY)
  assert.equal(universal?.label, "Uniswap Universal Router")
  assert.equal(universal?.profit, "1.25")
  assert.equal(universal?.buys, 1)
  assert.equal(universal?.sells, 1)
  assert.equal(other?.profit, "0.4")
  assert.equal(unknown?.profit, "-0.1")
  assert.equal(summary.selectedProfit, "1.25")
  assert.equal(summary.selectedSwaps, 2)
  assert.equal(summary.excludedProfit, "0.3")
  assert.equal(summary.excludedSwaps, 2)
})
