# Zikalyze standalone AI API (no Supabase)

This service is a plain Node.js HTTP server. It has no Supabase SDK, Supabase URL, Supabase database, Supabase Edge Functions, or Supabase authentication dependency.

## Run

- Node.js 22+
- Set `AI_API_KEY` (or `OPENAI_API_KEY`) on the server only.
- Optional: `AI_MODEL`, `AI_BASE_URL`, `PORT`, `HOST`, `ALLOWED_ORIGINS`, `AI_RATE_LIMIT_PER_MINUTE`.
- Start: `npm run start:ai`
- Health: `GET /health`
- Analysis: `POST /api/ai/analyze`

For local development, run the API on port 8787 and Vite on 5173. Vite proxies `/api` to the local API. In production, deploy this Node service on a Node-compatible host and set `VITE_AI_API_URL` to its HTTPS origin if it is not reverse-proxied under the same domain.

## Security

The provider key stays server-side. The endpoint limits request size, restricts browser origins, applies a basic per-IP in-memory rate limit, uses a fixed allowlist of analysis tools, limits tool calls and provider timeouts. Put the API behind a reverse proxy with TLS and platform-level rate limiting in production. Do not expose this service directly without a production rate-limit strategy.

## Data integrity

The agent does not fetch or fabricate market data. It analyses only the market snapshot sent by the client. The UI must label source and freshness; absent inputs remain absent. When real OHLC data is unavailable, the agent should return WAIT rather than inventing chart structure or trade levels. The agent does not execute trades.
