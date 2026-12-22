import type { AuthUser } from '../types';

// Session token lives strictly in JS memory (never stored in localStorage or sessionStorage)
let memorySessionToken: string | null = null;

export function getSessionToken(): string | null {
  return memorySessionToken;
}

export function setSessionToken(token: string | null): void {
  memorySessionToken = token;
}

export async function loginWithPassword(username: string, password: string): Promise<AuthUser> {
  const resp = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({ username: username.trim().toLowerCase(), password }),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    token?: string;
    user?: AuthUser;
    error?: string;
  };
  if (!resp.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Giriş yapılamadı. Kullanıcı adı ve şifrenizi kontrol edin.');
  }
  memorySessionToken = data.token;
  return data.user;
}

export async function restoreSession(): Promise<AuthUser | null> {
  try {
    const headers: Record<string, string> = {};
    if (memorySessionToken) {
      headers.Authorization = `Bearer ${memorySessionToken}`;
    }
    const resp = await fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'include',
      headers,
    });
    if (!resp.ok) {
      memorySessionToken = null;
      return null;
    }
    const data = (await resp.json().catch(() => ({}))) as {
      token?: string | null;
      user?: AuthUser | null;
    };
    if (data.token && data.user) {
      memorySessionToken = data.token;
      return data.user;
    }
    memorySessionToken = null;
    return null;
  } catch {
    return null;
  }
}

export async function logOut(): Promise<void> {
  memorySessionToken = null;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
  } catch {
    // Clear local session regardless of network errors
  }
}

export async function changeUserPassword(
  currentPassword: string,
  newPassword: string
): Promise<string> {
  const resp = await authFetch('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const data = (await resp.json().catch(() => ({}))) as { message?: string; error?: string };
  if (!resp.ok) {
    throw new Error(data.error || 'Şifre güncellenemedi.');
  }
  return data.message || 'Şifreniz başarıyla güncellendi.';
}

export async function updateUserProfile(patch: {
  displayName?: string;
  avatarDataUrl?: string;
}): Promise<AuthUser> {
  const resp = await authFetch('/api/auth/profile', {
    method: 'POST',
    body: JSON.stringify(patch),
  });
  const data = (await resp.json().catch(() => ({}))) as { user?: AuthUser; error?: string };
  if (!resp.ok || !data.user) {
    throw new Error(data.error || 'Profil güncellenemedi.');
  }
  return data.user;
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = memorySessionToken;
  if (!token) {
    throw new Error('Oturum açmanız gerekiyor.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, credentials: 'include', headers });
}
