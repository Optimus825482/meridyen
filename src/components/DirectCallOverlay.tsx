import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Phone, PhoneOff, Video, Volume2, VolumeX } from 'lucide-react';
import {
  AVATAR_DEV1,
  AVATAR_DEV2,
  type DevKey,
  type DirectCallInvite,
  type WorkspaceSettings,
} from '../types';
import { AvatarImage } from './AvatarImage';

interface DirectCallOverlayProps {
  activeCall: DirectCallInvite | null;
  currentDevSlot: DevKey;
  settings: WorkspaceSettings;
  onAccept: (call: DirectCallInvite) => void;
  onReject: (call: DirectCallInvite) => void;
  onCancel: (call: DirectCallInvite) => void;
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

export const DirectCallOverlay: React.FC<DirectCallOverlayProps> = ({
  activeCall,
  currentDevSlot,
  settings,
  onAccept,
  onReject,
  onCancel,
}) => {
  const [ringerMuted, setRingerMuted] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const ringIntervalRef = useRef<number | null>(null);
  const voiceIntervalRef = useRef<number | null>(null);
  const lastSpokenCallIdRef = useRef<string | null>(null);
  const lastNotifiedCallIdRef = useRef<string | null>(null);

  const isIncoming =
    Boolean(activeCall) &&
    activeCall?.status === 'ringing' &&
    activeCall?.toDevKey === currentDevSlot;

  const isOutgoing =
    Boolean(activeCall) &&
    activeCall?.status === 'ringing' &&
    activeCall?.fromDevKey === currentDevSlot;

  const ensureAudioContext = useCallback((): AudioContext | null => {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      audioCtxRef.current = new Ctor();
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  // Unlock AudioContext on first user interaction so incoming ringtones play cleanly
  useEffect(() => {
    const unlock = () => {
      const ctx = ensureAudioContext();
      if (ctx && ctx.state === 'running') {
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [ensureAudioContext]);

  const playIncomingChime = useCallback(() => {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const notes = [
        { freq: 659.25, start: 0, dur: 0.22 },
        { freq: 880, start: 0.24, dur: 0.28 },
        { freq: 659.25, start: 0.62, dur: 0.22 },
        { freq: 987.77, start: 0.86, dur: 0.34 },
      ];
      for (const n of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(n.freq, now + n.start);
        gain.gain.setValueAtTime(0.0001, now + n.start);
        gain.gain.exponentialRampToValueAtTime(0.14, now + n.start + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + n.start);
        osc.stop(now + n.start + n.dur + 0.02);
      }
    } catch {
      // Ignore autoplay errors
    }
  }, [ensureAudioContext]);

  const playOutgoingRingback = useCallback(() => {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(425, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.055, now + 0.04);
      gain.gain.setValueAtTime(0.055, now + 0.85);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 1.0);
    } catch {
      // ignore
    }
  }, [ensureAudioContext]);

  const speakAlert = useCallback((text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'tr-TR';
      utter.rate = 1.02;
      utter.volume = 1;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore
    }
  }, []);

  const stopAllAlerts = useCallback(() => {
    if (ringIntervalRef.current !== null) {
      window.clearInterval(ringIntervalRef.current);
      ringIntervalRef.current = null;
    }
    if (voiceIntervalRef.current !== null) {
      window.clearInterval(voiceIntervalRef.current);
      voiceIntervalRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  // Reset mute whenever a brand-new call arrives
  useEffect(() => {
    if (activeCall?.status === 'ringing') {
      setRingerMuted(false);
    }
  }, [activeCall?.callId, activeCall?.status]);

  // Audible chime + Turkish voice announcement + background browser notification
  useEffect(() => {
    stopAllAlerts();
    if (!activeCall || activeCall.status !== 'ringing') return;

    if (isIncoming) {
      const callerFirst = activeCall.fromName.trim().split(/\s+/)[0] || activeCall.fromName;
      const callKind = activeCall.mode === 'video' ? 'görüntülü' : 'sesli';
      const spoken = `${callerFirst} ${callKind} arama yapıyor.`;

      if (!ringerMuted) {
        playIncomingChime();
        ringIntervalRef.current = window.setInterval(() => {
          playIncomingChime();
        }, 2400);

        if (lastSpokenCallIdRef.current !== activeCall.callId) {
          lastSpokenCallIdRef.current = activeCall.callId;
          window.setTimeout(() => speakAlert(spoken), 900);
        }
        voiceIntervalRef.current = window.setInterval(() => {
          speakAlert(spoken);
        }, 7200);
      }

      if (
        typeof document !== 'undefined' &&
        document.hidden &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted' &&
        lastNotifiedCallIdRef.current !== activeCall.callId
      ) {
        lastNotifiedCallIdRef.current = activeCall.callId;
        try {
          new Notification(`Gelen ${callKind} arama`, {
            body: `${activeCall.fromName} sizi arıyor.`,
            tag: activeCall.callId,
          });
        } catch {
          // ignore
        }
      }
    } else if (isOutgoing && !ringerMuted) {
      playOutgoingRingback();
      ringIntervalRef.current = window.setInterval(() => {
        playOutgoingRingback();
      }, 3000);
    }

    return () => {
      stopAllAlerts();
    };
  }, [activeCall, isIncoming, isOutgoing, ringerMuted, playIncomingChime, playOutgoingRingback, speakAlert, stopAllAlerts]);

  useEffect(() => {
    return () => {
      stopAllAlerts();
      audioCtxRef.current?.close().catch(() => {});
    };
  }, [stopAllAlerts]);

  if (!activeCall || (!isIncoming && !isOutgoing)) {
    return null;
  }

  const peerDevKey = isIncoming ? activeCall.fromDevKey : activeCall.toDevKey;
  const peerName = isIncoming ? activeCall.fromName : activeCall.toName;
  const peerAvatar =
    peerDevKey === 'dev2'
      ? settings.dev2AvatarUrl || AVATAR_DEV2
      : settings.dev1AvatarUrl || AVATAR_DEV1;
  const isVideo = activeCall.mode === 'video';

  return (
    <div
      role="dialog"
      aria-live="assertive"
      aria-label={isIncoming ? 'Gelen arama' : 'Giden arama'}
      className="fixed bottom-5 right-5 z-[120] w-[calc(100vw-2.5rem)] max-w-[360px] rounded-[20px] border border-[var(--line)] bg-[var(--surface)]/95 backdrop-blur-xl shadow-2xl p-5"
    >
      <div className="flex items-center gap-3.5">
        <div className="relative shrink-0">
          <span
            aria-hidden="true"
            className={`absolute -inset-1 rounded-full animate-ping opacity-35 ${
              isVideo ? 'bg-[var(--accent)]' : 'bg-emerald-500'
            }`}
          />
          <AvatarImage
            src={peerAvatar}
            alt={peerName}
            fallbackText={peerName.slice(0, 2).toUpperCase()}
            sizeClass="h-12 w-12 relative ring-2 ring-[var(--surface)]"
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--accent)]">
            {isVideo ? <Video className="h-3.5 w-3.5" aria-hidden="true" /> : <Phone className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />}
            <span>
              {isIncoming
                ? isVideo
                  ? 'Gelen Görüntülü Arama'
                  : 'Gelen Sesli Arama'
                : isVideo
                  ? 'Görüntülü Aranıyor...'
                  : 'Sesli Aranıyor...'}
            </span>
          </div>
          <div className="text-base font-bold text-[var(--ink)] truncate">{peerName}</div>
          <div className="text-xs text-[var(--muted)]">
            {isIncoming ? 'Yanıtlamak için kabul edin.' : 'Karşı tarafın yanıtı bekleniyor...'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setRingerMuted((v) => !v)}
          aria-label={ringerMuted ? 'Zil sesini aç' : 'Zil sesini kapat'}
          className="h-8 w-8 rounded-lg border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)] flex items-center justify-center shrink-0"
        >
          {ringerMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
      </div>

      <div className="mt-4 flex items-center gap-2.5">
        {isIncoming ? (
          <>
            <button
              type="button"
              onClick={() => {
                stopAllAlerts();
                onReject(activeCall);
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 h-10 rounded-[12px] bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors"
            >
              <PhoneOff className="h-4 w-4" aria-hidden="true" />
              <span>Reddet</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopAllAlerts();
                onAccept(activeCall);
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 h-10 rounded-[12px] bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors"
            >
              {isVideo ? <Video className="h-4 w-4" aria-hidden="true" /> : <Phone className="h-4 w-4" aria-hidden="true" />}
              <span>Yanıtla</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => {
              stopAllAlerts();
              onCancel(activeCall);
            }}
            className="w-full inline-flex items-center justify-center gap-1.5 h-10 rounded-[12px] bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors"
          >
            <PhoneOff className="h-4 w-4" aria-hidden="true" />
            <span>Aramayı İptal Et</span>
          </button>
        )}
      </div>
    </div>
  );
};
