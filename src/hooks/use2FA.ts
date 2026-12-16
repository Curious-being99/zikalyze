import { useCallback, useState } from "react";

interface TwoFASetupData {
  secret: string;
  qrCodeUrl: string;
  backupCodes: string[];
  otpauthUrl: string;
}

/**
 * Two-factor authentication is deliberately unavailable in standalone local mode.
 * TOTP verification and replay protection must run in a trusted server environment;
 * browser-only flags would be cosmetic and unsafe.
 */
export const use2FA = () => {
  const [setupData] = useState<TwoFASetupData | null>(null);
  const [isLoading] = useState(false);
  const isEnabled = false;
  const unavailable = () => Promise.reject(new Error("Two-factor authentication requires a trusted authentication server and is not available in local-only mode."));
  const checkStatus = useCallback(async () => false, []);
  const setupTwoFA = useCallback(async (): Promise<TwoFASetupData | null> => { await unavailable(); return null; }, []);
  const verifyAndEnable = useCallback(async (_token:string):Promise<boolean> => { await unavailable(); return false; }, []);
  const validateToken = useCallback(async (_token:string):Promise<boolean> => { await unavailable(); return false; }, []);
  const validateBackupCode = useCallback(async (_code:string):Promise<{valid:boolean;remainingCodes?:number}> => { await unavailable(); return {valid:false}; }, []);
  const disableTwoFA = useCallback(async (_token:string):Promise<boolean> => { await unavailable(); return false; }, []);
  return {isEnabled,isLoading,setupData,setupTwoFA,verifyAndEnable,validateToken,validateBackupCode,disableTwoFA,checkStatus};
};

export const check2FAStatus = async (_userId:string,_accessToken:string):Promise<boolean> => false;
export const validate2FAToken = async (_token:string,_accessToken:string):Promise<boolean> => false;
