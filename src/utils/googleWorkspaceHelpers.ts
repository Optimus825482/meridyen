import type { GmailMessage, GmailMessagePart, GmailMessageSummary } from '../lib/googleWorkspace';

function decodeBase64UrlUtf8(data: string): string {
  try {
    const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLen);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function encodeBase64UrlUtf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeMimeHeaderUtf8(value: string): string {
  if (/^[\x20-\x7E]*$/.test(value)) return value;
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

function stripHtmlTagsSafely(html: string): string {
  const cleaned = html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return cleaned
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractBodyFromParts(parts?: GmailMessagePart[]): { plain: string; html: string } {
  let plain = '';
  let html = '';
  if (!parts) return { plain, html };

  for (const part of parts) {
    if (part.mimeType === 'text/plain' && part.body?.data && !plain) {
      plain = decodeBase64UrlUtf8(part.body.data);
    } else if (part.mimeType === 'text/html' && part.body?.data && !html) {
      html = decodeBase64UrlUtf8(part.body.data);
    } else if (part.parts?.length) {
      const nested = extractBodyFromParts(part.parts);
      if (!plain && nested.plain) plain = nested.plain;
      if (!html && nested.html) html = nested.html;
    }
  }
  return { plain, html };
}

export function parseGmailMessage(msg: GmailMessage): GmailMessageSummary {
  const headers = msg.payload?.headers ?? [];
  const getHeader = (name: string) =>
    headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';

  let bodyText = '';
  if (msg.payload?.parts?.length) {
    const { plain, html } = extractBodyFromParts(msg.payload.parts);
    bodyText = plain.trim() || (html ? stripHtmlTagsSafely(html) : '');
  } else if (msg.payload?.body?.data) {
    const decoded = decodeBase64UrlUtf8(msg.payload.body.data);
    bodyText =
      msg.payload.mimeType === 'text/html' ? stripHtmlTagsSafely(decoded) : decoded.trim();
  }

  return {
    id: msg.id,
    threadId: msg.threadId,
    subject: getHeader('Subject') || '(Konu yok)',
    from: getHeader('From') || 'Bilinmeyen gönderici',
    to: getHeader('To'),
    date: getHeader('Date'),
    snippet: msg.snippet ?? '',
    unread: Boolean(msg.labelIds?.includes('UNREAD')),
    starred: Boolean(msg.labelIds?.includes('STARRED')),
    bodyText: bodyText || msg.snippet || '',
  };
}

export function buildGmailRawMessage(params: {
  to: string;
  subject: string;
  body: string;
  inReplyTo?: string;
}): string {
  const lines = [
    `To: ${params.to.trim()}`,
    `Subject: ${encodeMimeHeaderUtf8(params.subject.trim() || '(Konu yok)')}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
  ];
  if (params.inReplyTo) {
    lines.push(`In-Reply-To: ${params.inReplyTo}`);
    lines.push(`References: ${params.inReplyTo}`);
  }
  const encodedBody = btoa(
    Array.from(new TextEncoder().encode(params.body))
      .map((b) => String.fromCharCode(b))
      .join('')
  );
  lines.push('', encodedBody);
  return encodeBase64UrlUtf8(lines.join('\r\n'));
}

export function extractSenderEmail(rawFrom: string): string {
  const angleMatch = rawFrom.match(/<([^>]+)>/);
  return (angleMatch ? angleMatch[1] : rawFrom).trim();
}

export function extractSenderName(rawFrom: string): string {
  const cleaned = rawFrom.replace(/<[^>]+>/, '').replace(/"/g, '').trim();
  return cleaned || rawFrom;
}

export function formatShortTurkishDate(rawDate: string): string {
  if (!rawDate) return '';
  const dt = new Date(rawDate);
  if (Number.isNaN(dt.getTime())) return rawDate.slice(0, 16);
  const now = new Date();
  const sameDay =
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate();
  if (sameDay) {
    return dt.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  }
  return dt.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
}

export function formatEventTimeRange(event: {
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
}): string {
  if (event.start?.date && !event.start.dateTime) {
    return 'Tüm gün';
  }
  if (!event.start?.dateTime) return '';
  const s = new Date(event.start.dateTime);
  const e = event.end?.dateTime ? new Date(event.end.dateTime) : null;
  if (Number.isNaN(s.getTime())) return '';
  const startStr = s.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (!e || Number.isNaN(e.getTime())) return startStr;
  const endStr = e.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  return `${startStr} – ${endStr}`;
}
