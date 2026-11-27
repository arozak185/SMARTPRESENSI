import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const KEY_FILE = path.join(DATA_DIR, '.runtime_keys.json');

interface RuntimeKeys {
  sessionSecret: string;
  biometricKeyHex: string;
}

function loadOrCreateRuntimeKeys(): RuntimeKeys {
  const envSession = process.env.SESSION_SECRET?.trim();
  const envBio = process.env.BIOMETRIC_ENCRYPTION_KEY?.trim();

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  let persisted: Partial<RuntimeKeys> = {};
  if (fs.existsSync(KEY_FILE)) {
    try {
      persisted = JSON.parse(fs.readFileSync(KEY_FILE, 'utf8')) as Partial<RuntimeKeys>;
    } catch {
      persisted = {};
    }
  }

  const sessionSecret =
    envSession || persisted.sessionSecret || crypto.randomBytes(32).toString('hex');
  const biometricKeyHex =
    envBio && envBio.length >= 64
      ? envBio.slice(0, 64)
      : persisted.biometricKeyHex || crypto.randomBytes(32).toString('hex');

  if (!persisted.sessionSecret || !persisted.biometricKeyHex) {
    fs.writeFileSync(
      KEY_FILE,
      JSON.stringify({ sessionSecret, biometricKeyHex }, null, 2),
      { mode: 0o600 }
    );
  }

  return { sessionSecret, biometricKeyHex };
}

const keys = loadOrCreateRuntimeKeys();

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const originalBuf = Buffer.from(originalHex, 'hex');
    if (derived.length !== originalBuf.length) return false;
    return crypto.timingSafeEqual(derived, originalBuf);
  } catch {
    return false;
  }
}

export interface TokenPayload {
  uid: string;
  role: string;
  iat: number;
  exp: number;
}

export function signSessionToken(uid: string, role: string, ttlHours = 12): string {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + ttlHours * 3600;
  const payloadObj: TokenPayload = { uid, role, iat, exp };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', keys.sessionSecret)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', keys.sessionSecret)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as TokenPayload;
    if (!parsed.uid || !parsed.exp) return null;
    if (Math.floor(Date.now() / 1000) > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface EncryptedBiometricPayload {
  iv: string;
  authTag: string;
  ciphertext: string;
}

export function encryptEmbedding(embedding: number[]): EncryptedBiometricPayload {
  const key = Buffer.from(keys.biometricKeyHex, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(embedding);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
    ciphertext: encrypted.toString('hex'),
  };
}

export function decryptEmbedding(payload: EncryptedBiometricPayload): number[] {
  const key = Buffer.from(keys.biometricKeyHex, 'hex');
  const iv = Buffer.from(payload.iv, 'hex');
  const authTag = Buffer.from(payload.authTag, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, 'hex')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8')) as number[];
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}
