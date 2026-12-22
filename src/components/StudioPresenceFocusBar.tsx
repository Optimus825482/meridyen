import React, { useEffect, useRef, useState } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  DevKey,
  DevPresenceStatus,
  FocusTimerMode,
  StudioLiveState,
  WorkspaceSettings,
} from '../types';
import {
  computeFocusRemainingSec,
  FOCUS_MODE_PRESETS,
  formatTimerClock,
  PRESENCE_STATUS_META,
} from '../utils/meetingHelpers';
import {
  AMBIENT_SOUNDSCAPES,
  studioAmbientAudio,
  type AmbientSoundscapeId,
} from '../utils/studioAmbientAudio';
import { shortDeskLabel } from '../utils/officeSceneData';

interface StudioPresenceFocusBarProps {
  studioLive: StudioLiveState;
  settings: WorkspaceSettings;
  currentDevSlot: DevKey;
  onUpdatePresence: (patch: { status?: DevPresenceStatus; statusText?: string }) => void;
  onMutateFocus: (action: 'start' | 'pause' | 'reset' | 'switch' | 'complete', mode?: FocusTimerMode) => void;
  onAmbientChange?: (active: AmbientSoundscapeId | null) => void;
}

const STATUS_OPTIONS: DevPresenceStatus[] = ['available', 'focus', 'meeting', 'break'];
const FOCUS_MODES: FocusTimerMode[] = ['focus_25', 'deep_50', 'short_break', 'long_break'];

export const StudioPresenceFocusBar: React.FC<StudioPresenceFocusBarProps> = ({
  studioLive,
  settings,
  currentDevSlot,
  onUpdatePresence,
  onMutateFocus,
  onAmbientChange,
}) => {
  const [open, setOpen] = useState(false);
  const [statusDraft, setStatusDraft] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [audioEnabled, setAudioEnabled] = useState(false); // Strictly muted by default
  const [soundscape, setSoundscape] = useState<AmbientSoundscapeId>('rain');
  const [volume, setVolume] = useState(0.32);

  const containerRef = useRef<HTMLDivElement>(null);
  const completedTickedRef = useRef<string>('');

  const myPresence = studioLive.presence[currentDevSlot];
  const dev1Presence = studioLive.presence.dev1;
  const dev2Presence = studioLive.presence.dev2;
  const focus = studioLive.focus;

  // Keep status draft synced when switching active dev slot or opening popover
  useEffect(() => {
    if (open) {
      setStatusDraft(myPresence.statusText || '');
    }
  }, [open, myPresence.statusText]);

  // 1-second timer tick only when Pomodoro is actively running
  useEffect(() => {
    if (!focus.running) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      const rem = computeFocusRemainingSec(focus, t);
      if (rem <= 0 && completedTickedRef.current !== focus.updatedAt) {
        completedTickedRef.current = focus.updatedAt;
        if (audioEnabled) {
          studioAmbientAudio.playBellChime();
        }
        onMutateFocus('complete');
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [focus, audioEnabled, onMutateFocus]);

  // Manage procedural Web Audio engine cleanly
  useEffect(() => {
    if (audioEnabled) {
      studioAmbientAudio.start(soundscape, volume);
    } else {
      studioAmbientAudio.stop();
    }
    onAmbientChange?.(audioEnabled ? soundscape : null);
  }, [audioEnabled, soundscape, onAmbientChange]);

  useEffect(() => {
    if (audioEnabled) {
      studioAmbientAudio.setVolume(volume);
    }
  }, [audioEnabled, volume]);

  useEffect(() => {
    return () => {
      studioAmbientAudio.stop();
    };
  }, []);

  // Close popover on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const remainingSec = computeFocusRemainingSec(focus, nowMs);
  const dev1Short = shortDeskLabel(settings.dev1Name || 'Erkan');
  const dev2Short = shortDeskLabel(settings.dev2Name || 'Yiğit');
  const dev1Meta = PRESENCE_STATUS_META[dev1Presence.status];
  const dev2Meta = PRESENCE_STATUS_META[dev2Presence.status];

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Ekip durumu ve ortak odak stüdyosu"
        className={`inline-flex items-center gap-2 rounded-[10px] border px-2 sm:px-2.5 h-8 sm:h-9 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
          open || focus.running
            ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--ink)]'
            : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink-2)] hover:bg-[var(--surface-2)]'
        }`}
      >
        <span className="hidden xl:inline-flex items-center gap-2 pr-1 border-r border-[var(--line)]">
          <span
            className="inline-flex items-center gap-1"
            title={`${settings.dev1Name}: ${dev1Meta.label}${dev1Presence.statusText ? ` — ${dev1Presence.statusText}` : ''}`}
          >
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: dev1Meta.dotColor }}
              aria-hidden="true"
            />
            <span className="text-[11px]">{dev1Short}</span>
          </span>
          <span
            className="inline-flex items-center gap-1"
            title={`${settings.dev2Name}: ${dev2Meta.label}${dev2Presence.statusText ? ` — ${dev2Presence.statusText}` : ''}`}
          >
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: dev2Meta.dotColor }}
              aria-hidden="true"
            />
            <span className="text-[11px]">{dev2Short}</span>
          </span>
        </span>

        <Timer
          className={`h-3.5 w-3.5 shrink-0 ${focus.running ? 'text-[var(--accent)]' : 'text-[var(--muted)]'}`}
          aria-hidden="true"
        />
        <span className={`font-mono text-[11px] tabular-nums ${focus.running ? 'inline' : 'hidden sm:inline'}`}>
          {focus.running ? formatTimerClock(remainingSec) : 'Odak'}
        </span>

        {audioEnabled && (
          <Volume2 className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Ekip Durumu ve Ortak Odak Stüdyosu"
          className="fixed sm:absolute right-3 sm:right-0 left-3 sm:left-auto top-[calc(62px+env(safe-area-inset-top,0px))] sm:top-[calc(100%+8px)] z-50 w-auto sm:w-[360px] rounded-2xl border border-[var(--line)] bg-[var(--surface)] shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
            <div>
              <h3 className="text-xs font-semibold text-[var(--ink)]">
                Ekip Durumu &amp; Odak Stüdyosu
              </h3>
              <p className="text-[11px] text-[var(--muted)]">
                3D masa lambaları ve ortak sayaç anlık senkronize olur.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Odak panelini kapat"
              className="rounded-lg p-1 text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--ink)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="p-4 space-y-4 max-h-[75vh] overflow-y-auto">
            {/* Live Team Status Overview */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                Anlık Masa Durumu
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['dev1', 'dev2'] as DevKey[]).map((key) => {
                  const rec = studioLive.presence[key];
                  const meta = PRESENCE_STATUS_META[rec.status];
                  const fullName = key === 'dev1' ? settings.dev1Name : settings.dev2Name;
                  const isMe = key === currentDevSlot;
                  return (
                    <div
                      key={key}
                      className={`rounded-xl border px-3 py-2.5 space-y-1 ${
                        isMe
                          ? 'border-[var(--accent)]/50 bg-[var(--bg)]'
                          : 'border-[var(--line)] bg-[var(--bg)]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-semibold text-[var(--ink)] truncate">
                          {shortDeskLabel(fullName || (key === 'dev1' ? 'Erkan' : 'Yiğit'))}
                        </span>
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: meta.dotColor }}
                          aria-hidden="true"
                        />
                      </div>
                      <div className="text-[11px] font-medium text-[var(--ink-2)]">
                        {meta.label}
                        {rec.online ? ' · Çevrimiçi' : ''}
                      </div>
                      {rec.statusText && (
                        <div className="text-[10.5px] text-[var(--muted)] truncate">
                          {rec.statusText}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* My Status Controls */}
              <div className="grid grid-cols-4 gap-1.5 pt-1">
                {STATUS_OPTIONS.map((st) => {
                  const meta = PRESENCE_STATUS_META[st];
                  const active = myPresence.status === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => onUpdatePresence({ status: st })}
                      className={`flex flex-col items-center justify-center gap-1 rounded-lg border py-1.5 px-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--ink)]'
                          : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: meta.dotColor }}
                        aria-hidden="true"
                      />
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onUpdatePresence({ statusText: statusDraft });
                }}
                className="flex items-center gap-1.5 pt-0.5"
              >
                <input
                  type="text"
                  maxLength={80}
                  value={statusDraft}
                  onChange={(e) => setStatusDraft(e.target.value)}
                  placeholder="Kısa masa notu (örn. API refactor)"
                  className="flex-1 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                />
                <button
                  type="submit"
                  className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors shrink-0"
                >
                  Kaydet
                </button>
              </form>
            </div>

            {/* Shared Pomodoro Focus Timer */}
            <div className="space-y-2.5 border-t border-[var(--line)] pt-3.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Ortak Odak Sayacı
                </span>
                <span className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                  {focus.completedSessions} seans
                </span>
              </div>

              <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-3xl font-mono font-semibold text-[var(--ink)] tabular-nums tracking-tight leading-none">
                      {formatTimerClock(remainingSec)}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--muted)]">
                      {FOCUS_MODE_PRESETS[focus.mode].label}
                      {focus.running ? ' · Çalışıyor' : ' · Hazır'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onMutateFocus(focus.running ? 'pause' : 'start')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ink)] px-3 py-2 text-xs font-semibold text-[var(--bg)] hover:opacity-90 transition-opacity"
                    >
                      {focus.running ? (
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{focus.running ? 'Duraklat' : 'Başlat'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onMutateFocus('reset')}
                      aria-label="Sayacı sıfırla"
                      className="rounded-lg border border-[var(--line)] bg-[var(--surface)] p-2 text-[var(--muted)] hover:text-[var(--ink)] transition-colors"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1">
                  {FOCUS_MODES.map((m) => {
                    const preset = FOCUS_MODE_PRESETS[m];
                    const selected = focus.mode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onMutateFocus('switch', m)}
                        className={`rounded-lg py-1 text-[11px] font-medium transition-colors ${
                          selected
                            ? 'bg-[var(--accent)] text-white'
                            : 'bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)] border border-[var(--line)]'
                        }`}
                      >
                        {preset.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Procedural Ambient Studio Audio (Muted by Default) */}
            <div className="space-y-2.5 border-t border-[var(--line)] pt-3.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Stüdyo Ortam Sesi
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={audioEnabled}
                  onClick={() => setAudioEnabled((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    audioEnabled
                      ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)]'
                      : 'border-[var(--line)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {audioEnabled ? (
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{audioEnabled ? 'Açık' : 'Sessiz'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {AMBIENT_SOUNDSCAPES.map((sc) => {
                  const active = soundscape === sc.id;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => {
                        setSoundscape(sc.id);
                        if (!audioEnabled) setAudioEnabled(true);
                      }}
                      className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                        active && audioEnabled
                          ? 'border-[var(--accent)] bg-[var(--bg)]'
                          : 'border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--bg)]'
                      }`}
                    >
                      <div className="text-xs font-medium text-[var(--ink)]">{sc.label}</div>
                      <div className="text-[10px] text-[var(--muted)] truncate">
                        {sc.description}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2.5 pt-0.5">
                <span className="text-[11px] text-[var(--muted)] shrink-0">Ses</span>
                <input
                  type="range"
                  min={0.05}
                  max={0.9}
                  step={0.05}
                  value={volume}
                  aria-label="Stüdyo ortam sesi düzeyi"
                  onChange={(e) => setVolume(Number(e.target.value))}
                  className="flex-1 accent-[var(--accent)]"
                />
                <span className="w-8 text-right font-mono text-[11px] text-[var(--muted)] tabular-nums">
                  {Math.round(volume * 100)}%
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
