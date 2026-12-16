import { useState, useEffect, useCallback } from "react";
import { clearLastRoute } from "./useRouteRestoration";
import { createKaspaKey, importKaspaKey } from "@/lib/kaspa-sdk";

export interface Web3User {
  id: string;
  address: string;
  shortAddress: string;
  username: string;
  balance?: string;
  created_at?: string;
}
interface AuthState { user: Web3User | null; isSignedIn: boolean; loading: boolean; isProcessing: boolean; }

const shortenAddress = (address: string) => `${address.slice(0, 12)}...${address.slice(-6)}`;
let activePrivateKey: string | null = null;
let activeUser: Web3User | null = null;
const listeners = new Set<() => void>();
const publish = (user: Web3User | null, key: string | null) => {
  activeUser = user;
  activePrivateKey = key;
  listeners.forEach((listener) => listener());
};

export const useAuth = () => {
  const [state, setState] = useState<AuthState>({ user: activeUser, isSignedIn: Boolean(activeUser), loading: false, isProcessing: false });
  useEffect(() => {
    const sync = () => setState((old) => ({ ...old, user: activeUser, isSignedIn: Boolean(activeUser), loading: false }));
    listeners.add(sync);
    return () => { listeners.delete(sync); };
  }, []);

  const signUp = useCallback(async (username: string, _password?: string): Promise<{ error: Error | null; privateKey?: string; address?: string }> => {
    if (!username || username.trim().length < 4) return { error: new Error("Username must be at least 4 characters") };
    setState((old) => ({ ...old, isProcessing: true }));
    try {
      const { privateKey, address } = await createKaspaKey();
      const user = { id: address, address, shortAddress: shortenAddress(address), username: username.trim(), created_at: new Date().toISOString() };
      publish(user, privateKey);
      setState({ user, isSignedIn: true, loading: false, isProcessing: false });
      return { error: null, privateKey, address };
    } catch (error) {
      setState((old) => ({ ...old, isProcessing: false }));
      return { error: error instanceof Error ? error : new Error("Failed to create Kaspa wallet") };
    }
  }, []);

  const signInWithKey = useCallback(async (rawPrivateKey: string, username?: string): Promise<{ error: Error | null }> => {
    setState((old) => ({ ...old, isProcessing: true }));
    try {
      const { privateKey, address } = await importKaspaKey(rawPrivateKey);
      const user = { id: address, address, shortAddress: shortenAddress(address), username: username?.trim() || "Kaspa Wallet" };
      publish(user, privateKey);
      setState({ user, isSignedIn: true, loading: false, isProcessing: false });
      return { error: null };
    } catch (error) {
      setState((old) => ({ ...old, isProcessing: false }));
      return { error: error instanceof Error ? error : new Error("Invalid Kaspa private key") };
    }
  }, []);

  const recoverWallet = useCallback(async (_username: string, _password: string): Promise<{ error: Error }> => ({
    error: new Error("Import your original Kaspa private key to recover this wallet. A username and password cannot recreate it."),
  }), []);

  const signOut = useCallback(async (): Promise<{ error: Error | null }> => {
    clearLastRoute();
    publish(null, null);
    setState({ user: null, isSignedIn: false, loading: false, isProcessing: false });
    return { error: null };
  }, []);

  const getPrivateKey = useCallback(() => activePrivateKey, []);
  return {
    user: state.user, session: state.isSignedIn ? { user: state.user } : null,
    loading: state.loading, isSignedIn: state.isSignedIn, isProcessing: state.isProcessing,
    isDemoMode: !state.isSignedIn, signUp, signInWithKey, recoverWallet, signOut, getPrivateKey,
    signIn: async () => ({ error: null }),
    resetPassword: async (): Promise<{ error: Error | null; rateLimited?: boolean; retryAfter?: number }> => ({ error: null }),
    updatePassword: async () => ({ error: null }), updateEmail: async () => ({ error: null }),
  };
};
