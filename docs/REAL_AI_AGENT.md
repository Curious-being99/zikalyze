# Zikalyze real AI agent

The `ai-agent` Supabase Edge Function adds a server-side LLM agent with bounded tool use. It does not replace the deterministic technical engine; it reviews the supplied market snapshot, calls local tools to compare timeframes, inspect OHLCV candles and calculate risk/reward, then produces a cautious narrative verdict.

## Required Supabase secrets

Configure these in Supabase Edge Function secrets (never in Vite env vars or committed files):

- `AI_API_KEY` (or `OPENAI_API_KEY` for OpenAI)
- `AI_MODEL` (defaults to `gpt-4.1-mini`)
- Optional `AI_BASE_URL` (defaults to `https://api.openai.com/v1`; compatible chat-completions provider)

Deploy with `supabase functions deploy ai-agent`. The function requires a valid Supabase user JWT; `verify_jwt = true` is enabled in `supabase/config.toml`.

## Request

POST `/functions/v1/ai-agent` with the user's Supabase bearer token and JSON:

```json
{
  "symbol": "BTC",
  "timeframe": "4h",
  "market": {
    "price": 65000,
    "change24h": 1.2,
    "priceSource": "Binance WebSocket",
    "priceUpdatedAt": "2026-12-16T04:00:00Z",
    "timeframes": {
      "1h": { "trend": "BULLISH", "rsi": 57, "isLive": true },
      "4h": { "trend": "BULLISH", "rsi": 61, "isLive": true },
      "1d": { "trend": "NEUTRAL", "rsi": 49, "isLive": false }
    },
    "candles": {
      "4h": [{ "open": 64000, "high": 65500, "low": 63800, "close": 65000, "volume": 1200 }]
    }
  }
}
```

Include only data the app actually fetched. Preserve source and freshness labels; omit unavailable metrics rather than filling them with estimates presented as facts. Candle arrays may contain up to 100 bars per timeframe; the full request snapshot is capped at 45 KB.

## Safety and operational limits

- User JWT validation, bounded input, allowlisted local tools, 8 tool-call maximum, 35-second provider timeout.
- API key is read only in the Edge Function; never expose it to the browser.
- The agent does not execute trades or sign transactions.
- Its output is an LLM assessment, not a calibrated probability or guaranteed signal.
- This is an additive endpoint. Existing UI is not silently switched over; wire it to the agent after preparing the market snapshot and display agent errors explicitly.
