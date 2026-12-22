import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bot,
  CalendarRange,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Edit3,
  FileText,
  FolderKanban,
  FolderPlus,
  Lock,
  PenTool,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AVATAR_DEV1,
  AVATAR_DEV2,
  STAGE_STATUS_LABELS,
  STATUS_LABELS,
  type AssigneeKey,
  type DevKey,
  type DiagramRecord,
  type NavSection,
  type NoteRecord,
  type ProjectRecord,
  type ReminderRecord,
  type StageStatus,
  type VisibilityScope,
  type WorkspaceSettings,
} from '../types';
import { buildTodoBoardItems, type InteractiveOfficeZone } from '../utils/officeSceneData';
import { computeDeskSummary, formatRelativeTurkishTime, parseDeskNote } from '../utils/deskHelpers';
import {
  addDaysIso,
  computeProjectProgress,
  computeTimelineBar,
  formatTurkishShortDate,
} from '../utils/projectMetrics';
import { AvatarImage } from './AvatarImage';
import { ConfirmDialog } from './ConfirmDialog';
import { VoiceNotePlayer } from './VoiceNotePlayer';
import { VoiceNoteRecorder } from './VoiceNoteRecorder';

interface OfficeZoneDrawerProps {
  zone: InteractiveOfficeZone | null;
  isAuthenticated?: boolean;
  projects: ProjectRecord[];
  notes: NoteRecord[];
  diagrams: DiagramRecord[];
  reminders: ReminderRecord[];
  settings: WorkspaceSettings;
  currentDevSlot: DevKey;
  personalAssistantEnabled: boolean;
  rescuingProjectId?: number | null;
  onClose: () => void;
  onNavigate: (section: NavSection) => void;
  onOpenProject: (id: number) => void;
  onOpenDiagram: (id: number) => void;
  onNewProject: () => void;
  onDropQuickDeskNote: (title: string) => void;
  onAddSharedDeskDoc: (
    authorDev: DevKey,
    title: string,
    content: string,
    audio?: { audioDataUrl?: string; audioDurationSec?: number }
  ) => void;
  onUpdateNote: (id: number, patch: { title?: string; content?: string }) => void;
  onStartBlankDeskDiagram: () => void;
  onAddPersonalNote: (
    authorDev: DevKey,
    title: string,
    content: string,
    audio?: { audioDataUrl?: string; audioDurationSec?: number }
  ) => void;
  onLeaveDeskNote?: (
    targetDev: DevKey,
    title: string,
    content: string,
    audio?: { audioDataUrl?: string; audioDurationSec?: number }
  ) => void;
  onOpenPersonalModule: (devKey: DevKey) => void;
  onPromoteNoteToProject: (note: NoteRecord) => void;
  onAttachNoteToProject: (noteId: number, projectId: number) => void;
  onDeleteNote: (noteId: number) => void;
  onPromoteDiagramToProject: (diagram: DiagramRecord) => void;
  onAttachDiagramToProject: (diagramId: number, projectId: number) => void;
  onDeleteDiagram: (diagramId: number) => void;
  onUpdateStageStatus: (stageId: number, projectId: number, status: StageStatus) => void;
  onToggleReminder: (id: number, completed: boolean) => void;
  onAddReminder: (rem: {
    projectId: number | null;
    assignee: AssigneeKey;
    visibility: VisibilityScope;
    title: string;
    dueDate: string;
  }) => void;
  onRescueProject: (project: ProjectRecord) => void;
  onOpenMeetingMode?: () => void;
  onMarkDeskNotesRead?: () => void;
}

const REFERENCE_ISO = '2026-12-19T12:00:00Z';

export const OfficeZoneDrawer: React.FC<OfficeZoneDrawerProps> = ({
  zone,
  isAuthenticated = false,
  projects,
  notes,
  diagrams,
  reminders,
  settings,
  currentDevSlot,
  personalAssistantEnabled,
  rescuingProjectId,
  onClose,
  onNavigate,
  onOpenProject,
  onOpenDiagram,
  onNewProject,
  onDropQuickDeskNote,
  onAddSharedDeskDoc,
  onUpdateNote,
  onStartBlankDeskDiagram,
  onAddPersonalNote,
  onLeaveDeskNote,
  onOpenPersonalModule,
  onPromoteNoteToProject,
  onAttachNoteToProject,
  onDeleteNote,
  onPromoteDiagramToProject,
  onAttachDiagramToProject,
  onDeleteDiagram,
  onUpdateStageStatus,
  onToggleReminder,
  onAddReminder,
  onRescueProject,
  onOpenMeetingMode,
  onMarkDeskNotesRead,
}) => {
  const [quickDeskText, setQuickDeskText] = useState('');
  const [newDocOpen, setNewDocOpen] = useState(false);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocBody, setNewDocBody] = useState('');
  const [newDocAuthor, setNewDocAuthor] = useState<DevKey>(currentDevSlot);
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [editNoteTitle, setEditNoteTitle] = useState('');
  const [editNoteBody, setEditNoteBody] = useState('');
  const [expandedProjectId, setExpandedProjectId] = useState<number | null>(null);

  const [pNoteTitle, setPNoteTitle] = useState('');
  const [pNoteBody, setPNoteBody] = useState('');
  const [deskNoteTitle, setDeskNoteTitle] = useState('');
  const [deskNoteBody, setDeskNoteBody] = useState('');
  const [todoFilter, setTodoFilter] = useState<'all' | 'dev1' | 'dev2' | 'both'>('all');
  const [quickTodoTitle, setQuickTodoTitle] = useState('');
  const [quickTodoAssignee, setQuickTodoAssignee] = useState<AssigneeKey>('both');
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    onConfirm: () => void;
  } | null>(null);

  useEffect(() => {
    if (!zone) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmState) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zone, confirmState, onClose]);

  useEffect(() => {
    setNewDocAuthor(currentDevSlot);
  }, [currentDevSlot]);

  useEffect(() => {
    if (!zone || !onMarkDeskNotesRead) return;
    const isMyDesk =
      (zone === 'dev1_desk' && currentDevSlot === 'dev1') ||
      (zone === 'dev2_desk' && currentDevSlot === 'dev2');
    if (!isMyDesk) return;
    const timer = window.setTimeout(() => {
      onMarkDeskNotesRead();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [zone, currentDevSlot, onMarkDeskNotesRead]);

  const desk = useMemo(
    () => computeDeskSummary(notes, diagrams, projects, REFERENCE_ISO),
    [notes, diagrams, projects]
  );

  const todoGrouped = useMemo(
    () => buildTodoBoardItems(projects, reminders, todoFilter),
    [projects, reminders, todoFilter]
  );

  if (!zone) return null;

  const isPersonal = zone === 'dev1_desk' || zone === 'dev2_desk';
  const devKey: DevKey = zone === 'dev2_desk' ? 'dev2' : 'dev1';
  const isOwnDesk = devKey === currentDevSlot;
  const devName = devKey === 'dev1' ? settings.dev1Name : settings.dev2Name;
  const devRole = devKey === 'dev1' ? settings.dev1Role : settings.dev2Role;
  const devAvatar =
    devKey === 'dev1'
      ? settings.dev1AvatarUrl || AVATAR_DEV1
      : settings.dev2AvatarUrl || AVATAR_DEV2;

  const personalNotes = isOwnDesk
    ? notes.filter((n) => n.scope === 'personal' && n.authorDev === devKey)
    : [];
  const deskInboxNotes = isPersonal
    ? notes
        .map((n) => ({ note: n, parsed: parseDeskNote(n) }))
        .filter((x): x is { note: NoteRecord; parsed: { targetDev: DevKey; displayTitle: string } } =>
          Boolean(x.parsed && x.parsed.targetDev === devKey)
        )
    : [];
  const sentDeskNotes = deskInboxNotes.filter((x) => x.note.authorDev === currentDevSlot);
  const devStages = isOwnDesk
    ? projects.flatMap((p) =>
        p.stages
          .filter((s) => s.assignee === devKey || s.assignee === 'both')
          .map((s) => ({ project: p, stage: s }))
      )
    : [];
  const devReminders = isOwnDesk
    ? reminders.filter((r) => {
        if (r.completed) return false;
        return r.assignee === devKey || r.assignee === 'both';
      })
    : [];

  const headerMeta: Record<InteractiveOfficeZone, { kicker: string; title: string }> = {
    shared_desk: { kicker: 'ORTAK MASA', title: 'Ortak Belgeler, Notlar & Diyagramlar' },
    dev1_desk: isOwnDesk
      ? { kicker: 'KİŞİSEL MASA', title: `${settings.dev1Name}'in Masası` }
      : { kicker: 'MASA NOTU', title: `${settings.dev1Name}'in Masasına Not Bırak` },
    dev2_desk: isOwnDesk
      ? { kicker: 'KİŞİSEL MASA', title: `${settings.dev2Name}'ın Masası` }
      : { kicker: 'MASA NOTU', title: `${settings.dev2Name}'ın Masasına Not Bırak` },
    projects_board: { kicker: 'DUVAR TAHTASI', title: 'Projeler, Planlar & Süreçler' },
    timeline_board: { kicker: 'ZAMAN PLANI', title: 'Zaman Çizelgesi' },
    todo_board: { kicker: 'GÖREV TAHTASI', title: 'To-Do Tahtası' },
  };

  const windowStart = addDaysIso('2026-12-19', -10);
  const windowEnd = addDaysIso(windowStart, 42);

  return (
    <div className="fixed inset-0 z-50 flex items-end lg:items-stretch lg:justify-end">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Paneli kapat"
        onClick={onClose}
        className="fixed inset-0 bg-[#161a2b]/45"
      />

      {/* Responsive sheet: Bottom sheet on mobile, slide-over drawer on desktop */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={headerMeta[zone].title}
        className="relative z-10 w-full max-h-[86vh] lg:max-h-none lg:h-full lg:w-[500px] xl:w-[560px] rounded-t-3xl lg:rounded-none border-t lg:border-t-0 lg:border-l border-[var(--line)] bg-[var(--surface)] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Mobile grab handle */}
        <div className="lg:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <span className="w-10 h-1.5 rounded-full bg-[var(--line)]" aria-hidden="true" />
        </div>

        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[var(--line)] shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] font-mono text-[var(--accent)] tracking-wider">
              {headerMeta[zone].kicker}
            </div>
            <h2 className="mt-0.5 text-lg font-bold text-[var(--ink)] truncate">
              {headerMeta[zone].title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="pro-icon-btn w-9 h-9 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 sm:py-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] lg:pb-5 space-y-5">
          {/* 1. SHARED DESK */}
          {zone === 'shared_desk' && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!quickDeskText.trim()) return;
                  onDropQuickDeskNote(quickDeskText.trim());
                  setQuickDeskText('');
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <input
                  type="text"
                  value={quickDeskText}
                  onChange={(e) => setQuickDeskText(e.target.value)}
                  placeholder="Masaya hızlı bir fikir veya not bırak..."
                  aria-label="Masaya hızlı not bırak"
                  className="flex-1 min-w-0 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--ink)]"
                />
                <button
                  type="submit"
                  disabled={!quickDeskText.trim()}
                  className="pro-btn pro-btn-primary h-10 px-4 text-xs disabled:opacity-50 shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Bırak</span>
                </button>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--muted)]">
                  {desk.looseNotes.length} ortak belge/not · {desk.looseDiagrams.length} taslak çizim
                </span>
                <div className="flex flex-wrap items-center gap-2.5">
                  {onOpenMeetingMode && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenMeetingMode();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2.5 py-1 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/15 transition-colors"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Toplantı Modu</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setNewDocOpen((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ink)] hover:text-[var(--accent)]"
                  >
                    <FileText className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                    <span>{newDocOpen ? 'Belgeyi Kapat' : 'Yeni Ortak Belge'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onStartBlankDeskDiagram();
                      onClose();
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline"
                  >
                    <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Masada Çiz</span>
                  </button>
                </div>
              </div>

              <VoiceNoteRecorder
                compact
                triggerLabel="Masaya Sesli Not Bırak"
                isAuthenticated={isAuthenticated}
                onSaveVoiceNote={(payload) =>
                  onAddSharedDeskDoc(currentDevSlot, payload.title, payload.content, {
                    audioDataUrl: payload.audioDataUrl,
                    audioDurationSec: payload.audioDurationSec,
                  })
                }
              />

              {newDocOpen && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newDocTitle.trim()) return;
                    onAddSharedDeskDoc(newDocAuthor, newDocTitle.trim(), newDocBody.trim());
                    setNewDocTitle('');
                    setNewDocBody('');
                    setNewDocOpen(false);
                  }}
                  className="rounded-2xl border border-[var(--wood-dark)]/40 bg-[var(--bg)] p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--ink)]">
                      Yeni Ortak Toplantı Belgesi / Notu
                    </span>
                    <select
                      aria-label="Yazan kişi"
                      value={newDocAuthor}
                      onChange={(e) => setNewDocAuthor(e.target.value as DevKey)}
                      className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--ink)]"
                    >
                      <option value="dev1">{settings.dev1Name}</option>
                      <option value="dev2">{settings.dev2Name}</option>
                    </select>
                  </div>
                  <input
                    required
                    value={newDocTitle}
                    onChange={(e) => setNewDocTitle(e.target.value)}
                    placeholder="Belge başlığı (ör. Toplantı Kararları — Yeni Özellik)"
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--ink)]"
                  />
                  <textarea
                    rows={4}
                    value={newDocBody}
                    onChange={(e) => setNewDocBody(e.target.value)}
                    placeholder="İkinizin de birlikte düzenleyip ekleme yapabileceği belge metni..."
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setNewDocOpen(false)}
                      className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs text-[var(--muted)]"
                    >
                      İptal
                    </button>
                    <button type="submit" className="pro-btn pro-btn-primary h-8 px-4 text-xs">
                      Masaya Kaydet
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-3">
                {desk.looseNotes.map((n) => {
                  const isEditing = editingNoteId === n.id;
                  const authorLabel = n.authorDev === 'dev1' ? settings.dev1Name : settings.dev2Name;
                  return (
                    <div key={n.id} className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-4 space-y-2.5">
                      {isEditing ? (
                        <div className="space-y-2.5">
                          <input
                            type="text"
                            value={editNoteTitle}
                            onChange={(e) => setEditNoteTitle(e.target.value)}
                            aria-label="Belge başlığını düzenle"
                            className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--ink)]"
                          />
                          <textarea
                            rows={5}
                            value={editNoteBody}
                            onChange={(e) => setEditNoteBody(e.target.value)}
                            aria-label="Belge içeriğini düzenle"
                            placeholder="Yeni fikir veya toplantı eklemesi yazın..."
                            className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)] leading-relaxed"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingNoteId(null)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs text-[var(--muted)]"
                            >
                              <X className="h-3.5 w-3.5" />
                              <span>Vazgeç</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (!editNoteTitle.trim()) return;
                                onUpdateNote(n.id, {
                                  title: editNoteTitle.trim(),
                                  content: editNoteBody.trim(),
                                });
                                setEditingNoteId(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-[var(--ink)] text-[var(--bg)] px-3 py-1.5 text-xs font-semibold"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>Değişiklikleri Kaydet</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-[var(--ink)]">{n.title}</div>
                              <div className="text-[11px] text-[var(--muted)]">
                                {authorLabel} · Ortak Belge · {formatRelativeTurkishTime(n.updatedAt, REFERENCE_ISO)}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                aria-label={`${n.title} belgesini düzenle`}
                                onClick={() => {
                                  setEditingNoteId(n.id);
                                  setEditNoteTitle(n.title);
                                  setEditNoteBody(n.content);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--accent)]/60"
                              >
                                <Edit3 className="h-3 w-3 text-[var(--accent)]" />
                                <span>Düzenle</span>
                              </button>
                              <button
                                type="button"
                                aria-label={`${n.title} notunu sil`}
                                onClick={() =>
                                  setConfirmState({
                                    title: 'Masa belgesini sil?',
                                    description: `"${n.title}" ortak masadan kaldırılacak.`,
                                    onConfirm: () => {
                                      onDeleteNote(n.id);
                                      setConfirmState(null);
                                    },
                                  })
                                }
                                className="p-1.5 text-[var(--muted)] hover:text-red-600 rounded-lg"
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
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                onPromoteNoteToProject(n);
                                onClose();
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-[var(--ink)] text-[var(--bg)] px-2.5 py-1.5 text-xs font-medium"
                            >
                              <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Projeye Çevir</span>
                            </button>
                            <select
                              aria-label={`${n.title} projeye bağla`}
                              defaultValue=""
                              onChange={(e) => {
                                const pid = Number(e.target.value);
                                if (pid) onAttachNoteToProject(n.id, pid);
                                e.target.value = '';
                              }}
                              className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                            >
                              <option value="">Mevcut projeye dahil et</option>
                              {projects.map((p) => (
                                <option key={p.id} value={p.id}>{p.title}</option>
                              ))}
                            </select>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}

                {desk.looseDiagrams.map((d) => (
                  <div key={d.id} className="rounded-2xl border border-[var(--line)] bg-[var(--surface-2)]/50 p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--ink)]">{d.title}</div>
                        <div className="text-[11px] text-[var(--muted)]">
                          Taslak Diyagram · {d.elements.length} parça
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`${d.title} diyagramını sil`}
                        onClick={() =>
                          setConfirmState({
                            title: 'Taslak çizimi sil?',
                            description: `"${d.title}" diyagramı kaldırılacak.`,
                            onConfirm: () => {
                              onDeleteDiagram(d.id);
                              setConfirmState(null);
                            },
                          })
                        }
                        className="p-1.5 text-[var(--muted)] hover:text-red-600 rounded-lg"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          onOpenDiagram(d.id);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)]"
                      >
                        <PenTool className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                        <span>Aç &amp; Ekle</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onPromoteDiagramToProject(d);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--ink)] text-[var(--bg)] px-2.5 py-1.5 text-xs font-medium"
                      >
                        <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Projeye Çevir</span>
                      </button>
                      <select
                        aria-label={`${d.title} diyagramını projeye bağla`}
                        defaultValue=""
                        onChange={(e) => {
                          const pid = Number(e.target.value);
                          if (pid) onAttachDiagramToProject(d.id, pid);
                          e.target.value = '';
                        }}
                        className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                      >
                        <option value="">Projeye dahil et</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>{p.title}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))}

                {desk.looseNotes.length === 0 && desk.looseDiagrams.length === 0 && (
                  <p className="text-sm text-[var(--muted)] text-center py-6">
                    Ortak masa tertemiz! Yeni bir belge, fikir veya taslak bırakabilirsiniz.
                  </p>
                )}
              </div>
            </>
          )}

          {/* 2. PERSONAL DESKS (ERKAN ERDEM / YİĞİT AVCI) */}
          {isPersonal && (
            <>
              <div className="flex items-center gap-3 rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-4">
                <AvatarImage
                  src={devAvatar}
                  alt={devName}
                  sizeClass="h-12 w-12"
                  fallbackText={devName[0] || '?'}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-[var(--ink)]">{devName}</div>
                  <div className="text-xs text-[var(--muted)]">
                    {isOwnDesk
                      ? `${devRole} · ${devStages.filter((x) => x.stage.status !== 'done').length} ortak açık aşama · ${personalNotes.length} kişisel not`
                      : 'Yalnızca not bırakabilirsiniz · Kişisel masa gizli'}
                  </div>
                </div>
              </div>

              {isOwnDesk ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenPersonalModule(devKey);
                      onClose();
                    }}
                    className="w-full rounded-2xl border border-[var(--wood-dark)]/45 bg-[var(--wood)]/25 hover:bg-[var(--wood)]/38 px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-9 w-9 rounded-xl bg-[var(--ink)] text-[var(--bg)] flex items-center justify-center shrink-0">
                        <Bot className="h-4.5 w-4.5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--ink)]">
                          Kişisel Asistanım ({personalAssistantEnabled ? 'Aktif' : 'Pasif'})
                        </div>
                        <div className="text-[11px] text-[var(--ink-2)] truncate">
                          Yalnızca sana özel 2. katman dijital asistan, notlar ve hatırlatmalar
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-[var(--accent)] shrink-0" />
                  </button>

                  {deskInboxNotes.length > 0 && (
                    <div className="space-y-2 rounded-2xl border border-[var(--accent)]/35 bg-[var(--accent)]/8 p-4">
                      <div className="text-xs font-bold text-[var(--ink)]">
                        Masana Bırakılan Notlar ({deskInboxNotes.length})
                      </div>
                      <div className="space-y-2">
                        {deskInboxNotes.map(({ note: n, parsed }) => {
                          const senderName =
                            n.authorDev === 'dev1' ? settings.dev1Name : settings.dev2Name;
                          const senderAvatar =
                            n.authorDev === 'dev1'
                              ? settings.dev1AvatarUrl || AVATAR_DEV1
                              : settings.dev2AvatarUrl || AVATAR_DEV2;
                          return (
                            <div
                              key={n.id}
                              className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-3 space-y-2"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <AvatarImage
                                    src={senderAvatar}
                                    alt={senderName}
                                    sizeClass="h-6 w-6"
                                    fallbackText={senderName[0] || '?'}
                                  />
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-[var(--ink)] truncate">
                                      {parsed.displayTitle}
                                    </div>
                                    <div className="text-[10.5px] text-[var(--muted)]">
                                      {senderName} · {formatRelativeTurkishTime(n.createdAt, REFERENCE_ISO)}
                                    </div>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  aria-label={`${parsed.displayTitle} notunu sil`}
                                  onClick={() => onDeleteNote(n.id)}
                                  className="p-1 text-[var(--muted)] hover:text-red-600 shrink-0"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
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
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!pNoteTitle.trim()) return;
                      onAddPersonalNote(devKey, pNoteTitle.trim(), pNoteBody.trim());
                      setPNoteTitle('');
                      setPNoteBody('');
                    }}
                    className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-4 space-y-2.5"
                  >
                    <div className="text-xs font-semibold text-[var(--ink)]">Kişisel Not Ekle</div>
                    <input
                      required
                      value={pNoteTitle}
                      onChange={(e) => setPNoteTitle(e.target.value)}
                      placeholder="Başlık..."
                      className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)]"
                    />
                    <textarea
                      rows={2}
                      value={pNoteBody}
                      onChange={(e) => setPNoteBody(e.target.value)}
                      placeholder="Yalnızca senin görebileceğin kişisel çalışma notu..."
                      className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
                    />
                    <div className="flex justify-end">
                      <button type="submit" className="pro-btn pro-btn-primary h-8 px-4 text-xs">
                        Notu Kaydet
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

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-[var(--muted)]">Kişisel Notlarım ({personalNotes.length})</div>
                    {personalNotes.length === 0 ? (
                      <p className="text-xs text-[var(--muted)] py-2">Henüz kişisel notun yok.</p>
                    ) : (
                      personalNotes.map((n) => (
                        <div key={n.id} className="rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-3 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="text-sm font-medium text-[var(--ink)]">{n.title}</div>
                            <button
                              type="button"
                              aria-label={`${n.title} notunu sil`}
                              onClick={() => onDeleteNote(n.id)}
                              className="p-1 text-[var(--muted)] hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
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
                          {n.content && <p className="text-xs text-[var(--muted)] whitespace-pre-line">{n.content}</p>}
                        </div>
                      ))
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-[var(--muted)]">Üzerindeki Aşamalar ({devStages.length})</div>
                    {devStages.slice(0, 6).map(({ project, stage }) => (
                      <div key={stage.id} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2.5">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--ink)] truncate">{stage.title}</div>
                          <div className="text-[11px] text-[var(--muted)] truncate">{project.title}</div>
                        </div>
                        <select
                          aria-label={`${stage.title} durumu`}
                          value={stage.status}
                          onChange={(e) =>
                            onUpdateStageStatus(stage.id, project.id, e.target.value as StageStatus)
                          }
                          className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--ink)] shrink-0"
                        >
                          {Object.entries(STAGE_STATUS_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>{v}</option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>

                  {devReminders.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-[var(--muted)]">Hatırlatmalar ({devReminders.length})</div>
                      {devReminders.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => onToggleReminder(r.id, true)}
                          className="w-full flex items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2.5 text-left hover:bg-[var(--surface-2)]/60"
                        >
                          <span className="text-xs text-[var(--ink)] truncate">{r.title}</span>
                          <span className="text-[11px] font-mono text-[var(--muted)] shrink-0">
                            {formatTurkishShortDate(r.dueDate)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface-2)]/55 px-4 py-3 flex items-center gap-2.5">
                    <Lock className="h-4 w-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                    <p className="text-xs text-[var(--muted)] leading-relaxed">
                      Bu masada yalnızca <strong className="font-semibold text-[var(--ink)]">{devName}</strong> için not bırakabilirsiniz.
                    </p>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!deskNoteTitle.trim()) return;
                      onLeaveDeskNote?.(devKey, deskNoteTitle.trim(), deskNoteBody.trim());
                      setDeskNoteTitle('');
                      setDeskNoteBody('');
                    }}
                    className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-4 space-y-2.5"
                  >
                    <div className="text-xs font-semibold text-[var(--ink)]">
                      Masaya Not Bırak
                    </div>
                    <input
                      required
                      value={deskNoteTitle}
                      onChange={(e) => setDeskNoteTitle(e.target.value)}
                      placeholder="Not başlığı..."
                      className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)]"
                    />
                    <textarea
                      rows={3}
                      value={deskNoteBody}
                      onChange={(e) => setDeskNoteBody(e.target.value)}
                      placeholder={`${devName} için kısa bir not yazın...`}
                      className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={!deskNoteTitle.trim()}
                        className="pro-btn pro-btn-primary h-9 px-4 text-xs disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Masaya Bırak</span>
                      </button>
                    </div>
                  </form>

                  {onLeaveDeskNote && (
                    <VoiceNoteRecorder
                      compact
                      triggerLabel="Sesli Not Bırak"
                      isAuthenticated={isAuthenticated}
                      onSaveVoiceNote={(payload) =>
                        onLeaveDeskNote(devKey, payload.title, payload.content, {
                          audioDataUrl: payload.audioDataUrl,
                          audioDurationSec: payload.audioDurationSec,
                        })
                      }
                    />
                  )}

                  {sentDeskNotes.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-[var(--muted)]">
                        Bıraktığın Notlar ({sentDeskNotes.length})
                      </div>
                      {sentDeskNotes.map(({ note: n, parsed }) => (
                        <div
                          key={n.id}
                          className="rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[var(--ink)] truncate">
                                {parsed.displayTitle}
                              </div>
                              <div className="text-[10.5px] text-[var(--muted)]">
                                {formatRelativeTurkishTime(n.createdAt, REFERENCE_ISO)}
                              </div>
                            </div>
                            <button
                              type="button"
                              aria-label={`${parsed.displayTitle} notunu sil`}
                              onClick={() => onDeleteNote(n.id)}
                              className="p-1 text-[var(--muted)] hover:text-red-600 shrink-0"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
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
                            <p className="text-xs text-[var(--muted)] whitespace-pre-line">
                              {n.content}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* 3. PROJECTS BOARD (With Expandable Plans & Execution Progress) */}
          {zone === 'projects_board' && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--muted)]">
                  {projects.length} yürütülen proje · Planları görmek için projeye tıklayın
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onNewProject();
                      onClose();
                    }}
                    className="pro-btn pro-btn-primary h-8 px-3 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Yeni Proje</span>
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {projects.map((p) => {
                  const pct = computeProjectProgress(p);
                  const isExpanded = expandedProjectId === p.id;
                  return (
                    <div key={p.id} className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedProjectId(isExpanded ? null : p.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-semibold text-[var(--ink)] truncate">
                              {p.title}
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-[var(--muted)] shrink-0" />
                            )}
                          </div>
                          <div className="text-xs text-[var(--muted)] tabular-nums mt-0.5">
                            {STATUS_LABELS[p.status]} · {p.plans.length} plan · {p.stages.length} aşama · %{pct}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onOpenProject(p.id);
                            onClose();
                          }}
                          className="text-xs font-semibold text-[var(--accent)] inline-flex items-center gap-1 shrink-0 hover:underline"
                        >
                          <span>Tam Görünüm</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>

                      <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                        <div
                          className="h-full bg-[#5f8d68] rounded-full transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setExpandedProjectId(isExpanded ? null : p.id)}
                          className="text-[11px] font-medium text-[var(--accent)] hover:underline truncate"
                        >
                          {isExpanded ? 'Plan & süreçleri gizle' : 'Planları ve uygulanma durumunu incele'}
                        </button>
                        <button
                          type="button"
                          disabled={rescuingProjectId === p.id}
                          onClick={() => {
                            onRescueProject(p);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--wood-dark)]/40 bg-[var(--wood)]/25 px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] shrink-0 disabled:opacity-60"
                        >
                          <Sparkles className="h-3 w-3 text-[var(--accent)]" />
                          <span>Plan B</span>
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="mt-2 pt-3 border-t border-[var(--line)] space-y-3">
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--muted)]">
                              Planlar ({p.plans.length})
                            </div>
                            {p.plans.map((plan) => (
                              <div
                                key={plan.id}
                                className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2 space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-[var(--ink)]">
                                    {plan.name}
                                  </span>
                                  <span
                                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                                      plan.status === 'active'
                                        ? 'bg-[#5f8d68]/15 text-[#3f6e49] dark:text-[#98c8a0]'
                                        : 'bg-[var(--surface-2)] text-[var(--muted)]'
                                    }`}
                                  >
                                    {plan.status === 'active' ? 'Aktif Plan' : 'Alternatif'}
                                  </span>
                                </div>
                                {plan.rationale && (
                                  <p className="text-[11px] text-[var(--muted)] leading-snug">
                                    {plan.rationale}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>

                          <div className="space-y-1.5">
                            <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--muted)]">
                              Uygulanma Durumu — Aşamalar ({p.stages.length})
                            </div>
                            {p.stages.map((st) => {
                              const who =
                                st.assignee === 'dev1'
                                  ? settings.dev1Name
                                  : st.assignee === 'dev2'
                                    ? settings.dev2Name
                                    : 'Ortak';
                              return (
                                <div
                                  key={st.id}
                                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2"
                                >
                                  <div className="min-w-0">
                                    <div className="text-xs font-medium text-[var(--ink)] truncate">
                                      {st.title}
                                    </div>
                                    <div className="text-[10px] text-[var(--muted)] truncate">
                                      {who} · {formatTurkishShortDate(st.endDate)}
                                    </div>
                                  </div>
                                  <select
                                    aria-label={`${st.title} uygulanma durumu`}
                                    value={st.status}
                                    onChange={(e) =>
                                      onUpdateStageStatus(st.id, p.id, e.target.value as StageStatus)
                                    }
                                    className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2 py-1 text-[11px] text-[var(--ink)] shrink-0"
                                  >
                                    {Object.entries(STAGE_STATUS_LABELS).map(([k, v]) => (
                                      <option key={k} value={k}>{v}</option>
                                    ))}
                                  </select>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  onNavigate('projects');
                  onClose();
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--line)] py-2.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-2)]"
              >
                <FolderKanban className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Tüm Projeler Sayfasını Aç</span>
              </button>
            </>
          )}

          {/* 4. TIMELINE BOARD */}
          {zone === 'timeline_board' && (
            <>
              <p className="text-xs text-[var(--muted)]">
                Yaklaşan aşamaların özet zaman dağılımı. Sürükleyip tarih değiştirmek için tam çizelgeye geçin.
              </p>
              <div className="space-y-3">
                {projects.flatMap((p) => p.stages.map((s) => ({ p, s }))).slice(0, 10).map(({ p, s }) => {
                  const bar = computeTimelineBar(s.startDate, s.endDate, windowStart, windowEnd);
                  const tone =
                    s.status === 'done'
                      ? 'bg-[#5f8d68]'
                      : s.status === 'blocked'
                        ? 'bg-red-600'
                        : s.status === 'in_progress'
                          ? 'bg-[var(--ink)]'
                          : 'bg-[var(--wood)]';
                  return (
                    <div key={s.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-medium text-[var(--ink)] truncate">{s.title}</span>
                        <span className="text-[11px] font-mono text-[var(--muted)] tabular-nums shrink-0">
                          {formatTurkishShortDate(s.startDate)} – {formatTurkishShortDate(s.endDate)}
                        </span>
                      </div>
                      <div className="relative h-3.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                        <div
                          className={`absolute top-0 bottom-0 rounded-full ${tone}`}
                          style={{ left: `${bar.leftPct}%`, width: `${Math.max(bar.widthPct, 6)}%` }}
                        />
                      </div>
                      <div className="text-[10.5px] text-[var(--muted)]">{p.title}</div>
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => {
                  onNavigate('timeline');
                  onClose();
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--ink)] text-[var(--bg)] py-2.5 text-xs font-semibold"
              >
                <CalendarRange className="h-3.5 w-3.5" />
                <span>Sürüklenebilir Zaman Çizelgesini Aç</span>
              </button>
            </>
          )}

          {/* 5. INTERACTIVE TO-DO BOARD */}
          {zone === 'todo_board' && (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['all', 'dev1', 'dev2', 'both'] as const).map((k) => {
                  const label =
                    k === 'all'
                      ? 'Tümü'
                      : k === 'dev1'
                        ? settings.dev1Name
                        : k === 'dev2'
                          ? settings.dev2Name
                          : 'Ortak';
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setTodoFilter(k)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                        todoFilter === k
                          ? 'bg-[var(--ink)] text-[var(--bg)]'
                          : 'bg-[var(--surface-2)] text-[var(--ink-2)]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!quickTodoTitle.trim()) return;
                  onAddReminder({
                    projectId: null,
                    assignee: quickTodoAssignee,
                    visibility: 'shared',
                    title: quickTodoTitle.trim(),
                    dueDate: '2026-12-23',
                  });
                  setQuickTodoTitle('');
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <input
                  type="text"
                  value={quickTodoTitle}
                  onChange={(e) => setQuickTodoTitle(e.target.value)}
                  placeholder="To-Do tahtasına hızlı görev ekle..."
                  aria-label="Hızlı görev ekle"
                  className="flex-1 min-w-0 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
                />
                <div className="flex gap-1.5 shrink-0">
                  <select
                    value={quickTodoAssignee}
                    onChange={(e) => setQuickTodoAssignee(e.target.value as AssigneeKey)}
                    aria-label="Görev sorumlusu"
                    className="rounded-xl border border-[var(--line)] bg-[var(--bg)] px-2 py-2 text-xs text-[var(--ink)]"
                  >
                    <option value="both">Ortak</option>
                    <option value="dev1">{settings.dev1Name}</option>
                    <option value="dev2">{settings.dev2Name}</option>
                  </select>
                  <button
                    type="submit"
                    disabled={!quickTodoTitle.trim()}
                    className="pro-btn pro-btn-primary h-9 px-3 text-xs disabled:opacity-50"
                  >
                    Ekle
                  </button>
                </div>
              </form>

              {([
                { key: 'todo', label: 'Yapılacak', tone: 'bg-[#f6df9d]/40 border-[#e4c469]/50' },
                { key: 'in_progress', label: 'Sürüyor', tone: 'bg-[#cce0f5]/40 border-[#9cbde2]/50' },
                { key: 'done', label: 'Bitti', tone: 'bg-[#cfe6d5]/40 border-[#90c49f]/50' },
              ] as const).map((col) => {
                const colItems = todoGrouped[col.key];
                return (
                  <div key={col.key} className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink-2)]">
                      <span className="inline-flex items-center gap-1.5">
                        <CheckSquare className="h-3.5 w-3.5 text-[var(--accent)]" />
                        <span>{col.label}</span>
                      </span>
                      <span className="font-mono text-[11px] text-[var(--muted)]">{colItems.length}</span>
                    </div>
                    {colItems.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[var(--line)] px-3 py-3 text-xs text-[var(--muted)]">
                        Bu sütunda görev yok.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {colItems.map((item) => (
                          <div
                            key={item.id}
                            className={`rounded-xl border px-3 py-2.5 flex items-start gap-2.5 ${col.tone}`}
                          >
                            <button
                              type="button"
                              aria-label={`${item.title} tamamlandı durumunu değiştir`}
                              onClick={() => {
                                if (item.kind === 'reminder') {
                                  onToggleReminder(item.sourceId, item.column !== 'done');
                                } else if (item.projectId !== null) {
                                  onUpdateStageStatus(
                                    item.sourceId,
                                    item.projectId,
                                    item.column === 'done' ? 'todo' : 'done'
                                  );
                                }
                              }}
                              className={`mt-0.5 h-5 w-5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                item.column === 'done'
                                  ? 'bg-[#5f8d68] border-[#5f8d68] text-white'
                                  : 'bg-[var(--surface)] border-[var(--line)]'
                              }`}
                            >
                              {item.column === 'done' && <Check className="h-3 w-3" strokeWidth={3} />}
                            </button>
                            <div className="min-w-0 flex-1">
                              <div className={`text-xs font-semibold ${item.column === 'done' ? 'line-through text-[var(--muted)]' : 'text-[var(--ink)]'}`}>
                                {item.title}
                              </div>
                              <div className="mt-0.5 text-[10.5px] text-[var(--muted)] tabular-nums">
                                {item.projectTitle} · {formatTurkishShortDate(item.dueDate)}
                                {item.checklistTotal > 0 ? ` · ${item.checklistDone}/${item.checklistTotal}` : ''}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>
      </aside>

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel="Sil"
        onCancel={() => setConfirmState(null)}
        onConfirm={() => confirmState?.onConfirm()}
      />
    </div>
  );
};
