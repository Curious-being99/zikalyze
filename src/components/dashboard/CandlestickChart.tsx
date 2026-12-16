import { useEffect, useRef, useState } from "react";
import { AlertCircle, Radio } from "lucide-react";

declare global {
  interface Window {
    TradingView?: {
      widget: new (options: Record<string, unknown>) => { remove?: () => void };
    };
  }
}

const tradingViewSymbols: Record<string, string> = {
  BTC:"BTCUSDT", ETH:"ETHUSDT", SOL:"SOLUSDT", XRP:"XRPUSDT", DOGE:"DOGEUSDT",
  ADA:"ADAUSDT", DOT:"DOTUSDT", AVAX:"AVAXUSDT", LINK:"LINKUSDT", MATIC:"POLUSDT",
  POL:"POLUSDT", BNB:"BNBUSDT", ATOM:"ATOMUSDT", UNI:"UNIUSDT", LTC:"LTCUSDT",
  NEAR:"NEARUSDT", APT:"APTUSDT", SUI:"SUIUSDT", ARB:"ARBUSDT", OP:"OPUSDT",
  INJ:"INJUSDT", PEPE:"PEPEUSDT", SHIB:"SHIBUSDT", KAS:"KASUSDT",
  HBAR:"HBARUSDT", ICP:"ICPUSDT"
};

interface CandlestickChartProps { crypto?: string; }

const CandlestickChart = ({ crypto = "BTC" }: CandlestickChartProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<{ remove?: () => void } | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const normalizedSymbol = crypto.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const symbol = tradingViewSymbols[normalizedSymbol] ?? (normalizedSymbol ? `${normalizedSymbol}USDT` : undefined);

  useEffect(() => {
    let cancelled = false;
    let script: HTMLScriptElement | null = null;
    const mount = () => {
      if (cancelled || !containerRef.current || !window.TradingView || !symbol) return;
      containerRef.current.innerHTML = "";
      const mountNode = document.createElement("div");
      mountNode.style.width = "100%";
      mountNode.style.height = "100%";
      containerRef.current.appendChild(mountNode);
      try {
        widgetRef.current = new window.TradingView.widget({
          autosize: true,
          symbol: `BINANCE:${symbol}`,
          interval: "60",
          timezone: "Etc/UTC",
          theme: "dark",
          style: "1",
          locale: "en",
          enable_publishing: false,
          allow_symbol_change: true,
          save_image: false,
          hide_top_toolbar: false,
          hide_legend: false,
          withdateranges: true,
          details: false,
          hotlist: false,
          calendar: false,
          studies: ["Volume"],
          container: mountNode,
          support_host: "https://www.tradingview.com"
        });
        setReady(true);
        setError(null);
      } catch {
        setError("TradingView chart could not be initialized.");
      }
    };

    if (!symbol) {
      setError(`TradingView symbol is not configured for ${crypto.toUpperCase()}.`);
      setReady(false);
      return;
    }
    setReady(false);
    setError(null);
    if (window.TradingView) {
      mount();
    } else {
      script = document.querySelector<HTMLScriptElement>('script[data-tradingview-widget="true"]');
      if (!script) {
        script = document.createElement("script");
        script.src = "https://s3.tradingview.com/tv.js";
        script.async = true;
        script.dataset.tradingviewWidget = "true";
        document.head.appendChild(script);
      }
      script.addEventListener("load", mount);
      script.addEventListener("error", () => setError("TradingView library failed to load. Check your connection."));
      if (window.TradingView) mount();
    }

    return () => {
      cancelled = true;
      script?.removeEventListener("load", mount);
      widgetRef.current?.remove?.();
      widgetRef.current = null;
    };
  }, [crypto, symbol]);

  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <header className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">TradingView · {crypto.toUpperCase()}</h3>
          <p className="text-xs text-muted-foreground">Live exchange chart · 1 hour · Binance spot</p>
        </div>
        <span className="flex items-center gap-1 rounded bg-muted px-2 py-1 text-xs text-muted-foreground">
          <Radio className="h-3 w-3" /> TradingView
        </span>
      </header>
      {error ? (
        <div className="flex h-[420px] items-center justify-center gap-2 text-sm text-muted-foreground">
          <AlertCircle className="h-5 w-5" />{error}
        </div>
      ) : (
        <div ref={containerRef} className="h-[420px] w-full overflow-hidden rounded-lg" aria-label={`TradingView candlestick chart for ${crypto}`} />
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        {ready ? "Chart provided by TradingView. Market data and symbol availability are controlled by TradingView." : "Loading TradingView chart…"}
      </p>
    </section>
  );
};

export default CandlestickChart;
