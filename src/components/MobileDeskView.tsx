import React, { useMemo, useState } from 'react';
import {
  Bot,
  Box,
  CalendarRange,
  Check,
  CheckSquare,
  ChevronRight,
  FolderKanban,
  Lock,
  PenTool,
  Plus,
  StickyNote,
  User,
} from 'lucide-react';
import type {
  DevKey,
  DiagramRecord,
  NoteRecord,
  ProjectRecord,
  ReminderRecord,
  StageStatus,
  WorkspaceSettings,
} from '../types';
import {
  buildTodoBoardItems,
  computeOfficeHotspotStats,
  shortDeskLabel,
  type InteractiveOfficeZone,
} from '../utils/officeSceneData';
import { computeDeskSummary, formatRelativeTurkishTime } from '../utils/deskHelpers';

interface MobileDeskViewProps {
  projects: ProjectRecord[];
  notes: NoteRecord[];
  diagrams: DiagramRecord[];
  reminders: ReminderRecord[];
  settings: WorkspaceSettings;
  currentDevSlot: DevKey;
  personalAssistantEnabled: boolean;
  onOpenZone: (zone: InteractiveOfficeZone) => void;
  onOpenPersonalModule: (devKey: DevKey) => void;
  onDropQuickDeskNote: (title: string) => void;
  onStartBlankDeskDiagram: () => void;
  onSwitchTo3DOffice: () => void;
  onToggleReminder: (reminderId: number, completed: boolean) => void;
  onUpdateStageStatus: (stageId: number, projectId: number, status: StageStatus) => void;
}

const REFERENCE_ISO = '2026-12-19T12:00:00Z';

export const MobileDeskView: React.FC<MobileDeskViewProps> = ({
  projects,
  notes,
  diagrams,
  reminders,
  settings,
  currentDevSlot,
  personalAssistantEnabled,
  onOpenZone,
  onOpenPersonalModule,
  onDropQuickDeskNote,
  onStartBlankDeskDiagram,
  onSwitchTo3DOffice,
  onToggleReminder,
  onUpdateStageStatus,
}) => {
  const [quickText, setQuickText] = useState('');
  const [todoScope, setTodoScope] = useState<'all' | 'dev1' | 'dev2'>('all');

  const stats = useMemo(
    () =>
      computeOfficeHotspotStats(
        projects,
        notes,
        diagrams,
        reminders,
        settings.dev1Name,
        settings.dev2Name
      ),
    [projects, notes, diagrams, reminders, settings.dev1Name, settings.dev2Name]
  );

  const desk = useMemo(
    () => computeDeskSummary(notes, diagrams, projects, REFERENCE_ISO),
    [notes, diagrams, projects]
  );

  const todoBoard = useMemo(
    () => buildTodoBoardItems(projects, reminders, todoScope),
    [projects, reminders, todoScope]
  );

  const urgentTasks = useMemo(
    () => [...todoBoard.in_progress, ...todoBoard.todo].slice(0, 4),
    [todoBoard]
  );

  const doneStages = useMemo(
    () =>
      projects.reduce(
        (acc, p) => acc + p.stages.filter((s) => s.status === 'done').length,
        0
      ),
    [projects]
  );
  const totalStages = useMemo(
    () => projects.reduce((acc, p) => acc + p.stages.length, 0),
    [projects]
  );
  const pct = totalStages > 0 ? Math.round((doneStages / totalStages) * 100) : 0;
  const ringCircumference = 2 * Math.PI * 20;
  const ringOffset = ringCircumference * (1 - pct / 100);

  return (
    <div className="space-y-5 pb-2">
      {/* Compact Cep Stüdyosu Header & Thumb Quick-Capture */}
      <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-mono text-[var(--accent)] tracking-wider">
              CEP STÜDYOSU
            </div>
            <h1 className="text-xl font-bold text-[var(--ink)] tracking-tight mt-0.5">
              Ortak Masa
            </h1>
            <p className="text-xs text-[var(--muted)] mt-0.5">
              {settings.dev1Name} &amp; {settings.dev2Name} · {stats.shared_desk.count} parça bekliyor
            </p>
          </div>
          {/* Compact SVG progress ring */}
          <div className="relative h-14 w-14 shrink-0 flex items-center justify-center">
            <svg className="h-14 w-14 -rotate-90" viewBox="0 0 48 48" aria-hidden="true">
              <circle
                cx="24"
                cy="24"
                r="20"
                fill="none"
                stroke="var(--surface-2)"
                strokeWidth="4.5"
              />
              <circle
                cx="24"
                cy="24"
                r="20"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
              />
            </svg>
            <span className="absolute text-[11px] font-bold font-mono text-[var(--ink)] tabular-nums">
              %{pct}
            </span>
          </div>
        </div>

        {/* Thumb-friendly quick note capture */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!quickText.trim()) return;
            onDropQuickDeskNote(quickText.trim());
            setQuickText('');
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={quickText}
            onChange={(e) => setQuickText(e.target.value)}
            placeholder="Masaya hızlı not bırak..."
            aria-label="Masaya hızlı not bırak"
            className="flex-1 min-w-0 min-h-[44px] rounded-2xl border border-[var(--line)] bg-[var(--bg)] px-4 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
          />
          <button
            type="submit"
            disabled={!quickText.trim()}
            aria-label="Notu masaya bırak"
            className="min-h-[44px] min-w-[44px] rounded-2xl bg-[var(--ink)] text-[var(--bg)] flex items-center justify-center disabled:opacity-40 active:scale-95 transition-transform shrink-0"
          >
            <Plus className="h-5 w-5" />
          </button>
        </form>
      </div>

      {/* Distinct Mobile Interactive 2D Studio Floorplan ("Stüdyo Krokisi") */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-semibold text-[var(--ink)]">Stüdyo Krokisi</h2>
          <button
            type="button"
            onClick={onSwitchTo3DOffice}
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] min-h-[36px]"
          >
            <Box className="h-3.5 w-3.5" aria-hidden="true" />
            <span>3D Ofisi Aç</span>
          </button>
        </div>

        <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface-2)]/60 p-3.5 space-y-3">
          {/* Top Wall Boards Strip */}
          <div className="grid grid-cols-3 gap-2">
            {([
              { id: 'projects_board', icon: FolderKanban, label: 'Projeler', count: stats.projects_board.count },
              { id: 'timeline_board', icon: CalendarRange, label: 'Çizelge', count: stats.timeline_board.count },
              { id: 'todo_board', icon: CheckSquare, label: 'To-Do', count: stats.todo_board.count },
            ] as const).map(({ id, icon: Icon, label, count }) => (
              <button
                key={id}
                type="button"
                onClick={() => onOpenZone(id)}
                className="min-h-[68px] rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-2 py-2.5 flex flex-col items-center justify-center gap-1 active:scale-[0.97] transition-transform"
              >
                <Icon className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                <span className="text-[11px] font-semibold text-[var(--ink)] whitespace-nowrap">{label}</span>
                <span className="text-[10px] font-mono text-[var(--muted)] tabular-nums">{count}</span>
              </button>
            ))}
          </div>

          {/* Studio Floor Rug Blueprint: Left Desk + Center Shared Table + Right Desk */}
          <div className="rounded-2xl border border-dashed border-[var(--wood-dark)]/45 bg-[var(--bg)]/85 p-3 space-y-2.5">
            {/* Center Shared Desk */}
            <button
              type="button"
              onClick={() => onOpenZone('shared_desk')}
              className="w-full min-h-[68px] rounded-2xl border border-[var(--wood-dark)]/40 bg-[var(--wood)]/25 px-3.5 py-3 flex items-center justify-between gap-3 text-left active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex items-center justify-center shrink-0">
                  <StickyNote className="h-5 w-5 text-[var(--accent)]" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[var(--ink)]">Ortak Masa</div>
                  <div className="text-xs text-[var(--muted)] truncate">{stats.shared_desk.subtitle}</div>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 text-[var(--accent)] shrink-0" />
            </button>

            {/* Personal Desks Side by Side (Strictly private per owner) */}
            <div className="grid grid-cols-2 gap-2.5">
              {([
                { id: 'dev1_desk', devKey: 'dev1' as DevKey, meta: stats.dev1_desk, label: settings.dev1Name },
                { id: 'dev2_desk', devKey: 'dev2' as DevKey, meta: stats.dev2_desk, label: settings.dev2Name },
              ] as const).map((d) => {
                const isOwn = d.devKey === currentDevSlot;
                return (
                  <div
                    key={d.id}
                    className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-3 flex flex-col justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenZone(d.id)}
                      className="text-left w-full"
                    >
                      <div className="flex items-center justify-between w-full">
                        <div className="h-7 w-7 rounded-lg bg-[var(--surface-2)] flex items-center justify-center">
                          <User className="h-3.5 w-3.5 text-[var(--ink)]" />
                        </div>
                        <span className="text-[11px] font-mono text-[var(--accent)] tabular-nums">
                          {isOwn ? d.meta.badgeText : 'Ortak özet'}
                        </span>
                      </div>
                      <div className="mt-1.5">
                        <div className="text-xs font-bold text-[var(--ink)] truncate">{d.label}</div>
                        <div className="text-[10px] text-[var(--muted)] truncate">
                          {isOwn ? 'Benim masam' : 'Ortak aşamalar'}
                        </div>
                      </div>
                    </button>
                    {isOwn ? (
                      <button
                        type="button"
                        onClick={() => onOpenPersonalModule(d.devKey)}
                        className="w-full min-h-[34px] rounded-xl bg-[var(--wood)]/28 border border-[var(--wood-dark)]/35 px-2 py-1 text-[11px] font-semibold text-[var(--ink)] inline-flex items-center justify-center gap-1 active:scale-[0.97] transition-transform"
                      >
                        <Bot className="h-3 w-3 text-[var(--accent)] shrink-0" />
                        <span className="truncate">
                          Asistanım · {personalAssistantEnabled ? 'Aktif' : 'Pasif'}
                        </span>
                      </button>
                    ) : (
                      <div className="w-full min-h-[34px] rounded-xl bg-[var(--surface-2)]/70 border border-[var(--line)] px-2 py-1 text-[11px] font-medium text-[var(--muted)] inline-flex items-center justify-center gap-1">
                        <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">Özel Alan</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* One-Tap Mobile Focus To-Do List */}
      <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[var(--line)]">
          <div className="text-sm font-semibold text-[var(--ink)]">
            Hızlı To-Do ({todoBoard.totalOpen})
          </div>
          <div className="flex items-center gap-1 rounded-xl bg-[var(--surface-2)] p-0.5">
            {([
              { id: 'all', label: 'Tümü' },
              { id: 'dev1', label: shortDeskLabel(settings.dev1Name) },
              { id: 'dev2', label: shortDeskLabel(settings.dev2Name) },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTodoScope(tab.id)}
                className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  todoScope === tab.id
                    ? 'bg-[var(--ink)] text-[var(--bg)]'
                    : 'text-[var(--muted)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
        <div className="divide-y divide-[var(--line)]">
          {urgentTasks.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.kind === 'reminder') {
                  onToggleReminder(item.sourceId, item.column !== 'done');
                } else if (item.projectId !== null) {
                  onUpdateStageStatus(item.sourceId, item.projectId, 'done');
                }
              }}
              className="w-full min-h-[54px] px-4 py-2.5 flex items-center gap-3 text-left active:bg-[var(--surface-2)]/70"
            >
              <span
                className="h-5 w-5 rounded-md border border-[var(--line)] bg-[var(--bg)] flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                {item.column === 'done' && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[var(--ink)] truncate">{item.title}</div>
                <div className="text-[11px] text-[var(--muted)] truncate">
                  {item.projectTitle} · {item.kind === 'reminder' ? 'Hatırlatma' : 'Aşama'}
                </div>
              </div>
            </button>
          ))}
          {urgentTasks.length === 0 && (
            <div className="px-4 py-5 text-xs text-[var(--muted)] text-center">
              Açık görev kalmadı.
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => onOpenZone('todo_board')}
          className="w-full min-h-[44px] border-t border-[var(--line)] text-xs font-semibold text-[var(--accent)] flex items-center justify-center gap-1 active:bg-[var(--surface-2)]/60"
        >
          <span>Tüm To-Do Tahtasını Aç</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Recent scraps tap list */}
      <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--line)]">
          <h2 className="text-sm font-semibold text-[var(--ink)]">Son Bırakılanlar</h2>
          <button
            type="button"
            onClick={onStartBlankDeskDiagram}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] min-h-[36px]"
          >
            <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Çizim</span>
          </button>
        </div>
        <div className="divide-y divide-[var(--line)]">
          {desk.looseNotes.slice(0, 4).map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => onOpenZone('shared_desk')}
              className="w-full min-h-[58px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[var(--surface-2)]/60"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium text-[var(--ink)] truncate">{n.title}</div>
                <div className="text-xs text-[var(--muted)]">
                  Masa notu · {formatRelativeTurkishTime(n.updatedAt, REFERENCE_ISO)}
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[var(--muted)] shrink-0" />
            </button>
          ))}
          {desk.looseNotes.length === 0 && (
            <div className="px-4 py-6 text-xs text-[var(--muted)] text-center">
              Masada bekleyen serbest not yok.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
