import type { KeyMetadata, KeyProviderId, KeyRecord, KeyStatus } from '../types';
import { extractKeyMask, formatMaskedKey } from '../utils/tokens';
import {
  createPassphraseVerifier,
  decryptString,
  deriveAesKey,
  encryptString,
  generateSalt,
  verifyPassphraseKey,
} from './crypto';
import { getDB, loadSettings, saveSettings } from './db';

/** Session-only derived AES-GCM key held purely in memory. Never persisted. */
let sessionCryptoKey: CryptoKey | null = null;

export function isSessionUnlocked(): boolean {
  return sessionCryptoKey !== null;
}

export function lockSessionVault(): void {
  sessionCryptoKey = null;
}

export async function unlockSessionVault(passphrase: string): Promise<boolean> {
  const settings = await loadSettings();
  if (
    !settings.passphraseEnabled ||
    !settings.passphraseSalt ||
    !settings.passphraseVerifier ||
    !settings.passphraseVerifierIv
  ) {
    return true;
  }
  const candidate = await deriveAesKey(passphrase, settings.passphraseSalt);
  const ok = await verifyPassphraseKey(
    candidate,
    settings.passphraseVerifier,
    settings.passphraseVerifierIv
  );
  if (ok) {
    sessionCryptoKey = candidate;
  }
  return ok;
}

export async function enablePassphraseProtection(passphrase: string): Promise<void> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Passphrase must be at least 4 characters long.');
  }
  const salt = generateSalt();
  const key = await deriveAesKey(passphrase, salt);
  const { verifier, iv: verifierIv } = await createPassphraseVerifier(key);

  const db = await getDB();
  const records = await db.getAll('keys');
  const updated: KeyRecord[] = [];

  for (const rec of records) {
    let raw = rec.value;
    if (rec.encrypted) {
      if (!sessionCryptoKey || !rec.iv) {
        throw new Error('Unlock your current passphrase before changing it.');
      }
      raw = await decryptString(rec.value, rec.iv, sessionCryptoKey);
    }
    const enc = await encryptString(raw, key);
    updated.push({
      ...rec,
      value: enc.ciphertext,
      iv: enc.iv,
      encrypted: true,
    });
  }

  const tx = db.transaction('keys', 'readwrite');
  for (const rec of updated) {
    await tx.store.put(rec);
  }
  await tx.done;

  await saveSettings({
    passphraseEnabled: true,
    passphraseSalt: salt,
    passphraseVerifier: verifier,
    passphraseVerifierIv: verifierIv,
  });

  sessionCryptoKey = key;
}

export async function disablePassphraseProtection(): Promise<void> {
  const settings = await loadSettings();
  if (!settings.passphraseEnabled) return;

  const db = await getDB();
  const records = await db.getAll('keys');
  const updated: KeyRecord[] = [];

  for (const rec of records) {
    if (rec.encrypted) {
      if (!sessionCryptoKey || !rec.iv) {
        throw new Error('Unlock your keys with your passphrase first.');
      }
      const plain = await decryptString(rec.value, rec.iv, sessionCryptoKey);
      updated.push({
        ...rec,
        value: plain,
        iv: undefined,
        encrypted: false,
      });
    } else {
      updated.push(rec);
    }
  }

  const tx = db.transaction('keys', 'readwrite');
  for (const rec of updated) {
    await tx.store.put(rec);
  }
  await tx.done;

  await saveSettings({
    passphraseEnabled: false,
    passphraseSalt: undefined,
    passphraseVerifier: undefined,
    passphraseVerifierIv: undefined,
  });

  sessionCryptoKey = null;
}

export async function saveApiKey(
  providerId: KeyProviderId,
  rawKey: string,
  status: KeyStatus,
  lastError?: string
): Promise<KeyMetadata> {
  const trimmed = rawKey.trim();
  const { prefix, last4 } = extractKeyMask(trimmed);
  const settings = await loadSettings();

  let value = trimmed;
  let iv: string | undefined;
  let encrypted = false;

  if (settings.passphraseEnabled) {
    if (!sessionCryptoKey) {
      throw new Error('Unlock your key vault with your passphrase before saving a key.');
    }
    const enc = await encryptString(trimmed, sessionCryptoKey);
    value = enc.ciphertext;
    iv = enc.iv;
    encrypted = true;
  }

  const record: KeyRecord = {
    providerId,
    value,
    iv,
    prefix,
    last4,
    status,
    encrypted,
    verifiedAt: status === 'valid' ? Date.now() : undefined,
    lastError,
  };

  const db = await getDB();
  await db.put('keys', record);

  return {
    providerId,
    masked: formatMaskedKey(prefix, last4),
    status,
    encrypted,
    verifiedAt: record.verifiedAt,
    lastError,
  };
}

export async function updateKeyStatus(
  providerId: KeyProviderId,
  status: KeyStatus,
  lastError?: string
): Promise<KeyMetadata | null> {
  const db = await getDB();
  const rec = await db.get('keys', providerId);
  if (!rec) return null;

  const next: KeyRecord = {
    ...rec,
    status,
    verifiedAt: status === 'valid' ? Date.now() : rec.verifiedAt,
    lastError,
  };
  await db.put('keys', next);

  return {
    providerId,
    masked: formatMaskedKey(next.prefix, next.last4),
    status: next.status,
    encrypted: next.encrypted,
    verifiedAt: next.verifiedAt,
    lastError: next.lastError,
  };
}

export async function deleteApiKey(providerId: KeyProviderId): Promise<void> {
  const db = await getDB();
  await db.delete('keys', providerId);
}

/**
 * Returns only safe display metadata (masked key, status, verifiedAt) — NEVER raw keys.
 */
export async function listKeyMetadata(): Promise<Record<KeyProviderId, KeyMetadata>> {
  const db = await getDB();
  const records = await db.getAll('keys');
  const providers: KeyProviderId[] = ['anthropic', 'openai', 'gemini', 'xai', 'tavily'];
  const map = {} as Record<KeyProviderId, KeyMetadata>;

  for (const p of providers) {
    const rec = records.find((r) => r.providerId === p);
    if (rec) {
      map[p] = {
        providerId: p,
        masked: formatMaskedKey(rec.prefix, rec.last4),
        status: rec.status,
        encrypted: rec.encrypted,
        verifiedAt: rec.verifiedAt,
        lastError: rec.lastError,
      };
    } else {
      map[p] = {
        providerId: p,
        masked: '',
        status: 'not_set',
        encrypted: false,
      };
    }
  }
  return map;
}

/**
 * Retrieves the usable secret key strictly for an outbound provider fetch call.
 * Throws if the vault is passphrase-protected and currently locked.
 */
export async function getRawApiKey(providerId: KeyProviderId): Promise<string | null> {
  const db = await getDB();
  const rec = await db.get('keys', providerId);
  if (!rec) return null;

  if (rec.encrypted) {
    if (!sessionCryptoKey || !rec.iv) {
      throw new Error('VAULT_LOCKED');
    }
    return decryptString(rec.value, rec.iv, sessionCryptoKey);
  }

  return rec.value;
}
