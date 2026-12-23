import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  MessageSquare,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  UserRound,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  AVATAR_DEV1,
  AVATAR_DEV2,
  type CallChatMessage,
  type DevKey,
  type PersonalAssistantProfile,
  type ProjectRecord,
  type WorkspaceSettings,
} from '../types';
import {
  getAssistantProfile,
  VOICE_STYLE_LABELS,
  type AssistantVoiceName,
} from '../utils/assistantProfileHelpers';
import { authFetch } from '../lib/firebase';
import { AvatarImage } from './AvatarImage';

type BridgeMode = 'partner' | 'dialogue';

interface BridgeSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface AssistantBridgePanelProps {
  isAuthenticated: boolean;
  currentDevSlot: DevKey;
  settings: WorkspaceSettings;
  projects: ProjectRecord[];
  selectedProjectId: string;
  sharedContextSummary: string;
  onRequireSignIn: () => void;
}

export const AssistantBridgePanel: React.FC<AssistantBridgePanelProps> = ({
  isAuthenticated,
  currentDevSlot,
  settings,
  projects,
  selectedProjectId,
  sharedContextSummary,
  onRequireSignIn,
}) => {
  const partnerSlot: DevKey = currentDevSlot === 'dev2' ? 'dev1' : 'dev2';

  const dev1FirstName = settings.dev1Name.trim().split(/\s+/)[0] || 'Erkan';
  const dev2FirstName = settings.dev2Name.trim().split(/\s+/)[0] || 'Yiğit';
  const ownerFirstName = currentDevSlot === 'dev2' ? dev2FirstName : dev1FirstName;
  const partnerFirstName = currentDevSlot === 'dev2' ? dev1FirstName : dev2FirstName;

  const ownerAvatar =
    currentDevSlot === 'dev2'
      ? settings.dev2AvatarUrl || AVATAR_DEV2
      : settings.dev1AvatarUrl || AVATAR_DEV1;
  const partnerAvatar =
    partnerSlot === 'dev2'
      ? settings.dev2AvatarUrl || AVATAR_DEV2
      : settings.dev1AvatarUrl || AVATAR_DEV1;

  const dev1Assistant = getAssistantProfile(settings, 'dev1');
  const dev2Assistant = getAssistantProfile(settings, 'dev2');
  const myAssistant: PersonalAssistantProfile = currentDevSlot === 'dev2' ? dev2Assistant : dev1Assistant;
  const partnerAssistant: PersonalAssistantProfile = partnerSlot === 'dev2' ? dev2Assistant : dev1Assistant;

  const [mode, setMode] = useState<BridgeMode>('partner');
  const [messages, setMessages] = useState<CallChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [turns, setTurns] = useState<number>(3);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [isDictating, setIsDictating] = useState(false);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<BridgeSpeechRecognition | null>(null);
  const ttsQueueRef = useRef<Array<{ id: string; text: string; voice: string }>>([]);
  const ttsRunningRef = useRef(false);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);

  const selectedProject = selectedProjectId
    ? projects.find((p) => String(p.id) === selectedProjectId) ?? null
    : null;

  const stopTtsPlayback = useCallback(() => {
    ttsQueueRef.current = [];
    ttsRunningRef.current = false;
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
  }, []);

  const drainTtsQueue = useCallback(async () => {
    if (ttsRunningRef.current) return;
    ttsRunningRef.current = true;
    try {
      while (ttsQueueRef.current.length > 0) {
        const item = ttsQueueRef.current.shift();
        if (!item) continue;
        setSpeakingId(item.id);
        let played = false;
        if (isAuthenticated) {
          try {
            const res = await authFetch('/api/assistant/tts', {
              method: 'POST',
              body: JSON.stringify({
                text: item.text.slice(0, 1200),
                voice: item.voice,
              }),
            });
            const data = await res.json();
            if (res.ok && data?.audioBase64) {
              await new Promise<void>((resolve) => {
                const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
                activeAudioRef.current = audio;
                audio.onended = () => {
                  if (activeAudioRef.current === audio) activeAudioRef.current = null;
                  resolve();
                };
                audio.onerror = () => {
                  if (activeAudioRef.current === audio) activeAudioRef.current = null;
                  resolve();
                };
                audio.play().catch(() => {
                  if (activeAudioRef.current === audio) activeAudioRef.current = null;
                  resolve();
                });
              });
              played = true;
            }
          } catch {
            // Fall through to browser speech synthesis
          }
        }
        if (!played && typeof window !== 'undefined' && 'speechSynthesis' in window) {
          await new Promise<void>((resolve) => {
            window.speechSynthesis.cancel();
            const utter = new SpeechSynthesisUtterance(item.text.slice(0, 1200));
            utter.lang = 'tr-TR';
            utter.onend = () => resolve();
            utter.onerror = () => resolve();
            window.speechSynthesis.speak(utter);
          });
        }
      }
    } finally {
      ttsRunningRef.current = false;
      setSpeakingId(null);
    }
  }, [isAuthenticated]);

  const enqueueSpeakMessages = useCallback(
    (items: CallChatMessage[]) => {
      const valid = items
        .filter((m) => m.senderType !== 'human' && m.text.trim())
        .map((m) => ({
          id: m.id,
          text: m.text.trim(),
          voice: m.voice || (m.senderName.includes(dev2Assistant.name) ? dev2Assistant.voice : dev1Assistant.voice),
        }));
      if (!valid.length) return;
      ttsQueueRef.current.push(...valid);
      void drainTtsQueue();
    },
    [dev1Assistant.name, dev1Assistant.voice, dev2Assistant.name, dev2Assistant.voice, drainTtsQueue]
  );

  const toggleSpeakSingle = useCallback(
    (msg: CallChatMessage) => {
      if (speakingId === msg.id) {
        stopTtsPlayback();
        return;
      }
      stopTtsPlayback();
      enqueueSpeakMessages([msg]);
    },
    [enqueueSpeakMessages, speakingId, stopTtsPlayback]
  );

  const toggleDictation = useCallback(() => {
    setErrorMsg('');
    if (isDictating && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsDictating(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => BridgeSpeechRecognition;
      webkitSpeechRecognition?: new () => BridgeSpeechRecognition;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setErrorMsg('Tarayıcınız doğrudan sesli yazımı desteklemiyor.');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'tr-TR';
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (ev) => {
      let transcript = '';
      for (let i = 0; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        if (res?.isFinal && res[0]?.transcript) {
          transcript += ` ${res[0].transcript}`;
        }
      }
      const cleaned = transcript.trim();
      if (cleaned) {
        setInput((prev) => (prev ? `${prev} ${cleaned}` : cleaned));
      }
    };
    rec.onerror = () => {
      setIsDictating(false);
    };
    rec.onend = () => {
      setIsDictating(false);
    };
    recognitionRef.current = rec;
    setIsDictating(true);
    try {
      rec.start();
    } catch {
      setIsDictating(false);
    }
  }, [isDictating]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    return () => {
      stopTtsPlayback();
      recognitionRef.current?.stop();
    };
  }, [stopTtsPlayback]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = input.trim();
    if (!prompt || sending) return;
    if (!isAuthenticated) {
      onRequireSignIn();
      return;
    }

    setErrorMsg('');
    setSending(true);
    const localUserMsg: CallChatMessage = {
      id: `local-user-${Date.now()}`,
      senderId: currentDevSlot,
      senderName: ownerFirstName,
      senderType: 'human',
      visibility: 'room',
      ownerDevKey: currentDevSlot,
      text: prompt,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, localUserMsg]);
    setInput('');

    const projectContext = selectedProject
      ? `Odak Proje: ${selectedProject.title} [${selectedProject.status}]${selectedProject.goal ? `\nHedef: ${selectedProject.goal}` : ''}\n\n${sharedContextSummary}`
      : sharedContextSummary;

    try {
      if (mode === 'partner') {
        const res = await authFetch('/api/call/ai-ask', {
          method: 'POST',
          body: JSON.stringify({
            role: 'shared',
            aiName: partnerAssistant.name,
            question: prompt,
            dev1Name: dev1FirstName,
            dev2Name: dev2FirstName,
            devKey: currentDevSlot,
            targetAssistantSlot: partnerSlot,
            speakerName: ownerFirstName,
            assistantProfile: partnerAssistant,
            sharedContext: projectContext.slice(0, 6000),
            projectTitle: selectedProject?.title,
            skipRoomBroadcast: true,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || `${partnerAssistant.name} yanıt veremedi.`);
        }
        const reply: CallChatMessage = data.message ?? {
          id: `partner-${Date.now()}`,
          senderId: `ai-${partnerSlot}`,
          senderName: partnerAssistant.name,
          senderType: 'ai_shared',
          visibility: 'room',
          ownerDevKey: partnerSlot,
          text: String(data.answer || '').trim(),
          voice: partnerAssistant.voice,
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, reply]);
        if (autoSpeak) enqueueSpeakMessages([reply]);
      } else {
        const res = await authFetch('/api/call/ai-dialogue', {
          method: 'POST',
          body: JSON.stringify({
            topic: prompt,
            turns,
            dev1Name: dev1FirstName,
            dev2Name: dev2FirstName,
            devKey: currentDevSlot,
            dev1Assistant,
            dev2Assistant,
            sharedContext: projectContext.slice(0, 6000),
            projectTitle: selectedProject?.title,
            skipRoomBroadcast: true,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Asistan diyaloğu başlatılamadı.');
        }
        const newMsgs: CallChatMessage[] = Array.isArray(data.messages) ? data.messages : [];
        setMessages((prev) => [...prev, ...newMsgs]);
        if (autoSpeak && newMsgs.length > 0) {
          enqueueSpeakMessages(newMsgs);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'İstek tamamlanamadı.');
    } finally {
      setSending(false);
    }
  };

  const renderVoiceLabel = (voice: string) =>
    VOICE_STYLE_LABELS[voice as AssistantVoiceName] || voice;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
      <section className="xl:col-span-8 rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] flex flex-col xl:h-[600px] min-h-[460px]">
        <div className="border-b border-[var(--line)] px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-2)] self-start">
            <button
              type="button"
              onClick={() => setMode('partner')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'partner'
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{partnerAssistant.name} ({partnerFirstName})</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('dialogue')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'dialogue'
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{myAssistant.name} ↔ {partnerAssistant.name}</span>
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {mode === 'dialogue' && (
              <select
                aria-label="Tur sayısı"
                value={turns}
                onChange={(e) => setTurns(Number(e.target.value))}
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)]"
              >
                <option value={2}>2 tur</option>
                <option value={3}>3 tur</option>
                <option value={4}>4 tur</option>
              </select>
            )}
            <button
              type="button"
              onClick={() => {
                if (autoSpeak) stopTtsPlayback();
                setAutoSpeak((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                autoSpeak
                  ? 'border-[var(--accent)] text-[var(--accent)] bg-[var(--surface-2)]'
                  : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {autoSpeak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              <span>{autoSpeak ? 'Ses Açık' : 'Sessiz'}</span>
            </button>
            {speakingId && (
              <button
                type="button"
                onClick={stopTtsPlayback}
                className="inline-flex items-center gap-1 rounded-lg border border-red-300 dark:border-red-900 px-2.5 py-1.5 text-xs font-medium text-red-600 dark:text-red-400"
              >
                <Square className="h-3 w-3" />
                <span>Durdur</span>
              </button>
            )}
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  stopTtsPlayback();
                  setMessages([]);
                }}
                aria-label="Sohbeti temizle"
                className="rounded-lg border border-[var(--line)] p-1.5 text-[var(--muted)] hover:text-red-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10">
              <div className="flex items-center -space-x-2 mb-4">
                <AvatarImage src={ownerAvatar} alt={myAssistant.name} fallbackText={myAssistant.name.slice(0, 2).toUpperCase()} sizeClass="h-10 w-10 ring-2 ring-[var(--surface)]" />
                <AvatarImage src={partnerAvatar} alt={partnerAssistant.name} fallbackText={partnerAssistant.name.slice(0, 2).toUpperCase()} sizeClass="h-10 w-10 ring-2 ring-[var(--surface)]" />
              </div>
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                {mode === 'partner'
                  ? `${partnerAssistant.name} ile doğrudan iletişim`
                  : `${myAssistant.name} ve ${partnerAssistant.name} ortak tartışma`}
              </h3>
              <p className="mt-1.5 max-w-md text-xs text-[var(--muted)] leading-relaxed">
                {mode === 'partner'
                  ? `${partnerFirstName}'in kişisel dijital asistanı ${partnerAssistant.name} ile yazılı veya sesli konuşabilirsin. Yalnızca 1. Katman ortak proje bilgileri kullanılır.`
                  : `Bir konu veya karar başlığı gir; iki kişisel asistan kendi karakterleri (Soul) ve farklı ses tonlarıyla sırayla fikir alışverişi yapsın.`}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {(mode === 'partner'
                  ? [
                      `${partnerFirstName}'in bakış açısıyla öncelik sırası ne olmalı?`,
                      'Bu projedeki en kritik riskleri kısa özetle.',
                    ]
                  : [
                      'Yeni sürüm için öncelik: hız mı mimari sağlamlık mı?',
                      'Kullanıcı akışını sadeleştirmek için 3 ortak öneri üretin.',
                    ]
                ).map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setInput(sample)}
                    className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)] transition-colors"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.senderType === 'human';
              const isDev2Voice = msg.voice === dev2Assistant.voice && msg.senderName.includes(dev2Assistant.name);
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] font-medium text-[var(--muted)]">
                    <MessageSquare className="h-3 w-3" aria-hidden="true" />
                    <span>{msg.senderName}</span>
                    {!isUser && msg.voice && (
                      <span className="opacity-75">· {msg.voice}</span>
                    )}
                  </div>
                  <div
                    className={`max-w-[88%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                      isUser
                        ? 'bg-[var(--ink)] text-[var(--bg)]'
                        : isDev2Voice
                        ? 'bg-[var(--surface-2)] border border-[var(--accent)]/30 text-[var(--ink)]'
                        : 'bg-[var(--surface-2)] border border-[var(--line)] text-[var(--ink)]'
                    }`}
                  >
                    {msg.text}
                  </div>
                  {!isUser && (
                    <div className="mt-1 px-1">
                      <button
                        type="button"
                        onClick={() => toggleSpeakSingle(msg)}
                        className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
                      >
                        {speakingId === msg.id ? (
                          <>
                            <Square className="h-3 w-3" />
                            <span>Durdur</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3 w-3" />
                            <span>Sesli dinle ({msg.voice || 'Kore'})</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
          {sending && (
            <div className="text-xs text-[var(--muted)] px-1">
              {mode === 'partner'
                ? `${partnerAssistant.name} yanıtını hazırlıyor...`
                : `${myAssistant.name} ve ${partnerAssistant.name} kendi aralarında tartışıyor...`}
            </div>
          )}
          <div ref={listEndRef} />
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mx-5 mb-2 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300"
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="border-t border-[var(--line)] p-4 flex items-center gap-2">
          <button
            type="button"
            onClick={toggleDictation}
            aria-label={isDictating ? 'Sesli yazımı durdur' : 'Sesle yaz'}
            className={`h-11 w-11 shrink-0 rounded-lg border flex items-center justify-center transition-colors ${
              isDictating
                ? 'bg-red-600 border-red-600 text-white'
                : 'border-[var(--line)] text-[var(--ink-2)] hover:bg-[var(--surface-2)]'
            }`}
          >
            {isDictating ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              isDictating
                ? 'Dinleniyor... Konuşmanız metne aktarılacak.'
                : mode === 'partner'
                ? `${partnerAssistant.name} (${partnerFirstName}) asistanına soru sor...`
                : `${myAssistant.name} ve ${partnerAssistant.name} için tartışma konusu yaz...`
            }
            className="flex-1 min-w-0 h-11 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3.5 text-sm text-[var(--ink)]"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="h-11 px-4 shrink-0 rounded-lg bg-[var(--ink)] text-[var(--bg)] text-sm font-medium inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-45"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">{mode === 'partner' ? 'Sor' : 'Başlat'}</span>
          </button>
        </form>
      </section>

      <aside className="xl:col-span-4 space-y-4">
        <div className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-5 space-y-4">
          <div className="flex items-start gap-2.5 text-xs text-[var(--ink-2)]">
            <ShieldCheck className="h-4 w-4 text-[var(--accent)] shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              Ortak alandaki asistan iletişimlerinde yalnızca <strong>1. Katman ortak proje bilgileri</strong> ve asistanların açık kimlik/Soul tanımları kullanılır. 2. Katman özel notlar ve kişisel sohbetler paylaşılmaz.
            </p>
          </div>
        </div>

        {[
          { label: `Senin Asistanın (${ownerFirstName})`, profile: myAssistant, avatar: ownerAvatar },
          { label: `Ortağın Asistanı (${partnerFirstName})`, profile: partnerAssistant, avatar: partnerAvatar },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-5 space-y-3"
          >
            <div className="flex items-center gap-3">
              <AvatarImage
                src={card.avatar}
                alt={card.profile.name}
                fallbackText={card.profile.name.slice(0, 2).toUpperCase()}
                sizeClass="h-10 w-10"
              />
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[var(--accent)]">{card.label}</div>
                <div className="text-sm font-semibold text-[var(--ink)] truncate">{card.profile.name}</div>
                {card.profile.role && (
                  <div className="text-xs text-[var(--muted)] truncate">{card.profile.role}</div>
                )}
              </div>
            </div>
            {card.profile.soul && (
              <p className="text-xs text-[var(--ink-2)] leading-relaxed line-clamp-3">
                {card.profile.soul}
              </p>
            )}
            <div className="text-[11px] text-[var(--muted)] border-t border-[var(--line)] pt-2.5 flex items-center gap-1.5">
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ses: {renderVoiceLabel(card.profile.voice)}</span>
            </div>
          </div>
        ))}
      </aside>
    </div>
  );
};
