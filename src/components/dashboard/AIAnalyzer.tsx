import * as React from "react";
import { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Brain, Zap, Play, RefreshCw, Activity, Copy, Check, History, ChevronDown, Clock, Trash2, X, ThumbsUp, ThumbsDown, TrendingUp, Award, WifiOff, Database, Cpu, BarChart3, Layers, Sparkles, LineChart, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useAnalysisHistory, AnalysisRecord } from "@/hooks/useAnalysisHistory";
import { useLiveMarketData } from "@/hooks/useLiveMarketData";
import { useAnalysisCache } from "@/hooks/useAnalysisCache";
import { useOnChainData } from "@/hooks/useOnChainData";
import { useChartTrendData } from "@/hooks/useChartTrendData";
import { useMultiTimeframeData, Timeframe } from "@/hooks/useMultiTimeframeData";
import { useChartAPI } from "@/hooks/useChartAPI";
import { useAILearning } from "@/hooks/useAILearning";
import { useRealTimeFearGreed } from "@/hooks/useRealTimeFearGreed";
import { useAnalysisRateLimit } from "@/hooks/useAnalysisRateLimit";
import { useBrainPipeline } from "@/hooks/useBrainPipeline";
import { useZikalyzeUltra } from "@/hooks/useZikalyzeUltra";
import { runClientSideAnalysis, AnalysisResult, LivestreamUpdate } from "@/lib/zikalyze-brain";
import { MultiTimeframeInput, TimeframeAnalysisInput } from "@/lib/zikalyze-brain/types";
import { format } from "date-fns";
import { Progress } from "@/components/ui/progress";
import AISummaryCard from "./AISummaryCard";
import AttentionHeatmap from "@/components/AttentionHeatmap";
import { RateLimitModal } from "./RateLimitModal";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

interface AIAnalyzerProps {
  crypto: string;
  price: number;
  change: number;
  high24h?: number;
  low24h?: number;
  volume?: number;
  marketCap?: number;
  /** Whether upstream market data is currently streaming (used for a minimal live dot) */
  isLive?: boolean;
}

// Analysis runs locally in the browser; no AI service URL or API key is required.
const CHARS_PER_FRAME = 4; // Natural typewriter cadence without excessive React renders
const FRAME_INTERVAL = 16; // One UI update per animation frame (~60fps)
const STREAMING_INTERVAL = 2000; // Background learning cadence

// Guard persisted timestamps so one invalid history row cannot crash the analyzer.
const formatAnalysisTimestamp = (value: unknown): string => {
  if (typeof value !== "string" && typeof value !== "number" && !(value instanceof Date)) return "Date unavailable";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? format(date, "MMM d, h:mm a") : "Date unavailable";
};

const AIAnalyzer = ({ crypto, price, change, high24h, low24h, volume, marketCap, isLive }: AIAnalyzerProps) => {
  const { t, i18n } = useTranslation();
  const [displayedText, setDisplayedText] = useState("");
  const [isTypingComplete, setIsTypingComplete] = useState(false);
  const [fullAnalysis, setFullAnalysis] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [hasAnalyzed, setHasAnalyzed] = useState(false);
  const [processingStep, setProcessingStep] = useState(0);
  const [copied, setCopied] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [selectedHistory, setSelectedHistory] = useState<AnalysisRecord | null>(null);
  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null);
  const [currentAnalysisId, setCurrentAnalysisId] = useState<string | null>(null);
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);
  
  // Background streaming state (hidden, always running)
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamUpdateCount, setStreamUpdateCount] = useState(0);
  const streamUpdateCountRef = React.useRef(0); // Use ref for console log to avoid infinite loops
  const [priceHistory, setPriceHistory] = useState<{ price: number; timestamp: number }[]>([]);
  const streamingIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const priceHistoryRef = useRef<{ price: number; timestamp: number }[]>([]);
  const backgroundStreamingRef = React.useRef(false);
  
  const charIndexRef = React.useRef(0);
  const animationFrameRef = useRef<number | null>(null);
  const lastFrameTimeRef = React.useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const completionScrollDoneRef = React.useRef(false);
  
  // Comprehensive live market data (prices, on-chain, sentiment)
  const liveData = useLiveMarketData(crypto, price, change, high24h, low24h, volume);
  
  // 📊 Real-time 24h chart data for accurate trend analysis
  const chartTrendData = useChartTrendData(crypto);
  
  // 📈 NEW: Enhanced Chart API with full technical indicators
  const chartAPI = useChartAPI(crypto, '1h', true);
  
  // 📈 Multi-timeframe analysis (15m, 1h, 4h, 1d)
  const multiTfData = useMultiTimeframeData(crypto);
  
  // 🔥 Real-time Fear & Greed index for AI brain integration
  const realTimeFearGreed = useRealTimeFearGreed();
  
  // Real-time on-chain data with whale tracking - use live price for accuracy
  const { metrics: onChainMetrics, streamStatus } = useOnChainData(
    crypto, 
    liveData.priceIsLive ? liveData.price : price, 
    liveData.priceIsLive ? liveData.change24h : change, 
    {
      volume: liveData.priceIsLive ? liveData.volume : volume,
      marketCap,
      coinGeckoId: undefined
    }
  );
  
  // ALWAYS prioritize WebSocket live data over prop fallbacks
  const currentPrice = liveData.priceIsLive ? liveData.price : price;
  const currentChange = liveData.priceIsLive ? liveData.change24h : change;
  const currentHigh = liveData.priceIsLive && liveData.high24h > 0 ? liveData.high24h : (high24h || 0);
  const currentLow = liveData.priceIsLive && liveData.low24h > 0 ? liveData.low24h : (low24h || 0);
  const currentVolume = liveData.priceIsLive && liveData.volume > 0 ? liveData.volume : (volume || 0);
  
  // Track data freshness and build real-time source string
  const dataAgeMs = Date.now() - liveData.lastUpdated;
  const isDataFresh = dataAgeMs < 5000; // Data is fresh if < 5 seconds old
  
  // Build actual data source string for analysis
  const buildDataSourceString = () => {
    const sources: string[] = [];
    if (liveData.priceIsLive) sources.push(liveData.source || 'Verified market feed');
    if (onChainMetrics && streamStatus === 'connected') sources.push('On-Chain');
    if (realTimeFearGreed?.isLive) sources.push('Fear&Greed');
    if (chartAPI.isLive) sources.push('ChartAPI');
    return sources.length > 0 ? sources.join(' + ') : 'Fallback';
  };
  const actualDataSource = buildDataSourceString();
  const isRealTimeData = liveData.priceIsLive && isDataFresh;
  
  const { history, learningStats, loading: historyLoading, saveAnalysis, submitFeedback, deleteAnalysis, clearAllHistory } = useAnalysisHistory(crypto);
  const [feedbackLoading, setFeedbackLoading] = useState<string | null>(null);

  // Persistent AI Learning Hook
  const { 
    patterns: learnedPatterns, 
    globalLearning,
    updatePatterns,
    recordPrediction,
    recordOutcome,
    learnPriceLevel,
    startLearningSession,
    getAccuracy,
    getConfidenceModifier
  } = useAILearning(crypto);

  // Offline cache support
  const { 
    cachedAnalysis, 
    isOffline, 
    isUsingCache, 
    cacheAnalysis, 
    getCachedAnalysis, 
    getCacheAge, 
    hasCache,
    markFreshData 
  } = useAnalysisCache(crypto);

  // Guest user rate limiting
  const {
    canAnalyze,
    remainingAnalyses,
    isLimitReached,
    isGuest,
    analysisCount,
    maxAnalyses,
    recordAnalysis,
    showRateLimitModal,
    openRateLimitModal,
    closeRateLimitModal
  } = useAnalysisRateLimit();

  // 🧠 Unified Brain Pipeline — Self-learning from real-time and livestream data
  const {
    unifiedOutput,
    ictAnalysis: brainIctAnalysis,
    hasICTSetup: brainHasICTSetup,
    isProcessing: brainProcessing,
    analyze: unifiedAnalyze,
    feedLivestreamUpdate,
    feedChartData,
    storageStats,
    learningAdjustment,
    hasReliableData,
    isSelfLearningEnabled,
    isUnifiedBrainEnabled
  } = useBrainPipeline({ selfLearning: true, unified: true, language: i18n.language || 'en' });

  // 🚀 Zikalyze Ultra — Most advanced analysis with real-time integration
  const {
    signal: ultraSignal,
    regime: ultraRegime,
    isAnalyzing: ultraAnalyzing,
    analyze: analyzeWithUltra,
    feedLivestreamUpdate: feedUltraLivestreamUpdate,
    learnFromOutcome: ultraLearnFromOutcome,
    analysisCount: ultraAnalysisCount
  } = useZikalyzeUltra({ autoAnalyze: false, enableLearning: true });

  // Get current language code
  const currentLanguage = i18n.language || 'en';

  const processingSteps = [
    t("analyzer.connecting", "Connecting to AI..."),
    t("analyzer.fetching", "Fetching data..."),
    t("analyzer.analyzing", "Analyzing patterns..."),
    t("analyzer.generating", "Generating insights...")
  ];

  // Auto-follow output only while the reader is already near the bottom.
  // Manual upward scrolling disables follow so new tokens never fight the user's gesture.
  const autoFollowOutputRef = React.useRef(true);
  const handleOutputScroll = useCallback(() => {
    const element = scrollContainerRef.current;
    if (!element) return;
    const distanceFromBottom = element.scrollHeight - element.scrollTop - element.clientHeight;
    autoFollowOutputRef.current = distanceFromBottom < 72;
  }, []);

  const scrollToBottom = useCallback(() => {
    const element = scrollContainerRef.current;
    if (!element || !autoFollowOutputRef.current) return;
    element.scrollTop = element.scrollHeight;
  }, []);

  // Smooth typewriter effect using requestAnimationFrame
  useEffect(() => {
    // Reset completion scroll flag when new analysis starts
    if (fullAnalysis.length === 0) {
      completionScrollDoneRef.current = false;
      setIsTypingComplete(false);
    }
    
    const animate = (timestamp: number) => {
      if (timestamp - lastFrameTimeRef.current >= FRAME_INTERVAL) {
        if (charIndexRef.current < fullAnalysis.length) {
          const nextIndex = Math.min(charIndexRef.current + CHARS_PER_FRAME, fullAnalysis.length);
          setDisplayedText(fullAnalysis.slice(0, nextIndex));
          charIndexRef.current = nextIndex;
          lastFrameTimeRef.current = timestamp;
          // Follow the typewriter only if the user has not scrolled away from the bottom.
          // This keeps scroll handling lightweight and avoids fighting touch scrolling.
          scrollToBottom();
          if (charIndexRef.current >= fullAnalysis.length) {
            completionScrollDoneRef.current = true;
            setIsTypingComplete(true);
          }
        }
      }
      
      if (charIndexRef.current < fullAnalysis.length) {
        animationFrameRef.current = requestAnimationFrame(animate);
      }
    };

    if (fullAnalysis.length > charIndexRef.current) {
      animationFrameRef.current = requestAnimationFrame(animate);
    }

    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [fullAnalysis, scrollToBottom]);

  // 🔗 Feed real-time livestream data to Brain Pipeline for self-learning
  // This connects the model input with real-time and livestream WebSocket data
  useEffect(() => {
    if (!liveData.priceIsLive || !isSelfLearningEnabled) return;
    
    // Create LivestreamUpdate from current live data
    const livestreamUpdate: LivestreamUpdate = {
      symbol: crypto.toUpperCase(),
      price: liveData.price,
      change24h: liveData.change24h,
      volume: liveData.volume,
      source: liveData.dataSourcesSummary,
      timestamp: liveData.lastUpdated
    };
    
    // Feed the livestream update to the brain pipeline for continuous learning
    feedLivestreamUpdate(livestreamUpdate);
    
    // 🚀 Also feed to Zikalyze Ultra for advanced analysis learning
    feedUltraLivestreamUpdate(livestreamUpdate);
    
    // Log periodic updates for debugging (every 10 seconds based on lastUpdated changes)
    if (streamUpdateCount % 5 === 0) {
      console.log(
        `[Brain Pipeline] Fed livestream update: ${crypto} @ $${liveData.price.toFixed(2)} | ` +
        `Change: ${liveData.change24h.toFixed(2)}% | Source: ${liveData.dataSourcesSummary} | ` +
        `Learning: ${isSelfLearningEnabled ? 'ACTIVE' : 'INACTIVE'}`
      );
    }
  }, [crypto, liveData.price, liveData.change24h, liveData.volume, liveData.priceIsLive, liveData.dataSourcesSummary, liveData.lastUpdated, feedLivestreamUpdate, feedUltraLivestreamUpdate, isSelfLearningEnabled, streamUpdateCount]);

  // 📊 Feed chart data to Brain Pipeline for pattern learning
  useEffect(() => {
    if (!chartTrendData?.isLive || !isSelfLearningEnabled) return;
    
    // Feed chart trend data for pattern learning
    feedChartData(crypto.toUpperCase(), {
      candles: chartTrendData.candles,
      trend24h: chartTrendData.trend24h,
      trendStrength: chartTrendData.trendStrength,
      higherHighs: chartTrendData.higherHighs,
      higherLows: chartTrendData.higherLows,
      lowerHighs: chartTrendData.lowerHighs,
      lowerLows: chartTrendData.lowerLows,
      ema9: chartTrendData.ema9,
      ema21: chartTrendData.ema21,
      rsi: chartTrendData.rsi,
      volumeTrend: chartTrendData.volumeTrend,
      priceVelocity: chartTrendData.priceVelocity,
      isLive: chartTrendData.isLive,
      source: chartTrendData.source
    });
    
    console.log(`[Brain Pipeline] Fed chart data: ${crypto} | Trend: ${chartTrendData.trend24h} | RSI: ${chartTrendData.rsi.toFixed(1)}`);
  }, [crypto, chartTrendData, feedChartData, isSelfLearningEnabled]);

  // 🚀 Run Ultra analysis when chart data is available for enhanced signals
  useEffect(() => {
    if (!chartTrendData?.isLive || chartTrendData.candles.length < 20) return;
    
    try {
      // Run Ultra analysis with chart data
      const ultraResult = analyzeWithUltra({
        candles: chartTrendData.candles,
        trend24h: chartTrendData.trend24h,
        trendStrength: chartTrendData.trendStrength,
        higherHighs: chartTrendData.higherHighs,
        higherLows: chartTrendData.higherLows,
        lowerHighs: chartTrendData.lowerHighs,
        lowerLows: chartTrendData.lowerLows,
        ema9: chartTrendData.ema9,
        ema21: chartTrendData.ema21,
        rsi: chartTrendData.rsi,
        volumeTrend: chartTrendData.volumeTrend,
        priceVelocity: chartTrendData.priceVelocity,
        isLive: chartTrendData.isLive,
        source: chartTrendData.source
      });
      
      if (streamUpdateCount % 10 === 0) {
        console.log(
          `[ZikalyzeUltra] Signal: ${ultraResult.signal} | Direction: ${ultraResult.direction} | ` +
          `Confidence: ${(ultraResult.confidence * 100).toFixed(1)}% | Regime: ${ultraResult.regime}`
        );
      }
    } catch (err) {
      // Ultra analysis is optional, don't break the main flow
      console.warn('[ZikalyzeUltra] Analysis failed:', err);
    }
  }, [chartTrendData, analyzeWithUltra, streamUpdateCount]);

  const runAnalysis = useCallback(async () => {
    if (!canAnalyze) {
      openRateLimitModal();
      return;
    }

    const priceAgeMs = Date.now() - liveData.lastUpdated;
    if (!liveData.priceIsLive || !Number.isFinite(liveData.price) || liveData.price <= 0 || priceAgeMs > 45000) {
      toast.error("Fresh verified market price data is unavailable. Analysis is paused to prevent misleading results.");
      return;
    }

    setIsAnalyzing(true);
    setHasAnalyzed(false);
    setDisplayedText("");
    setIsTypingComplete(false);
    setFullAnalysis("");
    setAnalysisResult(null);
    setProcessingStep(0);
    setCurrentAnalysisId(null);
    setFeedbackSubmitted(false);
    charIndexRef.current = 0;
    lastFrameTimeRef.current = 0;
    autoFollowOutputRef.current = true;

    try {
      const toFrame = (frame: (typeof multiTfData)["1h"], timeframe: Timeframe): TimeframeAnalysisInput | null =>
        frame ? {
          timeframe,
          trend: frame.trend,
          trendStrength: frame.trendStrength,
          ema9: frame.ema9,
          ema21: frame.ema21,
          rsi: frame.rsi,
          support: frame.support,
          resistance: frame.resistance,
          volumeTrend: frame.volumeTrend,
          higherHighs: frame.higherHighs,
          higherLows: frame.higherLows,
          lowerHighs: frame.lowerHighs,
          lowerLows: frame.lowerLows,
          isLive: frame.isLive
        } : null;

      const adaptedMultiTfData: MultiTimeframeInput | undefined =
        multiTfData && !multiTfData.isLoading ? {
          "15m": toFrame(multiTfData["15m"], "15m"),
          "1h": toFrame(multiTfData["1h"], "1h"),
          "4h": toFrame(multiTfData["4h"], "4h"),
          "1d": toFrame(multiTfData["1d"], "1d"),
          confluence: multiTfData.confluence
        } : undefined;

      const adaptedChartData = chartTrendData?.isLive && chartTrendData.candles.length >= 10 ? {
        candles: chartTrendData.candles,
        trend24h: chartTrendData.trend24h,
        trendStrength: chartTrendData.trendStrength,
        higherHighs: chartTrendData.higherHighs,
        higherLows: chartTrendData.higherLows,
        lowerHighs: chartTrendData.lowerHighs,
        lowerLows: chartTrendData.lowerLows,
        ema9: chartTrendData.ema9,
        ema21: chartTrendData.ema21,
        rsi: chartTrendData.rsi,
        volumeTrend: chartTrendData.volumeTrend,
        priceVelocity: chartTrendData.priceVelocity,
        isLive: true,
        source: chartTrendData.source
      } : undefined;

      const result = runClientSideAnalysis({
        crypto,
        price: liveData.price,
        change: liveData.change24h,
        high24h: liveData.high24h > 0 ? liveData.high24h : liveData.price,
        low24h: liveData.low24h > 0 ? liveData.low24h : liveData.price,
        volume: liveData.volume,
        marketCap,
        language: currentLanguage,
        isLiveData: true,
        dataSource: liveData.dataSourcesSummary,
        sentimentData: realTimeFearGreed?.isLive ? {
          fearGreed: { value: realTimeFearGreed.value, label: realTimeFearGreed.label, isLive: true }
        } : undefined,
        chartTrendData: adaptedChartData,
        multiTimeframeData: adaptedMultiTfData
      });

      setProcessingStep(processingSteps.length - 1);
      setAnalysisResult(result);
      setFullAnalysis(result.analysis);
      setHasAnalyzed(true);
      recordAnalysis();
      const savedId = saveAnalysis(result.analysis, liveData.price, liveData.change24h);
      if (savedId) setCurrentAnalysisId(savedId);
    } catch (error) {
      console.error("[Zikalyze AI Brain] Local analysis failed:", error);
      toast.error(error instanceof Error ? error.message : "Local AI analysis failed. Please try again.");
    } finally {
      setIsAnalyzing(false);
    }
  }, [canAnalyze, openRateLimitModal, liveData, crypto, marketCap, currentLanguage, multiTfData, chartTrendData, realTimeFearGreed, recordAnalysis, saveAnalysis, processingSteps]);
  
  // ═══════════════════════════════════════════════════════════════════════════
  // 🧠 BACKGROUND AI LEARNING — Silent, always-on data collection & adaptation
  // ═══════════════════════════════════════════════════════════════════════════
  
  const processBackgroundLearning = useCallback(() => {
    if (!backgroundStreamingRef.current) return;
    
    const now = Date.now();
    
    // Collect price data point
    priceHistoryRef.current = [
      ...priceHistoryRef.current.slice(-299), // Keep last 300 points (10 min @ 2s intervals)
      { price: currentPrice, timestamp: now }
    ];
    setPriceHistory([...priceHistoryRef.current]);
    
    // Calculate learning metrics from collected data
    const history = priceHistoryRef.current;
    const recentPrices = history.slice(-30).map(p => p.price);
    const avgRecentPrice = recentPrices.reduce((a, b) => a + b, 0) / recentPrices.length;
    
    // Calculate price velocity
    const priceVelocity = history.length >= 2 
      ? (history[history.length - 1].price - history[history.length - 2].price) / 
        ((history[history.length - 1].timestamp - history[history.length - 2].timestamp) / 1000)
      : 0;
    
    // Calculate volatility from recent prices
    const volatility = recentPrices.length > 1
      ? Math.sqrt(recentPrices.reduce((sum, p) => sum + Math.pow(p - avgRecentPrice, 2), 0) / recentPrices.length) / avgRecentPrice * 100
      : 0;
    
    // Micro-trend detection
    const microTrend = priceVelocity > 0.1 ? 'ACCELERATING ↑' :
                       priceVelocity < -0.1 ? 'ACCELERATING ↓' :
                       currentPrice > avgRecentPrice ? 'DRIFTING ↑' :
                       currentPrice < avgRecentPrice ? 'DRIFTING ↓' : 'CONSOLIDATING ↔';

    // Build adapted on-chain data for brain processing
    const adaptedOnChainData = onChainMetrics ? {
      exchangeNetFlow: onChainMetrics.exchangeNetFlow,
      whaleActivity: onChainMetrics.whaleActivity,
      longTermHolders: { 
        accumulating: onChainMetrics.activeAddresses.trend === 'INCREASING', 
        change7d: onChainMetrics.activeAddresses.change24h * 7, 
        sentiment: onChainMetrics.activeAddresses.trend === 'INCREASING' ? 'BULLISH' : 'NEUTRAL' 
      },
      shortTermHolders: { behavior: 'NEUTRAL', profitLoss: 0 },
      activeAddresses: onChainMetrics.activeAddresses,
      transactionVolume: onChainMetrics.transactionVolume,
      mempoolData: {
        unconfirmedTxs: onChainMetrics.mempoolData.unconfirmedTxs,
        mempoolSize: onChainMetrics.mempoolData.unconfirmedTxs * 250,
        avgFeeRate: onChainMetrics.mempoolData.avgFeeRate
      },
      hashRate: onChainMetrics.hashRate,
      blockHeight: onChainMetrics.blockHeight,
      difficulty: onChainMetrics.difficulty,
      source: onChainMetrics.source
    } : undefined;

    // Build multi-timeframe input
    const adaptedMultiTfData: MultiTimeframeInput | undefined = multiTfData && !multiTfData.isLoading ? {
      '15m': multiTfData['15m'] ? {
        timeframe: '15m', trend: multiTfData['15m'].trend, trendStrength: multiTfData['15m'].trendStrength,
        ema9: multiTfData['15m'].ema9, ema21: multiTfData['15m'].ema21, rsi: multiTfData['15m'].rsi,
        support: multiTfData['15m'].support, resistance: multiTfData['15m'].resistance,
        volumeTrend: multiTfData['15m'].volumeTrend, higherHighs: multiTfData['15m'].higherHighs,
        higherLows: multiTfData['15m'].higherLows, lowerHighs: multiTfData['15m'].lowerHighs,
        lowerLows: multiTfData['15m'].lowerLows, isLive: multiTfData['15m'].isLive
      } : null,
      '1h': multiTfData['1h'] ? {
        timeframe: '1h', trend: multiTfData['1h'].trend, trendStrength: multiTfData['1h'].trendStrength,
        ema9: multiTfData['1h'].ema9, ema21: multiTfData['1h'].ema21, rsi: multiTfData['1h'].rsi,
        support: multiTfData['1h'].support, resistance: multiTfData['1h'].resistance,
        volumeTrend: multiTfData['1h'].volumeTrend, higherHighs: multiTfData['1h'].higherHighs,
        higherLows: multiTfData['1h'].higherLows, lowerHighs: multiTfData['1h'].lowerHighs,
        lowerLows: multiTfData['1h'].lowerLows, isLive: multiTfData['1h'].isLive
      } : null,
      '4h': multiTfData['4h'] ? {
        timeframe: '4h', trend: multiTfData['4h'].trend, trendStrength: multiTfData['4h'].trendStrength,
        ema9: multiTfData['4h'].ema9, ema21: multiTfData['4h'].ema21, rsi: multiTfData['4h'].rsi,
        support: multiTfData['4h'].support, resistance: multiTfData['4h'].resistance,
        volumeTrend: multiTfData['4h'].volumeTrend, higherHighs: multiTfData['4h'].higherHighs,
        higherLows: multiTfData['4h'].higherLows, lowerHighs: multiTfData['4h'].lowerHighs,
        lowerLows: multiTfData['4h'].lowerLows, isLive: multiTfData['4h'].isLive
      } : null,
      '1d': multiTfData['1d'] ? {
        timeframe: '1d', trend: multiTfData['1d'].trend, trendStrength: multiTfData['1d'].trendStrength,
        ema9: multiTfData['1d'].ema9, ema21: multiTfData['1d'].ema21, rsi: multiTfData['1d'].rsi,
        support: multiTfData['1d'].support, resistance: multiTfData['1d'].resistance,
        volumeTrend: multiTfData['1d'].volumeTrend, higherHighs: multiTfData['1d'].higherHighs,
        higherLows: multiTfData['1d'].higherLows, lowerHighs: multiTfData['1d'].lowerHighs,
        lowerLows: multiTfData['1d'].lowerLows, isLive: multiTfData['1d'].isLive
      } : null,
      confluence: multiTfData.confluence
    } : undefined;
    
    // Run brain analysis to learn from current data
    const result = runClientSideAnalysis({
      crypto,
      price: currentPrice,
      change: currentChange,
      high24h: currentHigh,
      low24h: currentLow,
      volume: currentVolume,
      marketCap,
      language: currentLanguage,
      isLiveData: true,
      dataSource: `LEARNING (${streamUpdateCount + 1} samples)`,
      onChainData: adaptedOnChainData,
      sentimentData: liveData.sentiment ? {
        fearGreed: { value: liveData.sentiment.fearGreedValue, label: liveData.sentiment.fearGreedLabel },
        social: liveData.sentiment.sentimentScore !== undefined ? { overall: { score: liveData.sentiment.sentimentScore } } : undefined
      } : undefined,
      chartTrendData: chartTrendData ? {
        candles: chartTrendData.candles, trend24h: chartTrendData.trend24h, trendStrength: chartTrendData.trendStrength,
        higherHighs: chartTrendData.higherHighs, higherLows: chartTrendData.higherLows,
        lowerHighs: chartTrendData.lowerHighs, lowerLows: chartTrendData.lowerLows,
        ema9: chartTrendData.ema9, ema21: chartTrendData.ema21, rsi: chartTrendData.rsi,
        volumeTrend: chartTrendData.volumeTrend, priceVelocity: chartTrendData.priceVelocity,
        isLive: chartTrendData.isLive, source: chartTrendData.source
      } : undefined,
      multiTimeframeData: adaptedMultiTfData
    });
    
    // Update learned patterns using persistent hook (AI adaptation)
    const biasChanged = learnedPatterns.lastBias !== result.bias;
    updatePatterns({
      // Confidence is not an observed prediction outcome; keep accuracy unchanged.
      trendAccuracy: learnedPatterns.trendAccuracy,
      avgVelocity: (learnedPatterns.avgVelocity * 0.9 + Math.abs(priceVelocity) * 0.1),
      volatility: (learnedPatterns.volatility * 0.9 + volatility * 0.1),
      lastBias: result.bias,
      biasChanges: biasChanged ? learnedPatterns.biasChanges + 1 : learnedPatterns.biasChanges,
      samplesCollected: learnedPatterns.samplesCollected + 1,
      avgPrice24h: (learnedPatterns.avgPrice24h * 0.95 + currentPrice * 0.05) || currentPrice,
      priceRange24h: Math.max(learnedPatterns.priceRange24h, currentHigh - currentLow)
    });
    
    // Learn support/resistance levels from chart data
    if (chartTrendData?.isLive && chartTrendData.candles.length > 0) {
      const lowPrice = Math.min(...chartTrendData.candles.map(c => c.low));
      const highPrice = Math.max(...chartTrendData.candles.map(c => c.high));
      learnPriceLevel(lowPrice, 'support');
      learnPriceLevel(highPrice, 'resistance');
    }
    
    // Store latest analysis result for when user clicks Analyze
    setAnalysisResult(result);
    
    // Update both ref and state for streamUpdateCount
    streamUpdateCountRef.current += 1;
    setStreamUpdateCount(streamUpdateCountRef.current);
    
    // Silent console log for debugging (use ref to avoid dependency issues)
    if (streamUpdateCountRef.current % 10 === 0) {
      console.log(`[AI Learning] Sample #${streamUpdateCountRef.current}: $${currentPrice.toFixed(2)}, bias=${result.bias}, conf=${result.confidence}%, vol=${volatility.toFixed(2)}%`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crypto, currentPrice, currentChange, currentHigh, currentLow, currentVolume, marketCap, currentLanguage, liveData.sentiment, onChainMetrics, chartTrendData, multiTfData]);

  // Auto-start background learning on mount
  useEffect(() => {
    if (!backgroundStreamingRef.current && liveData.priceIsLive) {
      console.log('[AI Learning] Starting background data collection...');
      backgroundStreamingRef.current = true;
      setIsStreaming(true);
      
      // Initial learning cycle
      processBackgroundLearning();
      
      // Set up interval for continuous learning
      streamingIntervalRef.current = setInterval(() => {
        processBackgroundLearning();
      }, STREAMING_INTERVAL);
    }
    
    return () => {
      if (streamingIntervalRef.current) {
        clearInterval(streamingIntervalRef.current);
        streamingIntervalRef.current = null;
      }
      backgroundStreamingRef.current = false;
    };
  }, [liveData.priceIsLive, processBackgroundLearning]);

  // Restart learning and reset state when crypto changes
  useEffect(() => {
    // Reset analysis state for new crypto
    setDisplayedText("");
    setFullAnalysis("");
    setHasAnalyzed(false);
    setCurrentAnalysisId(null);
    setFeedbackSubmitted(false);
    setSelectedHistory(null);
    setAnalysisResult(null);
    charIndexRef.current = 0;
    
    if (backgroundStreamingRef.current) {
      // Reset local streaming data for new crypto (persistent data loads automatically via hook)
      priceHistoryRef.current = [];
      setPriceHistory([]);
      streamUpdateCountRef.current = 0;
      setStreamUpdateCount(0);
      startLearningSession();
      console.log(`[AI Learning] Switched to ${crypto}, loading persistent learning data...`);
    }
  }, [crypto, startLearningSession]);

  const handleSelectHistory = (record: AnalysisRecord) => {
    setSelectedHistory(record);
    setDisplayedText(record.analysis_text);
    setFullAnalysis(record.analysis_text);
    charIndexRef.current = record.analysis_text.length;
    setHasAnalyzed(true);
    setShowHistory(false);
    toast.success(`Loaded analysis from ${formatAnalysisTimestamp(record.created_at)}`);
  };

  const handleClearAnalysis = async () => {
    setSelectedHistory(null);
    setDisplayedText("");
    setFullAnalysis("");
    setHasAnalyzed(false);
    charIndexRef.current = 0;
    await clearAllHistory();
    toast.success("Analysis history cleared");
  };

  const handleFeedback = async (recordId: string, wasCorrect: boolean): Promise<boolean> => {
    setFeedbackLoading(recordId);
    const success = await submitFeedback(recordId, wasCorrect);
    setFeedbackLoading(null);
    
    if (success) {
      // User feedback is subjective and is not a verified market-price label.
      toast.success("Feedback saved. It will not be counted as verified model accuracy.");
    } else {
      toast.error("Failed to submit feedback");
    }
    return success;
  };

  const sentiment = currentChange >= 0 ? "bullish" : "bearish";

  const handleCopy = async () => {
    if (!fullAnalysis) return;
    try {
      await navigator.clipboard.writeText(fullAnalysis);
      setCopied(true);
      toast.success("Analysis copied to clipboard");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Failed to copy");
    }
  };

  // Calculate displayed accuracy
  const displayedAccuracy = learningStats?.accuracy_percentage ?? 95;

  return (
    <div className="rounded-2xl border border-border bg-card p-6 overflow-hidden relative">
      <div className={cn(
        "absolute inset-0 opacity-10 transition-opacity duration-1000",
        isAnalyzing && "opacity-20"
      )}>
        <div className={cn(
          "absolute inset-0 bg-gradient-to-br",
          sentiment === "bullish" ? "from-success/20 to-transparent" : "from-destructive/20 to-transparent"
        )} />
      </div>

      <div className="relative z-10">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className={cn(
              "flex h-10 w-10 items-center justify-center rounded-xl transition-all",
              isAnalyzing ? "bg-primary/30 animate-pulse" : "bg-primary/20"
            )}>
              <Brain className={cn("h-5 w-5 text-primary", isAnalyzing && "animate-spin")} />
            </div>
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-bold text-foreground">Zikalyze AI</h3>
              <span
                className={cn(
                  "h-2 w-2 rounded-full animate-pulse",
                  (isLive || liveData.priceIsLive || isStreaming) ? "bg-success" : "bg-muted-foreground"
                )}
                aria-label={(isLive || liveData.priceIsLive || isStreaming) ? "Live" : "Not live"}
                title={`Data: ${actualDataSource}`}
              />
            </div>
          </div>
          <div className="flex items-center gap-3">
            {/* History Button */}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowHistory(!showHistory)}
              className="flex items-center gap-1 text-muted-foreground hover:text-foreground"
            >
              <History className="h-4 w-4" />
              <span className="text-xs hidden sm:inline">History</span>
              {history.length > 0 && (
                <span className="text-xs bg-primary/20 text-primary px-1.5 py-0.5 rounded-full">
                  {history.length}
                </span>
              )}
              <ChevronDown className={cn("h-3 w-3 transition-transform", showHistory && "rotate-180")} />
            </Button>
            
            <div className="flex items-center gap-2">
              <Zap className={cn(
                "h-4 w-4",
                isAnalyzing ? "text-warning animate-pulse" : hasAnalyzed ? "text-success" : "text-muted-foreground"
              )} />
              <span className="text-xs text-muted-foreground">
                {isAnalyzing ? "Analyzing..." : hasAnalyzed ? "Done" : "Ready"}
              </span>
            </div>
          </div>
        </div>

        {/* Live Price Display - Shows real-time WebSocket data */}
        <div className="mb-4 p-3 rounded-xl bg-gradient-to-r from-background to-secondary/30 border border-border/50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="text-lg font-bold text-foreground">{crypto.toUpperCase()}</span>
              </div>
              <div className={cn(
                "text-2xl font-bold tabular-nums",
                currentChange >= 0 ? "text-success" : "text-destructive"
              )}>
                ${currentPrice.toLocaleString(undefined, { 
                  minimumFractionDigits: currentPrice < 1 ? 4 : 2,
                  maximumFractionDigits: currentPrice < 1 ? 6 : 2 
                })}
              </div>
              <div className={cn(
                "text-sm font-medium px-2 py-0.5 rounded",
                currentChange >= 0 ? "bg-success/20 text-success" : "bg-destructive/20 text-destructive"
              )}>
                {currentChange >= 0 ? "+" : ""}{currentChange.toFixed(2)}%
              </div>
            </div>
          </div>
        </div>

        {/* Quick Summary Card - Shows after analysis */}
        {analysisResult && hasAnalyzed && (
          <AISummaryCard
            bias={analysisResult.bias}
            confidence={analysisResult.confidence}
            entryZone={analysisResult.precisionEntry.zone}
            timing={analysisResult.precisionEntry.timing}
            successProbability={analysisResult.successProbability}
            crypto={crypto}
            isVisible={true}
            tradeRecommendation={analysisResult.tradeQuality?.recommendation}
          />
        )}

        {/* 🧠 Attention Heatmap - Shows which timeframes the AI focuses on */}
        {analysisResult && hasAnalyzed && analysisResult.attentionHeatmap && analysisResult.attentionHeatmap.length > 0 && (
          <div className="mb-4">
            <AttentionHeatmap 
              heatmap={analysisResult.attentionHeatmap}
              labels={['15m', '1h', '4h', '1d']}
              title="🧠 AI Attention Focus"
              showValues={true}
              compact={false}
            />
          </div>
        )}

        {/* Offline/Cache Status Banner */}
        {(isOffline || isUsingCache) && (
          <div className={cn(
            "mb-4 p-3 rounded-xl border flex items-center gap-3",
            isOffline 
              ? "bg-gradient-to-r from-destructive/10 to-warning/10 border-destructive/20" 
              : "bg-gradient-to-r from-warning/10 to-muted/10 border-warning/20"
          )}>
            <div className={cn(
              "flex h-8 w-8 items-center justify-center rounded-lg",
              isOffline ? "bg-destructive/20" : "bg-warning/20"
            )}>
              {isOffline ? (
                <WifiOff className="h-4 w-4 text-destructive" />
              ) : (
                <Database className="h-4 w-4 text-warning" />
              )}
            </div>
            <div className="flex-1">
              <div className="text-sm font-medium">
                {isOffline ? "You're Offline" : "Viewing Cached Analysis"}
              </div>
              <div className="text-xs text-muted-foreground">
                {isOffline 
                  ? hasCache 
                    ? `Last analysis cached ${getCacheAge()} • Click Analyze to view` 
                    : "No cached analysis available"
                  : `Cached ${getCacheAge()} • Price at cache: $${cachedAnalysis?.price.toLocaleString()}`
                }
              </div>
            </div>
            {!isOffline && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  markFreshData();
                  runAnalysis();
                }}
                className="text-xs"
              >
                <RefreshCw className="h-3 w-3 mr-1" />
                Refresh
              </Button>
            )}
          </div>
        )}

        {/* Learning Stats Banner */}
        {learningStats && learningStats.total_feedback >= 3 && !isUsingCache && (
          <div className="mb-4 p-3 rounded-xl bg-gradient-to-r from-primary/10 to-chart-cyan/10 border border-primary/20">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Award className="h-4 w-4 text-primary" />
                <span className="text-sm font-medium">AI Learning Progress</span>
              </div>
              <span className="text-xs text-muted-foreground">
                {learningStats.correct_predictions}/{learningStats.total_feedback} correct
              </span>
            </div>
            <div className="mt-2">
              <Progress 
                value={learningStats.accuracy_percentage || 0} 
                className="h-2"
              />
            </div>
            <div className="mt-1 flex justify-between text-xs text-muted-foreground">
              <span>Accuracy: {learningStats.accuracy_percentage?.toFixed(1) || 0}%</span>
              {learningStats.avg_confidence_when_correct && (
                <span>Avg confidence when correct: {learningStats.avg_confidence_when_correct.toFixed(0)}%</span>
              )}
            </div>
          </div>
        )}

        {/* History Dropdown */}
        {showHistory && (
          <div className="mb-4 p-3 rounded-xl bg-secondary/50 border border-border/50 max-h-48 overflow-y-auto animate-fade-in">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-muted-foreground">Previous Analyses</span>
              {(selectedHistory || hasAnalyzed || history.length > 0) && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="ghost" size="sm" className="h-6 text-xs text-destructive hover:text-destructive hover:bg-destructive/10">
                      <Trash2 className="h-3 w-3 mr-1" />
                      Clear All
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Clear all analysis history?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This will permanently delete all {history.length} saved {history.length === 1 ? 'analysis' : 'analyses'} for {crypto.toUpperCase()}. This action cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction 
                        onClick={handleClearAnalysis}
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      >
                        Clear All
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </div>
            {historyLoading ? (
              <div className="text-center py-2 text-muted-foreground text-sm">Loading...</div>
            ) : history.length === 0 ? (
              <div className="text-center py-2 text-muted-foreground text-sm">No previous analyses</div>
            ) : (
              <div className="space-y-2">
                {history.map((record) => (
                  <div
                    key={record.id}
                    className={cn(
                      "group relative w-full text-left p-3 rounded-lg transition-colors hover:bg-background/50 border border-transparent",
                      selectedHistory?.id === record.id && "bg-primary/10 border-primary/30",
                      record.was_correct === true && "border-success/30 bg-success/5",
                      record.was_correct === false && "border-destructive/30 bg-destructive/5"
                    )}
                  >
                    <button
                      onClick={() => handleSelectHistory(record)}
                      className="w-full text-left"
                    >
                      <div className="flex items-center justify-between pr-8">
                        <div className="flex items-center gap-2">
                          <Clock className="h-3 w-3 text-muted-foreground" />
                          <span className="text-xs text-foreground">
                            {formatAnalysisTimestamp(record.created_at)}
                          </span>
                          {record.was_correct !== null && (
                            <span className={cn(
                              "text-xs px-1.5 py-0.5 rounded flex items-center gap-1",
                              record.was_correct ? "bg-success/20 text-success" : "bg-destructive/20 text-destructive"
                            )}>
                              {record.was_correct ? <ThumbsUp className="h-3 w-3" /> : <ThumbsDown className="h-3 w-3" />}
                              {record.was_correct ? "Correct" : "Incorrect"}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={cn(
                            "text-xs px-1.5 py-0.5 rounded",
                            record.change_24h >= 0 ? "bg-success/20 text-success" : "bg-destructive/20 text-destructive"
                          )}>
                            {record.change_24h >= 0 ? "+" : ""}{record.change_24h.toFixed(2)}%
                          </span>
                          <span className="text-xs text-muted-foreground">
                            ${Number(record.price).toLocaleString()}
                          </span>
                        </div>
                      </div>
                      {record.confidence && (
                        <div className="mt-1 text-xs text-muted-foreground">
                          Confidence: {record.confidence}% {record.bias && `• ${record.bias}`}
                        </div>
                      )}
                    </button>
                    
                    {/* Feedback Buttons */}
                    {record.was_correct === null && (
                      <div className="mt-2 flex items-center gap-2 pt-2 border-t border-border/50">
                        <span className="text-xs text-muted-foreground mr-2">Was this prediction correct?</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={feedbackLoading === record.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleFeedback(record.id, true);
                          }}
                          className="h-6 px-2 text-xs text-success hover:text-success hover:bg-success/10"
                        >
                          <ThumbsUp className="h-3 w-3 mr-1" />
                          Yes
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={feedbackLoading === record.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleFeedback(record.id, false);
                          }}
                          className="h-6 px-2 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
                        >
                          <ThumbsDown className="h-3 w-3 mr-1" />
                          No
                        </Button>
                        {feedbackLoading === record.id && (
                          <RefreshCw className="h-3 w-3 animate-spin text-muted-foreground" />
                        )}
                      </div>
                    )}
                    
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteAnalysis(record.id);
                        if (selectedHistory?.id === record.id) {
                          setSelectedHistory(null);
                          setDisplayedText("");
                          setFullAnalysis("");
                        }
                        toast.success("Analysis deleted");
                      }}
                      className="absolute right-2 top-3 p-1 rounded opacity-0 group-hover:opacity-100 transition-opacity hover:bg-destructive/20 text-muted-foreground hover:text-destructive"
                      title="Delete this analysis"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Analyze Button - AI uses background-learned data */}
        <Button
          onClick={runAnalysis}
          disabled={isAnalyzing || (isOffline && !hasCache)}
          className={cn(
            "w-full h-11 mb-4 font-semibold",
            isAnalyzing ? "bg-primary/50" : 
            isLimitReached ? "bg-gradient-to-r from-muted to-muted/80" :
            isOffline ? (hasCache ? "bg-gradient-to-r from-warning to-warning/80" : "bg-muted") :
            "bg-gradient-to-r from-primary to-chart-cyan shadow-lg shadow-primary/20"
          )}
        >
          {isAnalyzing ? (
            <><RefreshCw className="h-4 w-4 mr-2 animate-spin" />Analyzing {crypto}...</>
          ) : isLimitReached ? (
            <><Lock className="h-4 w-4 mr-2" />Sign Up to Continue</>
          ) : isOffline ? (
            hasCache ? (
              <><Database className="h-4 w-4 mr-2" />View Cached Analysis</>
            ) : (
              <><WifiOff className="h-4 w-4 mr-2" />Offline - No Cache</>
            )
          ) : hasAnalyzed ? (
            <><RefreshCw className="h-4 w-4 mr-2" />Re-Analyze {crypto}</>
          ) : (
            <><Play className="h-4 w-4 mr-2" />Analyze {crypto}</>
          )}
        </Button>

        {/* Guest User Rate Limit Banner */}
        {isGuest && remainingAnalyses <= 3 && remainingAnalyses > 0 && (
          <div className="mb-4 p-3 rounded-xl bg-gradient-to-r from-warning/10 to-primary/10 border border-warning/20">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-warning" />
                <span className="text-sm font-medium">{remainingAnalyses} free {remainingAnalyses === 1 ? 'analysis' : 'analyses'} remaining</span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={openRateLimitModal}
                className="text-xs text-primary hover:text-primary/80"
              >
                Upgrade
              </Button>
            </div>
          </div>
        )}
        
        {/* AI Learning runs silently in background - no visible status bar */}

        {/* Analysis Output */}
        <div className="relative">
          {hasAnalyzed && fullAnalysis && (
            <Button
              variant="ghost"
              size="icon"
              onClick={handleCopy}
              className="absolute top-2 right-2 z-10 h-8 w-8 bg-secondary/80 hover:bg-secondary"
            >
              {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
            </Button>
          )}
        <div ref={scrollContainerRef} onScroll={handleOutputScroll} className="min-h-[180px] max-h-[350px] overflow-y-auto overscroll-contain touch-pan-y p-4 rounded-xl bg-background/50 border border-border/50">
          {/* Selected History Indicator */}
          {selectedHistory && (
            <div className="mb-3 flex items-center gap-2 text-xs text-muted-foreground bg-secondary/50 px-2 py-1 rounded-lg">
              <Clock className="h-3 w-3" />
              <span>Viewing analysis from {formatAnalysisTimestamp(selectedHistory.created_at)}</span>
              <span className="text-foreground">@ ${Number(selectedHistory.price).toLocaleString()}</span>
            </div>
          )}
          
          {!hasAnalyzed && !isAnalyzing && !displayedText ? (
            <div className="flex flex-col items-center justify-center h-full text-center py-6">
              <Brain className="h-10 w-10 text-primary/40 mb-3" />
              <p className="text-muted-foreground text-sm">Click to run AI analysis</p>
              {history.length > 0 && (
                <p className="text-muted-foreground text-xs mt-1">
                  or view {history.length} previous {history.length === 1 ? "analysis" : "analyses"}
                </p>
              )}
            </div>
          ) : isAnalyzing && !displayedText ? (
            <div className="space-y-2">
              {processingSteps.map((step, index) => (
                <div key={step} className={cn(
                  "flex items-center gap-2 transition-opacity",
                  index <= processingStep ? "opacity-100" : "opacity-30"
                )}>
                  <div className={cn(
                    "h-5 w-5 rounded-full flex items-center justify-center text-xs",
                    index < processingStep ? "bg-success text-success-foreground" : 
                    index === processingStep ? "bg-primary animate-pulse" : "bg-secondary"
                  )}>
                    {index < processingStep ? "✓" : index === processingStep ? 
                      <Activity className="h-3 w-3 text-primary-foreground" /> : index + 1}
                  </div>
                  <span className="text-sm">{step}</span>
                </div>
              ))}
            </div>
          ) : (
            analysisResult && hasAnalyzed && !selectedHistory && isTypingComplete ? (
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold">{crypto.toUpperCase()} decision</span>
                  <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", analysisResult.bias === "LONG" ? "bg-success/15 text-success" : analysisResult.bias === "SHORT" ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground")}>{analysisResult.bias === "NEUTRAL" ? "NO TRADE" : analysisResult.bias}</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg bg-secondary/60 p-3"><div className="text-xs text-muted-foreground">Confidence</div><div className="mt-1 font-semibold">{Number.isFinite(analysisResult.confidence) ? `${analysisResult.confidence.toFixed(0)}%` : "Unavailable"}</div></div>
                  <div className="rounded-lg bg-secondary/60 p-3"><div className="text-xs text-muted-foreground">Entry zone</div><div className="mt-1 font-semibold">{analysisResult.precisionEntry?.zone || "Unavailable"}</div></div>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>Price: {currentPrice > 0 ? `${currentPrice.toLocaleString()}` : "Unavailable"}</span>
                  <span>24h: {Number.isFinite(currentChange) ? `${currentChange >= 0 ? "+" : ""}${currentChange.toFixed(2)}%` : "Unavailable"}</span>
                  <span>Data: {analysisResult.realTimeStatus?.dataFreshness?.replace("_", " ") || (isRealTimeData ? "LIVE" : "NOT VERIFIED")}</span>
                </div>
                {analysisResult.tradeQuality && (
                  <div className="rounded-lg border border-border/60 p-3">
                    <div className="flex items-center justify-between"><span className="font-medium">Trade quality</span><span className="font-semibold">{analysisResult.tradeQuality.qualityScore}/100</span></div>
                    <p className="mt-1 text-xs text-muted-foreground">{analysisResult.tradeQuality.recommendation.replace(/_/g, " ")} · {analysisResult.tradeQuality.confirmationCount}/5 confirmations</p>
                    {analysisResult.tradeQuality.badTradeReasons?.length > 0 && <p className="mt-2 text-xs text-muted-foreground">{analysisResult.tradeQuality.badTradeReasons.slice(0, 2).join(" · ")}</p>}
                  </div>
                )}
                {analysisResult.insights?.length > 0 && <div><div className="mb-1 font-medium">Key insight</div><ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">{analysisResult.insights.slice(0, 3).map((insight, index) => <li key={index}>{insight}</li>)}</ul></div>}
                {analysisResult.scenarios?.length > 0 && <div className="rounded-lg bg-secondary/40 p-3"><div className="mb-1 font-medium">What changes the view</div><p className="text-xs text-muted-foreground">{analysisResult.scenarios.slice(0, 2).map((scenario) => scenario.description).filter(Boolean).join(" · ") || "No verified scenario levels available."}</p></div>}
                {analysisResult.realTimeStatus?.dataFreshness === "STALE" && <p className="text-xs text-warning">Market data is stale. Do not act on this analysis until refreshed.</p>}
              </div>
            ) : (
              <div className="whitespace-pre-line text-sm text-foreground leading-relaxed font-mono">
                {displayedText}
                {(isAnalyzing || charIndexRef.current < fullAnalysis.length) && <span className="animate-pulse text-primary">▌</span>}
              </div>
            )
          )}
        </div>
        
        {/* Inline Feedback Prompt */}
        {hasAnalyzed && !selectedHistory && fullAnalysis && isTypingComplete && !feedbackSubmitted && currentAnalysisId && (
          <div className="mt-3 p-3 rounded-xl bg-gradient-to-r from-primary/5 to-chart-cyan/5 border border-primary/20 animate-fade-in">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-primary" />
                <span className="text-sm font-medium">Help improve AI accuracy</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Was this analysis helpful?</span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={feedbackLoading === currentAnalysisId}
                  onClick={async () => {
                    const success = await handleFeedback(currentAnalysisId, true);
                    if (success !== false) setFeedbackSubmitted(true);
                  }}
                  className="h-7 px-2 text-xs text-success hover:text-success hover:bg-success/10"
                >
                  <ThumbsUp className="h-3 w-3 mr-1" />
                  Yes
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={feedbackLoading === currentAnalysisId}
                  onClick={async () => {
                    const success = await handleFeedback(currentAnalysisId, false);
                    if (success !== false) setFeedbackSubmitted(true);
                  }}
                  className="h-7 px-2 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
                >
                  <ThumbsDown className="h-3 w-3 mr-1" />
                  No
                </Button>
                {feedbackLoading === currentAnalysisId && (
                  <RefreshCw className="h-3 w-3 animate-spin text-muted-foreground" />
                )}
              </div>
            </div>
          </div>
        )}
        
        {/* Disclaimer Footer */}
        <div className="mt-4 pt-3 border-t border-border/50">
          <p className="text-xs text-muted-foreground text-center italic">
            ⚠️ This AI analysis is for informational purposes only. Always check your chart for confirmation before making trading decisions.
          </p>
        </div>
        </div>
      </div>

      {/* Rate Limit Modal */}
      <RateLimitModal
        open={showRateLimitModal}
        onClose={closeRateLimitModal}
        analysisCount={analysisCount}
        maxAnalyses={maxAnalyses}
      />
    </div>
  );
};

export default AIAnalyzer;
