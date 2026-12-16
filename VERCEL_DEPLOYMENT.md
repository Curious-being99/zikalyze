# Vercel deployment (frontend + RSS API)

Zikalyze can run as one Vercel project. The Vite frontend builds into `dist/`; Vercel automatically deploys `api/social-rss.js` as a Node.js serverless function. The RSS API does not require the standalone `server/ai-agent.mjs` process.

## Deploy
1. Import `Curious-being99/zikalyze` into Vercel.
2. Select branch `feat/real-ai-agent`, or merge the PR into the production branch.
3. Use the settings in `vercel.json`: `npm ci`, `npm run build`, output directory `dist`.
4. Deploy. Vercel detects the `api/` directory automatically.
5. Test `https://YOUR-DEPLOYMENT.vercel.app/api/social-rss?symbol=BTC`. A successful response contains `symbol`, `items`, `sources`, `errors`, and `fetchedAt`.

## Optional environment variable
Set `ALLOWED_ORIGINS` to comma-separated exact origins if cross-origin access is required, e.g. `https://zikalyze.com,https://www.zikalyze.com`. Same-origin requests need no CORS setting.

## Runtime behavior
- Uses Node.js 22, matching `package.json`.
- Reads Reddit public search RSS and CoinDesk, Cointelegraph, and Bitcoin Magazine RSS.
- Caches responses for 120 seconds per function instance and enables CDN stale-while-revalidate.
- Returns upstream feed errors; never invents social counts or engagement.
- Headline sentiment is a keyword label, not a trained or calibrated sentiment model.

The separate AI agent in `server/ai-agent.mjs` is not deployed by this RSS function. Deploy that service separately only if the app's AI endpoints require it.
