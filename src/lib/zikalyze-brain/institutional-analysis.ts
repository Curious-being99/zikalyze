// ═══════════════════════════════════════════════════════════════════════════════
// 💼 INSTITUTIONAL VS RETAIL ANALYSIS ENGINE
// ═══════════════════════════════════════════════════════════════════════════════

import { InstitutionalVsRetail, ETFFlowData, OnChainMetrics, IfThenScenario } from './types';

export function analyzeInstitutionalVsRetail(data: {
  etfFlow: ETFFlowData | null;
  onChain: OnChainMetrics;
  socialSentiment?: number;
  fearGreed?: number;
  price: number;
  change: number;
}): InstitutionalVsRetail {
  const { etfFlow, onChain, socialSentiment, fearGreed, change } = data;

  // Only verified ETF/on-chain evidence may influence institutional bias.
  // Missing holder/flow data is unknown, not evidence of distribution.
  const hasVerifiedOnChain = !['derived-deterministic', 'derived', 'unavailable'].includes(onChain.source);
  let instBullSignals = 0;
  let instBearSignals = 0;
  if (etfFlow) {
    const netFlow = etfFlow.btcNetFlow24h || etfFlow.ethNetFlow24h;
    if (netFlow > 100) instBullSignals += 2;
    else if (netFlow < -100) instBearSignals += 2;
  }
  if (hasVerifiedOnChain) {
    if (onChain.exchangeNetFlow.trend === 'OUTFLOW') instBullSignals += 1;
    else if (onChain.exchangeNetFlow.trend === 'INFLOW') instBearSignals += 1;
    if (onChain.whaleActivity.netFlow === 'NET BUYING') instBullSignals += 2;
    else if (onChain.whaleActivity.netFlow === 'NET SELLING') instBearSignals += 2;
    if (onChain.longTermHolders.accumulating) instBullSignals += 1;
    else if (onChain.longTermHolders.sentiment === 'DISTRIBUTING') instBearSignals += 1;
  }

  // Retail signals (social sentiment, Fear & Greed)
  let retailBullSignals = 0;
  let retailBearSignals = 0;

  if (socialSentiment !== undefined && socialSentiment > 65) retailBullSignals += 2;
  else if (socialSentiment !== undefined && socialSentiment < 40) retailBearSignals += 2;

  if (fearGreed !== undefined && fearGreed > 60) retailBullSignals += 1;
  else if (fearGreed !== undefined && fearGreed < 40) retailBearSignals += 1;

  if (change > 3) retailBullSignals += 1;
  else if (change < -3) retailBearSignals += 1;

  const institutionalBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    instBullSignals > instBearSignals + 1 ? 'BULLISH' :
    instBearSignals > instBullSignals + 1 ? 'BEARISH' : 'NEUTRAL';

  const retailBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    retailBullSignals > retailBearSignals + 1 ? 'BULLISH' :
    retailBearSignals > retailBullSignals + 1 ? 'BEARISH' : 'NEUTRAL';

  const institutionalConfidence = instBullSignals + instBearSignals > 0 ? Math.min(85, 50 + Math.abs(instBullSignals - instBearSignals) * 12) : 0;
  const retailConfidence = retailBullSignals + retailBearSignals > 0 ? Math.min(75, 45 + Math.abs(retailBullSignals - retailBearSignals) * 10) : 0;

  const divergence = institutionalBias !== retailBias && institutionalBias !== 'NEUTRAL' && retailBias !== 'NEUTRAL';

  let divergenceNote = '';
  if (divergence) {
    if (institutionalBias === 'BULLISH' && retailBias === 'BEARISH') {
      divergenceNote = 'Verified institutional/on-chain signals diverge from retail sentiment';
    } else if (institutionalBias === 'BEARISH' && retailBias === 'BULLISH') {
      divergenceNote = 'Verified institutional/on-chain signals diverge from retail sentiment';
    }
  } else if (institutionalBias === retailBias && institutionalBias !== 'NEUTRAL') {
    divergenceNote = `Available institutional/on-chain and retail signals are both ${institutionalBias.toLowerCase()}`;
  }

  return {
    institutionalBias,
    institutionalConfidence,
    retailBias,
    retailConfidence,
    divergence,
    divergenceNote
  };
}

export function generateIfThenScenarios(data: {
  price: number;
  high: number;
  low: number;
  bias: string;
  keySupport: number;
  keyResistance: number;
}): IfThenScenario[] {
  const { price, bias, keySupport, keyResistance } = data;
  const scenarios: IfThenScenario[] = [];

  if (bias === 'LONG' || bias === 'NEUTRAL') {
    scenarios.push({
      condition: `IF price closes below $${keySupport.toFixed(2)}`,
      priceLevel: keySupport,
      outcome: 'Bull case INVALIDATED — structure broken',
      probability: 25,
      action: 'EXIT longs, reassess for short entry on retest'
    });

    scenarios.push({
      condition: `IF price sustains above $${(keyResistance * 1.01).toFixed(2)}`,
      priceLevel: keyResistance * 1.01,
      outcome: 'Bull breakout CONFIRMED — new support established',
      probability: 40,
      action: 'ADD to longs on successful retest of broken resistance'
    });
  }

  if (bias === 'SHORT' || bias === 'NEUTRAL') {
    scenarios.push({
      condition: `IF price closes above $${keyResistance.toFixed(2)}`,
      priceLevel: keyResistance,
      outcome: 'Bear case INVALIDATED — reclaim of structure',
      probability: 25,
      action: 'EXIT shorts, reassess for long entry on confirmation'
    });

    scenarios.push({
      condition: `IF price breaks below $${(keySupport * 0.99).toFixed(2)}`,
      priceLevel: keySupport * 0.99,
      outcome: 'Bear breakdown CONFIRMED — accelerated selling expected',
      probability: 35,
      action: 'ADD to shorts on failed bounce attempt'
    });
  }

  scenarios.push({
    condition: `IF price stays between $${keySupport.toFixed(2)} - $${keyResistance.toFixed(2)}`,
    priceLevel: price,
    outcome: 'CONSOLIDATION continues — wait for resolution',
    probability: 35,
    action: 'Trade range extremes only, wait for breakout with volume'
  });

  return scenarios;
}
