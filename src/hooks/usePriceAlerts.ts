import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { alertSound } from "@/lib/alertSound";
import { isSoundEnabled } from "@/hooks/useSettings";
import { useAuth } from "@/hooks/useAuth";
import { useSmartNotifications } from "@/hooks/useSmartNotifications";
import { syncPriceAlertsForBackground } from "@/lib/background-price-monitor";
import { createLocalId, readLocalJson, scopedStorageKey, writeLocalJson } from "@/lib/local-persistence";

export interface PriceAlert {
  id: string; symbol: string; name: string; target_price: number;
  condition: "above" | "below"; current_price_at_creation: number;
  is_triggered: boolean; triggered_at: string | null; created_at: string; user_id: string | null;
}
const alertKey = (userId: string) => scopedStorageKey("price-alerts", userId);
const historyKey = (userId: string) => scopedStorageKey("price-alert-history", userId);
export const readTriggeredPriceAlerts = (userId: string): PriceAlert[] =>
  readLocalJson<PriceAlert[]>(historyKey(userId), []);
export const clearTriggeredPriceAlerts = (userId: string): void => writeLocalJson(historyKey(userId), []);

export const usePriceAlerts = () => {
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const { user } = useAuth();
  const { sendPriceAlertNotification, checkPriceMovement } = useSmartNotifications();

  useEffect(() => {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => undefined);
    }
  }, []);

  const fetchAlerts = useCallback(async () => {
    if (!user) { setAlerts([]); setLoading(false); return; }
    const stored = readLocalJson<PriceAlert[]>(alertKey(user.id), []);
    setAlerts(stored.filter(a => !a.is_triggered).sort((a,b) => b.created_at.localeCompare(a.created_at)));
    syncPriceAlertsForBackground(stored.filter(a => !a.is_triggered).map(a => ({
      id:a.id, symbol:a.symbol, target_price:a.target_price, condition:a.condition
    })));
    setLoading(false);
  }, [user]);

  useEffect(() => { void fetchAlerts(); }, [fetchAlerts]);

  const createAlert = async (symbol:string,name:string,targetPrice:number,condition:"above"|"below",currentPrice:number):Promise<boolean> => {
    if (!user) { toast.error("Please sign in to create alerts"); return false; }
    if (!Number.isFinite(targetPrice) || targetPrice <= 0 || !Number.isFinite(currentPrice) || currentPrice <= 0) {
      toast.error("Enter valid positive target and current prices"); return false;
    }
    const stored=readLocalJson<PriceAlert[]>(alertKey(user.id),[]);
    const alert:PriceAlert={id:createLocalId(),symbol:symbol.trim().toUpperCase(),name,target_price:targetPrice,condition,
      current_price_at_creation:currentPrice,is_triggered:false,triggered_at:null,created_at:new Date().toISOString(),user_id:user.id};
    if(!writeLocalJson(alertKey(user.id),[alert,...stored])) { toast.error("Could not save alert on this device"); return false; }
    await fetchAlerts();
    toast.success(`Alert set for ${alert.symbol} ${condition} ${targetPrice.toLocaleString()}`);
    return true;
  };

  const removeAlert = async (alertId:string):Promise<boolean> => {
    if(!user) { toast.error("Please sign in to remove alerts"); return false; }
    const stored=readLocalJson<PriceAlert[]>(alertKey(user.id),[]);
    if(!writeLocalJson(alertKey(user.id),stored.filter(a=>a.id!==alertId))) { toast.error("Could not remove alert"); return false; }
    await fetchAlerts(); toast.info("Alert deleted from this device"); return true;
  };

  const checkAlerts = useCallback(async (prices:{symbol:string;current_price:number;price_change_percentage_24h?:number;total_volume?:number}[]) => {
    if(!user || prices.length===0) return;
    for(const crypto of prices) if(Number.isFinite(crypto.current_price)&&crypto.current_price>0&&crypto.price_change_percentage_24h!==undefined) {
      await checkPriceMovement(crypto.symbol.toUpperCase(),crypto.current_price,crypto.price_change_percentage_24h,crypto.total_volume||0);
    }
    const stored=readLocalJson<PriceAlert[]>(alertKey(user.id),[]);
    const triggered:PriceAlert[]=[];
    for(const alert of stored.filter(a=>!a.is_triggered)) {
      const crypto=prices.find(p=>p.symbol.toUpperCase()===alert.symbol.toUpperCase());
      if(!crypto||!Number.isFinite(crypto.current_price)||crypto.current_price<=0) continue;
      const hit=alert.condition==="above"?crypto.current_price>=alert.target_price:crypto.current_price<=alert.target_price;
      if(!hit) continue;
      triggered.push({...alert,is_triggered:true,triggered_at:new Date().toISOString()});
      try { if(isSoundEnabled()){alertSound.unlock();await alertSound.playAlertSound();} } catch(e){console.warn("Alert sound unavailable",e);}
      await sendPriceAlertNotification(alert.symbol,alert.target_price,crypto.current_price,alert.condition);
      toast.success(`🎯 ${alert.symbol} hit ${crypto.current_price.toLocaleString()} (target: ${alert.condition} ${alert.target_price.toLocaleString()})`,{duration:6000});
    }
    if(triggered.length) {
      const ids=new Set(triggered.map(a=>a.id));
      const active=stored.filter(a=>!ids.has(a.id));
      const history=[...triggered,...readTriggeredPriceAlerts(user.id)].slice(0,200);
      writeLocalJson(alertKey(user.id),active);
      writeLocalJson(historyKey(user.id),history);
      setAlerts(active);
      syncPriceAlertsForBackground(active.map(a=>({id:a.id,symbol:a.symbol,target_price:a.target_price,condition:a.condition})));
    }
  },[user,sendPriceAlertNotification,checkPriceMovement]);

  return {alerts,loading,createAlert,removeAlert,checkAlerts,refetch:fetchAlerts};
};
