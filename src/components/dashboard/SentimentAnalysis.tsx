import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ExternalLink, MessageCircle, Newspaper, Radio, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

interface FeedItem {
  id: string;
  source: string;
  platform: "reddit" | "news";
  title: string;
  url: string;
  publishedAt: string | null;
  sentiment: "bullish" | "bearish" | "neutral";
}
interface FeedResponse {
  symbol: string;
  items: FeedItem[];
  sources: string[];
  fetchedAt: string;
  errors: string[];
}
interface SentimentAnalysisProps { crypto: string; price: number; change: number; }

const SentimentAnalysis = ({ crypto }: SentimentAnalysisProps) => {
  const [data, setData] = useState<FeedResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const configuredApiBase = String(import.meta.env.VITE_API_BASE_URL || "").trim();
      // Web/PWA uses its own origin. Native Capacitor builds must be given the
      // deployed API origin at build time; never silently call the marketing
      // website and parse its SPA HTML as if it were an API response.
      if (window.location.protocol === "capacitor:" && !configuredApiBase) {
        throw new Error("RSS API host is not configured in this Android build. Set VITE_API_BASE_URL to the deployed Vercel API origin and rebuild the APK.");
      }
      const apiBase = (configuredApiBase || window.location.origin).replace(/\/$/, "");
      const response = await fetch(`${apiBase}/api/social-rss?symbol=${encodeURIComponent(crypto.toUpperCase())}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw new Error(`RSS provider returned HTTP ${response.status}`);
      const contentType = response.headers.get("content-type") || "";
      const body = await response.text();
      if (!contentType.toLowerCase().includes("application/json")) {
        const preview = body.split(/\s+/g).join(" ").slice(0, 140);
        throw new Error(`RSS API returned non-JSON content (HTTP ${response.status}, ${contentType || "unknown content type"}). The API route may not be deployed at this host. ${preview}`);
      }
      let result: FeedResponse & { error?: string };
      try {
        result = JSON.parse(body) as FeedResponse & { error?: string };
      } catch {
        throw new Error("RSS API returned malformed JSON.");
      }
      if (!response.ok) throw new Error(result.error || `RSS provider returned HTTP ${response.status}`);
      if (!Array.isArray(result.items)) throw new Error(result.error || "RSS API response is missing its items array");
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "RSS feeds are currently unavailable");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [crypto]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = window.setInterval(() => { void load(); }, 120000);
    return () => window.clearInterval(timer);
  }, [load]);

  const items = data?.items ?? [];
  const redditItems = items.filter(item => item.platform === "reddit");
  const newsItems = items.filter(item => item.platform === "news");
  const counts = items.reduce((acc, item) => {
    acc[item.sentiment] += 1;
    return acc;
  }, { bullish: 0, bearish: 0, neutral: 0 });
  const score = items.length
    ? Math.round(((counts.bullish + counts.neutral * 0.5) / items.length) * 100)
    : null;

  return (
    <Card className="border-border bg-card">
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2">
          <MessageCircle className="h-5 w-5 text-primary" />
          Community & RSS Sentiment — {crypto.toUpperCase()}
        </CardTitle>
        <Button onClick={() => void load()} variant="ghost" size="sm" disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="outline"><Radio className="mr-1 h-3 w-3" /> RSS provider</Badge>
          <span>Observed feed entries only · no estimated mentions or follower counts</span>
          {data?.fetchedAt && <span>Updated {new Date(data.fetchedAt).toLocaleTimeString()}</span>}
        </div>

        {loading && !data ? (
          <div className="space-y-3"><Skeleton className="h-20 w-full" /><Skeleton className="h-28 w-full" /></div>
        ) : error ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <AlertCircle className="h-4 w-4" />{error}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-lg bg-muted p-3"><p className="text-xs text-muted-foreground">Observed entries</p><p className="text-2xl font-semibold">{items.length}</p></div>
              <div className="rounded-lg bg-muted p-3"><p className="text-xs text-muted-foreground">Bullish headlines</p><p className="text-2xl font-semibold text-emerald-500">{counts.bullish}</p></div>
              <div className="rounded-lg bg-muted p-3"><p className="text-xs text-muted-foreground">Bearish headlines</p><p className="text-2xl font-semibold text-destructive">{counts.bearish}</p></div>
              <div className="rounded-lg bg-muted p-3"><p className="text-xs text-muted-foreground">Headline score</p><p className="text-2xl font-semibold">{score === null ? "—" : `${score}%`}</p></div>
            </div>
            <p className="text-xs text-muted-foreground">Headline score is a simple keyword classification of retrieved titles, not a calibrated social sentiment model or trading probability.</p>

            <section className="space-y-3">
              <h4 className="flex items-center gap-2 font-semibold"><MessageCircle className="h-4 w-4" /> Reddit community RSS <Badge variant="secondary">{redditItems.length}</Badge></h4>
              {redditItems.length ? redditItems.map(item => <article key={item.id} className="rounded-lg border border-border p-3">
                <div className="mb-1 flex flex-wrap items-center gap-2"><Badge variant="outline">Reddit RSS</Badge><span className="text-xs text-muted-foreground">{item.source}</span><Badge variant={item.sentiment === "bullish" ? "default" : item.sentiment === "bearish" ? "destructive" : "secondary"}>{item.sentiment}</Badge></div>
                <a href={item.url} target="_blank" rel="noreferrer" className="text-sm font-medium hover:underline">{item.title}<ExternalLink className="ml-1 inline h-3 w-3" /></a>
                {item.publishedAt && <p className="mt-1 text-xs text-muted-foreground">{new Date(item.publishedAt).toLocaleString()}</p>}
              </article>) : <p className="text-sm text-muted-foreground">No matching Reddit RSS posts returned by the provider.</p>}
            </section>

            <section className="space-y-3">
              <h4 className="flex items-center gap-2 font-semibold"><Newspaper className="h-4 w-4" /> Crypto news RSS <Badge variant="secondary">{newsItems.length}</Badge></h4>
              {newsItems.length ? newsItems.map(item => <article key={item.id} className="rounded-lg border border-border p-3">
                <div className="mb-1 flex flex-wrap items-center gap-2"><Badge variant="outline">{item.source}</Badge><Badge variant={item.sentiment === "bullish" ? "default" : item.sentiment === "bearish" ? "destructive" : "secondary"}>{item.sentiment}</Badge></div>
                <a href={item.url} target="_blank" rel="noreferrer" className="text-sm font-medium hover:underline">{item.title}<ExternalLink className="ml-1 inline h-3 w-3" /></a>
                {item.publishedAt && <p className="mt-1 text-xs text-muted-foreground">{new Date(item.publishedAt).toLocaleString()}</p>}
              </article>) : <p className="text-sm text-muted-foreground">No matching crypto news RSS items returned by the provider.</p>}
            </section>
            {data?.sources?.length ? <p className="text-xs text-muted-foreground">Connected feeds: {data.sources.join(" · ")}</p> : null}
            {data?.errors?.length ? <p className="text-xs text-amber-600">Some feeds were unavailable: {data.errors.join("; ")}</p> : null}
          </>
        )}
      </CardContent>
    </Card>
  );
};

export default SentimentAnalysis;
