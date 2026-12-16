import { useMemo } from 'react';
import { AlertCircle, Radio } from 'lucide-react';
import { useChartTrendData } from '@/hooks/useChartTrendData';

interface CandlestickChartProps { crypto?: string; }

const CandlestickChart = ({ crypto = 'BTC' }: CandlestickChartProps) => {
  const chart = useChartTrendData(crypto);
  const candles = chart?.candles ?? [];
  const fresh = !!chart && chart.isLive && Date.now() - chart.lastUpdated <= 15_000 && candles.length >= 50;
  const geometry = useMemo(() => {
    if (candles.length < 50) return null;
    const min = Math.min(...candles.map(k => k.low));
    const max = Math.max(...candles.map(k => k.high));
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return null;
    const width = 1000, height = 280, step = width / candles.length;
    return { width, height, step, y: (v: number) => height - ((v - min) / (max - min)) * (height - 16) - 8 };
  }, [candles]);

  return <section className="rounded-2xl border border-border bg-card p-5">
    <header className="mb-3 flex items-center justify-between gap-3">
      <div>
        <h3 className="text-lg font-semibold">Candlestick Chart · {crypto.toUpperCase()}</h3>
        <p className="text-xs text-muted-foreground">1H · {chart?.source ?? 'Binance Spot OHLC'}</p>
      </div>
      <span className={`flex items-center gap-1 rounded px-2 py-1 text-xs ${fresh ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground'}`}>
        <Radio className="h-3 w-3"/>{fresh ? 'LIVE' : 'STALE / WAITING'}
      </span>
    </header>
    <div className="h-[280px]">
      {!fresh || !geometry
        ? <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
            <AlertCircle className="h-7 w-7"/>
            <span>{candles.length < 50 ? 'Insufficient exchange candle history. At least 50 valid OHLC candles are required.' : 'Live candle stream is stale or unavailable. Chart withheld until fresh exchange data arrives.'}</span>
          </div>
        : <svg viewBox={`0 0 ${geometry.width} ${geometry.height}`} className="h-full w-full" role="img" aria-label={`${crypto} live hourly exchange OHLC candles`}>
            {candles.map((k, i) => {
              const x = i * geometry.step + geometry.step / 2;
              const up = k.close >= k.open;
              const color = up ? 'hsl(142,76%,46%)' : 'hsl(0,84%,60%)';
              const top = geometry.y(Math.max(k.open, k.close));
              const bottom = geometry.y(Math.min(k.open, k.close));
              const w = Math.max(1, geometry.step * .65);
              return <g key={k.timestamp}>
                <line x1={x} x2={x} y1={geometry.y(k.high)} y2={geometry.y(k.low)} stroke={color} strokeWidth="1.4"/>
                <rect x={x-w/2} y={top} width={w} height={Math.max(1,bottom-top)} fill={color}/>
              </g>;
            })}
          </svg>}
    </div>
    {fresh && chart && <footer className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
      <span>RSI(14): {Number.isFinite(chart.rsi) ? chart.rsi.toFixed(1) : 'Unavailable'}</span>
      <span>EMA 9: {Number.isFinite(chart.ema9) ? chart.ema9.toLocaleString() : 'Unavailable'}</span>
      <span>EMA 21: {Number.isFinite(chart.ema21) ? chart.ema21.toLocaleString() : 'Unavailable'}</span>
      <span>Updated: {new Date(chart.lastUpdated).toLocaleTimeString()}</span>
    </footer>}
  </section>;
};

export default CandlestickChart;
