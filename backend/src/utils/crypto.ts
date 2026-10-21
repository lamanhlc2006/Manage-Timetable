import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;

const MIN_KEY_LENGTH = 32;

/**
 * Get encryption key from environment variable, or null if not configured.
 */
const getEncryptionKey = (): Buffer | null => {
  const key = process.env.TOKEN_ENCRYPTION_KEY;
  if (!key) return null;
  // Ensure key is exactly 32 bytes for AES-256
  return crypto.createHash('sha256').update(key).digest();
};

/**
 * Called at startup (INT-02): Google sync stores OAuth tokens, so it must not run
 * without a proper encryption key. Throws instead of silently storing plaintext.
 */
export const assertTokenEncryptionConfig = (): void => {
  const key = process.env.TOKEN_ENCRYPTION_KEY;
  if (key && key.length < MIN_KEY_LENGTH) {
    throw new Error(`TOKEN_ENCRYPTION_KEY must be at least ${MIN_KEY_LENGTH} characters`);
  }
  if (process.env.GOOGLE_CLIENT_ID && !key) {
    throw new Error('TOKEN_ENCRYPTION_KEY is required when Google Calendar sync (GOOGLE_CLIENT_ID) is enabled');
  }
};

/**
 * Encrypt a string value using AES-256-GCM.
 * Returns the encrypted string in format: iv:authTag:encryptedData (hex encoded).
 * Throws when no key is configured — secrets are never stored in plaintext (INT-02).
 */
export const encrypt = (text: string): string => {
  const key = getEncryptionKey();
  if (!key) {
    throw new Error('TOKEN_ENCRYPTION_KEY is not configured; refusing to store tokens in plaintext');
  }

  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  const authTag = cipher.getAuthTag();

  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
};

/**
 * Decrypt a string value encrypted with AES-256-GCM.
 * Expects format: iv:authTag:encryptedData (hex encoded).
 * If the value doesn't look encrypted (no colons), returns it as-is (legacy plaintext).
 */
export const decrypt = (encryptedText: string): string => {
  const key = getEncryptionKey();
  if (!key) return encryptedText;

  // Check if the value looks like an encrypted string (has exactly 2 colons)
  const parts = encryptedText.split(':');
  if (parts.length !== 3) {
    // Legacy plaintext value — return as-is
    return encryptedText;
  }

  try {
    const [ivHex, authTagHex, encrypted] = parts;
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
  } catch {
    // If decryption fails (e.g., key changed), return original value
    console.warn('Failed to decrypt token — may be legacy plaintext or key mismatch');
    return encryptedText;
  }
};
