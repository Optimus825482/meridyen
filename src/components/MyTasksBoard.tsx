import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Circle,
  Clock3,
  ShieldAlert,
} from 'lucide-react';
import {
  STAGE_STATUS_LABELS,
  type AssigneeKey,
  type DevKey,
  type ProjectRecord,
  type ProjectStage,
  type StageStatus,
  type WorkspaceSettings,
} from '../types';
import { formatTurkishShortDate } from '../utils/projectMetrics';

type TaskFilter = 'mine' | 'overdue' | 'blocked' | 'in_progress' | 'all';

interface FlattenedTask {
  project: ProjectRecord;
  stage: ProjectStage;
  isMine: boolean;
  isOverdue: boolean;
  daysOverdue: number;
}

interface MyTasksBoardProps {
  projects: ProjectRecord[];
  settings: WorkspaceSettings;
  currentDevSlot: DevKey;
  onOpenProject: (projectId: number) => void;
  onUpdateStageStatus: (stageId: number, projectId: number, status: StageStatus) => void;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffDaysFromToday(endIso: string, todayIso: string): number {
  const endMs = Date.parse(`${endIso.slice(0, 10)}T00:00:00Z`);
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  if (!Number.isFinite(endMs) || !Number.isFinite(todayMs)) return 0;
  return Math.round((todayMs - endMs) / 86400000);
}

const STATUS_DOT: Record<StageStatus, string> = {
  done: 'bg-[#3d8058] dark:bg-[#5cb37d]',
  in_progress: 'bg-[#2f6fd6] dark:bg-[#6fa0f7]',
  todo: 'bg-[#c48a3e] dark:bg-[#e5b067]',
  blocked: 'bg-[#c4493b] dark:bg-[#e47b6e]',
};

export const MyTasksBoard: React.FC<MyTasksBoardProps> = ({
  projects,
  settings,
  currentDevSlot,
  onOpenProject,
  onUpdateStageStatus,
}) => {
  const [filter, setFilter] = useState<TaskFilter>('mine');
  const [showCompleted, setShowCompleted] = useState(false);

  const todayIso = useMemo(() => getTodayIso(), []);

  const allTasks = useMemo<FlattenedTask[]>(() => {
    const items: FlattenedTask[] = [];
    for (const project of projects) {
      for (const stage of project.stages) {
        const isMine = stage.assignee === currentDevSlot || stage.assignee === 'both';
        const diff = stage.endDate ? diffDaysFromToday(stage.endDate, todayIso) : 0;
        const isOverdue = stage.status !== 'done' && Boolean(stage.endDate) && diff > 0;
        items.push({
          project,
          stage,
          isMine,
          isOverdue,
          daysOverdue: isOverdue ? diff : 0,
        });
      }
    }

    return items.sort((a, b) => {
      const aDone = a.stage.status === 'done' ? 1 : 0;
      const bDone = b.stage.status === 'done' ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      if (a.isOverdue && b.isOverdue && a.daysOverdue !== b.daysOverdue) {
        return b.daysOverdue - a.daysOverdue;
      }
      const rank = (s: StageStatus) =>
        s === 'blocked' ? 0 : s === 'in_progress' ? 1 : s === 'todo' ? 2 : 3;
      const rDiff = rank(a.stage.status) - rank(b.stage.status);
      if (rDiff !== 0) return rDiff;
      return (a.stage.endDate || '9999-12-31').localeCompare(b.stage.endDate || '9999-12-31');
    });
  }, [projects, currentDevSlot, todayIso]);

  const counts = useMemo(() => {
    const open = allTasks.filter((t) => t.stage.status !== 'done');
    return {
      openTotal: open.length,
      mineOpen: open.filter((t) => t.isMine).length,
      overdue: open.filter((t) => t.isOverdue).length,
      blocked: open.filter((t) => t.stage.status === 'blocked').length,
      inProgress: open.filter((t) => t.stage.status === 'in_progress').length,
      doneTotal: allTasks.length - open.length,
    };
  }, [allTasks]);

  const filtered = useMemo(() => {
    return allTasks.filter((item) => {
      if (!showCompleted && item.stage.status === 'done') return false;
      if (filter === 'mine') return item.isMine;
      if (filter === 'overdue') return item.isOverdue;
      if (filter === 'blocked') return item.stage.status === 'blocked';
      if (filter === 'in_progress') return item.stage.status === 'in_progress';
      return true;
    });
  }, [allTasks, filter, showCompleted]);

  const assigneeLabel = (key: AssigneeKey) => {
    if (key === 'dev1') return settings.dev1Name;
    if (key === 'dev2') return settings.dev2Name;
    return 'Ortak';
  };

  const FILTER_TABS: Array<{ key: TaskFilter; label: string; count: number }> = [
    { key: 'mine', label: 'Bana Atanan', count: counts.mineOpen },
    { key: 'overdue', label: 'Geciken', count: counts.overdue },
    { key: 'blocked', label: 'Engelli', count: counts.blocked },
    { key: 'in_progress', label: 'Devam Eden', count: counts.inProgress },
    { key: 'all', label: 'Tümü', count: counts.openTotal },
  ];

  const emptyMessage: Record<TaskFilter, string> = {
    mine: 'Size atanmış açık görev görünmüyor.',
    overdue: 'Harika! Geciken görev bulunmuyor.',
    blocked: 'Şu an engellenen aşama yok.',
    in_progress: 'Şu an devam eden aşama görünmüyor.',
    all: 'Tüm projelerdeki görevler tamamlandı veya henüz aşama eklenmedi.',
  };

  return (
    <div className="space-y-5">
      {/* Hairline single-level summary strip */}
      <div className="pro-card overflow-hidden">
        <div className="grid grid-cols-2 sm:grid-cols-4">
          <div className="px-4 py-4 sm:px-5 border-r border-b sm:border-b-0 border-[var(--line)]">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">
              <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Açık Görev</span>
            </div>
            <div className="mt-1.5 font-head text-2xl font-bold text-[var(--ink)] tabular-nums leading-none">
              {counts.openTotal}
            </div>
          </div>

          <div className="px-4 py-4 sm:px-5 border-b sm:border-b-0 sm:border-r border-[var(--line)]">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">
              <CalendarClock className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
              <span>Bana Atanan</span>
            </div>
            <div className="mt-1.5 font-head text-2xl font-bold text-[var(--ink)] tabular-nums leading-none">
              {counts.mineOpen}
            </div>
          </div>

          <div className="px-4 py-4 sm:px-5 border-r border-[var(--line)]">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">
              <AlertCircle className="h-3.5 w-3.5 text-[#c4493b] dark:text-[#e47b6e]" aria-hidden="true" />
              <span>Geciken</span>
            </div>
            <div
              className={`mt-1.5 font-head text-2xl font-bold tabular-nums leading-none ${
                counts.overdue > 0 ? 'text-[#9e3529] dark:text-[#eb958a]' : 'text-[var(--ink)]'
              }`}
            >
              {counts.overdue}
            </div>
          </div>

          <div className="px-4 py-4 sm:px-5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">
              <ShieldAlert className="h-3.5 w-3.5 text-[#c48a3e] dark:text-[#e5b067]" aria-hidden="true" />
              <span>Engelli</span>
            </div>
            <div className="mt-1.5 font-head text-2xl font-bold text-[var(--ink)] tabular-nums leading-none">
              {counts.blocked}
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="pro-segment w-full sm:w-fit overflow-x-auto no-scrollbar"
          role="tablist"
          aria-label="Görev filtresi"
        >
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={filter === tab.key}
              onClick={() => setFilter(tab.key)}
              className="whitespace-nowrap shrink-0 tabular-nums"
            >
              <span>{tab.label}</span>
              <span className="ml-1.5 opacity-70">{tab.count}</span>
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--muted)] cursor-pointer select-none shrink-0">
          <input
            type="checkbox"
            checked={showCompleted}
            onChange={(e) => setShowCompleted(e.target.checked)}
            className="h-4 w-4 rounded border-[var(--line)] accent-[var(--accent)]"
          />
          <span>Tamamlananları göster ({counts.doneTotal})</span>
        </label>
      </div>

      {/* Unified Task List */}
      <div className="pro-card divide-y divide-[var(--line)] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-1.5">
            <CheckCircle2
              className="h-6 w-6 mx-auto text-[#3d8058] dark:text-[#5cb37d] opacity-80"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-[var(--ink)]">{emptyMessage[filter]}</p>
            <p className="text-xs text-[var(--muted)]">
              Tüm projelerdeki aşama tarihlerini ve sorumluluklarını buradan takip edebilirsiniz.
            </p>
          </div>
        ) : (
          filtered.map(({ project, stage, isOverdue, daysOverdue }) => {
            const isDone = stage.status === 'done';
            return (
              <div
                key={stage.id}
                className={`px-4 py-3.5 sm:px-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between transition-colors ${
                  isDone ? 'opacity-65 bg-[var(--bg)]/40' : 'hover:bg-[var(--surface-2)]/35'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    aria-label={
                      isDone
                        ? `${stage.title} görevini yeniden aç`
                        : `${stage.title} görevini tamamla`
                    }
                    onClick={() =>
                      onUpdateStageStatus(stage.id, project.id, isDone ? 'todo' : 'done')
                    }
                    className="mt-0.5 shrink-0 text-[var(--muted)] hover:text-[var(--accent)] transition-colors"
                  >
                    {isDone ? (
                      <CheckCircle2 className="h-5 w-5 text-[#3d8058] dark:text-[#5cb37d]" />
                    ) : (
                      <Circle className="h-5 w-5" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span
                        className={`text-sm font-medium leading-snug ${
                          isDone ? 'line-through text-[var(--muted)]' : 'text-[var(--ink)]'
                        }`}
                      >
                        {stage.title}
                      </span>
                      {isOverdue && (
                        <span className="text-[11px] font-semibold text-[#9e3529] dark:text-[#eb958a] tabular-nums">
                          {daysOverdue} gün gecikti
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted)]">
                      <button
                        type="button"
                        onClick={() => onOpenProject(project.id)}
                        className="inline-flex items-center gap-1 font-medium text-[var(--ink-2)] hover:text-[var(--accent)] transition-colors"
                      >
                        <span className="truncate max-w-[200px] sm:max-w-[260px]">
                          {project.title}
                        </span>
                        <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </button>

                      <span aria-hidden="true" className="opacity-40">·</span>
                      <span>{assigneeLabel(stage.assignee)}</span>

                      {stage.endDate && (
                        <>
                          <span aria-hidden="true" className="opacity-40">·</span>
                          <span
                            className={`font-mono text-[11.5px] tabular-nums ${
                              isOverdue ? 'text-[#9e3529] dark:text-[#eb958a] font-medium' : ''
                            }`}
                          >
                            {formatTurkishShortDate(stage.endDate)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 pl-8 sm:pl-0 shrink-0">
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${STATUS_DOT[stage.status]}`}
                    aria-hidden="true"
                  />
                  <select
                    aria-label={`${stage.title} durumu`}
                    value={stage.status}
                    onChange={(e) =>
                      onUpdateStageStatus(stage.id, project.id, e.target.value as StageStatus)
                    }
                    className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-2)] focus:outline-none focus:ring-2 focus:ring-[var(--focus)]/40"
                  >
                    {(Object.keys(STAGE_STATUS_LABELS) as StageStatus[]).map((statusKey) => (
                      <option key={statusKey} value={statusKey}>
                        {STAGE_STATUS_LABELS[statusKey]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
