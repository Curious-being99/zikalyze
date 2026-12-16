import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchCandles, CandleData } from '@/lib/zikalyze-brain/chart-api';

export interface ChartTrendData {
  candles:CandleData[]; trend24h:'BULLISH'|'BEARISH'|'NEUTRAL'; trendStrength:number;
  higherHighs:boolean;higherLows:boolean;lowerHighs:boolean;lowerLows:boolean;
  ema9:number;ema21:number;rsi:number;volumeTrend:'INCREASING'|'DECREASING'|'STABLE';
  priceVelocity:number;lastUpdated:number;isLive:boolean;source:string;
}
const ema=(v:number[],p:number):number=>{if(v.length<p)return Number.NaN;const m=2/(p+1);let x=v.slice(0,p).reduce((a,b)=>a+b,0)/p;for(let i=p;i<v.length;i++)x=(v[i]-x)*m+x;return x;};
const rsi=(v:number[],p=14):number=>{if(v.length<p+1)return Number.NaN;let g=0,l=0;for(let i=v.length-p;i<v.length;i++){const d=v[i]-v[i-1];if(d>0)g+=d;else l-=d;}if(l===0)return g===0?50:100;return 100-100/(1+(g/p)/(l/p));};
const structure=(c:CandleData[])=>{const h:number[]=[],l:number[]=[];for(let i=2;i<c.length-2;i++){if(c[i].high>c[i-1].high&&c[i].high>c[i-2].high&&c[i].high>c[i+1].high&&c[i].high>c[i+2].high)h.push(c[i].high);if(c[i].low<c[i-1].low&&c[i].low<c[i-2].low&&c[i].low<c[i+1].low&&c[i].low<c[i+2].low)l.push(c[i].low);}return {higherHighs:h.length>=2&&h.at(-1)!>h.at(-2)!,higherLows:l.length>=2&&l.at(-1)!>l.at(-2)!,lowerHighs:h.length>=2&&h.at(-1)!<h.at(-2)!,lowerLows:l.length>=2&&l.at(-1)!<l.at(-2)!};};
const derive=(candles:CandleData[],isLive:boolean):ChartTrendData|null=>{if(candles.length<50)return null;const close=candles.map(k=>k.close),e9=ema(close,9),e21=ema(close,21),r=rsi(close);if(![e9,e21,r].every(Number.isFinite))return null;const s=structure(candles),change=(close.at(-1)!-close[0])/close[0]*100,trend=change>0&&e9>e21&&s.higherHighs?'BULLISH':change<0&&e9<e21&&s.lowerLows?'BEARISH':'NEUTRAL',recent=candles.slice(-6).reduce((a,k)=>a+k.volume,0)/6,prior=candles.slice(-12,-6).reduce((a,k)=>a+k.volume,0)/6;return {candles,trend24h:trend,trendStrength:Math.min(100,Math.abs(change)*5),...s,ema9:e9,ema21:e21,rsi:r,volumeTrend:recent>prior*1.2?'INCREASING':recent<prior*.8?'DECREASING':'STABLE',priceVelocity:change/Math.max(1,candles.length-1),lastUpdated:Date.now(),isLive,source:'Binance Spot REST + WebSocket'};};

export function useChartTrendData(symbol:string):ChartTrendData|null{
 const [data,setData]=useState<ChartTrendData|null>(null);
 const [lastMessage,setLastMessage]=useState(0);
 const socket=useRef<WebSocket|null>(null),retry=useRef<number|null>(null),mounted=useRef(true),history=useRef<CandleData[]>([]);
 const pair=symbol.replace(/[^a-z0-9]/gi,'').toLowerCase()+'usdt';
 const load=useCallback(async()=>{const result=await fetchCandles(symbol,'1h',200);if(!mounted.current)return;if(!result||result.candles.length<50){history.current=[];setData(null);return;}history.current=result.candles;setData(derive(result.candles,false));},[symbol]);
 useEffect(()=>{mounted.current=true;void load();const connect=()=>{if(!mounted.current)return;const ws=new WebSocket('wss://data-stream.binance.vision/ws/'+pair+'@kline_1h');socket.current=ws;ws.onmessage=e=>{try{const k=JSON.parse(e.data).k;if(!k)return;const c:CandleData={timestamp:+k.t,open:+k.o,high:+k.h,low:+k.l,close:+k.c,volume:+k.v};if(![c.timestamp,c.open,c.high,c.low,c.close,c.volume].every(Number.isFinite)||c.open<=0||c.low>Math.min(c.open,c.close)||c.high<Math.max(c.open,c.close))return;const next=[...history.current],i=next.findIndex(x=>x.timestamp===c.timestamp);if(i>=0)next[i]=c;else next.push(c);history.current=next.slice(-500);setLastMessage(Date.now());setData(derive(history.current,true));}catch(err){console.warn('[ChartTrend] Invalid Binance kline',err);}};ws.onerror=()=>ws.close();ws.onclose=()=>{if(mounted.current)retry.current=window.setTimeout(connect,5000);};};connect();return()=>{mounted.current=false;if(retry.current!==null)window.clearTimeout(retry.current);socket.current?.close();socket.current=null;};},[symbol,pair,load]);
 useEffect(()=>{const id=window.setInterval(()=>{if(!lastMessage||Date.now()-lastMessage>10000)setData(current=>current?{...current,isLive:false}:null);},2000);return()=>window.clearInterval(id);},[lastMessage]);
 return data;
}
export default useChartTrendData;
