/** Chain-agnostic client-side encryption using the browser Web Crypto API. */
interface EncryptedData { ciphertext: string; iv: string; salt: string; tag: string; }
const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex: string) => {
  if (!/^(?:[0-9a-f]{2})*$/i.test(hex)) throw new Error("Invalid hexadecimal data");
  return Uint8Array.from(hex.match(/.{2}/g) ?? [], (byte) => parseInt(byte, 16));
};

class PrivacyEncryptionService {
  private readonly IV_LENGTH = 12;
  private readonly SALT_LENGTH = 32;
  private readonly TAG_LENGTH = 16;
  private readonly PBKDF2_ITERATIONS = 310000;

  private async deriveKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
    const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const raw = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: this.PBKDF2_ITERATIONS, hash: "SHA-256" }, material, 256);
    return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  }
  private random(length: number) { return crypto.getRandomValues(new Uint8Array(length)); }

  async encrypt(plaintext: string, password: string): Promise<EncryptedData> {
    try {
      const salt = this.random(this.SALT_LENGTH), iv = this.random(this.IV_LENGTH), key = await this.deriveKey(password, salt);
      const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, tagLength: 128 }, key, new TextEncoder().encode(plaintext)));
      return { ciphertext: toHex(encrypted.slice(0, -this.TAG_LENGTH)), iv: toHex(iv), salt: toHex(salt), tag: toHex(encrypted.slice(-this.TAG_LENGTH)) };
    } catch { throw new Error("Encryption failed"); }
  }
  async decrypt(data: EncryptedData, password: string): Promise<string> {
    try {
      const salt = fromHex(data.salt), iv = fromHex(data.iv), ciphertext = fromHex(data.ciphertext), tag = fromHex(data.tag);
      const combined = new Uint8Array(ciphertext.length + tag.length);
      combined.set(ciphertext); combined.set(tag, ciphertext.length);
      const key = await this.deriveKey(password, salt);
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv, tagLength: 128 }, key, combined);
      return new TextDecoder().decode(plain);
    } catch { throw new Error("Decryption failed - incorrect password or corrupted data"); }
  }
  async encryptUserProfile(profile: { username: string; email?: string; preferences?: Record<string, unknown> }, password: string) {
    return JSON.stringify(await this.encrypt(JSON.stringify(profile), password));
  }
  async decryptUserProfile(value: string, password: string): Promise<{ username: string; email?: string; preferences?: Record<string, unknown> }> {
    return JSON.parse(await this.decrypt(JSON.parse(value) as EncryptedData, password));
  }
  async hashData(value: string) { return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))); }
  async createAnonymousId(username: string) {
    let hash = username.toLowerCase();
    for (let i = 0; i < 1000; i++) hash = await this.hashData(hash + "zikalyze-privacy-" + i);
    return hash;
  }
  async encryptPrivateKey(key: string, password: string) { return JSON.stringify(await this.encrypt(key, password)); }
  async decryptPrivateKey(value: string, password: string) { return this.decrypt(JSON.parse(value) as EncryptedData, password); }
  async generatePrivacyToken(username: string, timestamp: number) { return this.hashData(`${username}:${timestamp}`); }
  async encryptForStorage<T>(key: string, data: T, password: string) { localStorage.setItem(key, JSON.stringify(await this.encrypt(JSON.stringify(data), password))); }
  async decryptFromStorage<T>(key: string, password: string): Promise<T | null> {
    const value = localStorage.getItem(key);
    if (!value) throw new Error("Data not found");
    return JSON.parse(await this.decrypt(JSON.parse(value) as EncryptedData, password)) as T;
  }
  secureWipe(data: string | Uint8Array) { if (typeof data !== "string") crypto.getRandomValues(data); }
  async generateOwnershipProof(privateKey: string, challenge: string) { return this.hashData(`${privateKey}:${challenge}`); }
  async verifyOwnershipProof(proof: string, expected: string) { return proof === expected; }
}
export const privacyEncryption = new PrivacyEncryptionService();
export type { EncryptedData };
