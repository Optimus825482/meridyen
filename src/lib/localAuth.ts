import crypto from 'node:crypto';
import type { DevKey } from '../types.ts';

export const SESSION_COOKIE_NAME = 'nexus_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const SCRYPT_KEYLEN = 64;
const MAX_AVATAR_DATA_URL_BYTES = 450_000;

export interface SessionPayload {
  userId: number;
  uid: string;
  username: string;
  email: string;
  name: string;
  devSlot: DevKey;
  exp: number;
}

// Runtime signing secret: prefers SESSION_SECRET env var, falls back to cryptographically random process secret
const runtimeSessionSecret: string =
  (process.env['SESSION_SECRET'] && process.env['SESSION_SECRET'].trim().length >= 16
    ? process.env['SESSION_SECRET'].trim()
    : '') || crypto.randomBytes(32).toString('hex');

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(plain: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(plain, salt, SCRYPT_KEYLEN);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const body = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', runtimeSessionSecret)
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', runtimeSessionSecret)
      .update(body)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<SessionPayload>;
    if (
      typeof decoded.userId !== 'number' ||
      typeof decoded.uid !== 'string' ||
      typeof decoded.username !== 'string' ||
      typeof decoded.exp !== 'number'
    ) {
      return null;
    }
    if (decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return {
      userId: decoded.userId,
      uid: decoded.uid,
      username: decoded.username,
      email: typeof decoded.email === 'string' ? decoded.email : '',
      name: typeof decoded.name === 'string' ? decoded.name : decoded.username,
      devSlot: decoded.devSlot === 'dev2' ? 'dev2' : 'dev1',
      exp: decoded.exp,
    };
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function buildSessionCookieHeader(token: string, isHttps: boolean): string {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isHttps) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  return attrs.join('; ');
}

export function buildClearSessionCookieHeader(isHttps: boolean): string {
  const attrs = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  return attrs.join('; ');
}

export function isValidAvatarDataUrl(raw: string): boolean {
  if (raw === '') return true;
  if (raw.length > MAX_AVATAR_DATA_URL_BYTES) return false;
  return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(raw);
}

export function validateNewPassword(password: string): { ok: true } | { ok: false; error: string } {
  if (typeof password !== 'string' || password.length < 6) {
    return { ok: false, error: 'Yeni şifre en az 6 karakter olmalıdır.' };
  }
  if (password.length > 128) {
    return { ok: false, error: 'Yeni şifre en fazla 128 karakter olabilir.' };
  }
  return { ok: true };
}

// Simple in-memory rate limiter for failed login attempts (max 10 per 5 min per key)
const failedLoginMap = new Map<string, number[]>();
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;

export function isLoginRateLimited(key: string): boolean {
  const now = Date.now();
  const list = (failedLoginMap.get(key) ?? []).filter((ts) => now - ts < LOGIN_WINDOW_MS);
  if (list.length === 0) {
    failedLoginMap.delete(key);
    return false;
  }
  failedLoginMap.set(key, list);
  return list.length >= LOGIN_MAX_FAILURES;
}

export function recordFailedLogin(key: string): void {
  const now = Date.now();
  const list = (failedLoginMap.get(key) ?? []).filter((ts) => now - ts < LOGIN_WINDOW_MS);
  list.push(now);
  failedLoginMap.set(key, list);
}

export function clearFailedLogins(key: string): void {
  failedLoginMap.delete(key);
}
