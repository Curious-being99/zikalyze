import { readLocalJson, scopedStorageKey, writeLocalJson } from "@/lib/local-persistence";

interface RateLimitResult {
  allowed: boolean; attempts: number; max_attempts: number; retry_after: number;
  block_reason?: string; message?: string;
}
interface Attempt { at: number; success: boolean; }
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const keyFor = (email:string) => scopedStorageKey("auth-attempts",email.trim().toLowerCase());

/**
 * Device-local UX throttling only. It is not a security boundary:
 * users can clear browser storage or use another device. A public standalone
 * deployment must also rate-limit authentication on its server.
 */
export const useRateLimit = () => {
  const checkRateLimit = async (email:string):Promise<RateLimitResult> => {
    const now=Date.now();
    const attempts=readLocalJson<Attempt[]>(keyFor(email),[]).filter(a=>now-a.at<WINDOW_MS);
    const failures=attempts.filter(a=>!a.success);
    const retry=failures.length>=MAX_ATTEMPTS?Math.max(0,Math.ceil((failures[0].at+WINDOW_MS-now)/1000)):0;
    return {allowed:retry===0,attempts:failures.length,max_attempts:MAX_ATTEMPTS,retry_after:retry,
      ...(retry?{block_reason:"device_local_rate_limit",message:"Too many attempts on this device. Try again later."}:{})};
  };
  const recordLoginAttempt=async(email:string,success:boolean):Promise<void>=>{
    const now=Date.now();
    const attempts=readLocalJson<Attempt[]>(keyFor(email),[]).filter(a=>now-a.at<WINDOW_MS);
    attempts.push({at:now,success});
    writeLocalJson(keyFor(email),attempts.slice(-50));
  };
  const formatRetryAfter=(seconds:number):string=>{
    if(seconds>=3600){const h=Math.floor(seconds/3600),m=Math.floor((seconds%3600)/60);return `${h} hour${h>1?"s":""}${m?` ${m} minute${m>1?"s":""}`:""}`;}
    if(seconds>=60){const m=Math.ceil(seconds/60);return `${m} minute${m>1?"s":""}`;}
    return `${seconds} seconds`;
  };
  return {checkRateLimit,recordLoginAttempt,formatRetryAfter};
};
