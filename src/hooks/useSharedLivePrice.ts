import { useMemo, useEffect, useState, useRef } from "react";
import { useCryptoPrices } from "./useCryptoPrices";

interface SharedLivePriceData {
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume: number;
  lastUpdate: number;
  isLive: boolean;
  isConnecting: boolean;
  source: string;
}

interface AggregatedPrice {
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume: number;
  lastUpdate: number;
}

interface CoinGeckoMarketRow {
  current_price?: number;
  price_change_percentage_24h?: number | null;
  high_24h?: number | null;
  low_24h?: number | null;
  total_volume?: number | null;
}

const PRICE_REFRESH_MS = 15_000;
const MAX_LIVE_AGE_MS = 25_000;

/**
 * Shared market-price resolver.
 * Priority: fresh exchange WebSocket tick -> fresh CoinGecko aggregated market
 * snapshot -> explicitly unverified cached/prop value.
 *
 * CoinGecko coin IDs are used instead of symbol guessing, so assets outside
 * Binance/OKX/Bybit pair coverage can still receive a verified market price.
 */
export const useSharedLivePrice = (
  symbol: string,
  fallbackPrice?: number,
  fallbackChange?: number
): SharedLivePriceData => {
  const { prices, loading, isLive, connectedExchanges } = useCryptoPrices();
  const [aggregatedPrice, setAggregatedPrice] = useState<AggregatedPrice | null>(null);
  const [forceUpdate, setForceUpdate] = useState(0);
  const exchangeLiveRef = useRef(false);

  const normalizedSymbol = symbol.toUpperCase();
  const priceData = prices.find(p => p.symbol.toUpperCase() === normalizedSymbol);
  const coinGeckoId = priceData?.id;

  useEffect(() => {
    let active = true;
    let controller: AbortController | null = null;

    const fetchAggregatedPrice = async () => {
      if (!coinGeckoId || exchangeLiveRef.current) return;

      controller?.abort();
      controller = new AbortController();

      try {
        const url = new URL("https://api.coingecko.com/api/v3/coins/markets");
        url.searchParams.set("vs_currency", "usd");
        url.searchParams.set("ids", coinGeckoId);
        url.searchParams.set("price_change_percentage", "24h");

        const response = await fetch(url.toString(), {
          method: "GET",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`CoinGecko market endpoint returned HTTP ${response.status}`);
        }

        const contentType = response.headers.get("content-type") || "";
        if (!contentType.toLowerCase().includes("application/json")) {
          throw new Error("CoinGecko returned a non-JSON market response");
        }

        const rows = await response.json() as CoinGeckoMarketRow[];
        const row = Array.isArray(rows) ? rows[0] : undefined;
        const price = Number(row?.current_price);

        if (!Number.isFinite(price) || price <= 0) {
          throw new Error(`No valid aggregated price is available for ${normalizedSymbol}`);
        }

        if (!active) return;
        setAggregatedPrice({
          price,
          change24h: Number.isFinite(Number(row?.price_change_percentage_24h))
            ? Number(row?.price_change_percentage_24h)
            : 0,
          high24h: Number.isFinite(Number(row?.high_24h)) ? Number(row?.high_24h) : 0,
          low24h: Number.isFinite(Number(row?.low_24h)) ? Number(row?.low_24h) : 0,
          volume: Number.isFinite(Number(row?.total_volume)) ? Number(row?.total_volume) : 0,
          lastUpdate: Date.now(),
        });
        setForceUpdate(value => value + 1);
      } catch (error) {
        if (active && !(error instanceof DOMException && error.name === "AbortError")) {
          console.warn(`[MarketData] CoinGecko fallback failed for ${normalizedSymbol}:`, error);
        }
      }
    };

    fetchAggregatedPrice();
    const intervalId = window.setInterval(fetchAggregatedPrice, PRICE_REFRESH_MS);

    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(intervalId);
    };
  }, [coinGeckoId, normalizedSymbol]);

  const liveData = useMemo((): SharedLivePriceData => {
    const exchangeSources = ["Binance", "OKX", "Bybit", "Kraken", "Coinbase"];
    const exchangeAge = priceData?.lastUpdate
      ? Date.now() - priceData.lastUpdate
      : Number.POSITIVE_INFINITY;
    const hasExchangeSource = Boolean(priceData?.source && exchangeSources.includes(priceData.source));
    const exchangeIsFresh = Boolean(
      priceData &&
      hasExchangeSource &&
      exchangeAge >= 0 &&
      exchangeAge <= MAX_LIVE_AGE_MS &&
      isLive &&
      connectedExchanges.length > 0
    );

    exchangeLiveRef.current = exchangeIsFresh;

    if (priceData && priceData.current_price > 0 && exchangeIsFresh) {
      return {
        price: priceData.current_price,
        change24h: priceData.price_change_percentage_24h || 0,
        high24h: priceData.high_24h || 0,
        low24h: priceData.low_24h || 0,
        volume: priceData.total_volume || 0,
        lastUpdate: priceData.lastUpdate || 0,
        isLive: true,
        isConnecting: false,
        source: priceData.source || "Exchange",
      };
    }

    const aggregatedAge = aggregatedPrice ? Date.now() - aggregatedPrice.lastUpdate : Number.POSITIVE_INFINITY;
    const aggregatedIsFresh = Boolean(
      aggregatedPrice &&
      aggregatedPrice.price > 0 &&
      aggregatedAge >= 0 &&
      aggregatedAge <= MAX_LIVE_AGE_MS
    );

    if (aggregatedPrice && aggregatedIsFresh) {
      return {
        price: aggregatedPrice.price,
        change24h: aggregatedPrice.change24h,
        high24h: aggregatedPrice.high24h,
        low24h: aggregatedPrice.low24h,
        volume: aggregatedPrice.volume,
        lastUpdate: aggregatedPrice.lastUpdate,
        isLive: true,
        isConnecting: false,
        source: "CoinGecko Aggregated",
      };
    }

    return {
      price: priceData?.current_price > 0 ? priceData.current_price : fallbackPrice || 0,
      change24h: priceData?.price_change_percentage_24h ?? fallbackChange ?? 0,
      high24h: priceData?.high_24h || 0,
      low24h: priceData?.low_24h || 0,
      volume: priceData?.total_volume || 0,
      lastUpdate: priceData?.lastUpdate || 0,
      isLive: false,
      isConnecting: loading || Boolean(coinGeckoId),
      source: priceData?.source || "Unverified fallback",
    };
    // forceUpdate refreshes age checks after each successful REST snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedSymbol, priceData, loading, isLive, connectedExchanges, fallbackPrice, fallbackChange, aggregatedPrice, forceUpdate]);

  return liveData;
};
