import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  FolderPlus,
  GitBranch,
  Lightbulb,
  ListTodo,
  Loader2,
  Mic,
  NotebookPen,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase';
import type {
  AssigneeKey,
  DevKey,
  MeetingExtractionResult,
  ProjectRecord,
  WorkspaceSettings,
} from '../types';
import { formatMeetingSummaryMarkdown } from '../utils/meetingHelpers';
import { VoiceNoteRecorder, type VoiceNoteSavePayload } from './VoiceNoteRecorder';

export interface MeetingApplyPayload {
  projectId: number | null;
  authorDev: DevKey;
  extraction: MeetingExtractionResult;
  saveSummaryNote: boolean;
  summaryMarkdown: string;
  audioDataUrl?: string;
  audioDurationSec?: number;
}

interface MeetingModeModalProps {
  open: boolean;
  isAuthenticated: boolean;
  projects: ProjectRecord[];
  settings: WorkspaceSettings;
  currentDevSlot: DevKey;
  initialProjectId?: number | null;
  initialTitle?: string;
  initialTranscript?: string;
  autoRunExtract?: boolean;
  onClose: () => void;
  onApplyExtraction: (payload: MeetingApplyPayload) => Promise<void>;
}

const SAMPLE_MEETING_PROMPT = `Erkan: Ödeme servisinde webhook zaman aşımı yaşanıyor, tekrar deneme kuyruğunu PostgreSQL tablosuna alalım mı?
Yiğit: Evet, Redis eklemek yerine mevcut veritabanında idempotency key ile çözelim. Ben bu hafta sonuna kadar yönetim panelinde başarısız webhook listesini ve tek tık yeniden gönder butonunu tasarlarım.
Erkan: Süper, ben de Çarşamba'ya kadar webhook doğrulama, kuyruk kaydı ve exponential backoff worker akışını yazayım. Akış şöyle olsun: Webhook Geldi -> İmza Doğrula -> Kuyruğa Yaz -> Worker İşle -> Başarılı / Hata Bildirimi.`;

export const MeetingModeModal: React.FC<MeetingModeModalProps> = ({
  open,
  isAuthenticated,
  projects,
  settings,
  currentDevSlot,
  initialProjectId = null,
  initialTitle = '',
  initialTranscript = '',
  autoRunExtract = false,
  onClose,
  onApplyExtraction,
}) => {
  const [step, setStep] = useState<'capture' | 'review'>('capture');
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState<number | null>(initialProjectId);
  const [transcript, setTranscript] = useState('');
  const [attachedAudio, setAttachedAudio] = useState<{
    audioDataUrl: string;
    audioDurationSec: number;
  } | null>(null);
  const [showVoiceRecorder, setShowVoiceRecorder] = useState(false);

  const [extracting, setExtracting] = useState(false);
  const [applying, setApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [extraction, setExtraction] = useState<MeetingExtractionResult | null>(null);
  const [saveSummaryNote, setSaveSummaryNote] = useState(true);
  const autoRunTriggeredRef = React.useRef(false);

  useEffect(() => {
    if (!open) {
      autoRunTriggeredRef.current = false;
      return;
    }
    setProjectId(initialProjectId ?? null);
    setStep('capture');
    setExtraction(null);
    setErrorMsg(null);
    if (initialTitle) setTitle(initialTitle);
    if (initialTranscript) setTranscript(initialTranscript);
  }, [open, initialProjectId, initialTitle, initialTranscript]);

  useEffect(() => {
    if (!open || !autoRunExtract || autoRunTriggeredRef.current) return;
    const cleaned = initialTranscript.trim();
    if (cleaned.length < 10) return;
    autoRunTriggeredRef.current = true;
    const targetProject = projects.find((p) => p.id === (initialProjectId ?? null)) ?? null;
    setExtracting(true);
    setErrorMsg(null);
    const fetcher = isAuthenticated ? authFetch : fetch;
    void fetcher('/api/meetings/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: (initialTitle || '').trim(),
        transcript: cleaned,
        projectId: initialProjectId ?? null,
        projectTitle: targetProject?.title ?? '',
        dev1Name: settings.dev1Name,
        dev2Name: settings.dev2Name,
      }),
    })
      .then(async (resp) => {
        const data = (await resp.json().catch(() => ({}))) as {
          extraction?: MeetingExtractionResult;
          error?: string;
        };
        if (!resp.ok || !data.extraction) {
          throw new Error(data.error || 'Toplantı analizi tamamlanamadı.');
        }
        setExtraction(data.extraction);
        setStep('review');
      })
      .catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : 'Toplantı analizi sırasında hata oluştu.');
      })
      .finally(() => {
        setExtracting(false);
      });
  }, [open, autoRunExtract, initialTranscript, initialTitle, initialProjectId, isAuthenticated, projects, settings.dev1Name, settings.dev2Name]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !extracting && !applying) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, extracting, applying, onClose]);

  if (!open) return null;

  const selectedProject = projects.find((p) => p.id === projectId) ?? null;

  const handleVoiceAttached = (payload: VoiceNoteSavePayload) => {
    setAttachedAudio({
      audioDataUrl: payload.audioDataUrl,
      audioDurationSec: payload.audioDurationSec,
    });
    if (!title.trim() && payload.title) {
      setTitle(payload.title);
    }
    if (payload.content.trim()) {
      setTranscript((prev) =>
        prev.trim() ? `${prev.trim()}\n\n${payload.content.trim()}` : payload.content.trim()
      );
    }
    setShowVoiceRecorder(false);
  };

  const handleRunExtract = async () => {
    const cleaned = transcript.trim();
    if (cleaned.length < 10) {
      setErrorMsg('Akıllı çıkarım için en az 1-2 cümlelik toplantı notu veya ses dökümü girin.');
      return;
    }

    setExtracting(true);
    setErrorMsg(null);
    try {
      const fetcher = isAuthenticated ? authFetch : fetch;
      const resp = await fetcher('/api/meetings/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          transcript: cleaned,
          projectId,
          projectTitle: selectedProject?.title ?? '',
          dev1Name: settings.dev1Name,
          dev2Name: settings.dev2Name,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        extraction?: MeetingExtractionResult;
        error?: string;
      };
      if (!resp.ok || !data.extraction) {
        throw new Error(data.error || 'Toplantı analizi tamamlanamadı.');
      }
      setExtraction(data.extraction);
      setSaveSummaryNote(true);
      setStep('review');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Yapay zeka çıkarımı sırasında bir hata oluştu.'
      );
    } finally {
      setExtracting(false);
    }
  };

  const handleApplyAll = async () => {
    if (!extraction || applying) return;
    setApplying(true);
    setErrorMsg(null);
    try {
      const summaryMarkdown = formatMeetingSummaryMarkdown(
        extraction,
        settings.dev1Name,
        settings.dev2Name
      );
      await onApplyExtraction({
        projectId,
        authorDev: currentDevSlot,
        extraction,
        saveSummaryNote,
        summaryMarkdown,
        audioDataUrl: attachedAudio?.audioDataUrl,
        audioDurationSec: attachedAudio?.audioDurationSec,
      });
      // Reset for next session
      setStep('capture');
      setTitle('');
      setTranscript('');
      setAttachedAudio(null);
      setExtraction(null);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Seçilen öğeler işlenemedi.');
    } finally {
      setApplying(false);
    }
  };

  const toggleDecision = (id: string) => {
    setExtraction((prev) =>
      prev
        ? {
            ...prev,
            decisions: prev.decisions.map((d) =>
              d.id === id ? { ...d, selected: !d.selected } : d
            ),
          }
        : prev
    );
  };

  const updateAction = (
    id: string,
    patch: Partial<{ title: string; assignee: AssigneeKey; dueDate: string; kind: 'reminder' | 'stage'; selected: boolean }>
  ) => {
    setExtraction((prev) =>
      prev
        ? {
            ...prev,
            actions: prev.actions.map((a) => (a.id === id ? { ...a, ...patch } : a)),
          }
        : prev
    );
  };

  const totalSelectedCount = extraction
    ? (saveSummaryNote ? 1 : 0) +
      extraction.decisions.filter((d) => d.selected).length +
      extraction.actions.filter((a) => a.selected).length +
      (extraction.diagram?.selected ? 1 : 0) +
      (extraction.suggestedProject?.selected ? 1 : 0)
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#141726]/45 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !extracting && !applying) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="meeting-mode-title"
        className="flex flex-col w-full sm:max-w-[740px] max-h-[90vh] sm:max-h-[86vh] rounded-t-2xl sm:rounded-2xl border border-[var(--line)] bg-[var(--surface)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
              <h2
                id="meeting-mode-title"
                className="text-base font-semibold text-[var(--ink)] truncate"
              >
                Toplantı Modu &amp; Akıllı Çıkarım
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              {settings.dev1Name} &amp; {settings.dev2Name} görüşmesini özet, karar, görev ve diyagram taslağına dönüştürün.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={extracting || applying}
            aria-label="Toplantı modunu kapat"
            className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--ink)] transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Step Bar */}
        <div className="flex items-center gap-2 border-b border-[var(--line)] bg-[var(--bg)] px-5 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => setStep('capture')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition-colors ${
              step === 'capture'
                ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs border border-[var(--line)]'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <span>1. Not &amp; Ses Kaydı</span>
          </button>
          <span className="text-[var(--muted)]" aria-hidden="true">→</span>
          <button
            type="button"
            disabled={!extraction}
            onClick={() => extraction && setStep('review')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition-colors disabled:opacity-45 ${
              step === 'review'
                ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs border border-[var(--line)]'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <span>2. Çıkarım &amp; Onay</span>
            {extraction && (
              <span className="font-mono text-[10px] text-[var(--accent)] tabular-nums">
                ({totalSelectedCount})
              </span>
            )}
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--accent)]"
            >
              {errorMsg}
            </div>
          )}

          {step === 'capture' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="meeting-title-input" className="text-xs font-medium text-[var(--ink)]">
                    Toplantı Başlığı
                  </label>
                  <input
                    id="meeting-title-input"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Örn. Haftalık Mimari & Sprint Senkronu"
                    className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="meeting-project-select" className="text-xs font-medium text-[var(--ink)]">
                    Kapsam / Bağlı Proje
                  </label>
                  <select
                    id="meeting-project-select"
                    value={projectId ?? ''}
                    onChange={(e) =>
                      setProjectId(e.target.value ? Number(e.target.value) : null)
                    }
                    className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
                  >
                    <option value="">Ortak Masa (Serbest Toplantı)</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        Proje: {p.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Voice recording attachment */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--ink)]">
                    Toplantı Notu veya Ses Dökümü
                  </span>
                  <div className="flex items-center gap-2">
                    {!transcript.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          setTitle('Webhook Kuyruğu & Panel Senkronu');
                          setTranscript(SAMPLE_MEETING_PROMPT);
                        }}
                        className="text-[11px] font-medium text-[var(--muted)] hover:text-[var(--accent)] transition-colors"
                      >
                        Örnek toplantı doldur
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowVoiceRecorder((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                        showVoiceRecorder || attachedAudio
                          ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]'
                          : 'border-[var(--line)] bg-[var(--bg)] text-[var(--ink-2)] hover:border-[var(--accent)]'
                      }`}
                    >
                      <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {attachedAudio ? 'Ses Kaydı Eklendi' : showVoiceRecorder ? 'Kaydediciyi Gizle' : 'Sesli Kaydet'}
                      </span>
                    </button>
                  </div>
                </div>

                {showVoiceRecorder && (
                  <VoiceNoteRecorder
                    isAuthenticated={isAuthenticated}
                    defaultOpen
                    compact
                    initialTitle={title}
                    titlePlaceholder="Toplantı ses kaydı başlığı"
                    onSaveVoiceNote={handleVoiceAttached}
                    onCancel={() => setShowVoiceRecorder(false)}
                  />
                )}

                {attachedAudio && !showVoiceRecorder && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs">
                    <span className="text-[var(--ink-2)]">
                      Ses kaydı toplantı özetine eklenecek ({attachedAudio.audioDurationSec} sn)
                    </span>
                    <button
                      type="button"
                      onClick={() => setAttachedAudio(null)}
                      className="text-[11px] text-[var(--muted)] hover:text-[var(--accent)]"
                    >
                      Kaldır
                    </button>
                  </div>
                )}

                <textarea
                  rows={8}
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  placeholder={`Konuşma notlarını buraya yazın veya yapıştırın...\nÖrn. ${settings.dev1Name} backend geçişini Çarşamba'ya kadar tamamlayacak, ${settings.dev2Name} yeni kart düzenini hazırlayacak...`}
                  className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-3 text-xs text-[var(--ink)] leading-relaxed resize-y"
                />
                <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                  <span>Kararlar, görev dağılımı, tarihler ve mimari akışlar otomatik ayrıştırılır.</span>
                  <span className="font-mono tabular-nums">{transcript.trim().length} karakter</span>
                </div>
              </div>
            </>
          )}

          {step === 'review' && extraction && (
            <div className="space-y-4">
              {/* Summary Card */}
              <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)] p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <NotebookPen className="h-4 w-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                    <input
                      type="text"
                      value={extraction.meetingTitle}
                      onChange={(e) =>
                        setExtraction({ ...extraction, meetingTitle: e.target.value })
                      }
                      aria-label="Toplantı özet başlığı"
                      className="w-full bg-transparent text-sm font-semibold text-[var(--ink)] focus:outline-none border-b border-transparent focus:border-[var(--accent)]"
                    />
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-2)] shrink-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveSummaryNote}
                      onChange={(e) => setSaveSummaryNote(e.target.checked)}
                      className="h-4 w-4 rounded accent-[var(--accent)]"
                    />
                    <span>Özet notu kaydet</span>
                  </label>
                </div>

                <textarea
                  rows={3}
                  value={extraction.summary}
                  onChange={(e) => setExtraction({ ...extraction, summary: e.target.value })}
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)] leading-relaxed"
                />

                {extraction.keyTakeaways.length > 0 && (
                  <ul className="space-y-1 pt-1">
                    {extraction.keyTakeaways.map((point, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-xs text-[var(--ink-2)]">
                        <Check className="h-3.5 w-3.5 text-[var(--accent)] mt-0.5 shrink-0" aria-hidden="true" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Decisions -> Shared Memory */}
              {extraction.decisions.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                      <Lightbulb className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                      <span>Alınan Kararlar → Ortak Hafıza</span>
                    </div>
                    <span className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                      {extraction.decisions.filter((d) => d.selected).length}/{extraction.decisions.length}
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--bg)]">
                    {extraction.decisions.map((dec) => (
                      <label
                        key={dec.id}
                        className="flex items-start gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-[var(--surface)]/60 transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={dec.selected}
                          onChange={() => toggleDecision(dec.id)}
                          className="mt-0.5 h-4 w-4 rounded accent-[var(--accent)] shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-[var(--ink)]">{dec.title}</div>
                          {dec.detail && (
                            <div className="text-[11px] text-[var(--muted)] mt-0.5 leading-snug">
                              {dec.detail}
                            </div>
                          )}
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Actions -> Reminders or Project Stages */}
              {extraction.actions.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                      <ListTodo className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                      <span>Aksiyonlar &amp; Görev Dağılımı</span>
                    </div>
                    <span className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                      {extraction.actions.filter((a) => a.selected).length}/{extraction.actions.length}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {extraction.actions.map((act) => (
                      <div
                        key={act.id}
                        className={`rounded-xl border p-3 space-y-2 transition-colors ${
                          act.selected
                            ? 'border-[var(--line)] bg-[var(--bg)]'
                            : 'border-[var(--line)]/60 bg-[var(--surface)] opacity-60'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={act.selected}
                            onChange={() => updateAction(act.id, { selected: !act.selected })}
                            aria-label={`Aksiyon seç: ${act.title}`}
                            className="h-4 w-4 rounded accent-[var(--accent)] shrink-0"
                          />
                          <input
                            type="text"
                            value={act.title}
                            onChange={(e) => updateAction(act.id, { title: e.target.value })}
                            className="flex-1 bg-transparent text-xs font-medium text-[var(--ink)] focus:outline-none border-b border-transparent focus:border-[var(--accent)]"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pl-6">
                          <div className="inline-flex items-center gap-1 text-[11px] text-[var(--muted)]">
                            <Users className="h-3 w-3" aria-hidden="true" />
                            <select
                              value={act.assignee}
                              onChange={(e) =>
                                updateAction(act.id, { assignee: e.target.value as AssigneeKey })
                              }
                              aria-label="Sorumlu kişi"
                              className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--ink)]"
                            >
                              <option value="dev1">{settings.dev1Name}</option>
                              <option value="dev2">{settings.dev2Name}</option>
                              <option value="both">İkisi Birlikte</option>
                            </select>
                          </div>

                          <input
                            type="date"
                            value={act.dueDate}
                            onChange={(e) => updateAction(act.id, { dueDate: e.target.value })}
                            aria-label="Hedef tarih"
                            className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-[11px] font-mono text-[var(--ink)]"
                          />

                          {projectId && (
                            <select
                              value={act.kind}
                              onChange={(e) =>
                                updateAction(act.id, {
                                  kind: e.target.value as 'reminder' | 'stage',
                                })
                              }
                              aria-label="Hedef türü"
                              className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--ink)]"
                            >
                              <option value="stage">Proje Aşaması Olarak Ekle</option>
                              <option value="reminder">Hatırlatıcı Olarak Ekle</option>
                            </select>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Diagram Blueprint */}
              {extraction.diagram && (
                <label className="flex items-start gap-3 rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3.5 cursor-pointer hover:border-[var(--accent)]/60 transition-colors">
                  <input
                    type="checkbox"
                    checked={extraction.diagram.selected}
                    onChange={() =>
                      setExtraction({
                        ...extraction,
                        diagram: extraction.diagram
                          ? { ...extraction.diagram, selected: !extraction.diagram.selected }
                          : null,
                      })
                    }
                    className="mt-0.5 h-4 w-4 rounded accent-[var(--accent)] shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                      <GitBranch className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                      <span>Diyagram Taslağı: {extraction.diagram.title}</span>
                    </div>
                    {extraction.diagram.summary && (
                      <p className="text-[11px] text-[var(--muted)]">{extraction.diagram.summary}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {extraction.diagram.nodes.map((n, i) => (
                        <React.Fragment key={n.id}>
                          <span className="rounded-md border border-[var(--line)] bg-[var(--surface)] px-2 py-0.5 text-[11px] text-[var(--ink-2)]">
                            {n.label}
                          </span>
                          {i < extraction.diagram!.nodes.length - 1 && (
                            <span className="text-[10px] text-[var(--muted)]" aria-hidden="true">→</span>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                </label>
              )}

              {/* Suggested New Project */}
              {extraction.suggestedProject && (
                <label className="flex items-start gap-3 rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3.5 cursor-pointer hover:border-[var(--accent)]/60 transition-colors">
                  <input
                    type="checkbox"
                    checked={extraction.suggestedProject.selected}
                    onChange={() =>
                      setExtraction({
                        ...extraction,
                        suggestedProject: extraction.suggestedProject
                          ? {
                              ...extraction.suggestedProject,
                              selected: !extraction.suggestedProject.selected,
                            }
                          : null,
                      })
                    }
                    className="mt-0.5 h-4 w-4 rounded accent-[var(--accent)] shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                      <FolderPlus className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                      <span>Yeni Proje Başlat: {extraction.suggestedProject.title}</span>
                    </div>
                    <p className="text-[11px] text-[var(--muted)] leading-snug">
                      {extraction.suggestedProject.goal || extraction.suggestedProject.summary}
                    </p>
                  </div>
                </label>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] bg-[var(--surface)] px-5 py-3.5">
          {step === 'capture' ? (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={extracting}
                className="rounded-lg border border-[var(--line)] px-3.5 py-2 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] transition-colors"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={extracting || transcript.trim().length < 10}
                onClick={() => {
                  void handleRunExtract();
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--ink)] px-4 py-2 text-xs font-semibold text-[var(--bg)] hover:opacity-90 disabled:opacity-45 transition-opacity"
              >
                {extracting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{extracting ? 'Yapay Zeka Çözümlüyor...' : 'Akıllı Çıkarım Yap'}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setStep('capture')}
                disabled={applying}
                className="rounded-lg border border-[var(--line)] px-3.5 py-2 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] transition-colors"
              >
                ← Notlara Dön
              </button>
              <button
                type="button"
                disabled={applying || totalSelectedCount === 0}
                onClick={() => {
                  void handleApplyAll();
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-45 transition-opacity"
              >
                {applying ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {applying
                    ? 'Stüdyoya İşleniyor...'
                    : `Seçilenleri Stüdyoya İşle (${totalSelectedCount})`}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
