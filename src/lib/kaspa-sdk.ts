type KaspaSdk = {
  default: (input?: string | URL) => Promise<unknown>;
  Keypair: { random: () => { privateKey: string; toAddress: (network: unknown) => { toString: () => string }; free?: () => void } };
  PrivateKey: new (key: string) => { toString: () => string; toAddress: (network: unknown) => { toString: () => string }; free?: () => void };
  NetworkType: { Mainnet: unknown; Testnet: unknown };
};

let sdkPromise: Promise<KaspaSdk> | null = null;

/**
 * Load the pinned, locally served Rusty Kaspa WASM SDK.
 * The SDK files are downloaded at build/dev startup by prepare-kaspa-sdk.mjs
 * and are never loaded from a third-party CDN.
 */
export function loadKaspaSdk(): Promise<KaspaSdk> {
  if (!sdkPromise) {
    sdkPromise = (async () => {
      const sdkUrl = new URL("vendor/kaspa/kaspa.js", document.baseURI).href;
      const wasmUrl = new URL("vendor/kaspa/kaspa_bg.wasm", document.baseURI).href;
      const sdk = (await import(/* @vite-ignore */ sdkUrl)) as KaspaSdk;
      await sdk.default(wasmUrl);
      return sdk;
    })().catch((error) => {
      sdkPromise = null;
      throw new Error(`Kaspa wallet engine failed to load: ${error instanceof Error ? error.message : String(error)}`);
    });
  }
  return sdkPromise;
}

export async function createKaspaKey(): Promise<{ privateKey: string; address: string }> {
  const sdk = await loadKaspaSdk();
  const keypair = sdk.Keypair.random();
  try {
    return {
      privateKey: keypair.privateKey,
      address: keypair.toAddress(sdk.NetworkType.Mainnet).toString(),
    };
  } finally {
    keypair.free?.();
  }
}

export async function importKaspaKey(rawPrivateKey: string): Promise<{ privateKey: string; address: string }> {
  const normalized = rawPrivateKey.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(normalized)) {
    throw new Error("Invalid Kaspa private key. Enter exactly 64 hexadecimal characters without a 0x prefix.");
  }
  const sdk = await loadKaspaSdk();
  const privateKey = new sdk.PrivateKey(normalized);
  try {
    const address = privateKey.toAddress(sdk.NetworkType.Mainnet).toString();
    if (!address.startsWith("kaspa:")) {
      throw new Error("The imported key did not produce a Kaspa mainnet address.");
    }
    return { privateKey: privateKey.toString(), address };
  } finally {
    privateKey.free?.();
  }
}
