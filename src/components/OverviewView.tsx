import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  FileText,
  FolderPlus,
  Link2,
  PenTool,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  AVATAR_DEV1,
  AVATAR_DEV2,
  STATUS_LABELS,
  type DiagramRecord,
  type NavSection,
  type NoteRecord,
  type ProjectRecord,
  type ReminderRecord,
  type WorkspaceSettings,
} from '../types';
import {
  computeProjectProgress,
  countProjectsByStatus,
  detectStalledProjects,
  formatTurkishShortDate,
} from '../utils/projectMetrics';
import { computeDeskSummary, formatRelativeTurkishTime } from '../utils/deskHelpers';
import { AvatarImage } from './AvatarImage';
import { HandUnderline } from './HandUnderline';
import { ConfirmDialog } from './ConfirmDialog';
import { ProjectsPerformanceChart } from './ProjectsPerformanceChart';
import { TaskRatesSummaryCard } from './TaskRatesSummaryCard';

interface OverviewViewProps {
  projects: ProjectRecord[];
  notes: NoteRecord[];
  diagrams: DiagramRecord[];
  reminders: ReminderRecord[];
  settings: WorkspaceSettings;
  rescuingProjectId?: number | null;
  onNavigate: (section: NavSection) => void;
  onOpenProject: (projectId: number) => void;
  onOpenDiagram: (diagramId: number) => void;
  onNewProject: () => void;
  onToggleReminder: (reminderId: number) => void;
  onDropQuickDeskNote: (title: string) => void;
  onStartBlankDeskDiagram: () => void;
  onPromoteNoteToProject: (note: NoteRecord) => void;
  onAttachNoteToProject: (noteId: number, projectId: number) => void;
  onDeleteNote: (noteId: number) => void;
  onPromoteDiagramToProject: (diagram: DiagramRecord) => void;
  onAttachDiagramToProject: (diagramId: number, projectId: number) => void;
  onDeleteDiagram: (diagramId: number) => void;
  onRescueProject: (project: ProjectRecord) => void;
}

const REFERENCE_DATE = '2026-12-19T12:00:00Z';
const PASTEL_SURFACES = ['#f3debe', '#dcebe2', '#e5ddf0', '#f5dfd4'];

export const OverviewView: React.FC<OverviewViewProps> = ({
  projects,
  notes,
  diagrams,
  reminders,
  settings,
  rescuingProjectId,
  onNavigate,
  onOpenProject,
  onOpenDiagram,
  onNewProject,
  onToggleReminder,
  onDropQuickDeskNote,
  onStartBlankDeskDiagram,
  onPromoteNoteToProject,
  onAttachNoteToProject,
  onDeleteNote,
  onPromoteDiagramToProject,
  onAttachDiagramToProject,
  onDeleteDiagram,
  onRescueProject,
}) => {
  const [quickScrap, setQuickScrap] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: 'note'; id: number; title: string }
    | { kind: 'diagram'; id: number; title: string }
    | null
  >(null);

  const counts = countProjectsByStatus(projects);
  const stalled = detectStalledProjects(projects, REFERENCE_DATE, 7);
  const openReminders = reminders.filter((r) => !r.completed).slice(0, 5);
  const pinnedNotes = notes.slice(0, 4);

  const desk = useMemo(
    () => computeDeskSummary(notes, diagrams, projects, REFERENCE_DATE),
    [notes, diagrams, projects]
  );

  const dev1ActiveStages = projects.flatMap((p) =>
    p.stages.filter((s) => (s.assignee === 'dev1' || s.assignee === 'both') && s.status !== 'done')
  );
  const dev2ActiveStages = projects.flatMap((p) =>
    p.stages.filter((s) => (s.assignee === 'dev2' || s.assignee === 'both') && s.status !== 'done')
  );

  const devName = (key: 'dev1' | 'dev2' | 'both') => {
    if (key === 'dev1') return settings.dev1Name;
    if (key === 'dev2') return settings.dev2Name;
    return `${settings.dev1Name} & ${settings.dev2Name}`;
  };

  const handleQuickDropSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickScrap.trim();
    if (!trimmed) return;
    onDropQuickDeskNote(trimmed);
    setQuickScrap('');
  };

  return (
    <div className="space-y-10">
      {/* Editorial Hero */}
      <section className="pro-rise pt-1 pb-2 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-[60ch]">
          <div className="pro-eyebrow mb-3">
            <span className="pro-eyebrow-num">00 /</span>
            <span>ORTAK STÜDYO</span>
          </div>
          <h1
            className="font-head font-extrabold text-[var(--ink)] leading-[1.08] tracking-[-0.03em]"
            style={{ fontSize: 'clamp(28px, 4vw, 44px)' }}
          >
            Fikirden tamamlamaya <HandUnderline>ortak</HandUnderline> çalışma masası.
          </h1>
          <p className="mt-3 text-[15.5px] leading-[1.6] text-[var(--ink-2)] max-w-[56ch]">
            {settings.dev1Name} ve {settings.dev2Name} için fikirleri masaya bırakın, diyagramla geliştirin ve projeye dönüştürün.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onStartBlankDeskDiagram}
            className="pro-btn"
          >
            <PenTool className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            <span>Masada Çiz</span>
          </button>
          <button
            type="button"
            onClick={onNewProject}
            className="pro-btn pro-btn-primary"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Yeni Fikir / Proje</span>
          </button>
        </div>
      </section>

      <hr className="pro-divider" />

      {/* Metric Strip */}
      <section aria-label="Proje döngüsü özeti" className="grid grid-cols-2 lg:grid-cols-4 gap-4 pro-rise" style={{ ['--rd' as string]: '0.07s' }}>
        <div className="pro-card p-5">
          <div className="pro-label">Masada Bekleyen</div>
          <div className="mt-2 font-head text-3xl font-bold text-[var(--accent)] tabular-nums">
            {desk.looseNotes.length + desk.looseDiagrams.length}
          </div>
          <div className="mt-1.5 text-[13px] text-[var(--muted)] tabular-nums">
            {desk.looseNotes.length} not · {desk.looseDiagrams.length} taslak çizim
          </div>
        </div>

        <div className="pro-card p-5">
          <div className="pro-label">Aktif Projeler</div>
          <div className="mt-2 font-head text-3xl font-bold text-[var(--ink)] tabular-nums">
            {counts.active}
          </div>
          <div className="mt-1.5 text-[13px] text-[var(--muted)] tabular-nums">
            {counts.planning} planlamada · {counts.idea} ham fikir
          </div>
        </div>

        <div className="pro-card p-5">
          <div className="pro-label">Dikkat Gerektirenler</div>
          <div className="mt-2 font-head text-3xl font-bold text-[var(--accent)] tabular-nums">
            {stalled.length}
          </div>
          <div className="mt-1.5 text-[13px] text-[var(--muted)] tabular-nums">
            {counts.paused} beklemede · Plan B hazır
          </div>
        </div>

        <div className="pro-card p-5">
          <div className="pro-label">Açık Hatırlatıcı</div>
          <div className="mt-2 font-head text-3xl font-bold text-[var(--ink)] tabular-nums">
            {openReminders.length}
          </div>
          <div className="mt-1.5 text-[13px] text-[var(--muted)] tabular-nums">
            Toplam {reminders.length} kayıt içinde
          </div>
        </div>
      </section>

      {/* ===== 01 / ORTAK MASA — Loose Scraps, Quick Drop & Triage ===== */}
      <section aria-labelledby="sec-desk" className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <div>
            <div className="pro-eyebrow mb-2">
              <span className="pro-eyebrow-num">01 /</span>
              <span>ORTAK MASA</span>
            </div>
            <h2 id="sec-desk" className="pro-section-h2 text-2xl sm:text-[28px] leading-tight">
              Masaya Bırakılan Notlar &amp; Taslaklar
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setReviewOpen((v) => !v)}
            className="pro-btn h-9 text-xs self-start sm:self-auto"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            <span>{reviewOpen ? 'Özeti Gizle' : `Masayı Toparla (${desk.totalWaiting})`}</span>
          </button>
        </div>

        {reviewOpen && (
          <div className="pro-village-card meridyen-panel-enter p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="font-pixel text-[10px] tracking-[0.08em] uppercase text-[var(--accent)]">
                Haftalık Masa Kontrolü
              </div>
              <p className="text-sm text-[var(--ink-2)] leading-relaxed">
                Masada <strong className="text-[var(--ink)]">{desk.looseNotes.length} serbest not</strong>,{' '}
                <strong className="text-[var(--ink)]">{desk.looseDiagrams.length} taslak diyagram</strong>,{' '}
                <strong className="text-[var(--ink)]">{desk.ideaProjects.length} ham fikir</strong> ve{' '}
                <strong className="text-[var(--ink)]">{desk.stalledProjects.length} duraklayan proje</strong> bekliyor.
                İşe yarayanları projeye çevirin, diğerlerini temizleyin.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('notes')}
              className="pro-village-btn self-start sm:self-auto"
            >
              TÜM NOTLAR
            </button>
          </div>
        )}

        {/* Quick Drop Bar */}
        <form onSubmit={handleQuickDropSubmit} className="pro-card p-3 sm:p-4 flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={quickScrap}
            onChange={(e) => setQuickScrap(e.target.value)}
            placeholder="Masaya hızlı bir fikir, sohbet notu veya hatırlamak istediğin bir şey bırak..."
            className="flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--focus)]/40"
            aria-label="Masaya hızlı not bırak"
          />
          <button
            type="submit"
            disabled={!quickScrap.trim()}
            className="pro-btn pro-btn-primary h-[42px]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Masaya Bırak</span>
          </button>
        </form>

        {/* Loose Desk Items Grid */}
        {desk.looseNotes.length === 0 && desk.looseDiagrams.length === 0 ? (
          <div className="pro-card p-6 text-center text-sm text-[var(--muted)]">
            Masa şu an tertemiz — yeni bir sohbet fikri veya taslak diyagram bıraktığınızda burada görünecek.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {desk.looseNotes.map((note) => (
              <article
                key={`desk-note-${note.id}`}
                className="pro-card pro-card-lift p-4 flex flex-col justify-between gap-3 border-t-4 border-t-[var(--wood)]"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--accent)]">
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Masa Notu</span>
                    </span>
                    <span className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                      {formatRelativeTurkishTime(note.updatedAt, REFERENCE_DATE)}
                    </span>
                  </div>
                  <h3 className="font-head font-bold text-[15.5px] text-[var(--ink)] leading-snug">
                    {note.title}
                  </h3>
                  {note.content && (
                    <p className="text-[13px] text-[var(--ink-2)] leading-relaxed line-clamp-3">
                      {note.content}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-[var(--line)] flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onPromoteNoteToProject(note)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--ink)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--bg)] hover:opacity-90 transition-opacity"
                  >
                    <FolderPlus className="h-3 w-3" aria-hidden="true" />
                    <span>Projeye Çevir</span>
                  </button>

                  {projects.length > 0 && (
                    <label className="relative inline-flex items-center">
                      <span className="sr-only">{note.title} notunu mevcut projeye bağla</span>
                      <Link2 className="h-3 w-3 text-[var(--muted)] absolute left-2 pointer-events-none" aria-hidden="true" />
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          const pid = Number(e.target.value);
                          if (pid > 0) onAttachNoteToProject(note.id, pid);
                          e.target.value = '';
                        }}
                        className="rounded-lg border border-[var(--line)] bg-[var(--surface-2)] pl-6 pr-2 py-1 text-[11px] font-semibold text-[var(--ink-2)] max-w-[130px]"
                      >
                        <option value="">Projeye bağla</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>{p.title}</option>
                        ))}
                      </select>
                    </label>
                  )}

                  <button
                    type="button"
                    aria-label={`${note.title} notunu masadan sil`}
                    onClick={() => setPendingDelete({ kind: 'note', id: note.id, title: note.title })}
                    className="ml-auto rounded-lg p-1.5 text-[var(--muted)] hover:text-red-600 hover:bg-red-500/10 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </article>
            ))}

            {desk.looseDiagrams.map((diag) => (
              <article
                key={`desk-diag-${diag.id}`}
                className="pro-card pro-card-lift p-4 flex flex-col justify-between gap-3 border-t-4 border-t-[var(--accent)]"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--accent)]">
                      <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Taslak Çizim ({diag.elements.length} parça)</span>
                    </span>
                    <span className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                      {formatRelativeTurkishTime(diag.updatedAt, REFERENCE_DATE)}
                    </span>
                  </div>
                  <h3 className="font-head font-bold text-[15.5px] text-[var(--ink)] leading-snug">
                    {diag.title}
                  </h3>
                  {diag.description && (
                    <p className="text-[13px] text-[var(--ink-2)] leading-relaxed line-clamp-2">
                      {diag.description}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-[var(--line)] flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenDiagram(diag.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--wood-dark)]/50 bg-[var(--wood)]/20 px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--wood)]/35 transition-colors"
                  >
                    <PenTool className="h-3 w-3" aria-hidden="true" />
                    <span>Aç &amp; Ekle</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onPromoteDiagramToProject(diag)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--ink)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--bg)] hover:opacity-90 transition-opacity"
                  >
                    <FolderPlus className="h-3 w-3" aria-hidden="true" />
                    <span>Projeye Çevir</span>
                  </button>
                  {projects.length > 0 && (
                    <select
                      aria-label={`${diag.title} diyagramını mevcut projeye bağla`}
                      defaultValue=""
                      onChange={(e) => {
                        const pid = Number(e.target.value);
                        if (pid > 0) onAttachDiagramToProject(diag.id, pid);
                        e.target.value = '';
                      }}
                      className="rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-2 py-1 text-[11px] font-semibold text-[var(--ink-2)] max-w-[116px]"
                    >
                      <option value="">Bağla</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>{p.title}</option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    aria-label={`${diag.title} diyagramını sil`}
                    onClick={() => setPendingDelete({ kind: 'diagram', id: diag.id, title: diag.title })}
                    className="ml-auto rounded-lg p-1.5 text-[var(--muted)] hover:text-red-600 hover:bg-red-500/10 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <hr className="pro-divider" />

      {/* Main Projects Section */}
      <section aria-labelledby="sec-projects" className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <div>
            <div className="pro-eyebrow mb-2">
              <span className="pro-eyebrow-num">02 /</span>
              <span>PROJE DÖNGÜSÜ</span>
            </div>
            <h2 id="sec-projects" className="pro-section-h2 text-2xl sm:text-[28px] leading-tight">
              Projeler &amp; Kaldığımız Nokta
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('projects')}
            className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <span>Tüm projeleri aç</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
          <div className="xl:col-span-2 pro-card overflow-hidden divide-y divide-[var(--line)]">
            {projects.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm text-[var(--muted)]">
                  Henüz proje eklenmedi. İlk fikrinizi hedef ve plan ile başlatın.
                </p>
                <button
                  type="button"
                  onClick={onNewProject}
                  className="mt-4 pro-btn pro-btn-primary"
                >
                  İlk Projeyi Ekle
                </button>
              </div>
            ) : (
              projects.map((project, idx) => {
                const progress = computeProjectProgress(project);
                const doneCount = project.stages.filter((s) => s.status === 'done').length;
                const pastel = PASTEL_SURFACES[idx % PASTEL_SURFACES.length];
                return (
                  <button
                    key={project.id}
                    type="button"
                    onClick={() => onOpenProject(project.id)}
                    className="w-full text-left px-5 sm:px-6 py-5 hover:bg-[var(--surface-2)] transition-colors flex flex-col gap-3"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <span
                          className="w-10 h-10 rounded-[11px] shrink-0 flex items-center justify-center font-head font-bold text-sm text-[#232840] border border-[var(--line)]"
                          style={{ backgroundColor: pastel }}
                          aria-hidden="true"
                        >
                          {project.title.slice(0, 1).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <div className="font-head font-bold text-[17px] text-[var(--ink)] truncate">
                            {project.title}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] text-[var(--muted)]">
                            <span className="font-semibold text-[var(--accent)]">
                              {STATUS_LABELS[project.status]}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{devName(project.leadDev)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{project.plans.length} plan</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {doneCount}/{project.stages.length} aşama
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0 pl-[54px] sm:pl-0">
                        <div className="w-24 h-2 rounded-full bg-[var(--surface-2)] border border-[var(--line)] overflow-hidden">
                          <div
                            className="h-full bg-[var(--wood-dark)] transition-all duration-300"
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                        <span className="font-mono text-xs font-medium text-[var(--ink)] tabular-nums w-9 text-right">
                          %{progress}
                        </span>
                      </div>
                    </div>

                    {project.nextCheckpoint && (
                      <p className="text-[13.5px] text-[var(--ink-2)] pl-[54px] line-clamp-1">
                        <strong className="font-semibold text-[var(--muted)] uppercase text-[11px] tracking-[0.06em] mr-2">
                          Sonraki:
                        </strong>
                        {project.nextCheckpoint}
                      </p>
                    )}
                  </button>
                );
              })
            )}
          </div>

          {/* Stalled Radar with One-Click Plan B Rescue */}
          <aside className="pro-village-card overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--wood-dark)]/25">
              <div className="font-pixel text-[10px] tracking-[0.08em] uppercase text-[var(--accent)]">
                Yarım Kalan Radarı
              </div>
              <span className="pro-metric-pill tabular-nums">{stalled.length} uyarı</span>
            </div>
            <div className="divide-y divide-[var(--wood-dark)]/20">
              {stalled.length === 0 ? (
                <div className="p-5 text-sm text-[var(--ink-2)]">
                  Şu an duraklayan veya blokajda kalan proje görünmüyor.
                </div>
              ) : (
                stalled.map((item) => {
                  const fullProject = projects.find((p) => p.id === item.projectId);
                  const isRescuing = rescuingProjectId === item.projectId;
                  return (
                    <div
                      key={item.projectId}
                      className="px-5 py-4 space-y-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenProject(item.projectId)}
                        className="w-full text-left hover:opacity-80 transition-opacity"
                      >
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle
                            className="h-4 w-4 mt-0.5 shrink-0 text-[var(--accent)]"
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="font-head font-bold text-[15px] text-[var(--ink)]">
                              {item.title}
                            </div>
                            <p className="mt-1 text-[13px] text-[var(--ink-2)] leading-relaxed">
                              {item.reason}
                            </p>
                            <div className="mt-1.5 font-mono text-[11.5px] text-[var(--muted)] tabular-nums">
                              {item.severity === 'critical' ? 'Öncelikli' : 'Takip'} · {item.daysInactive} gün sessiz
                            </div>
                          </div>
                        </div>
                      </button>

                      {fullProject && (
                        <div className="pl-6">
                          <button
                            type="button"
                            disabled={isRescuing}
                            onClick={() => onRescueProject(fullProject)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--wood-dark)]/50 bg-[var(--surface)] px-2.5 py-1.5 text-[11.5px] font-semibold text-[var(--accent)] hover:bg-[var(--surface-2)] transition-colors disabled:opacity-60"
                          >
                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{isRescuing ? 'Plan B hazırlanıyor...' : 'Tek Tık Plan B Kurtar'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            <div className="px-5 py-4 border-t border-[var(--wood-dark)]/25 flex justify-end">
              <button
                type="button"
                onClick={() => onNavigate('canvas')}
                className="pro-village-btn"
              >
                KANVASA GİT
              </button>
            </div>
          </aside>
        </div>
      </section>

      <hr className="pro-divider" />

      {/* Performance Chart */}
      <section aria-labelledby="sec-performance" className="space-y-5 pro-in">
        <div>
          <div className="pro-eyebrow mb-2">
            <span className="pro-eyebrow-num">03 /</span>
            <span>PERFORMANS</span>
          </div>
          <h2 id="sec-performance" className="pro-section-h2 text-2xl sm:text-[28px] leading-tight">
            Proje Tamamlanma &amp; Aşama Analizi
          </h2>
        </div>
        <TaskRatesSummaryCard projects={projects} />
        <ProjectsPerformanceChart
          projects={projects}
          onSelectProject={(projectId) => onOpenProject(projectId)}
        />
      </section>

      <hr className="pro-divider" />

      {/* Panels & Reminders */}
      <section aria-labelledby="sec-team" className="space-y-5 pro-in">
        <div>
          <div className="pro-eyebrow mb-2">
            <span className="pro-eyebrow-num">04 /</span>
            <span>EKİP &amp; NOTLAR</span>
          </div>
          <h2 id="sec-team" className="pro-section-h2 text-2xl sm:text-[28px] leading-tight">
            Geliştirici Panelleri &amp; Hatırlatmalar
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="pro-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--line)] px-6 py-4">
              <h3 className="font-head font-bold text-[18px] text-[var(--ink)]">
                İkili Çalışma Özeti
              </h3>
            </div>
            <div className="divide-y divide-[var(--line)]">
              <div className="flex items-center justify-between gap-4 px-6 py-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <AvatarImage src={settings.dev1AvatarUrl || AVATAR_DEV1} alt={settings.dev1Name} fallbackText={settings.dev1Name} sizeClass="h-11 w-11" />
                  <div className="min-w-0">
                    <div className="font-head font-bold text-[16px] text-[var(--ink)]">{settings.dev1Name}</div>
                    <div className="text-[13px] text-[var(--muted)] truncate">{settings.dev1Role}</div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="pro-metric-pill tabular-nums">{dev1ActiveStages.length} aşama</span>
                </div>
              </div>
              <div className="flex items-center justify-between gap-4 px-6 py-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <AvatarImage src={settings.dev2AvatarUrl || AVATAR_DEV2} alt={settings.dev2Name} fallbackText={settings.dev2Name} sizeClass="h-11 w-11" />
                  <div className="min-w-0">
                    <div className="font-head font-bold text-[16px] text-[var(--ink)]">{settings.dev2Name}</div>
                    <div className="text-[13px] text-[var(--muted)] truncate">{settings.dev2Role}</div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="pro-metric-pill tabular-nums">{dev2ActiveStages.length} aşama</span>
                </div>
              </div>
            </div>
            <div className="border-t border-[var(--line)] px-6 py-4 bg-[var(--surface-2)]/40">
              <div className="pro-label mb-2.5">Son Notlar</div>
              <ul className="pro-bullets space-y-2 text-[13.5px] text-[var(--ink-2)]">
                {pinnedNotes.slice(0, 3).map((n) => (
                  <li key={n.id} className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{n.title}</span>
                    <span className="text-[var(--muted)] text-xs shrink-0 tabular-nums">
                      {formatTurkishShortDate(n.updatedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="pro-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--line)] px-6 py-4">
              <h3 className="font-head font-bold text-[18px] text-[var(--ink)]">
                Yaklaşan Hatırlatıcılar
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('notes')}
                className="text-[13.5px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
              >
                Notlar &amp; hatırlatıcılar
              </button>
            </div>
            <div className="divide-y divide-[var(--line)]">
              {openReminders.length === 0 ? (
                <div className="p-6 text-sm text-[var(--muted)]">
                  Tüm hatırlatıcılar tamamlandı.
                </div>
              ) : (
                openReminders.map((rem) => (
                  <button
                    key={rem.id}
                    type="button"
                    onClick={() => onToggleReminder(rem.id)}
                    className="w-full flex items-start gap-3 px-6 py-4 text-left hover:bg-[var(--surface-2)]/70 transition-colors"
                  >
                    {rem.completed ? (
                      <CheckCircle2 className="h-4 w-4 mt-0.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
                    ) : (
                      <Circle className="h-4 w-4 mt-0.5 text-[var(--wood-dark)] shrink-0" aria-hidden="true" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-[14.5px] font-medium text-[var(--ink)]">{rem.title}</div>
                      <div className="mt-0.5 text-[12.5px] text-[var(--muted)] tabular-nums">
                        {devName(rem.assignee)} · Hedef: {formatTurkishShortDate(rem.dueDate)}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={pendingDelete?.kind === 'diagram' ? 'Taslak diyagram silinsin mi?' : 'Masa notu silinsin mi?'}
        description={
          pendingDelete
            ? `"${pendingDelete.title}" kalıcı olarak silinecek ve değişiklik geçmişine kaydedilecek.`
            : ''
        }
        confirmLabel="Evet, Masadan Kaldır"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (!pendingDelete) return;
          if (pendingDelete.kind === 'note') onDeleteNote(pendingDelete.id);
          else onDeleteDiagram(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
};
