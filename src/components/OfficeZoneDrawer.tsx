import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarRange,
  Check,
  CheckSquare,
  FolderKanban,
  FolderPlus,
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
import { computeDeskSummary, formatRelativeTurkishTime } from '../utils/deskHelpers';
import {
  addDaysIso,
  computeProjectProgress,
  computeTimelineBar,
  formatTurkishShortDate,
} from '../utils/projectMetrics';
import { AvatarImage } from './AvatarImage';
import { ConfirmDialog } from './ConfirmDialog';

interface OfficeZoneDrawerProps {
  zone: InteractiveOfficeZone | null;
  projects: ProjectRecord[];
  notes: NoteRecord[];
  diagrams: DiagramRecord[];
  reminders: ReminderRecord[];
  settings: WorkspaceSettings;
  rescuingProjectId?: number | null;
  onClose: () => void;
  onNavigate: (section: NavSection) => void;
  onOpenProject: (id: number) => void;
  onOpenDiagram: (id: number) => void;
  onNewProject: () => void;
  onDropQuickDeskNote: (title: string) => void;
  onStartBlankDeskDiagram: () => void;
  onAddPersonalNote: (authorDev: DevKey, title: string, content: string) => void;
  onPromoteNoteToProject: (note: NoteRecord) => void;
  onAttachNoteToProject: (noteId: number, projectId: number) => void;
  onDeleteNote: (noteId: number) => void;
  onPromoteDiagramToProject: (diagram: DiagramRecord) => void;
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
}

const REFERENCE_ISO = '2026-12-19T12:00:00Z';

export const OfficeZoneDrawer: React.FC<OfficeZoneDrawerProps> = ({
  zone,
  projects,
  notes,
  diagrams,
  reminders,
  settings,
  rescuingProjectId,
  onClose,
  onNavigate,
  onOpenProject,
  onOpenDiagram,
  onNewProject,
  onDropQuickDeskNote,
  onStartBlankDeskDiagram,
  onAddPersonalNote,
  onPromoteNoteToProject,
  onAttachNoteToProject,
  onDeleteNote,
  onPromoteDiagramToProject,
  onDeleteDiagram,
  onUpdateStageStatus,
  onToggleReminder,
  onAddReminder,
  onRescueProject,
}) => {
  const [quickDeskText, setQuickDeskText] = useState('');
  const [pNoteTitle, setPNoteTitle] = useState('');
  const [pNoteBody, setPNoteBody] = useState('');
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
  const devName = devKey === 'dev1' ? settings.dev1Name : settings.dev2Name;
  const devRole = devKey === 'dev1' ? settings.dev1Role : settings.dev2Role;
  const devAvatar = devKey === 'dev1' ? AVATAR_DEV1 : AVATAR_DEV2;

  const personalNotes = notes.filter((n) => n.scope === 'personal' && n.authorDev === devKey);
  const devStages = projects.flatMap((p) =>
    p.stages
      .filter((s) => s.assignee === devKey || s.assignee === 'both')
      .map((s) => ({ project: p, stage: s }))
  );
  const devReminders = reminders.filter((r) => !r.completed && (r.assignee === devKey || r.assignee === 'both'));

  const headerMeta: Record<InteractiveOfficeZone, { kicker: string; title: string }> = {
    shared_desk: { kicker: 'ORTAK MASA', title: 'Ortak Notlar & Taslaklar' },
    dev1_desk: { kicker: 'KİŞİSEL MASA', title: `${settings.dev1Name}'ın Masası` },
    dev2_desk: { kicker: 'KİŞİSEL MASA', title: `${settings.dev2Name}'in Masası` },
    projects_board: { kicker: 'DUVAR TAHTASI', title: 'Proje Tahtası' },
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
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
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

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--muted)]">
                  {desk.looseNotes.length} serbest not · {desk.looseDiagrams.length} taslak çizim
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onStartBlankDeskDiagram();
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:underline"
                >
                  <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Masada Çiz</span>
                </button>
              </div>

              <div className="space-y-3">
                {desk.looseNotes.map((n) => (
                  <div key={n.id} className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--ink)]">{n.title}</div>
                        <div className="text-[11px] text-[var(--muted)]">
                          Masa Notu · {formatRelativeTurkishTime(n.updatedAt, REFERENCE_ISO)}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`${n.title} notunu sil`}
                        onClick={() =>
                          setConfirmState({
                            title: 'Masa notunu sil?',
                            description: `"${n.title}" notu ortak masadan kaldırılacak.`,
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
                    {n.content && (
                      <p className="text-xs text-[var(--muted)] leading-relaxed">{n.content}</p>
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
                        <option value="">Projeye bağla</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>{p.title}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))}

                {desk.looseDiagrams.map((d) => (
                  <div key={d.id} className="rounded-2xl border border-[var(--line)] bg-[var(--surface-2)]/50 p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--ink)]">{d.title}</div>
                        <div className="text-[11px] text-[var(--muted)]">
                          Taslak Çizim · {d.elements.length} parça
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
                    </div>
                  </div>
                ))}

                {desk.looseNotes.length === 0 && desk.looseDiagrams.length === 0 && (
                  <p className="text-sm text-[var(--muted)] text-center py-6">
                    Ortak masa tertemiz! Yeni bir fikir veya taslak bırakabilirsiniz.
                  </p>
                )}
              </div>
            </>
          )}

          {/* 2. PERSONAL DESKS (ERKAN / DENIZ) */}
          {isPersonal && (
            <>
              <div className="flex items-center gap-3 rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-4">
                <AvatarImage
                  src={devAvatar}
                  alt={devName}
                  sizeClass="h-12 w-12"
                  fallbackText={devName[0] || '?'}
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[var(--ink)]">{devName}</div>
                  <div className="text-xs text-[var(--muted)]">
                    {devRole} · {personalNotes.length} kişisel not · {devStages.filter((x) => x.stage.status !== 'done').length} açık aşama
                  </div>
                </div>
              </div>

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
                  placeholder="Yalnızca bu masaya ait kişisel çalışma notu..."
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
                />
                <div className="flex justify-end">
                  <button type="submit" className="pro-btn pro-btn-primary h-8 px-4 text-xs">
                    Notu Kaydet
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--muted)]">Kişisel Notlar ({personalNotes.length})</div>
                {personalNotes.length === 0 ? (
                  <p className="text-xs text-[var(--muted)] py-2">Bu masada henüz kişisel not yok.</p>
                ) : (
                  personalNotes.map((n) => (
                    <div key={n.id} className="rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-3 space-y-1">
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
          )}

          {/* 3. PROJECTS BOARD */}
          {zone === 'projects_board' && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--muted)]">{projects.length} kayıtlı proje</span>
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
                  return (
                    <div key={p.id} className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[var(--ink)]">{p.title}</div>
                          <div className="text-xs text-[var(--muted)] tabular-nums">
                            {STATUS_LABELS[p.status]} · {p.plans.length} plan · {p.stages.length} aşama · %{pct}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onOpenProject(p.id);
                            onClose();
                          }}
                          className="text-xs font-semibold text-[var(--accent)] inline-flex items-center gap-1 shrink-0 hover:underline"
                        >
                          <span>Aç</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                        <div
                          className="h-full bg-[#5f8d68] rounded-full transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-[var(--muted)] truncate">
                          {p.nextCheckpoint || p.stalledReason || 'Sonraki adım tanımlanmadı'}
                        </span>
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
