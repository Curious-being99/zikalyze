// ═══════════════════════════════════════════════════════════════════════════════
// 🔗 useOnChainData — Real-time on-chain metrics from WebSocket price data
// ═══════════════════════════════════════════════════════════════════════════════
// Derives on-chain activity from the shared WebSocket price system.
// Uses WebSocket for BTC/ETH block data, instant derivation for all else.
// NO POLLING for price-derived metrics - instant updates from WebSocket.
// ═══════════════════════════════════════════════════════════════════════════════

import { useState, useEffect, useCallback, useRef } from "react";
import { useSharedLivePrice } from "./useSharedLivePrice";

export interface OnChainMetrics {
  exchangeNetFlow: { value: number; trend: 'OUTFLOW' | 'INFLOW' | 'NEUTRAL'; magnitude: string; change24h: number };
  whaleActivity: { buying: number; selling: number; netFlow: string; largeTxCount24h: number; recentLargeTx?: { value: number; type: 'IN' | 'OUT'; timestamp: Date } };
  mempoolData: { unconfirmedTxs: number; avgFeeRate: number; fastestFee?: number; minimumFee?: number };
  transactionVolume: { value: number; change24h: number; tps?: number; avg24h?: number };
  hashRate: number;
  activeAddresses: { current: number; change24h: number; trend: 'INCREASING' | 'DECREASING' | 'STABLE' };
  blockHeight: number;
  difficulty: number;
  avgBlockTime: number;
  source: string;
  lastUpdated: Date;
  apiTimestamp?: Date; // Timestamp from API when data was generated
  dataAgeMinutes?: number; // How old the API data is in minutes
  period: '24h';
  isLive: boolean;
  streamStatus: 'connected' | 'connecting' | 'disconnected' | 'polling';
  etfFlow?: { netFlow24h: number; trend: 'ACCUMULATING' | 'DISTRIBUTING' | 'NEUTRAL'; topBuyers: string[]; topSellers: string[] };
  validatorQueue?: { entries: number; exits: number; netChange: number; changePercent: number };
}

interface CryptoInfo {
  volume?: number;
  marketCap?: number;
  coinGeckoId?: string;
}

interface WebSocketState {
  socket: WebSocket | null;
  reconnectAttempts: number;
  reconnectTimeout: ReturnType<typeof setTimeout> | null;
}

// WebSocket for block updates only (BTC/ETH)
const WS_ENDPOINTS: Record<string, string[]> = {
  'BTC': ['wss://mempool.space/api/v1/ws'],
  'ETH': ['wss://ethereum-rpc.publicnode.com'],
};

const MAX_RECONNECT_ATTEMPTS = 3;
const BASE_RECONNECT_DELAY = 2000;
const MS_PER_MINUTE = 60 * 1000; // Milliseconds in one minute
const MAX_DATA_AGE_MINUTES = 60; // Consider data stale if older than 60 minutes
const LIVE_DATA_THRESHOLD_MINUTES = 30; // Data considered "live" if fresher than 30 minutes

// TPS estimates for chains
const CHAIN_TPS: Record<string, number> = {
  'SOL': 3000, 'AVAX': 4500, 'MATIC': 2000, 'KAS': 100, 'ETH': 15, 'BTC': 7, 
  'SUI': 10000, 'APT': 160000, 'TON': 1000000, 'NEAR': 100000, 'FTM': 4500,
  'ARB': 40000, 'OP': 2000, 'BNB': 160, 'XRP': 1500, 'ADA': 250, 'DOT': 1500,
  'TRX': 2000, 'ATOM': 10000, 'LINK': 1000, 'DEFAULT': 50
};

export function useOnChainData(crypto: string, price: number, change: number, cryptoInfo?: CryptoInfo) {
  // Get live price from shared WebSocket system
  const livePrice = useSharedLivePrice(crypto, price, change);
  
  const [metrics, setMetrics] = useState<OnChainMetrics | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [streamStatus, setStreamStatus] = useState<'connected' | 'connecting' | 'disconnected' | 'polling'>('connected');

  const isMountedRef = useRef(true);
  const lastSymbolRef = useRef(crypto);
  const wsStateRef = useRef<WebSocketState>({ socket: null, reconnectAttempts: 0, reconnectTimeout: null });
  const blockHeightRef = useRef(0);
  const hashRateRef = useRef(0);
  const difficultyRef = useRef(0);
  const avgBlockTimeRef = useRef(0);

  // Market price cannot establish whale activity, exchange flows, active addresses,
  // mempool counts or ETF flows. Until a verified chain-specific source is connected,
  // keep these metrics unavailable rather than manufacturing values.
  useEffect(() => {
    setMetrics(null);
    setLoading(false);
    setError("Verified on-chain metrics are not available for this asset.");
    setStreamStatus("disconnected");
  }, [crypto]);

  // WebSocket for block data (BTC/ETH only) - lightweight connection
  const connectBlockWebSocket = useCallback(() => {
    const cryptoUpper = crypto.toUpperCase();
    const endpoints = WS_ENDPOINTS[cryptoUpper];
    
    if (!endpoints || endpoints.length === 0) return;

    // Cleanup existing
    if (wsStateRef.current.socket) {
      wsStateRef.current.socket.close();
      wsStateRef.current.socket = null;
    }

    const wsUrl = endpoints[0];
    
    try {
      const ws = new WebSocket(wsUrl);
      wsStateRef.current.socket = ws;

      ws.onopen = () => {
        if (!isMountedRef.current) return;
        wsStateRef.current.reconnectAttempts = 0;
        
        if (cryptoUpper === 'BTC') {
          ws.send(JSON.stringify({ action: 'init' }));
          ws.send(JSON.stringify({ action: 'want', data: ['blocks', 'stats'] }));
        } else if (cryptoUpper === 'ETH') {
          ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_subscribe', params: ['newHeads'] }));
        }
      };

      ws.onmessage = (event) => {
        if (!isMountedRef.current) return;
        
        try {
          const data = JSON.parse(event.data);
          
          if (cryptoUpper === 'BTC') {
            if (data.block?.height) blockHeightRef.current = data.block.height;
            if (data.da?.hashrate) hashRateRef.current = data.da.hashrate;
            if (data.da?.difficulty) difficultyRef.current = data.da.difficulty;
            if (data.da?.timeAvg) avgBlockTimeRef.current = data.da.timeAvg / 60000;
          } else if (cryptoUpper === 'ETH') {
            if (data.params?.result?.number) {
              blockHeightRef.current = parseInt(data.params.result.number, 16);
            }
          }
        } catch { /* Ignore parse errors */ }
      };

      ws.onclose = () => {
        wsStateRef.current.socket = null;
        
        if (isMountedRef.current && wsStateRef.current.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
          const delay = BASE_RECONNECT_DELAY * Math.pow(2, wsStateRef.current.reconnectAttempts);
          wsStateRef.current.reconnectAttempts++;
          wsStateRef.current.reconnectTimeout = setTimeout(connectBlockWebSocket, delay);
        }
      };
    } catch { /* Ignore WebSocket connection errors */ }
  }, [crypto]);

  // Setup WebSocket for BTC/ETH block data
  useEffect(() => {
    isMountedRef.current = true;
    const cryptoUpper = crypto.toUpperCase();
    
    if (cryptoUpper === 'BTC' || cryptoUpper === 'ETH') {
      connectBlockWebSocket();
    }
    
    return () => {
      isMountedRef.current = false;
      // Close current WebSocket connection on cleanup
      // Note: Intentionally using .current to close the actual current connection,
      // not a snapshot - WebSocket may have reconnected since effect setup
      /* eslint-disable react-hooks/exhaustive-deps */
      const currentSocket = wsStateRef.current.socket;
      const currentTimeout = wsStateRef.current.reconnectTimeout;
      /* eslint-enable react-hooks/exhaustive-deps */
      
      if (currentSocket) {
        currentSocket.close();
      }
      if (currentTimeout) {
        clearTimeout(currentTimeout);
      }
    };
  }, [crypto, connectBlockWebSocket]);

  const refresh = useCallback(() => {
    // Force re-derive by updating timestamp
    setMetrics(prev => prev ? { ...prev, lastUpdated: new Date() } : null);
  }, []);

  return { metrics, loading, error, streamStatus, refresh };
}

export default useOnChainData;
