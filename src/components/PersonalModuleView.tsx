import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FileText,
  FolderKanban,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Mic,
  NotebookPen,
  Paperclip,
  PenTool,
  Plus,
  Power,
  SearchCheck,
  Send,
  Share2,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AVATAR_DEV1,
  AVATAR_DEV2,
  STAGE_STATUS_LABELS,
  type AssigneeKey,
  type AssistantAttachment,
  type DevKey,
  type DiagramRecord,
  type MemoryEntry,
  type NoteRecord,
  type PersonalAssistantAction,
  type PersonalAssistantMessage,
  type PersonalResearchMode,
  type ProjectRecord,
  type ReminderRecord,
  type StageStatus,
  type VisibilityScope,
  type WorkspaceSettings,
} from '../types';
import {
  buildPersonalModuleScope,
  buildSharedMemoryLayerContext,
} from '../utils/personalModuleHelpers';
import { formatRelativeTurkishTime } from '../utils/deskHelpers';
import { formatTurkishShortDate } from '../utils/projectMetrics';
import {
  ATTACHMENT_FILE_ACCEPT,
  formatAttachmentSize,
  readFilesToAttachments,
  type ClientAttachmentDraft,
} from '../utils/attachmentHelpers';
import {
  formatRecordingClock,
  pickRecorderMimeType,
  stripMarkdownForSpeech,
  VOICE_OPTIONS,
} from '../utils/voiceHelpers';
import {
  ALLOWED_ASSISTANT_VOICES,
  ASSISTANT_PROFILE_LIMITS,
  getAssistantProfile,
  VOICE_STYLE_LABELS,
} from '../utils/assistantProfileHelpers';
import { authFetch } from '../lib/firebase';
import { AvatarImage } from './AvatarImage';
import { ConfirmDialog } from './ConfirmDialog';
import { VoiceNotePlayer } from './VoiceNotePlayer';
import { VoicePreviewButton } from './VoicePreviewButton';
import { VoiceNoteRecorder } from './VoiceNoteRecorder';

interface PersonalModuleViewProps {
  devKey: DevKey;
  isAuthenticated?: boolean;
  projects: ProjectRecord[];
  notes: NoteRecord[];
  diagrams: DiagramRecord[];
  memories: MemoryEntry[];
  reminders: ReminderRecord[];
  settings: WorkspaceSettings;
  messages: PersonalAssistantMessage[];
  sharedDeskCount: number;
  assistantEnabled: boolean;
  onToggleAssistantEnabled: (enabled: boolean) => void;
  onChangeVoice?: (voice: string) => void;
  onUpdateAssistantProfile?: (
    devKey: DevKey,
    profile: { name: string; role: string; soul: string; voice: string }
  ) => void;
  onSendMessage: (
    devKey: DevKey,
    text: string,
    inputMode?: 'text' | 'voice',
    researchMode?: PersonalResearchMode,
    attachments?: AssistantAttachment[]
  ) => Promise<PersonalAssistantMessage | void>;
  onConvertResearchToProject?: (title: string, content: string) => Promise<void>;
  onConvertResearchToDiagram?: (title: string, content: string) => Promise<void>;
  onClearHistory: (devKey: DevKey) => void;
  onApplyAction: (devKey: DevKey, messageId: string, action: PersonalAssistantAction) => void;
  onAddPersonalNote: (
    devKey: DevKey,
    title: string,
    content: string,
    audio?: { audioDataUrl?: string; audioDurationSec?: number }
  ) => void;
  onUpdateNote: (id: number, patch: { title?: string; content?: string; scope?: 'personal' | 'shared' | 'project' }) => void;
  onDeleteNote: (id: number) => void;
  onAddPersonalReminder: (payload: {
    projectId: number | null;
    stageId: number | null;
    assignee: AssigneeKey;
    visibility: VisibilityScope;
    title: string;
    dueDate: string;
  }) => void;
  onToggleReminder: (reminderId: number, completed: boolean) => void;
  onDeleteReminder: (id: number) => void;
  onUpdateStageStatus: (stageId: number, projectId: number, status: StageStatus) => void;
  onOpenProjectInShared: (projectId: number) => void;
  onBackToSharedOffice: () => void;
}

const REFERENCE_ISO = '2026-12-19T12:00:00Z';
const VOICE_CHAT_MODE_KEY = 'tezgah_personal_voice_chat_v1';

export const PersonalModuleView: React.FC<PersonalModuleViewProps> = ({
  devKey,
  isAuthenticated = false,
  projects,
  notes,
  diagrams,
  memories,
  reminders,
  settings,
  messages,
  sharedDeskCount,
  assistantEnabled,
  onToggleAssistantEnabled,
  onChangeVoice,
  onUpdateAssistantProfile,
  onSendMessage,
  onConvertResearchToProject,
  onConvertResearchToDiagram,
  onClearHistory,
  onApplyAction,
  onAddPersonalNote,
  onUpdateNote,
  onDeleteNote,
  onAddPersonalReminder,
  onToggleReminder,
  onDeleteReminder,
  onUpdateStageStatus,
  onOpenProjectInShared,
  onBackToSharedOffice,
}) => {
  const scope = useMemo(
    () => buildPersonalModuleScope(devKey, settings, projects, notes, reminders),
    [devKey, settings, projects, notes, reminders]
  );

  const sharedLayer1 = useMemo(
    () => buildSharedMemoryLayerContext(projects, notes, diagrams, memories),
    [projects, notes, diagrams, memories]
  );

  const [prompt, setPrompt] = useState('');
  const [researchMode, setResearchMode] = useState<PersonalResearchMode>('chat');
  const [sending, setSending] = useState(false);
  const [sendingMode, setSendingMode] = useState<PersonalResearchMode>('chat');
  const [researchStepIdx, setResearchStepIdx] = useState(0);
  const [chatError, setChatError] = useState('');
  const [attachments, setAttachments] = useState<ClientAttachmentDraft[]>([]);
  const [convertingState, setConvertingState] = useState<{ msgId: string; kind: 'project' | 'diagram' } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const myAssistant = useMemo(() => getAssistantProfile(settings, devKey), [settings, devKey]);
  const [soulEditorOpen, setSoulEditorOpen] = useState(false);
  const [soulName, setSoulName] = useState(myAssistant.name);
  const [soulRole, setSoulRole] = useState(myAssistant.role);
  const [soulText, setSoulText] = useState(myAssistant.soul);
  const [soulVoice, setSoulVoice] = useState(myAssistant.voice);

  useEffect(() => {
    setSoulName(myAssistant.name);
    setSoulRole(myAssistant.role);
    setSoulText(myAssistant.soul);
    setSoulVoice(myAssistant.voice);
  }, [myAssistant.name, myAssistant.role, myAssistant.soul, myAssistant.voice]);

  // Voice interaction state (Gemini Transcribe + Gemini TTS)
  const [voiceChatMode, setVoiceChatMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(VOICE_CHAT_MODE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioLevels, setAudioLevels] = useState<number[]>([0.22, 0.35, 0.28, 0.4, 0.24]);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [loadingTtsId, setLoadingTtsId] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelRecordingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const levelRafRef = useRef<number | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);

  // Personal note composer & inline editor
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');

  // Personal reminder composer
  const [remTitle, setRemTitle] = useState('');
  const [remDue, setRemDue] = useState('2026-12-22');

  // Confirm modal
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    onConfirm: () => void;
  } | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);

  const avatar =
    devKey === 'dev1'
      ? settings.dev1AvatarUrl || AVATAR_DEV1
      : settings.dev2AvatarUrl || AVATAR_DEV2;
  const accentBg = devKey === 'dev1' ? 'bg-[var(--accent)]/12 text-[var(--accent)]' : 'bg-[#5f8d68]/15 text-[#3f6e49] dark:text-[#98c8a0]';

  const quickPrompts =
    researchMode === 'web_search'
      ? [
          'PostgreSQL 17 ve Drizzle ORM için güncel performans önerilerini webde ara',
          'Gemini API güncel fiyatlandırma ve Flash / Pro farklarını araştır',
          'WebRTC ekran paylaşımı gecikme azaltma en iyi uygulamalarını bul',
          'Türkiye yazılım ve yapay zeka geliştirici trendleri 2026 özeti çıkar',
        ]
      : researchMode === 'deep_research'
      ? [
          'Çok oyunculu / gerçek zamanlı web uygulamaları için WebRTC vs LiveKit vs Cloudflare Calls kapsamlı karşılaştırma raporu hazırla',
          'SaaS ürünümüz için fiyatlandırma modeli, ücretsiz katman ve dönüşüm stratejileri üzerine derin araştırma yap',
          'Büyük ölçekli React + Node.js uygulamalarında bellek, önbellek ve veritabanı optimizasyonu derin analiz raporu',
          'Yapay zeka destekli ekip verimlilik araçları pazar analizi ve farklılaşma fırsatları raporu',
        ]
      : [
          'Ortak projeler ve diyagramlar ışığında bugünkü önceliklerimi özetle',
          'Ortak masadaki son not ve diyagramlardan bana düşen aksiyonları çıkar',
          `${scope.partnerName} ile paylaşmak üzere ortak masaya bir toplantı taslağı hazırla`,
          'Kişisel notlarımı ve yaklaşan hatırlatmalarımı kısa bir plana dönüştür',
        ];

  const stopAudioPlayback = useCallback(() => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.currentTime = 0;
      activeAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMsgId(null);
    setLoadingTtsId(null);
  }, []);

  const cleanupRecordingResources = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (levelRafRef.current !== null) {
      cancelAnimationFrame(levelRafRef.current);
      levelRafRef.current = null;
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
    setRecordingSeconds(0);
    setAudioLevels([0.22, 0.35, 0.28, 0.4, 0.24]);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(VOICE_CHAT_MODE_KEY, String(voiceChatMode));
    } catch {
      // Ignore storage quota issues
    }
  }, [voiceChatMode]);

  useEffect(() => {
    if (!assistantEnabled) {
      cancelRecordingRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore stop errors
        }
      }
      cleanupRecordingResources();
      stopAudioPlayback();
    }
  }, [assistantEnabled, cleanupRecordingResources, stopAudioPlayback]);

  useEffect(() => {
    return () => {
      cancelRecordingRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore stop errors
        }
      }
      cleanupRecordingResources();
      stopAudioPlayback();
    };
  }, [cleanupRecordingResources, stopAudioPlayback]);

  const speakAssistantReply = useCallback(
    async (msgId: string, rawText: string) => {
      if (!assistantEnabled) return;
      if (speakingMsgId === msgId || loadingTtsId === msgId) {
        stopAudioPlayback();
        return;
      }

      stopAudioPlayback();
      const speechText = stripMarkdownForSpeech(rawText, 1200);
      if (!speechText) return;

      setChatError('');
      setLoadingTtsId(msgId);
      try {
        const body = JSON.stringify({
          text: speechText,
          voice: myAssistant.voice || settings.activeVoice || 'Kore',
          source: 'personal',
          assistantEnabled,
        });
        const resp = isAuthenticated
          ? await authFetch('/api/assistant/tts', { method: 'POST', body })
          : await fetch('/api/assistant/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body,
            });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || 'Seslendirme başarısız oldu.');
        }

        const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
        activeAudioRef.current = audio;
        setLoadingTtsId(null);
        setSpeakingMsgId(msgId);
        audio.onended = () => {
          if (activeAudioRef.current === audio) activeAudioRef.current = null;
          setSpeakingMsgId(null);
        };
        audio.onerror = () => {
          if (activeAudioRef.current === audio) activeAudioRef.current = null;
          setSpeakingMsgId(null);
        };
        await audio.play();
      } catch (err) {
        setLoadingTtsId(null);
        // Clean browser TTS fallback if Gemini audio playback is blocked or unavailable
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          try {
            window.speechSynthesis.cancel();
            const utter = new SpeechSynthesisUtterance(speechText);
            utter.lang = 'tr-TR';
            utter.onstart = () => setSpeakingMsgId(msgId);
            utter.onend = () => setSpeakingMsgId(null);
            utter.onerror = () => setSpeakingMsgId(null);
            window.speechSynthesis.speak(utter);
            return;
          } catch {
            // Fall through to error display
          }
        }
        setSpeakingMsgId(null);
        setChatError(err instanceof Error ? err.message : 'Sesli yanıt oynatılamadı.');
      }
    },
    [assistantEnabled, isAuthenticated, loadingTtsId, settings.activeVoice, speakingMsgId, stopAudioPlayback]
  );

  useEffect(() => {
    if (!sending || sendingMode !== 'deep_research') {
      setResearchStepIdx(0);
      return;
    }
    setResearchStepIdx(0);
    const t1 = window.setTimeout(() => setResearchStepIdx(1), 2800);
    const t2 = window.setTimeout(() => setResearchStepIdx(2), 9500);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [sending, sendingMode]);

  const handleFilesSelected = async (files: FileList | File[]) => {
    if (!files.length) return;
    const { attachments: added, errors } = await readFilesToAttachments(files, attachments.length);
    if (errors.length > 0) setChatError(errors[0]);
    else setChatError('');
    if (added.length > 0) {
      setAttachments((prev) => [...prev, ...added]);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedFiles = Array.from(e.clipboardData?.files ?? []);
    if (pastedFiles.length > 0) {
      e.preventDefault();
      await handleFilesSelected(pastedFiles);
    }
  };

  const handleSubmitPrompt = async (
    textToSend?: string,
    inputMode: 'text' | 'voice' = 'text',
    shouldAutoSpeak = false
  ) => {
    const clean = (textToSend ?? prompt).trim();
    const activeAttachments = textToSend ? [] : attachments;
    if ((!clean && activeAttachments.length === 0) || sending || !assistantEnabled) return;
    const finalMessage = clean || 'Ekli dosyayı analiz et ve önemli noktaları çıkar.';
    const payloadAttachments: AssistantAttachment[] = activeAttachments.map(({ previewDataUrl: _p, ...rest }) => rest);
    const modeToUse = researchMode;
    setChatError('');
    setSendingMode(modeToUse);
    setSending(true);
    if (!textToSend) {
      setPrompt('');
      setAttachments([]);
    }
    try {
      const assistantReply = await onSendMessage(devKey, finalMessage, inputMode, modeToUse, payloadAttachments);
      window.setTimeout(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 60);
      if (assistantReply && (shouldAutoSpeak || (inputMode === 'voice' && voiceChatMode))) {
        void speakAssistantReply(assistantReply.id, assistantReply.content);
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Dijital asistan şu an yanıt veremedi.');
    } finally {
      setSending(false);
    }
  };

  const handleConvertArtifact = async (msg: PersonalAssistantMessage, kind: 'project' | 'diagram') => {
    if (convertingState) return;
    const handler = kind === 'project' ? onConvertResearchToProject : onConvertResearchToDiagram;
    if (!handler) return;
    setChatError('');
    setConvertingState({ msgId: msg.id, kind });
    try {
      const firstLine = msg.content.split('\n').find((l) => l.trim().length > 4) || 'Araştırma Raporu';
      const title = firstLine.replace(/^#+\s*/, '').replace(/\*\*/g, '').slice(0, 120);
      await handler(title, msg.content);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Dönüştürme sırasında bir hata oluştu.');
    } finally {
      setConvertingState(null);
    }
  };

  const startVoiceRecording = async () => {
    if (!assistantEnabled || isTranscribing || sending) return;
    setChatError('');
    stopAudioPlayback();

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setChatError('Tarayıcınız mikrofon kaydını desteklemiyor. Yazılı sohbeti kullanabilirsiniz.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      cancelRecordingRef.current = false;

      const { recorderMimeType, apiMimeType } = pickRecorderMimeType();
      const recorder = recorderMimeType
        ? new MediaRecorder(stream, { mimeType: recorderMimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const wasCancelled = cancelRecordingRef.current;
        const collectedChunks = [...chunksRef.current];
        chunksRef.current = [];
        cleanupRecordingResources();

        if (wasCancelled) return;
        const blob = new Blob(collectedChunks, { type: apiMimeType });
        if (blob.size < 120) {
          setChatError('Kayıt çok kısa. Mikrofona dokunup en az 1 saniye konuşun.');
          return;
        }

        setIsTranscribing(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const res = typeof reader.result === 'string' ? reader.result : '';
              const comma = res.indexOf(',');
              resolve(comma >= 0 ? res.slice(comma + 1) : res);
            };
            reader.onerror = () => reject(new Error('Ses kaydı okunamadı.'));
            reader.readAsDataURL(blob);
          });

          const body = JSON.stringify({
            audioBase64: base64,
            mimeType: apiMimeType,
            source: 'personal',
            assistantEnabled,
          });
          const resp = isAuthenticated
            ? await authFetch('/api/assistant/transcribe', { method: 'POST', body })
            : await fetch('/api/assistant/transcribe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body,
              });
          const data = await resp.json();
          if (!resp.ok) {
            throw new Error(data.error || 'Ses kaydı yazıya dökülemedi.');
          }
          const transcript = typeof data.transcript === 'string' ? data.transcript.trim() : '';
          if (!transcript) {
            setChatError('Konuşma algılanamadı. Lütfen daha net konuşarak tekrar deneyin.');
            return;
          }

          if (voiceChatMode) {
            setIsTranscribing(false);
            await handleSubmitPrompt(transcript, 'voice', true);
            return;
          }
          setPrompt((prev) => (prev ? `${prev} ${transcript}` : transcript));
        } catch (err) {
          setChatError(err instanceof Error ? err.message : 'Ses çözümleme sırasında hata oluştu.');
        } finally {
          setIsTranscribing(false);
        }
      };

      // Live audio level meter using AudioContext + AnalyserNode
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          audioCtxRef.current = ctx;
          const freqData = new Uint8Array(analyser.frequencyBinCount);
          const sampleLevels = () => {
            analyser.getByteFrequencyData(freqData);
            const bars = [1, 3, 5, 8, 12].map((idx) => {
              const v = (freqData[idx] ?? 0) / 255;
              return Math.max(0.18, Math.min(1, v * 1.45));
            });
            setAudioLevels(bars);
            levelRafRef.current = requestAnimationFrame(sampleLevels);
          };
          levelRafRef.current = requestAnimationFrame(sampleLevels);
        }
      } catch {
        // Level meter is decorative; continue recording even if AudioContext fails
      }

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      cleanupRecordingResources();
      setChatError('Mikrofon izni verilmedi. İzin vererek veya yazılı olarak devam edebilirsiniz.');
    }
  };

  const finishVoiceRecording = () => {
    cancelRecordingRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecordingResources();
    }
  };

  const cancelVoiceRecording = () => {
    cancelRecordingRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecordingResources();
    }
  };

  const startEditNote = (note: NoteRecord) => {
    setEditingNoteId(note.id);
    setEditTitle(note.title);
    setEditContent(note.content);
  };

  const saveEditNote = (id: number) => {
    if (!editTitle.trim()) return;
    onUpdateNote(id, { title: editTitle.trim(), content: editContent.trim() });
    setEditingNoteId(null);
  };

  return (
    <div className="space-y-6">
      {/* Personal Module Editorial Header */}
      <section className="rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <AvatarImage
              src={avatar}
              alt={scope.personName}
              sizeClass="h-14 w-14 shrink-0"
              fallbackText={scope.personName[0] || '?'}
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-mono uppercase tracking-wider text-[var(--accent)]">
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  <span>YALNIZCA SANA ÖZEL KİŞİSEL MODÜL</span>
                </span>
              </div>
              <h1 className="font-head text-2xl sm:text-[26px] font-bold tracking-tight text-[var(--ink)] truncate">
                {scope.personName}
              </h1>
              <p className="text-xs sm:text-sm text-[var(--muted)] mt-0.5">
                {scope.personRole} · {scope.personalNotes.length} gizli not · {scope.openReminderCount} açık hatırlatma · {scope.openStageCount} aktif aşama
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={assistantEnabled}
              onClick={() => onToggleAssistantEnabled(!assistantEnabled)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                assistantEnabled
                  ? 'border-[#5f8d68]/45 bg-[#5f8d68]/14 text-[#2f5d38] dark:text-[#98c8a0]'
                  : 'border-[var(--line)] bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Power className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Asistan: {assistantEnabled ? 'Aktif (Açık)' : 'Pasif (Kapalı)'}</span>
            </button>
            <button
              type="button"
              onClick={onBackToSharedOffice}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-2)] transition-colors"
            >
              <FolderKanban className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
              <span>Ortak Stüdyoya Dön</span>
            </button>
          </div>
        </div>

        {/* Two-Layer Memory Architecture Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-[var(--line)]">
          <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2.5 flex items-start gap-2.5">
            <Layers className="h-4 w-4 text-[var(--accent)] mt-0.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-[11px] font-mono uppercase tracking-wide text-[var(--ink)] font-semibold">
                1. Katman · Ortak Hafıza (Eşitli)
              </div>
              <p className="text-[11.5px] text-[var(--muted)] mt-0.5 leading-snug">
                {sharedLayer1.sharedProjects.length} proje · {sharedLayer1.sharedNotes.length} ortak not · {sharedLayer1.sharedDiagrams.length} diyagram · {sharedLayer1.sharedMemories.length} karar ({scope.partnerName} ile ortak)
              </p>
            </div>
          </div>
          <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2.5 flex items-start gap-2.5">
            <Lock className="h-4 w-4 text-[#5f8d68] mt-0.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-[11px] font-mono uppercase tracking-wide text-[var(--ink)] font-semibold">
                2. Katman · Kişisel Asistan ({assistantEnabled ? 'Aktif' : 'Pasif'})
              </div>
              <p className="text-[11.5px] text-[var(--muted)] mt-0.5 leading-snug">
                Bireysel sohbetlerin, kişisel notların ve hatırlatmaların yalnızca sana görünür; {scope.partnerName} erişemez.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-Column Split: Left = Personal LLM Digital Assistant (Layer 2), Right = Personal Desk */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (7 cols): LLM-backed Personal Digital Assistant */}
        <section
          aria-label={`${scope.personName} Dijital Asistanı`}
          className="lg:col-span-7 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] flex flex-col overflow-hidden"
        >
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--line)] bg-[var(--surface-2)]/40">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${accentBg}`}>
                <Bot className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-[var(--ink)] truncate">
                  {myAssistant.name} · {myAssistant.role || '2. Katman Dijital Asistan'}
                </h2>
                <p className="text-[11px] text-[var(--muted)] truncate">
                  {assistantEnabled
                    ? `${scope.personName} özel alanı + ortak hafıza · Ses: ${myAssistant.voice}`
                    : 'Şu an pasif (kapalı) — kişisel notların ve ortak hafıza erişilebilir'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onUpdateAssistantProfile && (
                <button
                  type="button"
                  onClick={() => setSoulEditorOpen((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    soulEditorOpen
                      ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>Kimlik &amp; Soul</span>
                </button>
              )}
              {messages.length > 0 && assistantEnabled && (
                <button
                  type="button"
                  onClick={() =>
                    setConfirmState({
                      title: 'Kişisel sohbeti temizle?',
                      description: `${scope.personName} modülündeki asistan konuşma geçmişi sıfırlanacak. Kişisel notların ve hatırlatmaların silinmez.`,
                      onConfirm: () => {
                        onClearHistory(devKey);
                        setConfirmState(null);
                      },
                    })
                  }
                  className="text-[11px] font-medium text-[var(--muted)] hover:text-[var(--ink)] px-2 py-1 rounded-lg hover:bg-[var(--surface-2)]"
                >
                  Temizle
                </button>
              )}
              <button
                type="button"
                onClick={() => onToggleAssistantEnabled(!assistantEnabled)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  assistantEnabled
                    ? 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                    : 'border-[var(--wood-dark)]/45 bg-[var(--wood)]/25 text-[var(--ink)]'
                }`}
              >
                {assistantEnabled ? 'Pasife Al' : 'Aktif Et'}
              </button>
            </div>
          </div>

          {soulEditorOpen && onUpdateAssistantProfile && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onUpdateAssistantProfile(devKey, {
                  name: soulName.trim().slice(0, ASSISTANT_PROFILE_LIMITS.maxName) || myAssistant.name,
                  role: soulRole.trim().slice(0, ASSISTANT_PROFILE_LIMITS.maxRole),
                  soul: soulText.trim().slice(0, ASSISTANT_PROFILE_LIMITS.maxSoul),
                  voice: soulVoice,
                });
                setSoulEditorOpen(false);
              }}
              className="px-5 py-4 border-b border-[var(--line)] bg-[var(--surface-2)]/55 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-[var(--ink)]">
                  Asistan Kimliği, Davranış Biçimi &amp; Karakter (Soul)
                </div>
                <button
                  type="button"
                  onClick={() => setSoulEditorOpen(false)}
                  aria-label="Kimlik düzenleyiciyi kapat"
                  className="p-1 rounded-md text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label htmlFor="pm-soul-name" className="block text-[11px] font-medium text-[var(--muted)] mb-1">
                    Asistan Adı
                  </label>
                  <input
                    id="pm-soul-name"
                    maxLength={ASSISTANT_PROFILE_LIMITS.maxName}
                    value={soulName}
                    onChange={(e) => setSoulName(e.target.value)}
                    placeholder="Atlas / Nova..."
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--ink)]"
                  />
                </div>
                <div>
                  <label htmlFor="pm-soul-role" className="block text-[11px] font-medium text-[var(--muted)] mb-1">
                    Rol / Uzmanlık
                  </label>
                  <input
                    id="pm-soul-role"
                    maxLength={ASSISTANT_PROFILE_LIMITS.maxRole}
                    value={soulRole}
                    onChange={(e) => setSoulRole(e.target.value)}
                    placeholder="Sistem Mimarı..."
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--ink)]"
                  />
                </div>
                <div>
                  <label htmlFor="pm-soul-voice" className="block text-[11px] font-medium text-[var(--muted)] mb-1">
                    Ses Tonu
                  </label>
                  <div className="flex items-center gap-1.5">
                    <select
                      id="pm-soul-voice"
                      value={soulVoice}
                      onChange={(e) => setSoulVoice(e.target.value)}
                      className="flex-1 min-w-0 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                    >
                      {ALLOWED_ASSISTANT_VOICES.map((v) => (
                        <option key={v} value={v}>
                          {VOICE_STYLE_LABELS[v]}
                        </option>
                      ))}
                    </select>
                    <VoicePreviewButton
                      voice={soulVoice}
                      assistantName={soulName || myAssistant.name}
                      isAuthenticated={isAuthenticated}
                    />
                  </div>
                </div>
              </div>
              <div>
                <label htmlFor="pm-soul-text" className="block text-[11px] font-medium text-[var(--muted)] mb-1">
                  Karakter &amp; Davranış Kuralları (Soul)
                </label>
                <textarea
                  id="pm-soul-text"
                  rows={3}
                  maxLength={ASSISTANT_PROFILE_LIMITS.maxSoul}
                  value={soulText}
                  onChange={(e) => setSoulText(e.target.value)}
                  placeholder="Asistanının kişiliğini, konuşma üslubunu, karar ilkelerini ve davranış biçimini tarif et..."
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)] leading-relaxed"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSoulEditorOpen(false)}
                  className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[var(--ink)] px-3.5 py-1.5 text-xs font-semibold text-[var(--bg)] hover:opacity-90"
                >
                  Kaydet
                </button>
              </div>
            </form>
          )}

          {!assistantEnabled ? (
            <div className="p-8 sm:p-10 text-center space-y-4 bg-[var(--bg)]/55 min-h-[360px] flex flex-col items-center justify-center">
              <div className="h-12 w-12 rounded-2xl border border-[var(--line)] bg-[var(--surface)] flex items-center justify-center text-[var(--muted)]">
                <Power className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5 max-w-md">
                <h3 className="text-base font-bold text-[var(--ink)]">
                  2. Katman Kişisel Dijital Asistan Pasif (Kapalı)
                </h3>
                <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
                  Bireysel yapay zeka etkileşimi şu an kapalı. Kişisel notlarını, hatırlatmalarını ve sağdaki aşamalarını asistan olmadan sade şekilde yönetebilir; dilediğin an asistanı tekrar açabilirsin.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onToggleAssistantEnabled(true)}
                className="pro-btn pro-btn-primary h-10 px-5 text-xs"
              >
                <Power className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Dijital Asistanı Aktif Et</span>
              </button>
            </div>
          ) : (
            <>
              {/* Research & Voice Mode Control Bar */}
              <div
                aria-label="Araştırma ve sesli etkileşim ayarları"
                className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-b border-[var(--line)] bg-[var(--bg)]/80"
              >
                <div
                  role="tablist"
                  aria-label="Kişisel asistan çalışma modu"
                  className="inline-flex items-center rounded-lg border border-[var(--line)] bg-[var(--surface)] p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={researchMode === 'chat'}
                    onClick={() => setResearchMode('chat')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      researchMode === 'chat'
                        ? 'bg-[var(--ink)] text-[var(--bg)]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sohbet</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={researchMode === 'web_search'}
                    onClick={() => setResearchMode('web_search')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      researchMode === 'web_search'
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Web Arama</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={researchMode === 'deep_research'}
                    onClick={() => setResearchMode('deep_research')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      researchMode === 'deep_research'
                        ? 'bg-[#2563eb] text-white'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <SearchCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Derin Araştırma</span>
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={voiceChatMode}
                    title={
                      voiceChatMode
                        ? 'Konuştuğunda otomatik gönderir ve yanıtı sesli okur'
                        : 'Mikrofon metne döker, yanıtı isteğe bağlı dinlersin'
                    }
                    onClick={() => setVoiceChatMode((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      voiceChatMode
                        ? 'border-[var(--accent)]/45 bg-[var(--accent)]/12 text-[var(--accent)]'
                        : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {voiceChatMode ? (
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">Sesli: {voiceChatMode ? 'Açık' : 'Kapalı'}</span>
                  </button>
                  {speakingMsgId && (
                    <button
                      type="button"
                      onClick={stopAudioPlayback}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-300 hover:bg-red-500/20 whitespace-nowrap"
                    >
                      <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                      <span>Durdur</span>
                    </button>
                  )}
                  <label className="sr-only" htmlFor="personal-voice-select">
                    Asistan ses tonu
                  </label>
                  <select
                    id="personal-voice-select"
                    aria-label="Asistan ses tonu"
                    value={settings.activeVoice || 'Kore'}
                    onChange={(e) => onChangeVoice?.(e.target.value)}
                    className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-[11px] font-medium text-[var(--ink)] shrink-0"
                  >
                    {VOICE_OPTIONS.map((v) => (
                      <option key={v.id} value={v.id}>
                        Ses: {v.label} ({v.tone})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Chat Messages Thread */}
              <div className="p-4 sm:p-5 space-y-4 min-h-[340px] max-h-[540px] overflow-y-auto bg-[var(--bg)]/55">
                {messages.length === 0 ? (
                  <div className="space-y-4 py-4">
                    <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 space-y-1.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent)]">
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Özel 2. Katman Asistanın Hazır (Yazılı &amp; Sesli)</span>
                      </div>
                      <p className="text-sm text-[var(--ink-2)] leading-relaxed">
                        Merhaba {scope.personName}. <strong>1. Katman Ortak Hafıza</strong> üzerinden tüm ortak projeleri, ortak belgeleri ve diyagramları biliyorum; <strong>2. Katman</strong> sohbetimiz ise tamamen sana özel ve {scope.partnerName} tarafından görülemez. Alttaki mikrofona dokunup sesli de konuşabilirsin.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <div className="text-[11px] font-mono text-[var(--muted)] uppercase tracking-wide px-1">
                        Hızlı Komutlar
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {quickPrompts.map((qp) => (
                          <button
                            key={qp}
                            type="button"
                            disabled={sending}
                            onClick={() => handleSubmitPrompt(qp)}
                            className="text-left rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-xs text-[var(--ink-2)] hover:border-[var(--accent)]/60 hover:bg-[var(--surface-2)]/50 transition-colors disabled:opacity-50"
                          >
                            {qp}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isSpeaking = speakingMsgId === msg.id;
                    const isLoadingTts = loadingTtsId === msg.id;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                            msg.role === 'user'
                              ? 'bg-[var(--ink)] text-[var(--bg)]'
                              : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]'
                          }`}
                        >
                          {msg.role === 'assistant' &&
                            (msg.researchMode === 'web_search' || msg.researchMode === 'deep_research') && (
                              <div className="mb-2.5 pb-2 border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold">
                                <span
                                  className={`inline-flex items-center gap-1.5 ${
                                    msg.researchMode === 'deep_research'
                                      ? 'text-[#2563eb] dark:text-blue-400'
                                      : 'text-[var(--accent)]'
                                  }`}
                                >
                                  {msg.researchMode === 'deep_research' ? (
                                    <SearchCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                  ) : (
                                    <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                                  )}
                                  <span>
                                    {msg.researchMode === 'deep_research'
                                      ? 'Derin Araştırma Raporu'
                                      : 'Canlı Web Arama'}
                                  </span>
                                </span>
                                {msg.sources && msg.sources.length > 0 && (
                                  <span className="font-mono text-[var(--muted)] tabular-nums">
                                    {msg.sources.length} doğrulanmış kaynak
                                  </span>
                                )}
                              </div>
                            )}

                          {msg.role === 'assistant' &&
                            msg.researchAngles &&
                            msg.researchAngles.length > 0 && (
                              <div className="mb-3 rounded-xl border border-[var(--line)] bg-[var(--bg)]/70 p-2.5 space-y-1.5">
                                <div className="text-[10.5px] font-mono uppercase tracking-wide text-[var(--muted)]">
                                  Araştırılan Alt Başlıklar
                                </div>
                                <div className="space-y-1">
                                  {msg.researchAngles.map((item, idx) => (
                                    <div
                                      key={`${item.angle}-${idx}`}
                                      className="flex items-center justify-between gap-2 text-xs text-[var(--ink-2)]"
                                    >
                                      <span className="truncate">
                                        {idx + 1}. {item.angle}
                                      </span>
                                      <span className="font-mono text-[10.5px] text-[var(--muted)] shrink-0 tabular-nums">
                                        {item.sourceCount} kaynak
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                          {msg.role === 'user' && msg.attachments && msg.attachments.length > 0 && (
                            <div className="mb-2 flex flex-wrap gap-1.5">
                              {msg.attachments.map((att) => (
                                <span
                                  key={att.id}
                                  className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2 py-0.5 text-[11px] font-medium"
                                >
                                  {att.kind === 'image' ? (
                                    <ImageIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  ) : (
                                    <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  )}
                                  <span className="truncate max-w-[160px]">{att.name}</span>
                                </span>
                              ))}
                            </div>
                          )}

                          {msg.content}

                          {msg.role === 'assistant' && msg.sources && msg.sources.length > 0 && (
                            <div className="mt-3 pt-2.5 border-t border-[var(--line)] space-y-1.5">
                              <div className="text-[10.5px] font-mono uppercase tracking-wide text-[var(--muted)]">
                                Web Kaynakları ({msg.sources.length})
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {msg.sources.slice(0, 8).map((src) => (
                                  <a
                                    key={src.url}
                                    href={src.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="group flex items-start justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--bg)]/80 px-2.5 py-1.5 text-[11.5px] hover:border-[var(--accent)]/60 transition-colors"
                                  >
                                    <div className="min-w-0">
                                      <div className="font-medium text-[var(--ink)] group-hover:text-[var(--accent)] truncate">
                                        {src.title}
                                      </div>
                                      <div className="text-[10.5px] font-mono text-[var(--muted)] truncate">
                                        {src.domain}
                                      </div>
                                    </div>
                                    <ExternalLink
                                      className="h-3 w-3 text-[var(--muted)] group-hover:text-[var(--accent)] shrink-0 mt-0.5"
                                      aria-hidden="true"
                                    />
                                  </a>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Message meta + per-message voice playback */}
                        <div className="mt-1 flex items-center gap-2 px-1 text-[11px] text-[var(--muted)]">
                          {msg.role === 'user' && msg.inputMode === 'voice' && (
                            <span className="inline-flex items-center gap-1 text-[var(--accent)] font-medium">
                              <Mic className="h-3 w-3" aria-hidden="true" />
                              <span>Sesli</span>
                            </span>
                          )}
                          {msg.role === 'assistant' && (
                            <button
                              type="button"
                              onClick={() => speakAssistantReply(msg.id, msg.content)}
                              aria-label={isSpeaking ? 'Sesli okumayı durdur' : 'Yanıtı sesli dinle'}
                              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium transition-colors ${
                                isSpeaking
                                  ? 'text-red-600 dark:text-red-400 bg-red-500/10'
                                  : 'text-[var(--accent)] hover:bg-[var(--accent)]/10'
                              }`}
                            >
                              {isLoadingTts ? (
                                <>
                                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                  <span>Ses hazırlanıyor...</span>
                                </>
                              ) : isSpeaking ? (
                                <>
                                  <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                                  <span>Durdur</span>
                                </>
                              ) : (
                                <>
                                  <Volume2 className="h-3 w-3" aria-hidden="true" />
                                  <span>Sesli Dinle</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>

                        {msg.role === 'assistant' &&
                          ((msg.actions && msg.actions.length > 0) ||
                            msg.researchMode === 'web_search' ||
                            msg.researchMode === 'deep_research') && (
                          <div className="mt-2 flex flex-wrap gap-2 max-w-[92%]">
                            {(msg.actions ?? []).map((act) => (
                              <button
                                key={act.id}
                                type="button"
                                disabled={act.applied}
                                onClick={() => onApplyAction(devKey, msg.id, act)}
                                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                                  act.applied
                                    ? 'border-[#5f8d68]/40 bg-[#5f8d68]/12 text-[#3f6e49] dark:text-[#98c8a0]'
                                    : 'border-[var(--wood-dark)]/45 bg-[var(--wood)]/25 text-[var(--ink)] hover:bg-[var(--wood)]/40'
                                }`}
                              >
                                {act.applied ? (
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : act.type === 'draft_to_shared_desk' ? (
                                  <Share2 className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                                ) : act.type === 'add_personal_reminder' ? (
                                  <Bell className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                                ) : (
                                  <NotebookPen className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                                )}
                                <span>{act.applied ? `Uygulandı: ${act.title}` : `${act.label}: ${act.title}`}</span>
                              </button>
                            ))}

                            {(msg.researchMode === 'web_search' || msg.researchMode === 'deep_research') &&
                              onConvertResearchToProject && (
                                <button
                                  type="button"
                                  disabled={convertingState !== null}
                                  onClick={() => void handleConvertArtifact(msg, 'project')}
                                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/20 transition-colors disabled:opacity-50"
                                >
                                  {convertingState?.msgId === msg.id && convertingState.kind === 'project' ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <FolderKanban className="h-3.5 w-3.5" aria-hidden="true" />
                                  )}
                                  <span>
                                    {convertingState?.msgId === msg.id && convertingState.kind === 'project'
                                      ? 'Proje Planı Oluşturuluyor...'
                                      : 'Proje Planına Dönüştür'}
                                  </span>
                                </button>
                              )}

                            {(msg.researchMode === 'web_search' || msg.researchMode === 'deep_research') &&
                              onConvertResearchToDiagram && (
                                <button
                                  type="button"
                                  disabled={convertingState !== null}
                                  onClick={() => void handleConvertArtifact(msg, 'diagram')}
                                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#2563eb]/35 bg-[#2563eb]/10 px-3 py-1.5 text-xs font-semibold text-[#2563eb] dark:text-blue-400 hover:bg-[#2563eb]/20 transition-colors disabled:opacity-50"
                                >
                                  {convertingState?.msgId === msg.id && convertingState.kind === 'diagram' ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
                                  )}
                                  <span>
                                    {convertingState?.msgId === msg.id && convertingState.kind === 'diagram'
                                      ? 'Diyagram Çiziliyor...'
                                      : 'Diyagrama Dönüştür'}
                                  </span>
                                </button>
                              )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}

                {isTranscribing && (
                  <div className="flex items-end justify-end">
                    <div className="inline-flex items-center gap-2 rounded-2xl border border-[var(--accent)]/35 bg-[var(--accent)]/10 px-4 py-2.5 text-xs font-medium text-[var(--accent)]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>Ses kaydın Türkçe yazıya dökülüyor...</span>
                    </div>
                  </div>
                )}

                {sending && (
                  <div className="flex items-start">
                    <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-xs text-[var(--ink-2)] space-y-2 max-w-[92%]">
                      <div className="flex items-center gap-2 font-medium">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)] shrink-0" aria-hidden="true" />
                        <span>
                          {sendingMode === 'deep_research'
                            ? 'Derin Araştırma yürütülüyor...'
                            : sendingMode === 'web_search'
                            ? 'Google Web Arama yapılıyor ve kaynaklar doğrulanıyor...'
                            : 'Dijital asistan ortak hafıza ve kişisel bağlamını değerlendiriyor...'}
                        </span>
                      </div>
                      {sendingMode === 'deep_research' && (
                        <div className="space-y-1 pl-5 text-[11px] text-[var(--muted)]">
                          <div className={researchStepIdx >= 0 ? 'text-[var(--ink)] font-medium' : ''}>
                            {researchStepIdx > 0 ? '✓' : '•'} 1/3 Araştırma planı ve alt sorgular oluşturuluyor
                          </div>
                          <div className={researchStepIdx >= 1 ? 'text-[var(--ink)] font-medium' : ''}>
                            {researchStepIdx > 1 ? '✓' : '•'} 2/3 Çoklu Google web kaynakları paralel taranıyor
                          </div>
                          <div className={researchStepIdx >= 2 ? 'text-[var(--ink)] font-medium' : ''}>
                            • 3/3 Bulgular kapsamlı raporda sentezleniyor
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {chatError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
                  >
                    {chatError}
                  </div>
                )}

                <div ref={chatEndRef} />
              </div>

              {/* Prompt & Voice Composer */}
              {isRecording ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="border-t border-[var(--accent)]/40 bg-[var(--accent)]/10 p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="relative flex h-3 w-3 shrink-0">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--accent)] opacity-75" />
                      <span className="relative inline-flex rounded-full h-3 w-3 bg-[var(--accent)]" />
                    </span>
                    <div className="flex items-end gap-1 h-5 shrink-0" aria-hidden="true">
                      {audioLevels.map((lvl, idx) => (
                        <span
                          key={idx}
                          className="w-1 rounded-full bg-[var(--accent)] transition-all duration-75"
                          style={{ height: `${Math.round(lvl * 20)}px` }}
                        />
                      ))}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--ink)] truncate">
                        Dinleniyor · {formatRecordingClock(recordingSeconds)}
                      </div>
                      <div className="text-[10.5px] text-[var(--muted)] truncate">
                        {voiceChatMode
                          ? 'Bitirdiğinde asistana gönderilip sesli yanıtlanacak'
                          : 'Bitirdiğinde metin kutusuna yazılacak'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={cancelVoiceRecording}
                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 h-9 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>İptal</span>
                    </button>
                    <button
                      type="button"
                      onClick={finishVoiceRecording}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] text-white px-3.5 h-9 text-xs font-semibold hover:opacity-90"
                    >
                      <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                      <span>{voiceChatMode ? 'Gönder' : 'Metne Dök'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSubmitPrompt();
                  }}
                  className="border-t border-[var(--line)] bg-[var(--surface)] p-3.5 space-y-2.5"
                >
                  {attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {attachments.map((att) => (
                        <div
                          key={att.id}
                          className="inline-flex items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)] max-w-[220px]"
                        >
                          {att.kind === 'image' && att.previewDataUrl ? (
                            <img
                              src={att.previewDataUrl}
                              alt={att.name}
                              className="h-6 w-6 rounded object-cover shrink-0"
                            />
                          ) : att.kind === 'image' ? (
                            <ImageIcon className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
                          )}
                          <div className="min-w-0">
                            <div className="truncate font-medium">{att.name}</div>
                            <div className="text-[10px] text-[var(--muted)] tabular-nums">{formatAttachmentSize(att.sizeBytes)}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                            aria-label={`${att.name} dosyasını kaldır`}
                            className="text-[var(--muted)] hover:text-[var(--ink)] shrink-0"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-end gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept={ATTACHMENT_FILE_ACCEPT}
                      onChange={(e) => {
                        if (e.target.files) void handleFilesSelected(e.target.files);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={sending || isTranscribing || attachments.length >= 4}
                      aria-label="Dosya, PDF, kod veya ekran görüntüsü ekle"
                      title="Dosya, PDF, kod veya ekran görüntüsü ekle"
                      className="h-11 w-11 shrink-0 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-[var(--ink-2)] hover:border-[var(--accent)]/60 hover:text-[var(--accent)] flex items-center justify-center transition-colors disabled:opacity-50"
                    >
                      <Paperclip className="h-4.5 w-4.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={startVoiceRecording}
                      disabled={isTranscribing || sending}
                      aria-label="Sesli konuşmayı başlat"
                      title="Sesli konuş"
                      className="h-11 w-11 shrink-0 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-[var(--accent)] hover:border-[var(--accent)]/60 hover:bg-[var(--accent)]/10 flex items-center justify-center transition-colors disabled:opacity-50"
                    >
                      {isTranscribing ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Mic className="h-4.5 w-4.5" aria-hidden="true" />
                      )}
                    </button>
                    <textarea
                      rows={2}
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      onPaste={(e) => void handlePaste(e)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSubmitPrompt();
                        }
                      }}
                      placeholder={
                        isTranscribing
                          ? 'Ses kaydın yazıya dökülüyor...'
                          : researchMode === 'web_search'
                          ? 'Webde güncel bir konu, doküman, fiyat veya haber ara...'
                          : researchMode === 'deep_research'
                          ? 'Derinlemesine araştırılıp raporlanacak konuyu yaz...'
                          : `${scope.personName} dijital asistanına yaz, dosya ekle veya ekran görüntüsü yapıştır (Ctrl+V)...`
                      }
                      aria-label="Kişisel dijital asistana mesaj yaz"
                      className="flex-1 resize-none rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[var(--accent)]"
                    />
                    <button
                      type="submit"
                      disabled={(!prompt.trim() && attachments.length === 0) || sending || isTranscribing}
                      aria-label="Mesajı gönder"
                      className="pro-btn pro-btn-primary h-11 px-4 text-xs shrink-0 disabled:opacity-50"
                    >
                      {researchMode === 'web_search' ? (
                        <Globe className="h-4 w-4" aria-hidden="true" />
                      ) : researchMode === 'deep_research' ? (
                        <SearchCheck className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Send className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span className="hidden sm:inline">
                        {researchMode === 'web_search'
                          ? 'Ara'
                          : researchMode === 'deep_research'
                          ? 'Derin Araştır'
                          : 'Gönder'}
                      </span>
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </section>

        {/* RIGHT COLUMN (5 cols): Personal Desk (Notes, Reminders, Assigned Stages) */}
        <div className="lg:col-span-5 space-y-5">
          {/* 1. Personal Notes Card */}
          <section className="rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <NotebookPen className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                <h2 className="text-sm font-bold text-[var(--ink)]">Kişisel Notlar</h2>
              </div>
              <span className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                {scope.personalNotes.length} kayıt
              </span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!noteTitle.trim()) return;
                onAddPersonalNote(devKey, noteTitle.trim(), noteContent.trim());
                setNoteTitle('');
                setNoteContent('');
              }}
              className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3.5 space-y-2"
            >
              <input
                type="text"
                required
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Yeni kişisel not başlığı..."
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
              />
              <textarea
                rows={2}
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                placeholder="Sadece senin masanda duracak not..."
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
              />
              <div className="flex justify-end">
                <button type="submit" className="pro-btn pro-btn-primary h-8 px-3.5 text-xs">
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Not Ekle</span>
                </button>
              </div>
            </form>

            <VoiceNoteRecorder
              compact
              triggerLabel="Kişisel Sesli Not Kaydet"
              isAuthenticated={isAuthenticated}
              onSaveVoiceNote={(payload) =>
                onAddPersonalNote(devKey, payload.title, payload.content, {
                  audioDataUrl: payload.audioDataUrl,
                  audioDurationSec: payload.audioDurationSec,
                })
              }
            />

            <div className="space-y-2.5">
              {scope.personalNotes.length === 0 ? (
                <p className="text-xs text-[var(--muted)] text-center py-4">
                  Henüz kişisel not eklenmemiş.
                </p>
              ) : (
                scope.personalNotes.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3.5 space-y-2"
                  >
                    {editingNoteId === n.id ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)]"
                        />
                        <textarea
                          rows={3}
                          value={editContent}
                          onChange={(e) => setEditContent(e.target.value)}
                          className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingNoteId(null)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] px-2.5 py-1 text-[11px] text-[var(--muted)]"
                          >
                            <X className="h-3 w-3" />
                            <span>Vazgeç</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => saveEditNote(n.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[var(--ink)] text-[var(--bg)] px-2.5 py-1 text-[11px] font-semibold"
                          >
                            <Check className="h-3 w-3" />
                            <span>Kaydet</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[var(--ink)]">{n.title}</div>
                            <div className="text-[10px] text-[var(--muted)]">
                              {formatRelativeTurkishTime(n.updatedAt, REFERENCE_ISO)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              title="Düzenle"
                              aria-label={`${n.title} notunu düzenle`}
                              onClick={() => startEditNote(n)}
                              className="p-1 text-[var(--muted)] hover:text-[var(--ink)] rounded"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Ortak Masaya Taşı"
                              aria-label={`${n.title} notunu ortak masaya taşı`}
                              onClick={() => onUpdateNote(n.id, { scope: 'shared' })}
                              className="p-1 text-[var(--muted)] hover:text-[var(--accent)] rounded"
                            >
                              <Share2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Sil"
                              aria-label={`${n.title} notunu sil`}
                              onClick={() =>
                                setConfirmState({
                                  title: 'Kişisel notu sil?',
                                  description: `"${n.title}" notu kişisel masandan kaldırılacak.`,
                                  onConfirm: () => {
                                    onDeleteNote(n.id);
                                    setConfirmState(null);
                                  },
                                })
                              }
                              className="p-1 text-[var(--muted)] hover:text-red-600 rounded"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        {n.audioDataUrl && (
                          <VoiceNotePlayer
                            compact
                            audioDataUrl={n.audioDataUrl}
                            durationSec={n.audioDurationSec}
                            hasTranscript={Boolean(n.content.trim())}
                            isAuthenticated={isAuthenticated}
                            onTranscribed={(transcript) =>
                              onUpdateNote(n.id, { content: transcript })
                            }
                          />
                        )}
                        {n.content && (
                          <p className="text-xs text-[var(--ink-2)] whitespace-pre-line leading-relaxed">
                            {n.content}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>

          {/* 2. Personal Reminders & Alerts Card */}
          <section className="rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                <h2 className="text-sm font-bold text-[var(--ink)]">Kişisel Hatırlatma &amp; Uyarılar</h2>
              </div>
              <span className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                {scope.openReminderCount} açık
              </span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!remTitle.trim()) return;
                onAddPersonalReminder({
                  projectId: null,
                  stageId: null,
                  assignee: devKey,
                  visibility: 'personal',
                  title: remTitle.trim(),
                  dueDate: remDue,
                });
                setRemTitle('');
              }}
              className="space-y-2"
            >
              <input
                type="text"
                required
                value={remTitle}
                onChange={(e) => setRemTitle(e.target.value)}
                placeholder="Hatırlatma ekle..."
                className="w-full min-w-0 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
              />
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={remDue}
                  onChange={(e) => setRemDue(e.target.value)}
                  aria-label="Hatırlatma tarihi"
                  className="flex-1 min-w-0 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-2.5 py-2 text-xs font-mono text-[var(--ink)]"
                />
                <button type="submit" className="pro-btn pro-btn-primary h-9 px-3.5 text-xs shrink-0">
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ekle</span>
                </button>
              </div>
            </form>

            <div className="space-y-2">
              {scope.personalReminders.length === 0 ? (
                <p className="text-xs text-[var(--muted)] text-center py-3">
                  Kişisel hatırlatma bulunmuyor.
                </p>
              ) : (
                scope.personalReminders.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleReminder(r.id, !r.completed)}
                      className="flex items-center gap-2.5 min-w-0 text-left flex-1"
                    >
                      <CheckCircle2
                        className={`h-4 w-4 shrink-0 ${
                          r.completed ? 'text-[#5f8d68]' : 'text-[var(--muted)]'
                        }`}
                      />
                      <span
                        className={`text-xs truncate ${
                          r.completed ? 'line-through text-[var(--muted)]' : 'text-[var(--ink)] font-medium'
                        }`}
                      >
                        {r.title}
                      </span>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] font-mono text-[var(--muted)]">
                        {formatTurkishShortDate(r.dueDate)}
                      </span>
                      <button
                        type="button"
                        aria-label={`${r.title} hatırlatmasını sil`}
                        onClick={() => onDeleteReminder(r.id)}
                        className="p-1 text-[var(--muted)] hover:text-red-600"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* 3. Assigned Shared Project Stages */}
          <section className="rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FolderKanban className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                <h2 className="text-sm font-bold text-[var(--ink)]">Üzerindeki Proje Aşamaları</h2>
              </div>
              <span className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                {scope.openStageCount} açık · {sharedDeskCount} ortak masa öğesi
              </span>
            </div>

            <div className="space-y-2">
              {scope.assignedStages.slice(0, 6).map(({ project, stage }) => (
                <div
                  key={stage.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProjectInShared(project.id)}
                    className="min-w-0 text-left flex-1 group"
                  >
                    <div className="text-xs font-semibold text-[var(--ink)] group-hover:text-[var(--accent)] truncate flex items-center gap-1">
                      <span className="truncate">{stage.title}</span>
                      <ArrowRight className="h-3 w-3 opacity-0 group-hover:opacity-100 shrink-0" />
                    </div>
                    <div className="text-[11px] text-[var(--muted)] truncate">
                      {project.title} · {formatTurkishShortDate(stage.endDate)}
                    </div>
                  </button>
                  <select
                    aria-label={`${stage.title} durumu`}
                    value={stage.status}
                    onChange={(e) =>
                      onUpdateStageStatus(stage.id, project.id, e.target.value as StageStatus)
                    }
                    className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--ink)] shrink-0"
                  >
                    {Object.entries(STAGE_STATUS_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel="Onayla"
        tone="danger"
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
};
