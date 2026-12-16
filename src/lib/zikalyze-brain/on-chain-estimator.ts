import { OnChainMetrics, ETFFlowData } from "./types";

/**
 * Returns an explicit unavailable state when no verified chain-indexer data
 * was supplied. Market price momentum is not evidence of wallet flows,
 * holder behaviour, address counts, transaction volume or whale activity.
 */
export function estimateOnChainMetrics(
  _crypto: string,
  _price: number,
  _change: number
): OnChainMetrics {
  return {
    exchangeNetFlow: { value: 0, trend: "NEUTRAL", magnitude: "UNAVAILABLE" },
    whaleActivity: { buying: 0, selling: 0, netFlow: "UNAVAILABLE" },
    longTermHolders: { accumulating: false, change7d: 0, sentiment: "UNAVAILABLE" },
    shortTermHolders: { behavior: "UNAVAILABLE", profitLoss: 0 },
    activeAddresses: { current: 0, change24h: 0, trend: "STABLE" },
    transactionVolume: { value: 0, change24h: 0 },
    mempoolData: { unconfirmedTxs: 0, mempoolSize: 0, avgFeeRate: 0 },
    source: "unavailable"
  };
}

/**
 * ETF flows must come from an actual ETF-flow provider. Price movement cannot
 * establish creations/redemptions or identify institutional buyers/sellers.
 */
export function estimateETFFlowData(
  _price: number,
  _change: number,
  _crypto: string = "BTC"
): ETFFlowData | null {
  return null;
}
