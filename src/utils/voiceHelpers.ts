export type SupportedAudioMimeType =
  | 'audio/webm'
  | 'audio/mp3'
  | 'audio/mpeg'
  | 'audio/wav'
  | 'audio/ogg'
  | 'audio/mp4';

export interface VoiceOption {
  id: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  label: string;
  tone: string;
}

export const VOICE_OPTIONS: VoiceOption[] = [
  { id: 'Kore', label: 'Kore', tone: 'Dengeli' },
  { id: 'Puck', label: 'Puck', tone: 'Dinamik' },
  { id: 'Charon', label: 'Charon', tone: 'Derin' },
  { id: 'Fenrir', label: 'Fenrir', tone: 'Net' },
  { id: 'Zephyr', label: 'Zephyr', tone: 'Sıcak' },
];

export function normalizeAudioMimeType(rawMime?: string | null): SupportedAudioMimeType {
  const lower = (rawMime || '').toLowerCase().split(';')[0].trim();
  if (lower === 'audio/mp4' || lower === 'audio/x-m4a' || lower === 'audio/aac') {
    return 'audio/mp4';
  }
  if (lower === 'audio/ogg') return 'audio/ogg';
  if (lower === 'audio/wav' || lower === 'audio/x-wav') return 'audio/wav';
  if (lower === 'audio/mpeg') return 'audio/mpeg';
  if (lower === 'audio/mp3') return 'audio/mp3';
  return 'audio/webm';
}

export function pickRecorderMimeType(): {
  recorderMimeType: string | undefined;
  apiMimeType: SupportedAudioMimeType;
} {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { recorderMimeType: undefined, apiMimeType: 'audio/webm' };
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate)) {
      return {
        recorderMimeType: candidate,
        apiMimeType: normalizeAudioMimeType(candidate),
      };
    }
  }
  return { recorderMimeType: undefined, apiMimeType: 'audio/webm' };
}

export function stripMarkdownForSpeech(raw: string, maxLength = 1200): string {
  const cleaned = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length <= maxLength) return cleaned;
  const slice = cleaned.slice(0, maxLength);
  const lastPeriod = Math.max(slice.lastIndexOf('.'), slice.lastIndexOf('!'), slice.lastIndexOf('?'));
  return lastPeriod > maxLength * 0.6 ? slice.slice(0, lastPeriod + 1) : `${slice.trim()}...`;
}

export function formatRecordingClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const AUDIO_DATA_URL_PATTERN =
  /^data:(audio\/[a-z0-9.+-]+)(?:;[a-z0-9._-]+=[a-z0-9.,_-]+)*;base64,([A-Za-z0-9+/=]+)$/i;

export function isValidAudioDataUrl(value?: string | null): boolean {
  if (!value) return false;
  return AUDIO_DATA_URL_PATTERN.test(value.trim());
}

export function parseAudioDataUrl(
  dataUrl: string
): { base64: string; mimeType: SupportedAudioMimeType } | null {
  const match = AUDIO_DATA_URL_PATTERN.exec(dataUrl.trim());
  if (!match) return null;
  const [, rawMime, base64] = match;
  if (!base64) return null;
  return {
    base64,
    mimeType: normalizeAudioMimeType(rawMime),
  };
}

export function buildDefaultVoiceNoteTitle(date = new Date()): string {
  const formatted = new Intl.DateTimeFormat('tr-TR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
  return `Sesli Not · ${formatted}`;
}

