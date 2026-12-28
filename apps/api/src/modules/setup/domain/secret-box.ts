import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { KernelError } from '../../../platform/domain/errors.js';

export interface SealedSecret {
  cipherText: string;
  iv: string;
  authTag: string;
  lastFour: string | null;
}

/** ENCRYPTION_KEY must be a 32-byte key encoded as base64 (with or without padding). */
export function decodeEncryptionKey(encryptionKey: string): Buffer {
  const value = encryptionKey.trim();
  const raw = Buffer.from(value, 'base64');
  const normalized = value.replace(/=+$/, '');
  const roundTrip = raw.toString('base64').replace(/=+$/, '');
  if (!value || value.startsWith('replace-with') || raw.length !== 32 || roundTrip !== normalized) {
    throw new KernelError(
      'ENCRYPTION_KEY_INVALID',
      'ENCRYPTION_KEY must be a 32-byte random value encoded as base64. Run the install script to generate it.',
      500,
    );
  }
  return raw;
}

/** AES-256-GCM encryption for integration secrets stored in encrypted_secrets. */
export function sealSecret(plain: string, encryptionKey: string): SealedSecret {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', decodeEncryptionKey(encryptionKey), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    cipherText: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: tag.toString('base64'),
    // Do not reveal most of a short secret through the masked hint.
    lastFour: plain.length >= 8 ? plain.slice(-4) : null,
  };
}

export function unsealSecret(
  parts: { cipherText: string; iv: string; authTag: string },
  encryptionKey: string,
): string {
  try {
    const decipher = createDecipheriv('aes-256-gcm', decodeEncryptionKey(encryptionKey), Buffer.from(parts.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(parts.authTag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(parts.cipherText, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  } catch (error) {
    if (error instanceof KernelError) throw error;
    throw new KernelError('SECRET_DECRYPT_FAILED', 'Stored secret cannot be decrypted', 500);
  }
}
