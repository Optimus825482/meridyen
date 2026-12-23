import React, { useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ExternalLink,
  FileText,
  FolderKanban,
  GitBranch,
  Image as ImageIcon,
  Mic,
  MicOff,
  NotebookPen,
  Paperclip,
  PenTool,
  Pin,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  AVATAR_DEV1,
  AVATAR_DEV2,
  MEMORY_LAYER_META,
  type AssistantActionProposal,
  type AssistantActionType,
  type AssistantAttachment,
  type AssistantMessage,
  type DevKey,
  type MemoryEntry,
  type MemoryLayer,
  type ModelRecord,
  type ProjectRecord,
  type WorkspaceSettings,
} from '../types';
import { formatTurkishShortDate, groupMemoriesByLayer } from '../utils/projectMetrics';
import {
  ATTACHMENT_FILE_ACCEPT,
  formatAttachmentSize,
  readFilesToAttachments,
  type ClientAttachmentDraft,
} from '../utils/attachmentHelpers';
import { authFetch } from '../lib/firebase';
import { getAssistantProfile } from '../utils/assistantProfileHelpers';
import { AssistantBridgePanel } from './AssistantBridgePanel';
import { AvatarImage } from './AvatarImage';

function renderSafeFormattedText(raw: string): React.ReactNode {
  const parts = raw.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[var(--ink)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const ACTION_META: Record<
  AssistantActionType,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  create_project: { label: 'Proje Oluştur', icon: FolderKanban },
  create_plan: { label: 'Plan Ekle', icon: GitBranch },
  create_stage: { label: 'Aşama Ekle', icon: Sparkles },
  create_note: { label: 'Not Ekle', icon: NotebookPen },
  create_reminder: { label: 'Hatırlatıcı Ekle', icon: NotebookPen },
  create_diagram: { label: 'Diyagram Çiz', icon: PenTool },
};

interface AssistantViewProps {
  isAuthenticated: boolean;
  currentDevSlot?: DevKey;
  messages: AssistantMessage[];
  memories: MemoryEntry[];
  projects: ProjectRecord[];
  models: ModelRecord[];
  settings: WorkspaceSettings;
  sharedContextSummary?: string;
  onRequireSignIn: () => void;
  onSendMessage: (
    message: string,
    projectId: number | null,
    inputMode: 'text' | 'voice',
    autoApplyActions: boolean,
    attachments?: AssistantAttachment[]
  ) => Promise<void>;
  onApplyAction?: (messageId: number, actionId: string) => Promise<void>;
  onDismissAction?: (messageId: number, actionId: string) => Promise<void>;
  onOpenCreatedEntity?: (action: AssistantActionProposal) => void;
  onToggleAutoApply?: (enabled: boolean) => void;
  onAddMemory: (mem: { projectId: number | null; layer: MemoryLayer; title: string; content: string; pinned: boolean }) => void;
  onTogglePinMemory: (id: number) => void;
  onDeleteMemory: (id: number) => void;
  onSelectModel: (modelId: string) => void;
}

export const AssistantView: React.FC<AssistantViewProps> = ({
  isAuthenticated,
  currentDevSlot = 'dev1',
  messages,
  memories,
  projects,
  models,
  settings,
  sharedContextSummary = '',
  onRequireSignIn,
  onSendMessage,
  onApplyAction,
  onDismissAction,
  onOpenCreatedEntity,
  onToggleAutoApply,
  onAddMemory,
  onTogglePinMemory,
  onDeleteMemory,
  onSelectModel,
}) => {
  const [input, setInput] = useState('');
  const [projectId, setProjectId] = useState<string>('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [activeLayer, setActiveLayer] = useState<MemoryLayer>('decisions');
  const [activeTab, setActiveTab] = useState<'studio' | 'bridge'>('studio');
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<ClientAttachmentDraft[]>([]);

  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speakingId, setSpeakingId] = useState<number | null>(null);

  const [memTitle, setMemTitle] = useState('');
  const [memContent, setMemContent] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const ownerFullName = currentDevSlot === 'dev2' ? settings.dev2Name : settings.dev1Name;
  const ownerFirstName = ownerFullName.trim().split(/\s+/)[0] || (currentDevSlot === 'dev2' ? 'Yiğit' : 'Erkan');
  const ownerAvatar =
    currentDevSlot === 'dev2'
      ? settings.dev2AvatarUrl || AVATAR_DEV2
      : settings.dev1AvatarUrl || AVATAR_DEV1;

  const partnerSlot: DevKey = currentDevSlot === 'dev2' ? 'dev1' : 'dev2';
  const myAssistantProfile = getAssistantProfile(settings, currentDevSlot);
  const partnerAssistantProfile = getAssistantProfile(settings, partnerSlot);

  const grouped = groupMemoriesByLayer(memories);
  const layerEntries = grouped[activeLayer];

  const handleFilesSelected = async (files: FileList | File[]) => {
    if (!files.length) return;
    const { attachments: added, errors } = await readFilesToAttachments(files, attachments.length);
    if (errors.length > 0) setErrorMsg(errors[0]);
    else setErrorMsg('');
    if (added.length > 0) {
      setAttachments((prev) => [...prev, ...added]);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pastedFiles = Array.from(e.clipboardData?.files ?? []);
    if (pastedFiles.length > 0) {
      e.preventDefault();
      await handleFilesSelected(pastedFiles);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if ((!trimmed && attachments.length === 0) || sending) return;
    const messageToSend = trimmed || 'Ekli dosyayı incele ve proje bağlamında özetle.';
    const payloadAttachments: AssistantAttachment[] = attachments.map(({ previewDataUrl: _p, ...rest }) => rest);
    setErrorMsg('');
    setSending(true);
    try {
      await onSendMessage(
        messageToSend,
        projectId ? Number(projectId) : null,
        'text',
        Boolean(settings.autoApplyActions),
        payloadAttachments
      );
      setInput('');
      setAttachments([]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Mesaj gönderilemedi.');
    } finally {
      setSending(false);
    }
  };

  const handleApply = async (messageId: number, actionId: string) => {
    if (!onApplyAction) return;
    setErrorMsg('');
    setBusyActionId(actionId);
    try {
      await onApplyAction(messageId, actionId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Aksiyon uygulanamadı.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleDismiss = async (messageId: number, actionId: string) => {
    if (!onDismissAction) return;
    setErrorMsg('');
    setBusyActionId(actionId);
    try {
      await onDismissAction(messageId, actionId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Aksiyon kapatılamadı.');
    } finally {
      setBusyActionId(null);
    }
  };

  const toggleRecording = async () => {
    setErrorMsg('');
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    if (!isAuthenticated) {
      onRequireSignIn();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Tarayıcınız mikrofon kaydını desteklemiyor.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        if (blob.size < 100) return;

        setIsTranscribing(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const res = typeof reader.result === 'string' ? reader.result : '';
              const comma = res.indexOf(',');
              resolve(comma >= 0 ? res.slice(comma + 1) : res);
            };
            reader.onerror = () => reject(new Error('Ses dosyası okunamadı.'));
            reader.readAsDataURL(blob);
          });

          const resp = await authFetch('/api/assistant/transcribe', {
            method: 'POST',
            body: JSON.stringify({ audioBase64: base64, mimeType: 'audio/webm' }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            throw new Error(data.error || 'Ses yazıya dökülemedi.');
          }
          if (data.transcript) {
            setInput((prev) => (prev ? `${prev} ${data.transcript}` : data.transcript));
          }
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Ses çözümleme hatası.');
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setErrorMsg('Mikrofon izni verilmedi. Yazılı sohbeti kullanmaya devam edebilirsiniz.');
    }
  };

  const handleSpeak = async (msg: AssistantMessage) => {
    setErrorMsg('');
    if (!isAuthenticated) {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(msg.content);
        utter.lang = 'tr-TR';
        window.speechSynthesis.speak(utter);
      }
      return;
    }

    setSpeakingId(msg.id);
    try {
      const resp = await authFetch('/api/assistant/tts', {
        method: 'POST',
        body: JSON.stringify({ text: msg.content.slice(0, 1200), voice: settings.activeVoice }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Seslendirme başarısız oldu.');
      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      audio.onended = () => setSpeakingId(null);
      audio.onerror = () => setSpeakingId(null);
      await audio.play();
    } catch (err) {
      setSpeakingId(null);
      setErrorMsg(err instanceof Error ? err.message : 'Ses oynatılamadı.');
    }
  };

  const handleMemorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!memTitle.trim() || !memContent.trim()) return;
    onAddMemory({
      projectId: projectId ? Number(projectId) : null,
      layer: activeLayer,
      title: memTitle.trim(),
      content: memContent.trim(),
      pinned: false,
    });
    setMemTitle('');
    setMemContent('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between border-b border-[var(--line)] pb-5">
        <div className="flex items-center gap-3.5">
          <AvatarImage src={ownerAvatar} alt={`${ownerFirstName} Dijital Asistanı`} fallbackText={ownerFirstName.slice(0, 2).toUpperCase()} sizeClass="h-11 w-11" />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">
              {ownerFirstName} Dijital Asistanı · Ortak Proje Hafızası
            </h1>
            <p className="text-sm text-[var(--muted)]">
              Paylaşılan projeler ortak hafızada senkron kalır; dosya, PDF, kod veya ekran görüntüsü ekleyerek karar ve aksiyon üretebilirsin.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0 w-full lg:w-auto">
          <label className="sr-only" htmlFor="assistant-project-ctx">Proje bağlamı</label>
          <select
            id="assistant-project-ctx"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="flex-1 min-w-[130px] sm:flex-none sm:max-w-[180px] rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 sm:py-1.5 text-xs font-medium text-[var(--ink)]"
          >
            <option value="">Tüm projeler</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.title}</option>
            ))}
          </select>

          <label className="sr-only" htmlFor="assistant-model-select">Aktif model</label>
          <select
            id="assistant-model-select"
            value={settings.activeModelId}
            onChange={(e) => onSelectModel(e.target.value)}
            className="flex-1 min-w-[130px] sm:flex-none rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 sm:py-1.5 text-xs font-medium text-[var(--ink)]"
          >
            {models.map((m) => (
              <option key={m.id} value={m.modelId}>{m.displayName}</option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-2)] cursor-pointer whitespace-nowrap shrink-0">
            <input
              type="checkbox"
              checked={Boolean(settings.autoApplyActions)}
              onChange={(e) => onToggleAutoApply?.(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[var(--line)] text-[var(--accent)]"
            />
            <span>Otomatik Uygula</span>
          </label>
        </div>
      </div>

      {!isAuthenticated && (
        <div className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className="text-xs text-[var(--ink-2)]">
            Canlı sohbet, sesli kayıt çözümleme ve ortak hafıza senkronizasyonu için hesabınızla giriş yapın.
          </p>
          <button
            type="button"
            onClick={onRequireSignIn}
            className="rounded-lg bg-[var(--ink)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Google ile Giriş Yap
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[var(--surface-2)] self-start w-fit" role="tablist" aria-label="Asistan sekmeleri">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'studio'}
          onClick={() => setActiveTab('studio')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            activeTab === 'studio'
              ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Ortak Stüdyo Asistanı</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'bridge'}
          onClick={() => setActiveTab('bridge')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            activeTab === 'bridge'
              ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Asistan İletişimi ({myAssistantProfile.name} ↔ {partnerAssistantProfile.name})</span>
        </button>
      </div>

      {activeTab === 'bridge' ? (
        <AssistantBridgePanel
          isAuthenticated={isAuthenticated}
          currentDevSlot={currentDevSlot}
          settings={settings}
          projects={projects}
          selectedProjectId={projectId}
          sharedContextSummary={sharedContextSummary}
          onRequireSignIn={onRequireSignIn}
        />
      ) : (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <section className="xl:col-span-7 rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] flex flex-col xl:h-[600px] min-h-[460px]">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                    msg.role === 'user'
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'bg-[var(--surface-2)] text-[var(--ink)]'
                  }`}
                >
                  {msg.role === 'assistant' ? renderSafeFormattedText(msg.content) : msg.content}
                </div>
                {msg.role === 'assistant' && msg.actions && msg.actions.length > 0 && (
                  <div className="mt-2 w-full max-w-[88%] space-y-2">
                    {msg.actions.map((action) => {
                      const meta = ACTION_META[action.type] ?? { label: 'Aksiyon', icon: Sparkles };
                      const Icon = meta.icon;
                      const isBusy = busyActionId === action.id;
                      const canOpen =
                        action.status === 'applied' &&
                        Boolean(action.createdEntityId) &&
                        (action.type === 'create_project' || action.type === 'create_diagram');
                      return (
                        <div
                          key={action.id}
                          className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-3 flex flex-col gap-2"
                        >
                          <div className="flex items-start gap-2.5">
                            <Icon className="h-4 w-4 text-[var(--accent)] dark:text-[var(--accent)] shrink-0 mt-0.5" aria-hidden="true" />
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] font-medium text-[var(--accent)] dark:text-[var(--accent)]">
                                {meta.label}
                              </div>
                              <div className="text-xs font-semibold text-[var(--ink)]">
                                {action.label}
                              </div>
                              {action.summary && (
                                <p className="text-[11px] text-[var(--muted)] mt-0.5">
                                  {action.summary}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center justify-end gap-2">
                            {action.status === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleDismiss(msg.id, action.id)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] disabled:opacity-50"
                                >
                                  <X className="h-3 w-3" aria-hidden="true" />
                                  <span>Yoksay</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleApply(msg.id, action.id)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--ink)] px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                                >
                                  <Check className="h-3 w-3" aria-hidden="true" />
                                  <span>{isBusy ? 'Uygulanıyor...' : 'Onayla & Uygula'}</span>
                                </button>
                              </>
                            )}
                            {action.status === 'applied' && (
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] font-medium text-[var(--accent)]">
                                  Uygulandı
                                </span>
                                {canOpen && onOpenCreatedEntity && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenCreatedEntity(action)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)]"
                                  >
                                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                    <span>Aç</span>
                                  </button>
                                )}
                              </div>
                            )}
                            {action.status === 'dismissed' && (
                              <span className="text-[11px] text-[var(--muted)]">Yoksayıldı</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--muted)] tabular-nums px-1">
                  <span>{msg.role === 'user' ? (msg.inputMode === 'voice' ? 'Sesli' : 'Yazılı') : msg.modelUsed}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatTurkishShortDate(msg.createdAt)}</span>
                  {msg.memoryRefs.length > 0 && msg.role === 'assistant' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{msg.memoryRefs.length} hafıza kaydı kullanıldı</span>
                    </>
                  )}
                  {msg.role === 'assistant' && (
                    <button
                      type="button"
                      onClick={() => handleSpeak(msg)}
                      aria-label="Yanıtı sesli oku"
                      className="inline-flex items-center gap-1 text-[var(--accent)] dark:text-[var(--accent)] hover:underline ml-1"
                    >
                      <Volume2 className="h-3 w-3" aria-hidden="true" />
                      <span>{speakingId === msg.id ? 'Okunuyor...' : 'Sesli dinle'}</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
            {sending && (
              <div className="text-xs text-[var(--muted)] px-1">
                Katmanlı hafıza taranıyor ve yanıt hazırlanıyor...
              </div>
            )}
          </div>

          {errorMsg && (
            <div role="alert" className="mx-5 mb-2 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="border-t border-[var(--line)] p-4 space-y-2.5">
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

            <div className="flex items-center gap-2">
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
                disabled={sending || attachments.length >= 4}
                title="Dosya, PDF, kod veya görsel ekle"
                aria-label="Dosya, PDF, kod veya görsel ekle"
                className="h-11 w-11 shrink-0 rounded-lg border border-[var(--line)] text-[var(--ink-2)] hover:bg-[var(--surface-2)] flex items-center justify-center transition-colors disabled:opacity-45"
              >
                <Paperclip className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={toggleRecording}
                disabled={isTranscribing}
                aria-label={isRecording ? 'Ses kaydını durdur' : 'Sesli mesaj kaydet'}
                className={`h-11 w-11 shrink-0 rounded-lg border flex items-center justify-center transition-colors ${
                  isRecording
                    ? 'bg-red-600 border-red-600 text-white'
                    : 'border-[var(--line)] text-[var(--ink-2)] hover:bg-[var(--surface-2)]'
                }`}
              >
                {isRecording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <label className="sr-only" htmlFor="assistant-input">Asistana mesaj yaz</label>
              <input
                id="assistant-input"
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={(e) => void handlePaste(e)}
                placeholder={
                  isRecording
                    ? 'Dinleniyor... Bitirmek için mikrofona tekrar basın.'
                    : isTranscribing
                    ? 'Ses yazıya dökülüyor...'
                    : 'Sorunu yaz veya ekran görüntüsü yapıştır (Ctrl+V)...'
                }
                className="flex-1 min-w-0 h-11 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3.5 text-sm text-[var(--ink)]"
              />
              <button
                type="submit"
                disabled={sending || (!input.trim() && attachments.length === 0)}
                aria-label="Mesajı gönder"
                className="h-11 px-4 shrink-0 rounded-lg bg-[var(--ink)] text-[var(--bg)] text-sm font-medium inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-45 transition-colors"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Gönder</span>
              </button>
            </div>
          </form>
        </section>

        <section className="xl:col-span-5 rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] flex flex-col xl:h-[600px]">
          <div className="border-b border-[var(--line)] px-5 py-4">
            <h2 className="text-sm font-semibold text-[var(--ink)]">
              Katmanlı Hafıza Mimarisi ({memories.length} kayıt)
            </h2>
            <div className="mt-3 flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[var(--surface-2)]" role="tablist" aria-label="Hafıza katmanları">
              {(['working', 'decisions', 'developer', 'archive'] as MemoryLayer[]).map((layer) => (
                <button
                  key={layer}
                  type="button"
                  role="tab"
                  aria-selected={activeLayer === layer}
                  onClick={() => setActiveLayer(layer)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    activeLayer === layer
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {MEMORY_LAYER_META[layer].short} ({grouped[layer].length})
                </button>
              ))}
            </div>
            <p className="mt-2.5 text-xs text-[var(--muted)]">
              {MEMORY_LAYER_META[activeLayer].description}
            </p>
          </div>

          <div className="flex-1 divide-y divide-[var(--line)] overflow-y-auto">
            {layerEntries.length === 0 ? (
              <div className="p-5 text-xs text-[var(--muted)]">
                Bu katmanda henüz kayıt yok.
              </div>
            ) : (
              layerEntries.map((mem) => (
                <article key={mem.id} className="px-5 py-3.5 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[var(--ink)]">{mem.title}</h3>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={mem.pinned ? 'Hafıza sabitini kaldır' : 'Hafıza kaydını sabitle'}
                        onClick={() => onTogglePinMemory(mem.id)}
                        className={`p-1 rounded ${mem.pinned ? 'text-[var(--accent)]' : 'text-[var(--muted)] hover:text-[var(--ink-2)]'}`}
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`${mem.title} hafıza kaydını sil`}
                        onClick={() => onDeleteMemory(mem.id)}
                        className="p-1 rounded text-[var(--muted)] hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-[var(--muted)] leading-relaxed whitespace-pre-line">
                    {mem.content}
                  </p>
                </article>
              ))
            )}
          </div>

          <form onSubmit={handleMemorySubmit} className="border-t border-[var(--line)] p-4 space-y-2">
            <div className="text-xs font-medium text-[var(--ink-2)]">
              {MEMORY_LAYER_META[activeLayer].label} katmanına ekle
            </div>
            <input
              required
              value={memTitle}
              onChange={(e) => setMemTitle(e.target.value)}
              placeholder="Başlık (örn. Veritabanı seçim gerekçesi)"
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)]"
            />
            <textarea
              required
              rows={2}
              value={memContent}
              onChange={(e) => setMemContent(e.target.value)}
              placeholder="Asistanın hatırlamasını istediğiniz bilgi veya karar..."
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)]"
            />
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 dark:bg-[var(--ink)] py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Hafızaya Kaydet</span>
            </button>
          </form>
        </section>
      </div>
      )}
    </div>
  );
};
