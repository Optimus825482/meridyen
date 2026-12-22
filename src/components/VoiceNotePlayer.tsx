import React, { useState } from 'react';
import { FileText, Loader2, Mic, Sparkles } from 'lucide-react';
import { authFetch } from '../lib/firebase';
import { formatRecordingClock, parseAudioDataUrl } from '../utils/voiceHelpers';

interface VoiceNotePlayerProps {
  audioDataUrl: string;
  durationSec?: number;
  hasTranscript?: boolean;
  isAuthenticated?: boolean;
  compact?: boolean;
  onTranscribed?: (transcript: string) => void;
}

export const VoiceNotePlayer: React.FC<VoiceNotePlayerProps> = ({
  audioDataUrl,
  durationSec,
  hasTranscript = false,
  isAuthenticated = false,
  compact = false,
  onTranscribed,
}) => {
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleTranscribe = async () => {
    if (!onTranscribed || isTranscribing) return;
    const parsed = parseAudioDataUrl(audioDataUrl);
    if (!parsed) {
      setErrorMsg('Ses verisi okunamadı.');
      return;
    }

    setIsTranscribing(true);
    setErrorMsg(null);
    try {
      const fetcher = isAuthenticated ? authFetch : fetch;
      const res = await fetcher('/api/assistant/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: parsed.base64,
          mimeType: parsed.mimeType,
          source: 'shared',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Ses yazıya dökülemedi.');
      }
      const text = (data.text || '').trim();
      if (!text) {
        setErrorMsg('Kayıtta anlaşılır konuşma bulunamadı.');
        return;
      }
      onTranscribed(text);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Yazıya dökme başarısız oldu.');
    } finally {
      setIsTranscribing(false);
    }
  };

  return (
    <div
      className={`rounded-xl border border-[var(--line)] bg-[var(--bg)] ${
        compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink-2)]">
          <Mic className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
          <span>Sesli Not</span>
          {typeof durationSec === 'number' && durationSec > 0 && (
            <span className="font-mono text-[var(--muted)] tabular-nums">
              · {formatRecordingClock(durationSec)}
            </span>
          )}
          {hasTranscript && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
              · <FileText className="h-3 w-3" aria-hidden="true" /> Metinli
            </span>
          )}
        </div>

        {onTranscribed && (
          <button
            type="button"
            disabled={isTranscribing}
            onClick={() => {
              void handleTranscribe();
            }}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-[11px] font-medium text-[var(--accent)] hover:border-[var(--accent)] disabled:opacity-50 transition-colors"
          >
            {isTranscribing ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3 w-3" aria-hidden="true" />
            )}
            <span>
              {isTranscribing
                ? 'Yazıya dökülüyor...'
                : hasTranscript
                  ? 'Tekrar Yazıya Dök'
                  : 'Yazıya Dök'}
            </span>
          </button>
        )}
      </div>

      <audio
        controls
        preload="metadata"
        src={audioDataUrl}
        className="w-full h-9"
        aria-label="Sesli not oynatıcı"
      />

      {errorMsg && (
        <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">
          {errorMsg}
        </p>
      )}
    </div>
  );
};
