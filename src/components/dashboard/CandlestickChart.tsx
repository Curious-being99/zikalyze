import { useMemo, useState, useEffect } from "react";
import { AlertCircle, Radio } from "lucide-react";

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
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const normalizedSymbol = crypto.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const symbol = tradingViewSymbols[normalizedSymbol] ?? (normalizedSymbol ? `${normalizedSymbol}USDT` : "");
  const chartUrl = useMemo(() => {
    if (!symbol) return "";
    const params = new URLSearchParams({
      symbol: `BINANCE:${symbol}`,
      interval: "60",
      timezone: "Etc/UTC",
      theme: "dark",
      style: "1",
      locale: "en",
      toolbarbg: "0B1220",
      enable_publishing: "false",
      allow_symbol_change: "true",
      hide_top_toolbar: "false",
      hide_legend: "false",
      save_image: "false",
      withdateranges: "true",
      studies: "Volume",
      hideideas: "true"
    });
    return `https://s.tradingview.com/widgetembed/?${params.toString()}`;
  }, [symbol]);

  // Reset iframe state when the selected asset changes, so one failed symbol\n  // does not leave the next chart permanently in its error state.\n  useEffect(() => {\n    setLoaded(false);\n    setFailed(false);\n  }, [chartUrl]);\n\n  return (
    <section className="w-full min-w-0 overflow-hidden rounded-2xl border border-border bg-card p-3 sm:p-5">
      <header className="mb-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold sm:text-lg">TradingView · {crypto.toUpperCase()}</h3>
          <p className="text-xs text-muted-foreground">Live exchange chart · 1 hour · Binance spot</p>
        </div>
        <span className="flex shrink-0 items-center gap-1 rounded bg-muted px-2 py-1 text-xs text-muted-foreground">
          <Radio className="h-3 w-3" /> TradingView
        </span>
      </header>
      {!symbol ? (
        <div className="flex h-[360px] items-center justify-center gap-2 text-sm text-muted-foreground">
          <AlertCircle className="h-5 w-5" /> No TradingView symbol is available for this asset.
        </div>
      ) : (
        <div className="relative h-[360px] w-full overflow-hidden rounded-lg bg-background sm:h-[420px]">
          {!loaded && !failed && <div className="absolute inset-0 z-[1] flex items-center justify-center text-sm text-muted-foreground">Loading live TradingView chart…</div>}
          {failed ? (
            <div className="flex h-full items-center justify-center gap-2 px-4 text-center text-sm text-muted-foreground">
              <AlertCircle className="h-5 w-5 shrink-0" /> TradingView could not be reached. Check network access or WebView permissions.
            </div>
          ) : (
            <iframe
              key={chartUrl}
              title={`TradingView live candlestick chart for ${crypto.toUpperCase()}`}
              src={chartUrl}
              className="absolute inset-0 h-full w-full border-0"
              allow="fullscreen"
              loading="eager"
              referrerPolicy="strict-origin-when-cross-origin"
              onLoad={() => setLoaded(true)}
              onError={() => setFailed(true)}
            />
          )}
        </div>
      )}
      <p className="mt-2 text-xs text-muted-foreground">Chart provided by TradingView. Market data and symbol availability are controlled by TradingView.</p>
    </section>
  );
};

export default CandlestickChart;
