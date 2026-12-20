import React, { useMemo, useState } from 'react';
import {
  Box,
  CalendarRange,
  CheckSquare,
  ChevronRight,
  FolderKanban,
  PenTool,
  Plus,
  StickyNote,
  User,
} from 'lucide-react';
import type {
  DiagramRecord,
  NoteRecord,
  ProjectRecord,
  ReminderRecord,
  WorkspaceSettings,
} from '../types';
import {
  computeOfficeHotspotStats,
  type InteractiveOfficeZone,
} from '../utils/officeSceneData';
import { computeDeskSummary, formatRelativeTurkishTime } from '../utils/deskHelpers';

interface MobileDeskViewProps {
  projects: ProjectRecord[];
  notes: NoteRecord[];
  diagrams: DiagramRecord[];
  reminders: ReminderRecord[];
  settings: WorkspaceSettings;
  onOpenZone: (zone: InteractiveOfficeZone) => void;
  onDropQuickDeskNote: (title: string) => void;
  onStartBlankDeskDiagram: () => void;
  onSwitchTo3DOffice: () => void;
}

const REFERENCE_ISO = '2026-12-19T12:00:00Z';

export const MobileDeskView: React.FC<MobileDeskViewProps> = ({
  projects,
  notes,
  diagrams,
  reminders,
  settings,
  onOpenZone,
  onDropQuickDeskNote,
  onStartBlankDeskDiagram,
  onSwitchTo3DOffice,
}) => {
  const [quickText, setQuickText] = useState('');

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
    <div className="space-y-5 pb-20">
      {/* Mobile-first compact studio hero */}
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

      {/* Tactile 2-column office zone map */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-semibold text-[var(--ink)]">Stüdyo Alanları</h2>
          <button
            type="button"
            onClick={onSwitchTo3DOffice}
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] min-h-[36px]"
          >
            <Box className="h-3.5 w-3.5" aria-hidden="true" />
            <span>3D Ofisi Aç</span>
          </button>
        </div>

        {/* Center Shared Desk hero card */}
        <button
          type="button"
          onClick={() => onOpenZone('shared_desk')}
          className="w-full min-h-[68px] rounded-2xl border border-[var(--wood-dark)]/40 bg-[var(--wood)]/20 px-4 py-3.5 flex items-center justify-between gap-3 text-left active:scale-[0.99] transition-transform"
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

        {/* Personal desks row */}
        <div className="grid grid-cols-2 gap-2.5">
          {([
            { id: 'dev1_desk', meta: stats.dev1_desk, label: settings.dev1Name },
            { id: 'dev2_desk', meta: stats.dev2_desk, label: settings.dev2Name },
          ] as const).map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => onOpenZone(d.id)}
              className="min-h-[82px] rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-3.5 text-left flex flex-col justify-between active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center justify-between w-full">
                <div className="h-8 w-8 rounded-xl bg-[var(--surface-2)] flex items-center justify-center">
                  <User className="h-4 w-4 text-[var(--ink)]" />
                </div>
                <span className="text-[11px] font-mono text-[var(--accent)] tabular-nums">
                  {d.meta.badgeText}
                </span>
              </div>
              <div className="mt-2">
                <div className="text-sm font-semibold text-[var(--ink)] truncate">{d.label}</div>
                <div className="text-[11px] text-[var(--muted)] truncate">Kişisel masa</div>
              </div>
            </button>
          ))}
        </div>

        {/* Wall boards row */}
        <div className="grid grid-cols-3 gap-2">
          {([
            { id: 'projects_board', icon: FolderKanban, label: 'Projeler', count: stats.projects_board.count },
            { id: 'todo_board', icon: CheckSquare, label: 'To-Do', count: stats.todo_board.count },
            { id: 'timeline_board', icon: CalendarRange, label: 'Çizelge', count: stats.timeline_board.count },
          ] as const).map(({ id, icon: Icon, label, count }) => (
            <button
              key={id}
              type="button"
              onClick={() => onOpenZone(id)}
              className="min-h-[78px] rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-3 flex flex-col items-center justify-center gap-1 active:scale-[0.97] transition-transform"
            >
              <Icon className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
              <span className="text-xs font-semibold text-[var(--ink)]">{label}</span>
              <span className="text-[10px] font-mono text-[var(--muted)] tabular-nums">{count}</span>
            </button>
          ))}
        </div>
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
