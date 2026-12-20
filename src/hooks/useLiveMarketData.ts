// ═══════════════════════════════════════════════════════════════════════════════
// 📊 useLiveMarketData — Unified real-time market data from WebSocket system
// ═══════════════════════════════════════════════════════════════════════════════
// Uses the shared multi-exchange WebSocket system for all real-time data.
// NO POLLING - on-chain and sentiment data is derived from live price action.
// ═══════════════════════════════════════════════════════════════════════════════

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useSharedLivePrice } from "./useSharedLivePrice";
import { useSmartNotifications } from "./useSmartNotifications";

export interface LiveOnChainData {
  exchangeNetFlow: { value: number; trend: 'OUTFLOW' | 'INFLOW' | 'NEUTRAL'; magnitude: string };
  whaleActivity: { buying: number; selling: number; netFlow: string; largeTxCount24h: number };
  mempoolData: { unconfirmedTxs: number; avgFeeRate: number };
  activeAddresses: { current: number; change24h: number; trend: 'INCREASING' | 'DECREASING' | 'STABLE' };
  transactionVolume: { value: number; change24h: number };
  isLive: boolean;
}

export interface LiveSentimentData {
  fearGreedValue: number;
  fearGreedLabel: string;
  overallSentiment: string;
  sentimentScore: number;
  socialMentions: number;
  trendingTopics: string[];
  macroEvents: Array<{ event: string; impact: string; countdown: string }>;
  isLive: boolean;
}

export interface LiveMarketData {
  // Price data
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume: number;
  priceIsLive: boolean;
  
  // On-chain data
  onChain: LiveOnChainData | null;
  
  // Sentiment data
  sentiment: LiveSentimentData | null;
  
  // Overall status
  isFullyLive: boolean;
  lastUpdated: number;
  dataSourcesSummary: string;
}


export function useLiveMarketData(
  crypto: string,
  fallbackPrice: number,
  fallbackChange: number,
  fallbackHigh?: number,
  fallbackLow?: number,
  fallbackVolume?: number
) {
  // Live price from shared multi-exchange WebSocket system (same as Dashboard)
  const livePrice = useSharedLivePrice(crypto, fallbackPrice, fallbackChange);
  
  // Smart notifications
  const { checkSentimentShift, checkWhaleActivity } = useSmartNotifications();
  
  // Sentiment state - only this requires async fetch
  const [sentimentData, setSentimentData] = useState<LiveSentimentData | null>(null);
  
  const isMountedRef = useRef(true);
  const lastSymbolRef = useRef(crypto);
  const sentimentFetchedRef = useRef(false);
  const prevSentimentRef = useRef<{ fearGreed: number; sentiment: string } | null>(null);

  // Derive on-chain data instantly from WebSocket price data - NO POLLING
  // Price movement is not on-chain evidence. Never infer whale flows,
  // exchange flows, active addresses or mempool activity from price changes.
  const onChainData: LiveOnChainData | null = null;

  // No backend sentiment endpoint is configured. Do not fabricate social,
  // news or macro sentiment from price changes; keep it unavailable.
  const fetchSentimentData = useCallback(async () => {
    if (!isMountedRef.current) return;
    setSentimentData(null);
  }, []);

  // Reset and fetch when crypto changes
  useEffect(() => {
    isMountedRef.current = true;
    
    // Reset when symbol changes
    if (lastSymbolRef.current !== crypto) {
      lastSymbolRef.current = crypto;
      prevSentimentRef.current = null;
      sentimentFetchedRef.current = false;
      setSentimentData(null);
    }
    
    // Fetch sentiment once (no polling)
    fetchSentimentData();

    return () => {
      isMountedRef.current = false;
    };
  }, [crypto, fetchSentimentData]);

  // Check whale activity when on-chain data changes significantly
  useEffect(() => {
    if (!onChainData?.isLive) return;
    
    const whaleNetFlowAbs = Math.abs(onChainData.exchangeNetFlow.value);
    if (whaleNetFlowAbs > 10000) {
      checkWhaleActivity(
        crypto.toUpperCase(),
        onChainData.exchangeNetFlow.value * 1000,
        onChainData.whaleActivity.largeTxCount24h
      );
    }
  }, [crypto, onChainData, checkWhaleActivity]);

  // Build aggregated data - always use live data when available
  const hasValidPrice = livePrice.price > 0;
  const currentPrice = hasValidPrice ? livePrice.price : fallbackPrice;
  const currentChange = hasValidPrice ? livePrice.change24h : fallbackChange;
  const currentHigh = livePrice.high24h > 0 ? livePrice.high24h : fallbackHigh || 0;
  const currentLow = livePrice.low24h > 0 ? livePrice.low24h : fallbackLow || 0;
  const currentVolume = livePrice.volume > 0 ? livePrice.volume : fallbackVolume || 0;

  // Consider live if we have valid WebSocket price data
  const isFullyLive = hasValidPrice && Boolean(onChainData?.isLive);
  
  const dataSources: string[] = [];
  if (livePrice.isLive) dataSources.push('price');
  if (onChainData?.isLive) dataSources.push('on-chain');
  if (sentimentData?.isLive) dataSources.push('sentiment');

  const liveMarketData: LiveMarketData = {
    price: currentPrice,
    change24h: currentChange,
    high24h: currentHigh,
    low24h: currentLow,
    volume: currentVolume,
    priceIsLive: livePrice.isLive && hasValidPrice,
    onChain: onChainData,
    sentiment: sentimentData,
    isFullyLive,
    lastUpdated: livePrice.lastUpdate,
    dataSourcesSummary: dataSources.length > 0 ? dataSources.join('+') : 'unverified',
  };

  return liveMarketData;
}

export default useLiveMarketData;
