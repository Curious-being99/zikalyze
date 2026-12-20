// ═══════════════════════════════════════════════════════════════════════════════
// 🧠 useAILearning — Persistent AI Learning & Adaptation Hook
// ═══════════════════════════════════════════════════════════════════════════════
// Stores and retrieves AI learning data for continuous improvement
// Syncs with Service Worker for offline/background learning
// ═══════════════════════════════════════════════════════════════════════════════

import { useState, useEffect, useCallback, useRef } from 'react';
import { scopedStorageKey, writeLocalJson } from '@/lib/local-persistence';

// Type for registration with periodicSync
interface PeriodicSyncRegistration extends ServiceWorkerRegistration {
  periodicSync?: {
    register: (tag: string, options: { minInterval: number }) => Promise<void>;
  };
}

// Type for offline learning data
interface OfflineLearningData {
  symbol: string;
  volatility: number;
  avgVelocity?: number;
  lastBias?: 'LONG' | 'SHORT' | 'NEUTRAL';
  biasChanges?: number;
  offlineSamples: number;
}

export interface LearnedPatterns {
  trendAccuracy: number;
  avgVelocity: number;
  volatility: number;
  lastBias: 'LONG' | 'SHORT' | 'NEUTRAL';
  biasChanges: number;
  correctPredictions: number;
  totalPredictions: number;
  supportLevels: number[];
  resistanceLevels: number[];
  avgPrice24h: number;
  priceRange24h: number;
  whaleBuyThreshold: number;
  whaleSellThreshold: number;
  exchangeFlowSensitivity: number;
  confidenceAdjustment: number;
  samplesCollected: number;
  learningSessions: number;
  offlineSamples?: number;
}

export interface GlobalLearning {
  avgTrendAccuracy: number;
  avgVolatility: number;
  consensusBias: string;
  accuracyPercentage: number;
  strongSupport: number;
  strongResistance: number;
  contributorCount: number;
}

const DEFAULT_PATTERNS: LearnedPatterns = {
  trendAccuracy: 0,
  avgVelocity: 0,
  volatility: 0,
  lastBias: 'NEUTRAL',
  biasChanges: 0,
  correctPredictions: 0,
  totalPredictions: 0,
  supportLevels: [],
  resistanceLevels: [],
  avgPrice24h: 0,
  priceRange24h: 0,
  whaleBuyThreshold: 60,
  whaleSellThreshold: 40,
  exchangeFlowSensitivity: 0.5,
  confidenceAdjustment: 0,
  samplesCollected: 0,
  learningSessions: 0,
  offlineSamples: 0
};

const STORAGE_KEY = 'zikalyze_ai_learning_v1';
const SAVE_DEBOUNCE_MS = 5000; // Save every 5 seconds max

// Initialize background learning in Service Worker
function initBackgroundLearning() {
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage({ type: 'START_BACKGROUND_LEARNING' });
    console.log('[AI Learning] Background learning initialized in Service Worker');
    
    // Register for periodic background sync if available
    navigator.serviceWorker.ready.then(registration => {
      if ('periodicSync' in registration) {
        (registration as PeriodicSyncRegistration).periodicSync?.register('ai-background-learning', {
          minInterval: 60 * 1000 // 1 minute minimum
        }).catch((e: Error) => {
          console.log('[AI Learning] Periodic sync not available:', e.message);
        });
      }
    });
  }
}

// Get offline learning data from Service Worker
async function getOfflineLearning(): Promise<OfflineLearningData[]> {
  return new Promise((resolve) => {
    if (!navigator.serviceWorker?.controller) {
      resolve([]);
      return;
    }
    
    const timeout = setTimeout(() => resolve([]), 3000);
    
    const handler = (event: MessageEvent) => {
      if (event.data?.type === 'OFFLINE_LEARNING_DATA') {
        clearTimeout(timeout);
        navigator.serviceWorker.removeEventListener('message', handler);
        resolve(event.data.data || []);
      }
    };
    
    navigator.serviceWorker.addEventListener('message', handler);
    navigator.serviceWorker.controller.postMessage({ type: 'GET_OFFLINE_LEARNING' });
  });
}

// Sync learning data to Service Worker
function syncToServiceWorker(symbol: string, patterns: LearnedPatterns) {
  if (navigator.serviceWorker?.controller) {
    navigator.serviceWorker.controller.postMessage({
      type: 'SYNC_LEARNING',
      data: { symbol, patterns }
    });
  }
}

export function useAILearning(symbol: string) {
  const [patterns, setPatterns] = useState<LearnedPatterns>(DEFAULT_PATTERNS);
  const [globalLearning, setGlobalLearning] = useState<GlobalLearning | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const userId = 'device-local';
  
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastSavedRef = useRef<string>('');
  const patternsRef = useRef(patterns);
  
  // Keep ref in sync
  useEffect(() => {
    patternsRef.current = patterns;
  }, [patterns]);

  // Initialize optional offline learning without account or backend dependencies.
  useEffect(() => {
    initBackgroundLearning();
    const handleSWMessage = (event: MessageEvent) => {
      if (event.data?.type === 'LEARNING_UPDATE') loadPatterns();
    };
    navigator.serviceWorker?.addEventListener('message', handleSWMessage);
    return () => navigator.serviceWorker?.removeEventListener('message', handleSWMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load patterns on mount/symbol change
  useEffect(() => {
    loadPatterns();
    loadGlobalLearning();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol]);

  // Load device-local learning, then merge validated offline samples.
  const loadPatterns = useCallback(async () => {
    setIsLoading(true);
    let mergedPatterns = { ...DEFAULT_PATTERNS };
    
    // 1. Try localStorage first (fastest)
    try {
      const stored = localStorage.getItem(scopedStorageKey(STORAGE_KEY, symbol));
      if (stored) {
        const parsed = JSON.parse(stored);
        mergedPatterns = { ...mergedPatterns, ...parsed };
        console.log(`[AI Learning] Loaded ${symbol} from localStorage:`, parsed.samplesCollected, 'samples');
      }
    } catch (e) {
      console.warn('[AI Learning] localStorage load failed:', e);
    }
    
    // 2. Merge offline learning from Service Worker
    try {
      const offlineData = await getOfflineLearning();
      const symbolData = offlineData.find((d) => d.symbol === symbol);
      
      if (symbolData && symbolData.offlineSamples > 0) {
        console.log(`[AI Learning] Merging ${symbolData.offlineSamples} offline samples for ${symbol}`);
        
        // Merge offline learning (prefer higher values, combine samples)
        mergedPatterns = {
          ...mergedPatterns,
          volatility: (mergedPatterns.volatility + symbolData.volatility) / 2,
          avgVelocity: (mergedPatterns.avgVelocity + (symbolData.avgVelocity || 0)) / 2,
          lastBias: symbolData.lastBias || mergedPatterns.lastBias,
          biasChanges: mergedPatterns.biasChanges + (symbolData.biasChanges || 0),
          samplesCollected: mergedPatterns.samplesCollected + symbolData.offlineSamples,
          offlineSamples: symbolData.offlineSamples,
          // Merge support/resistance levels
          supportLevels: [...new Set([...mergedPatterns.supportLevels, ...(symbolData.supportLevels || [])])].slice(-10),
          resistanceLevels: [...new Set([...mergedPatterns.resistanceLevels, ...(symbolData.resistanceLevels || [])])].slice(-10)
        };
        
        // Clear offline samples after merging
        syncToServiceWorker(symbol, { ...mergedPatterns, offlineSamples: 0 } as LearnedPatterns);
      }
    } catch (e) {
      console.warn('[AI Learning] Offline learning merge failed:', e);
    }
    
    setPatterns(mergedPatterns);
    // Sync merged data to localStorage
    writeLocalJson(scopedStorageKey(STORAGE_KEY, symbol), mergedPatterns);
    // Sync to service worker
    syncToServiceWorker(symbol, mergedPatterns);
    
    setIsLoading(false);
  }, [symbol, userId]);

  // Global consensus requires a shared, independently verified dataset.
  // It is unavailable in device-local mode; do not fabricate network statistics.
  const loadGlobalLearning = useCallback(async () => {
    setGlobalLearning(null);
  }, []);

  // Save patterns (debounced)
  const savePatterns = useCallback(async (newPatterns: LearnedPatterns) => {
    const serialized = JSON.stringify(newPatterns);
    
    // Skip if nothing changed
    if (serialized === lastSavedRef.current) return;
    
    // Clear existing timeout
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    
    // Debounce save
    saveTimeoutRef.current = setTimeout(async () => {
      // 1. Always save to localStorage (instant)
      try {
        writeLocalJson(scopedStorageKey(STORAGE_KEY, symbol), newPatterns);
        lastSavedRef.current = serialized;
      } catch (e) {
        console.warn('[AI Learning] localStorage save failed:', e);
      }
      
      // 2. Sync to Service Worker for background persistence
      syncToServiceWorker(symbol, newPatterns);
      
    }, SAVE_DEBOUNCE_MS);
  }, [symbol, userId]);

  // Update patterns with new learning
  const updatePatterns = useCallback((updates: Partial<LearnedPatterns>) => {
    setPatterns(prev => {
      const updated = { ...prev, ...updates };
      savePatterns(updated);
      return updated;
    });
  }, [savePatterns]);

  // Record a prediction for accuracy tracking
  const recordPrediction = useCallback((bias: 'LONG' | 'SHORT' | 'NEUTRAL', confidence: number) => {
    setPatterns(prev => {
      const updated = {
        ...prev,
        totalPredictions: prev.totalPredictions + 1,
        lastBias: bias,
        biasChanges: prev.lastBias !== bias ? prev.biasChanges + 1 : prev.biasChanges
      };
      savePatterns(updated);
      return updated;
    });
  }, [savePatterns]);

  // Record prediction outcome (from user feedback)
  const recordOutcome = useCallback(async (wasCorrect: boolean, bias: 'LONG' | 'SHORT' | 'NEUTRAL') => {
    setPatterns(prev => {
      const updated = {
        ...prev,
        correctPredictions: wasCorrect ? prev.correctPredictions + 1 : prev.correctPredictions,
        // Adjust confidence based on outcome
        confidenceAdjustment: wasCorrect 
          ? Math.min(10, prev.confidenceAdjustment + 0.5)  // Boost if correct
          : Math.max(-10, prev.confidenceAdjustment - 1)   // Penalize if wrong
      };
      savePatterns(updated);
      return updated;
    });
    
  }, [symbol, savePatterns]);

  // Add price level to memory
  const learnPriceLevel = useCallback((price: number, type: 'support' | 'resistance') => {
    setPatterns(prev => {
      const levels = type === 'support' ? prev.supportLevels : prev.resistanceLevels;
      
      // Only add if significantly different from existing levels (>1% difference)
      const isDuplicate = levels.some(l => Math.abs(l - price) / price < 0.01);
      if (isDuplicate) return prev;
      
      // Keep last 10 levels
      const newLevels = [...levels, price].slice(-10);
      
      const updated = type === 'support'
        ? { ...prev, supportLevels: newLevels }
        : { ...prev, resistanceLevels: newLevels };
      
      savePatterns(updated);
      return updated;
    });
  }, [savePatterns]);

  // Increment learning session
  const startLearningSession = useCallback(() => {
    setPatterns(prev => {
      const updated = {
        ...prev,
        learningSessions: prev.learningSessions + 1
      };
      savePatterns(updated);
      return updated;
    });
  }, [savePatterns]);

  // Get accuracy percentage
  const getAccuracy = useCallback(() => {
    if (patterns.totalPredictions === 0) return null;
    return (patterns.correctPredictions / patterns.totalPredictions) * 100;
  }, [patterns.correctPredictions, patterns.totalPredictions]);

  // Get confidence modifier based on learning
  const getConfidenceModifier = useCallback(() => {
    // Combine personal learning with global wisdom
    let modifier = patterns.confidenceAdjustment;
    
    if (globalLearning && globalLearning.contributorCount > 10) {
      // Weight global accuracy into confidence
      const globalAccuracyBonus = (globalLearning.accuracyPercentage - 50) / 10;
      modifier += globalAccuracyBonus * 0.3; // 30% weight to global
    }
    
    return Math.max(-15, Math.min(15, modifier));
  }, [patterns.confidenceAdjustment, globalLearning]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        // Force save on unmount
        const serialized = JSON.stringify(patternsRef.current);
        localStorage.setItem(`${STORAGE_KEY}_${symbol}`, serialized);
      }
    };
  }, [symbol]);

  return {
    patterns,
    globalLearning,
    isLoading,
    updatePatterns,
    recordPrediction,
    recordOutcome,
    learnPriceLevel,
    startLearningSession,
    getAccuracy,
    getConfidenceModifier
  };
}

export default useAILearning;
