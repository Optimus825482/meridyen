import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileText,
  Loader2,
  Mic,
  RotateCcw,
  Save,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase';
import {
  buildDefaultVoiceNoteTitle,
  formatRecordingClock,
  parseAudioDataUrl,
  pickRecorderMimeType,
} from '../utils/voiceHelpers';

export interface VoiceNoteSavePayload {
  title: string;
  content: string;
  audioDataUrl: string;
  audioDurationSec: number;
}

interface VoiceNoteRecorderProps {
  isAuthenticated?: boolean;
  compact?: boolean;
  defaultOpen?: boolean;
  triggerLabel?: string;
  titlePlaceholder?: string;
  initialTitle?: string;
  onSaveVoiceNote: (payload: VoiceNoteSavePayload) => void | Promise<void>;
  onCancel?: () => void;
}

const MAX_RECORDING_SECONDS = 240;

export const VoiceNoteRecorder: React.FC<VoiceNoteRecorderProps> = ({
  isAuthenticated = false,
  compact = false,
  defaultOpen = false,
  triggerLabel = 'Sesli Not',
  titlePlaceholder = 'Sesli not başlığı (boş bırakılırsa otomatik adlandırılır)',
  initialTitle = '',
  onSaveVoiceNote,
  onCancel,
}) => {
  const [expanded, setExpanded] = useState(defaultOpen);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);

  const [audioDataUrl, setAudioDataUrl] = useState<string | null>(null);
  const [audioDurationSec, setAudioDurationSec] = useState(0);
  const [title, setTitle] = useState(initialTitle);
  const [transcript, setTranscript] = useState('');
  const [autoTranscribeOnSave, setAutoTranscribeOnSave] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const durationRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const cancelNextStopRef = useRef(false);

  const cleanupRecordingHandles = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setIsRecording(false);
    setMicLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      cancelNextStopRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupRecordingHandles();
    };
  }, [cleanupRecordingHandles]);

  const resetDraft = useCallback(() => {
    setAudioDataUrl(null);
    setAudioDurationSec(0);
    setRecordingSec(0);
    durationRef.current = 0;
    setTitle(initialTitle);
    setTranscript('');
    setErrorMsg(null);
  }, [initialTitle]);

  const runTranscription = useCallback(
    async (dataUrl: string): Promise<string | null> => {
      const parsed = parseAudioDataUrl(dataUrl);
      if (!parsed) {
        setErrorMsg('Ses kaydı çözümlenemedi.');
        return null;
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
        const data = (await res.json().catch(() => ({}))) as {
          transcript?: string;
          text?: string;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Ses yazıya dökülemedi.');
        }
        const cleaned = (data.transcript || data.text || '').trim();
        if (!cleaned) {
          setErrorMsg('Kayıtta anlaşılır konuşma tespit edilemedi. İsterseniz yalnızca ses kaydı olarak saklayabilirsiniz.');
          return '';
        }
        setTranscript(cleaned);
        return cleaned;
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Yazıya dökme başarısız oldu. İsterseniz ses kaydını metinsiz kaydedebilirsiniz.'
        );
        return null;
      } finally {
        setIsTranscribing(false);
      }
    },
    [isAuthenticated]
  );

  const startRecording = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Bu tarayıcı mikrofonla ses kaydını desteklemiyor.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];
      cancelNextStopRef.current = false;
      durationRef.current = 0;
      setRecordingSec(0);
      setAudioDataUrl(null);
      setTranscript('');

      const { recorderMimeType, apiMimeType } = pickRecorderMimeType();
      const recorder = recorderMimeType
        ? new MediaRecorder(stream, { mimeType: recorderMimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const freq = new Uint8Array(analyser.frequencyBinCount);
          const sample = () => {
            analyser.getByteFrequencyData(freq);
            let sum = 0;
            for (let i = 0; i < freq.length; i += 1) sum += freq[i];
            const avg = sum / freq.length / 255;
            setMicLevel(Math.min(1, avg * 2.2));
            rafRef.current = window.requestAnimationFrame(sample);
          };
          sample();
        }
      } catch {
        // level meter is optional visual feedback
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const wasCancelled = cancelNextStopRef.current;
        const recordedDuration = Math.max(1, durationRef.current);
        const rawChunks = chunksRef.current;
        cleanupRecordingHandles();
        if (wasCancelled || rawChunks.length === 0) return;

        const blob = new Blob(rawChunks, { type: recorder.mimeType || apiMimeType });
        if (blob.size > 5_800_000) {
          setErrorMsg('Ses kaydı çok büyük (en fazla ~5.5 MB). Daha kısa bir kayıt deneyin.');
          return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          if (!result.startsWith('data:audio/')) {
            setErrorMsg('Ses kaydı işlenemedi.');
            return;
          }
          setAudioDataUrl(result);
          setAudioDurationSec(recordedDuration);
        };
        reader.readAsDataURL(blob);
      };

      recorder.start(250);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        durationRef.current += 1;
        setRecordingSec(durationRef.current);
        if (durationRef.current >= MAX_RECORDING_SECONDS && mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }, 1000);
    } catch {
      cleanupRecordingHandles();
      setErrorMsg('Mikrofon izni verilmedi veya mikrofon bulunamadı.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const cancelRecording = () => {
    cancelNextStopRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecordingHandles();
    }
    resetDraft();
    if (!defaultOpen) {
      setExpanded(false);
    }
    onCancel?.();
  };

  const handleSave = async () => {
    if (!audioDataUrl || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      let finalContent = transcript.trim();
      if (autoTranscribeOnSave && !finalContent) {
        const transcribed = await runTranscription(audioDataUrl);
        if (transcribed === null) {
          // Keep audio so user can retry or save audio-only
          setAutoTranscribeOnSave(false);
          setIsSaving(false);
          return;
        }
        finalContent = transcribed;
      }

      const finalTitle = title.trim() || buildDefaultVoiceNoteTitle();
      await onSaveVoiceNote({
        title: finalTitle,
        content: finalContent,
        audioDataUrl,
        audioDurationSec: Math.max(1, audioDurationSec),
      });

      resetDraft();
      if (!defaultOpen) {
        setExpanded(false);
      }
    } finally {
      setIsSaving(false);
    }
  };

  if (!expanded && !defaultOpen) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg)] font-medium text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-1.5 text-xs'
        }`}
      >
        <Mic className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
        <span>{triggerLabel}</span>
      </button>
    );
  }

  return (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`inline-flex h-6 w-6 items-center justify-center rounded-md shrink-0 ${
              isRecording
                ? 'bg-red-500/15 text-red-600'
                : 'bg-[var(--accent)]/12 text-[var(--accent)]'
            }`}
          >
            <Mic className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span className="text-xs font-semibold text-[var(--ink)] truncate">
            {isRecording
              ? 'Sesli not kaydediliyor...'
              : audioDataUrl
                ? `Ses kaydı hazır (${formatRecordingClock(audioDurationSec)})`
                : 'Yeni Sesli Not Kaydı'}
          </span>
        </div>
        {!defaultOpen && (
          <button
            type="button"
            onClick={cancelRecording}
            aria-label="Sesli not kaydını kapat"
            className="rounded-md p-1 text-[var(--muted)] hover:text-[var(--ink)] transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {!isRecording && !audioDataUrl && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-[var(--line)] bg-[var(--surface)] px-3.5 py-3">
          <div className="text-xs text-[var(--muted)] leading-relaxed">
            Mikrofonla hızlıca sesli not bırakın. İsterseniz yalnızca ses olarak saklayabilir veya tek tıkla yazıya dökebilirsiniz.
          </div>
          <button
            type="button"
            onClick={startRecording}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 transition-opacity shrink-0"
          >
            <Mic className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Kayda Başla</span>
          </button>
        </div>
      )}

      {isRecording && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/20 px-3.5 py-2.5">
          <div className="flex items-center gap-3">
            <span className="h-2.5 w-2.5 rounded-full bg-red-600 animate-pulse" aria-hidden="true" />
            <span className="text-sm font-mono font-semibold text-red-700 dark:text-red-300 tabular-nums">
              {formatRecordingClock(recordingSec)}
            </span>
            <div className="flex items-end gap-0.5 h-4" aria-hidden="true">
              {[0.35, 0.7, 1, 0.75, 0.4].map((mult, idx) => (
                <span
                  key={idx}
                  className="w-1 rounded-full bg-red-500 transition-all duration-75"
                  style={{ height: `${Math.max(4, Math.round(micLevel * mult * 16))}px` }}
                />
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cancelRecording}
              className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] transition-colors"
            >
              İptal
            </button>
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 transition-colors"
            >
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
              <span>Kaydı Bitir</span>
            </button>
          </div>
        </div>
      )}

      {audioDataUrl && !isRecording && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <audio
              controls
              preload="metadata"
              src={audioDataUrl}
              className="w-full h-9"
              aria-label="Kaydedilen sesli not önizlemesi"
            />
            <button
              type="button"
              onClick={() => {
                resetDraft();
                void startRecording();
              }}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-2 text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tekrar</span>
            </button>
          </div>

          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={titlePlaceholder}
            className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
          />

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-[var(--ink-2)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoTranscribeOnSave}
                  onChange={(e) => setAutoTranscribeOnSave(e.target.checked)}
                  className="rounded border-[var(--line)] accent-[var(--accent)]"
                />
                <span>Kaydederken otomatik yazıya dök (opsiyonel)</span>
              </label>

              <button
                type="button"
                disabled={isTranscribing || isSaving}
                onClick={() => {
                  void runTranscription(audioDataUrl);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--accent)] hover:border-[var(--accent)] disabled:opacity-50 transition-colors"
              >
                {isTranscribing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{isTranscribing ? 'Yazıya dökülüyor...' : 'Şimdi Yazıya Dök'}</span>
              </button>
            </div>

            <div className="relative">
              <textarea
                rows={compact ? 2 : 3}
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                placeholder="İsteğe bağlı metin dökümü veya kısa not (boş bırakılırsa yalnızca ses kaydı saklanır)..."
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)] leading-relaxed"
              />
              {transcript.trim() && (
                <span className="inline-flex items-center gap-1 text-[10px] text-[var(--muted)] mt-1">
                  <FileText className="h-3 w-3" aria-hidden="true" />
                  Ses kaydı ve metin birlikte saklanacak
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={cancelRecording}
              className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] transition-colors"
            >
              Vazgeç
            </button>
            <button
              type="button"
              disabled={isSaving || isTranscribing}
              onClick={() => {
                void handleSave();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ink)] px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              {isSaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {isSaving
                  ? autoTranscribeOnSave && !transcript.trim()
                    ? 'Yazıya dökülüp kaydediliyor...'
                    : 'Kaydediliyor...'
                  : 'Sesli Notu Kaydet'}
              </span>
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-amber-300/70 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
        >
          {errorMsg}
        </div>
      )}
    </div>
  );
};
