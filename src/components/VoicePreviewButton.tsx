import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Square, Volume2 } from 'lucide-react';
import { authFetch } from '../lib/firebase';

interface VoicePreviewButtonProps {
  voice: string;
  assistantName?: string;
  isAuthenticated?: boolean;
  label?: string;
  className?: string;
}

const previewCache = new Map<string, string>();

export const VoicePreviewButton: React.FC<VoicePreviewButtonProps> = ({
  voice,
  assistantName,
  isAuthenticated = true,
  label = 'Önizle',
  className = '',
}) => {
  const [status, setStatus] = useState<'idle' | 'loading' | 'playing'>('idle');
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stop = useCallback(() => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
      } catch {
        // ignore
      }
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setStatus('idle');
  }, []);

  useEffect(() => {
    return () => {
      stop();
    };
  }, [stop]);

  // Stop preview when selected voice changes so user can immediately click again
  useEffect(() => {
    if (status === 'playing') {
      stop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice]);

  const handleToggle = useCallback(async () => {
    if (status === 'playing' || status === 'loading') {
      stop();
      return;
    }

    const spokenName = assistantName?.trim() || 'dijital asistanınız';
    const selectedVoice = voice || 'Kore';
    const cacheKey = `${selectedVoice}::${spokenName.toLocaleLowerCase('tr-TR')}`;
    const sampleText = `Merhaba, ben ${spokenName}. Sesli görüşmelerde ve toplantılarda bana adımla hitap ettiğinde bu ses tonuyla yanıt vereceğim.`;

    const playDataUrl = async (dataUrl: string) => {
      const audio = new Audio(dataUrl);
      audioRef.current = audio;
      audio.onended = () => {
        if (audioRef.current === audio) audioRef.current = null;
        setStatus('idle');
      };
      audio.onerror = () => {
        if (audioRef.current === audio) audioRef.current = null;
        setStatus('idle');
      };
      setStatus('playing');
      await audio.play();
    };

    const cached = previewCache.get(cacheKey);
    if (cached) {
      try {
        await playDataUrl(cached);
        return;
      } catch {
        previewCache.delete(cacheKey);
      }
    }

    setStatus('loading');
    let played = false;

    if (isAuthenticated) {
      try {
        const res = await authFetch('/api/assistant/tts', {
          method: 'POST',
          body: JSON.stringify({
            text: sampleText,
            voice: selectedVoice,
            source: 'shared',
            assistantEnabled: true,
          }),
        });
        const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
        if (res.ok && data.audioBase64) {
          const dataUrl = `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`;
          if (previewCache.size >= 40) {
            const firstKey = previewCache.keys().next().value;
            if (firstKey) previewCache.delete(firstKey);
          }
          previewCache.set(cacheKey, dataUrl);
          await playDataUrl(dataUrl);
          played = true;
        }
      } catch {
        // Fallback to browser SpeechSynthesis
      }
    }

    if (!played) {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(sampleText);
          utter.lang = 'tr-TR';
          utter.onend = () => setStatus('idle');
          utter.onerror = () => setStatus('idle');
          setStatus('playing');
          window.speechSynthesis.speak(utter);
          return;
        } catch {
          // ignore
        }
      }
      setStatus('idle');
    }
  }, [assistantName, isAuthenticated, status, stop, voice]);

  return (
    <button
      type="button"
      onClick={() => {
        void handleToggle();
      }}
      title={`${voice} sesini dinle`}
      aria-label={status === 'playing' ? 'Önizlemeyi durdur' : `${voice} sesini önizle`}
      className={`inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--bg)] hover:border-[var(--accent)] hover:text-[var(--accent)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-2)] transition-colors whitespace-nowrap shrink-0 ${className}`}
    >
      {status === 'loading' ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      ) : status === 'playing' ? (
        <Square className="h-3 w-3 fill-current text-[var(--accent)]" aria-hidden="true" />
      ) : (
        <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      <span>{status === 'playing' ? 'Durdur' : status === 'loading' ? '...' : label}</span>
    </button>
  );
};
