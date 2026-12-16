const CACHE_TTL_MS = 120_000;
const cache = new Map();
const FEEDS = [
  { source: "CoinDesk", platform: "news", url: "https://www.coindesk.com/arc/outboundfeeds/rss/" },
  { source: "Cointelegraph", platform: "news", url: "https://cointelegraph.com/rss" },
  { source: "Bitcoin Magazine", platform: "news", url: "https://bitcoinmagazine.com/.rss/full/" },
  { source: "Reddit Search RSS", platform: "reddit" }
];
const ALIASES = {
  BTC:["bitcoin"], XBT:["bitcoin"], ETH:["ethereum","ether"], KAS:["kaspa"],
  BNB:["binance coin","bnb"], SOL:["solana"], XRP:["ripple","xrp"], DOGE:["dogecoin"],
  ADA:["cardano"], DOT:["polkadot"], AVAX:["avalanche"], LINK:["chainlink"], LTC:["litecoin"],
  BCH:["bitcoin cash"], XLM:["stellar"], TRX:["tron"], TON:["toncoin"], SHIB:["shiba inu"],
  PEPE:["pepe"], SUI:["sui"], HBAR:["hedera"], NEAR:["near protocol"], ICP:["internet computer"],
  UNI:["uniswap"], AAVE:["aave"], ETC:["ethereum classic"], FIL:["filecoin"], ARB:["arbitrum"],
  OP:["optimism"], ATOM:["cosmos"], XMR:["monero"], ALGO:["algorand"], VET:["vechain"],
  MKR:["maker"], RENDER:["render"], FET:["fetch.ai","artificial superintelligence"], TAO:["bittensor"]
};
const clean = (value = "") => String(value)
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]*>/g, " ")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/\s+/g, " ").trim();
const field = (xml, names) => {
  for (const name of names) {
    const match = xml.match(new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + "\\s*>", "i"));
    if (match) return clean(match[1]);
  }
  return "";
};
const classify = title => {
  const value = title.toLowerCase();
  const up = ["surge","rally","soar","gain","bullish","adoption","approval","inflow","breakout","partnership","launch"].filter(w=>value.includes(w)).length;
  const down = ["crash","plunge","hack","exploit","lawsuit","ban","selloff","bearish","outflow","liquidation","drop","falls"].filter(w=>value.includes(w)).length;
  return up > down ? "bullish" : down > up ? "bearish" : "neutral";
};
const matchesAsset = (title, symbol) => {
  const lower = title.toLowerCase();
  return lower.includes(symbol.toLowerCase()) || (ALIASES[symbol] || []).some(alias=>lower.includes(alias));
};
function parseFeed(xml, feed, symbol) {
  return [...xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)].map((match,index)=>{
    const body=match[2], title=field(body,["title"]);
    const linkAttr=body.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?\s*>/i);
    const url=linkAttr?.[1] || field(body,["link","guid","id"]);
    const rawDate=field(body,["pubDate","published","updated","dc:date"]);
    const time=rawDate?Date.parse(rawDate):NaN;
    return {id:feed.source+":"+(url||index),source:feed.source,platform:feed.platform,title,url,
      publishedAt:Number.isFinite(time)?new Date(time).toISOString():null,sentiment:classify(title)};
  }).filter(item=>item.title && /^https?:\/\//i.test(item.url) &&
    (feed.platform==="reddit" || matchesAsset(item.title,symbol)));
}
async function fetchFeed(feed,symbol) {
  const aliases=(ALIASES[symbol]||[]).join(" OR ");
  const url=feed.platform==="reddit"
    ? "https://www.reddit.com/search.rss?q="+encodeURIComponent(symbol+(aliases?" OR "+aliases:"")+" crypto")+"&sort=new&t=week"
    : feed.url;
  const response=await fetch(url,{headers:{Accept:"application/rss+xml, application/atom+xml, application/xml, text/xml","User-Agent":"ZikalyzeRSS/1.0 (crypto feed reader)"},signal:AbortSignal.timeout(10000)});
  if(!response.ok) throw new Error(feed.source+" returned HTTP "+response.status);
  return parseFeed(await response.text(),feed,symbol);
}
export default async function handler(req,res) {
  res.setHeader("Cache-Control","s-maxage=120, stale-while-revalidate=60");
  res.setHeader("Vary","Origin");
  const allowed=(process.env.ALLOWED_ORIGINS||"").split(",").map(x=>x.trim()).filter(Boolean);
  const origin=req.headers.origin;
  if(origin && allowed.length && !allowed.includes(origin)) return res.status(403).json({error:"Origin not allowed"});
  if(origin) {
    res.setHeader("Access-Control-Allow-Origin",allowed.length?origin:"*");
    res.setHeader("Access-Control-Allow-Methods","GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers","Content-Type");
  }
  if(req.method==="OPTIONS") return res.status(204).end();
  if(req.method!=="GET") return res.status(405).json({error:"Method not allowed"});
  const symbol=String(req.query?.symbol||"").trim().toUpperCase();
  if(!/^[A-Z0-9]{2,15}$/.test(symbol)) return res.status(400).json({error:"A valid crypto symbol is required"});
  const cached=cache.get(symbol);
  if(cached && Date.now()-cached.time<CACHE_TTL_MS) return res.status(200).json(cached.data);
  const results=await Promise.allSettled(FEEDS.map(feed=>fetchFeed(feed,symbol)));
  const items=results.flatMap(r=>r.status==="fulfilled"?r.value:[])
    .sort((a,b)=>(Date.parse(b.publishedAt||"")||0)-(Date.parse(a.publishedAt||"")||0))
    .filter((item,index,all)=>all.findIndex(other=>other.url===item.url)===index).slice(0,40);
  const errors=results.flatMap((r,index)=>r.status==="rejected"?[FEEDS[index].source+": "+String(r.reason?.message||"feed unavailable")]:[]);
  const data={symbol,items,sources:results.flatMap((r,index)=>r.status==="fulfilled"&&r.value.length?[FEEDS[index].source]:[]),errors,fetchedAt:new Date().toISOString()};
  cache.set(symbol,{time:Date.now(),data});
  if(!items.length && errors.length===FEEDS.length) return res.status(502).json({...data,error:"All RSS providers are currently unavailable"});
  return res.status(200).json(data);
}
