import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  inMemoryPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

// Configured Google Workspace scopes (matches set_up_oauth brand config on herculian-lantern-jskhn).
// Note: Google Keep scopes are enterprise-only and rejected by Google's standard OAuth brand API.
export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.labels',
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
] as const;

const SECONDARY_APP_NAME = 'nexus-google-workspace';

const workspaceApp = getApps().some((a) => a.name === SECONDARY_APP_NAME)
  ? getApp(SECONDARY_APP_NAME)
  : initializeApp(firebaseConfig, SECONDARY_APP_NAME);

const workspaceAuth = getAuth(workspaceApp);

// Enforce in-memory only persistence so Workspace OAuth tokens are never stored in localStorage/sessionStorage
void setPersistence(workspaceAuth, inMemoryPersistence).catch(() => {});

let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedUserEmail: string | null = null;

export interface GoogleWorkspaceSession {
  user: User;
  accessToken: string;
}

export class GoogleWorkspaceAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = 'GoogleWorkspaceAuthError';
    this.status = status;
  }
}

export function initGoogleWorkspaceAuth(
  onAuthSuccess: (user: User, token: string) => void,
  onAuthCleared: () => void
): () => void {
  return onAuthStateChanged(workspaceAuth, (user) => {
    if (user && cachedAccessToken) {
      onAuthSuccess(user, cachedAccessToken);
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      cachedUserEmail = null;
      onAuthCleared();
    }
  });
}

export function getGoogleWorkspaceAccessToken(): string | null {
  return cachedAccessToken;
}

export function getGoogleWorkspaceEmail(): string | null {
  return cachedUserEmail ?? workspaceAuth.currentUser?.email ?? null;
}

export async function connectGoogleWorkspace(): Promise<GoogleWorkspaceSession> {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({ prompt: 'consent select_account' });

  isSigningIn = true;
  try {
    const result = await signInWithPopup(workspaceAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google erişim belirteci alınamadı. Lütfen tekrar deneyin.');
    }
    cachedAccessToken = credential.accessToken;
    cachedUserEmail = result.user.email ?? null;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('Google bağlantı penceresi kapatıldı.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Tarayıcı açılır pencereyi engelledi. İzin verip tekrar deneyin.');
    }
    throw err instanceof Error ? err : new Error('Google Workspace bağlantısı kurulamadı.');
  } finally {
    isSigningIn = false;
  }
}

export async function disconnectGoogleWorkspace(): Promise<void> {
  cachedAccessToken = null;
  cachedUserEmail = null;
  await signOut(workspaceAuth).catch(() => {});
}

export async function googleApiFetch<T = unknown>(
  url: string,
  init: RequestInit = {}
): Promise<T> {
  const token = cachedAccessToken;
  if (!token) {
    throw new GoogleWorkspaceAuthError('Google Workspace oturumu bağlı değil.', 401);
  }

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const resp = await fetch(url, { ...init, headers });
  if (resp.status === 401) {
    cachedAccessToken = null;
    throw new GoogleWorkspaceAuthError(
      'Google oturumunun süresi doldu. Lütfen yeniden bağlanın.',
      401
    );
  }
  if (!resp.ok) {
    let detail = '';
    try {
      const errJson = (await resp.json()) as { error?: { message?: string } };
      detail = errJson?.error?.message || '';
    } catch {
      // ignore parse failure
    }
    throw new Error(detail || `Google API hatası (${resp.status}).`);
  }
  if (resp.status === 204) {
    return undefined as T;
  }
  return (await resp.json()) as T;
}

// ===== Gmail API =====

export interface GmailHeader {
  name: string;
  value: string;
}

export interface GmailMessagePart {
  mimeType?: string;
  body?: { data?: string; size?: number };
  parts?: GmailMessagePart[];
}

export interface GmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: {
    headers?: GmailHeader[];
    mimeType?: string;
    body?: { data?: string; size?: number };
    parts?: GmailMessagePart[];
  };
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  snippet: string;
  unread: boolean;
  starred: boolean;
  bodyText: string;
}

export async function listGmailMessages(params: {
  labelId?: string;
  query?: string;
  maxResults?: number;
}): Promise<GmailMessage[]> {
  const sp = new URLSearchParams();
  sp.set('maxResults', String(params.maxResults ?? 20));
  if (params.labelId && params.labelId !== 'ALL') {
    sp.set('labelIds', params.labelId);
  }
  if (params.query?.trim()) {
    sp.set('q', params.query.trim());
  }

  const list = await googleApiFetch<{ messages?: Array<{ id: string }> }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${sp.toString()}`
  );
  const items = list.messages ?? [];
  if (items.length === 0) return [];

  const details = await Promise.all(
    items.slice(0, 20).map((item) =>
      googleApiFetch<GmailMessage>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(item.id)}?format=full`
      ).catch(() => null)
    )
  );
  return details.filter((m): m is GmailMessage => m !== null);
}

export async function sendGmailMessage(rawBase64Url: string, threadId?: string): Promise<void> {
  await googleApiFetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    body: JSON.stringify(threadId ? { raw: rawBase64Url, threadId } : { raw: rawBase64Url }),
  });
}

export async function trashGmailMessage(messageId: string): Promise<void> {
  await googleApiFetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/trash`,
    { method: 'POST' }
  );
}

export async function modifyGmailMessageLabels(
  messageId: string,
  addLabelIds: string[],
  removeLabelIds: string[]
): Promise<void> {
  await googleApiFetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/modify`,
    {
      method: 'POST',
      body: JSON.stringify({ addLabelIds, removeLabelIds }),
    }
  );
}

// ===== Google Calendar API =====

export interface GoogleCalendarListItem {
  id: string;
  summary: string;
  primary?: boolean;
  backgroundColor?: string;
}

export interface GoogleCalendarEvent {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  hangoutLink?: string;
  status?: string;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  attendees?: Array<{ email: string; displayName?: string; responseStatus?: string }>;
}

export async function listGoogleCalendars(): Promise<GoogleCalendarListItem[]> {
  const data = await googleApiFetch<{ items?: GoogleCalendarListItem[] }>(
    'https://www.googleapis.com/calendar/v3/users/me/calendarList'
  );
  return data.items ?? [];
}

export async function listGoogleCalendarEvents(params: {
  calendarId?: string;
  timeMin?: string;
  timeMax?: string;
  maxResults?: number;
}): Promise<GoogleCalendarEvent[]> {
  const calId = params.calendarId || 'primary';
  const sp = new URLSearchParams();
  sp.set('singleEvents', 'true');
  sp.set('orderBy', 'startTime');
  sp.set('maxResults', String(params.maxResults ?? 40));
  sp.set('timeMin', params.timeMin || new Date(Date.now() - 1000 * 60 * 60 * 24).toISOString());
  if (params.timeMax) {
    sp.set('timeMax', params.timeMax);
  }
  const data = await googleApiFetch<{ items?: GoogleCalendarEvent[] }>(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calId)}/events?${sp.toString()}`
  );
  return data.items ?? [];
}

export async function createGoogleCalendarEvent(
  calendarId: string,
  payload: {
    summary: string;
    description?: string;
    location?: string;
    startDateTime: string;
    endDateTime: string;
    timeZone?: string;
  }
): Promise<GoogleCalendarEvent> {
  const tz = payload.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul';
  return googleApiFetch<GoogleCalendarEvent>(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`,
    {
      method: 'POST',
      body: JSON.stringify({
        summary: payload.summary,
        description: payload.description || undefined,
        location: payload.location || undefined,
        start: { dateTime: payload.startDateTime, timeZone: tz },
        end: { dateTime: payload.endDateTime, timeZone: tz },
      }),
    }
  );
}

export async function deleteGoogleCalendarEvent(
  calendarId: string,
  eventId: string
): Promise<void> {
  await googleApiFetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    { method: 'DELETE' }
  );
}
