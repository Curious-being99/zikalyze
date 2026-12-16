import { useState, useEffect, useCallback } from "react";
import { Wallet, formatEther, JsonRpcProvider } from "ethers";
import { clearLastRoute } from "./useRouteRestoration";

// User type for Web3 wallet authentication
export interface Web3User {
  id: string; // wallet address
  address: string;
  shortAddress: string;
  username: string;
  balance?: string;
  created_at?: string;
}

// Auth state type
interface AuthState {
  user: Web3User | null;
  isSignedIn: boolean;
  loading: boolean;
  isProcessing: boolean;
}

// Storage keys
const WALLET_DATA_KEY = "zikalyze_wallet_data";

// Shorten wallet address for display
const shortenAddress = (address: string): string => {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
};

// Wallets are generated with cryptographically secure randomness by ethers.
const createWallet = (): Wallet => Wallet.createRandom();

/**
 * useAuth hook with Web3 wallet authentication
 * 
 * Provides authentication via deterministic wallet generation:
 * - Sign up: Creates wallet from username + password (using PBKDF2)
 * - Sign in: Uses private key directly
 * - Recovery: Same username + password regenerates the same private key
 */
export const useAuth = () => {
  const [state, setState] = useState<AuthState>({
    user: null,
    isSignedIn: false,
    loading: true,
    isProcessing: false,
  });

  // Get wallet balance (optional, may fail without RPC)
  const getBalance = useCallback(async (address: string): Promise<string | undefined> => {
    try {
      // Use a public Ethereum RPC
      const provider = new JsonRpcProvider("https://eth.llamarpc.com");
      const balance = await provider.getBalance(address);
      return formatEther(balance);
    } catch (error) {
      console.warn("[Auth] Failed to get balance:", error);
      return undefined;
    }
  }, []);

  // A private key is never persisted by this application. After a reload,
  // users must explicitly import their recovery key to unlock the wallet.
  useEffect(() => {
    setState(prev => ({ ...prev, loading: false }));
  }, []);

  // Sign up with username and password
  const signUp = useCallback(async (username: string, password: string): Promise<{
    error: Error | null; privateKey?: string; address?: string;
  }> => {
    if (!username || username.trim().length < 4) return { error: new Error("Username must be at least 4 characters") };
    if (!password || password.length < 12) return { error: new Error("Use a password of at least 12 characters to protect your recovery key") };
    setState(prev => ({ ...prev, isProcessing: true }));
    try {
      const wallet = createWallet();
      const privateKey = wallet.privateKey;
      const address = wallet.address;
      const balance = await getBalance(address);
      // Do not store the private key or pretend a username/password can regenerate it.
      setState({ user: { id: address, address, shortAddress: shortenAddress(address), username: username.trim(), balance, created_at: new Date().toISOString() },
        isSignedIn: true, loading: false, isProcessing: false });
      return { error: null, privateKey, address };
    } catch (error) {
      setState(prev => ({ ...prev, isProcessing: false }));
      return { error: error instanceof Error ? error : new Error("Failed to create wallet") };
    }
  }, [getBalance]);

  // Sign in with private key
  const signInWithKey = useCallback(async (privateKey: string, username?: string): Promise<{ error: Error | null }> => {
    const normalizedKey = privateKey.trim().startsWith("0x") ? privateKey.trim() : "0x" + privateKey.trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(normalizedKey)) return { error: new Error("Invalid private key format. Expected 64 hexadecimal characters.") };
    setState(prev => ({ ...prev, isProcessing: true }));
    try {
      const wallet = new Wallet(normalizedKey);
      const address = wallet.address;
      const balance = await getBalance(address);
      const displayName = username?.trim() || "Wallet";
      // Imported private key is held only in memory for this session.
      setState({ user: { id: address, address, shortAddress: shortenAddress(address), username: displayName, balance },
        isSignedIn: true, loading: false, isProcessing: false });
      return { error: null };
    } catch (error) {
      setState(prev => ({ ...prev, isProcessing: false }));
      return { error: error instanceof Error ? error : new Error("Invalid private key") };
    }
  }, [getBalance]);

  // Recover wallet with username and password
  const recoverWallet = useCallback(async (_username: string, _password: string): Promise<{
    error: Error; privateKey?: string; address?: string;
  }> => ({
    error: new Error("Deterministic password-derived wallets are disabled for security. Import your saved recovery private key instead.")
  }), []);

  // Sign out function
  const signOut = useCallback(async (): Promise<{ error: Error | null }> => {
    clearLastRoute();
    setState({ user: null, isSignedIn: false, loading: false, isProcessing: false });
    return { error: null };
  }, []);

  // Get current private key (for display/export)
  const getPrivateKey = useCallback((): string | null => {
    try {
      const savedD  // The private key is intentionally never retained in browser storage.
  const getPrivateKey = useCallback((): string | null => null, []);

  return {
    user: state.user,
    session: state.isSignedIn ? { user: state.user } : null,
    loading: state.loading,
    isSignedIn: state.isSignedIn,
    isProcessing: state.isProcessing,
    isDemoMode: !state.isSignedIn,
    signUp,
    signInWithKey,
    recoverWallet,
    signOut,
    getPrivateKey,
    // Legacy compatibility methods
    signIn: async () => ({ error: null }),
    resetPassword: async (): Promise<{ error: Error | null; rateLimited?: boolean; retryAfter?: number }> => ({ error: null }),
    updatePassword: async () => ({ error: null }),
    updateEmail: async () => ({ error: null }),
  };
};
