import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { KernelError } from '../../../platform/domain/errors.js';

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function constantTimeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** AES-256-GCM at-rest encryption for TOTP secrets (key derived from ENCRYPTION_KEY). */
export function encryptSecret(plain: string, encryptionKey: string): string {
  const key = createHash('sha256').update(encryptionKey, 'utf8').digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), encrypted.toString('base64url')].join('.');
}

export function decryptSecret(value: string, encryptionKey: string): string {
  const parts = value.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new KernelError('TOTP_CONFIG_ERROR', 'Stored two-factor secret is invalid', 500);
  }
  const [, ivPart, tagPart, dataPart] = parts;
  if (!ivPart || !tagPart || !dataPart) {
    throw new KernelError('TOTP_CONFIG_ERROR', 'Stored two-factor secret is invalid', 500);
  }
  try {
    const key = createHash('sha256').update(encryptionKey, 'utf8').digest();
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivPart, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    throw new KernelError('TOTP_CONFIG_ERROR', 'Stored two-factor secret cannot be decrypted', 500);
  }
}
