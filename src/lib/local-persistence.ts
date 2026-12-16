/**
 * Small, validated browser persistence helpers.
 *
 * These stores are device-local: they do not sync between browsers or devices.
 * Never use them for secrets, authentication credentials, or authoritative market data.
 */
export function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch (error) {
    console.warn(`[LocalStore] Could not read ${key}`, error);
    return fallback;
  }
}

export function writeLocalJson<T>(key: string, value: T): boolean {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.error(`[LocalStore] Could not persist ${key}`, error);
    return false;
  }
}

export function removeLocalKey(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch (error) {
    console.warn(`[LocalStore] Could not remove ${key}`, error);
  }
}

export function createLocalId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function scopedStorageKey(namespace: string, identity: string): string {
  const safeIdentity = identity.toLowerCase().replace(/[^a-z0-9:_-]/g, "_");
  return `zikalyze:${namespace}:${safeIdentity}`;
}
