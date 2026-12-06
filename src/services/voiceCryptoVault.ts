import { EncryptedVaultBlob } from "../types/brainCastle";

const CRYPTO_KEY_META = "voice_biometric_aes_key_v1";
const DB_NAME = "brain_castle_db";
const META_STORE = "meta";

let volatileFallbackKey: CryptoKey | null = null;
let cachedCryptoKey: CryptoKey | null = null;

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function readStoredKeyFromMeta(): Promise<CryptoKey | null> {
  if (typeof indexedDB === "undefined") return null;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.close();
          resolve(null);
          return;
        }
        const tx = db.transaction(META_STORE, "readonly");
        const getReq = tx.objectStore(META_STORE).get(CRYPTO_KEY_META);
        getReq.onsuccess = () => {
          const val = getReq.result?.value;
          db.close();
          resolve(val instanceof CryptoKey ? val : null);
        };
        getReq.onerror = () => {
          db.close();
          resolve(null);
        };
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function persistKeyToMeta(key: CryptoKey): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.close();
          resolve();
          return;
        }
        const tx = db.transaction(META_STORE, "readwrite");
        tx.objectStore(META_STORE).put({
          key: CRYPTO_KEY_META,
          value: key,
          updatedAt: new Date().toISOString(),
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function getOrCreateBiometricAesKey(): Promise<CryptoKey> {
  if (cachedCryptoKey) return cachedCryptoKey;

  const existing = await readStoredKeyFromMeta();
  if (existing) {
    cachedCryptoKey = existing;
    return existing;
  }

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error(
      "WebCrypto AES-GCM is unavailable in this environment for local biometric protection."
    );
  }

  // Non-exportable key when IndexedDB persistence exists; never serialized to JS strings or localStorage
  const generated = await subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
  cachedCryptoKey = generated;
  volatileFallbackKey = generated;
  await persistKeyToMeta(generated);
  return generated;
}

export async function clearBiometricEncryptionKey(): Promise<void> {
  cachedCryptoKey = null;
  volatileFallbackKey = null;
  if (typeof indexedDB === "undefined") return;
  await new Promise<void>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.close();
          resolve();
          return;
        }
        const tx = db.transaction(META_STORE, "readwrite");
        tx.objectStore(META_STORE).delete(CRYPTO_KEY_META);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function encryptBytesForVault(
  rawBytes: Uint8Array
): Promise<EncryptedVaultBlob> {
  const key = volatileFallbackKey ?? (await getOrCreateBiometricAesKey());
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const plainBuffer = new ArrayBuffer(rawBytes.byteLength);
  new Uint8Array(plainBuffer).set(rawBytes);
  const cipherBuffer = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    plainBuffer
  );
  return {
    alg: "AES-GCM",
    ivBase64: bytesToBase64(iv),
    cipherBase64: bytesToBase64(new Uint8Array(cipherBuffer)),
  };
}

export async function decryptBytesFromVault(
  blob: EncryptedVaultBlob
): Promise<Uint8Array> {
  const key = volatileFallbackKey ?? (await getOrCreateBiometricAesKey());
  const ivRaw = base64ToBytes(blob.ivBase64);
  const iv = new Uint8Array(ivRaw.byteLength);
  iv.set(ivRaw);
  const cipherRaw = base64ToBytes(blob.cipherBase64);
  const cipherBuf = new ArrayBuffer(cipherRaw.byteLength);
  new Uint8Array(cipherBuf).set(cipherRaw);
  const plainBuffer = await globalThis.crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    cipherBuf
  );
  return new Uint8Array(plainBuffer);
}

export async function encryptFloatVector(
  vector: number[]
): Promise<EncryptedVaultBlob> {
  const f32 = new Float32Array(vector);
  const bytes = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
  return encryptBytesForVault(bytes);
}

export async function decryptFloatVector(
  blob: EncryptedVaultBlob
): Promise<number[]> {
  const bytes = await decryptBytesFromVault(blob);
  const aligned = new Uint8Array(bytes.byteLength);
  aligned.set(bytes);
  const f32 = new Float32Array(aligned.buffer);
  return Array.from(f32);
}

/**
 * Encodes 16kHz mono Float32 PCM samples into a playable 16-bit RIFF WAV byte array
 * for encrypted local storage and clean user playback verification.
 */
export function encodePcm16kToWavBytes(pcm: Float32Array): Uint8Array {
  const sampleRate = 16000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcm.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}
