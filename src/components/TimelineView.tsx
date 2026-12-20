import React, { useMemo, useRef, useState } from 'react';
import { CalendarDays, GripVertical, X } from 'lucide-react';
import {
  STAGE_STATUS_LABELS,
  type AssigneeKey,
  type ProjectRecord,
  type ProjectStage,
  type StageStatus,
  type WorkspaceSettings,
} from '../types';
import {
  addDaysIso,
  computeTimelineBar,
  daysBetweenIso,
  formatTurkishShortDate,
  reorderStagesList,
  repositionStageDatesPreservingDuration,
  resizeIsoDateRange,
  shiftIsoDateRange,
  snapDateFromTimelineX,
  sortStagesByOrder,
} from '../utils/projectMetrics';
import { useFlipReorder } from '../hooks/useFlipReorder';

interface TimelineViewProps {
  projects: ProjectRecord[];
  settings: WorkspaceSettings;
  onUpdateStage: (
    stageId: number,
    projectId: number,
    patch: { status?: StageStatus; assignee?: AssigneeKey; startDate?: string; endDate?: string; nextStep?: string },
    toastMsg?: string
  ) => void;
  onReorderStages?: (projectId: number, orderedStageIds: number[]) => void;
  onOpenProject: (projectId: number) => void;
}

const TODAY_ISO = '2026-12-19';
const STATUS_ORDER: StageStatus[] = ['todo', 'in_progress', 'blocked', 'done'];

interface DragState {
  stageId: number;
  projectId: number;
  mode: 'move' | 'resize-start' | 'resize-end';
  originX: number;
  trackWidth: number;
  origStart: string;
  origEnd: string;
  previewStart: string;
  previewEnd: string;
  didMove: boolean;
  hoveredStatus: StageStatus | null;
}

interface CardDragState {
  stageId: number;
  projectId: number;
  origStart: string;
  origEnd: string;
  title: string;
}

interface TrackDropPreview {
  stageId: number;
  dateIso: string;
  pct: number;
}

export const TimelineView: React.FC<TimelineViewProps> = ({
  projects,
  settings,
  onUpdateStage,
  onReorderStages,
  onOpenProject,
}) => {
  const [zoomDays, setZoomDays] = useState<28 | 56 | 90>(56);
  const [devFilter, setDevFilter] = useState<'all' | 'dev1' | 'dev2'>('all');
  const [planFilter, setPlanFilter] = useState<'all' | 'primary' | 'alternative'>('all');
  const [selected, setSelected] = useState<{ project: ProjectRecord; stage: ProjectStage } | null>(null);
  const [hoveredStageId, setHoveredStageId] = useState<number | null>(null);

  const [dragPreview, setDragPreview] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);

  const [cardDrag, setCardDrag] = useState<CardDragState | null>(null);
  const [dropTargetRow, setDropTargetRow] = useState<{ stageId: number; position: 'top' | 'bottom' } | null>(null);
  const [trackDropPreview, setTrackDropPreview] = useState<TrackDropPreview | null>(null);
  const [hoverDropStatus, setHoverDropStatus] = useState<StageStatus | null>(null);
  const statusPillRefs = useRef<Record<StageStatus, HTMLDivElement | null>>({
    todo: null,
    in_progress: null,
    blocked: null,
    done: null,
  });

  const windowStart = useMemo(() => addDaysIso(TODAY_ISO, -Math.floor(zoomDays * 0.35)), [zoomDays]);
  const windowEnd = useMemo(() => addDaysIso(windowStart, zoomDays), [windowStart, zoomDays]);

  const todayPct = useMemo(() => {
    const offset = daysBetweenIso(windowStart, TODAY_ISO);
    return Math.max(0, Math.min(100, (offset / zoomDays) * 100));
  }, [windowStart, zoomDays]);

  const tickDates = useMemo(() => {
    const count = zoomDays === 28 ? 4 : zoomDays === 56 ? 8 : 6;
    const step = zoomDays / count;
    const arr: Array<{ label: string; pct: number }> = [];
    for (let i = 0; i <= count; i += 1) {
      const d = addDaysIso(windowStart, Math.round(i * step));
      arr.push({
        label: formatTurkishShortDate(d),
        pct: (i / count) * 100,
      });
    }
    return arr;
  }, [windowStart, zoomDays]);

  const rows = useMemo(() => {
    return projects
      .map((project) => {
        const planById = new Map(project.plans.map((pl) => [pl.id, pl]));
        const visibleStages = sortStagesByOrder(project.stages).filter((stage) => {
          if (devFilter !== 'all' && stage.assignee !== devFilter && stage.assignee !== 'both') {
            return false;
          }
          if (planFilter !== 'all') {
            const plan = stage.planId ? planById.get(stage.planId) : null;
            if (!plan) return planFilter === 'primary';
            return plan.kind === planFilter;
          }
          return true;
        });
        return { project, planById, visibleStages };
      })
      .filter((r) => r.visibleStages.length > 0);
  }, [projects, devFilter, planFilter]);

  const orderKey = useMemo(
    () => rows.map((r) => `${r.project.id}:${r.visibleStages.map((s) => s.id).join(',')}`).join('|'),
    [rows]
  );
  const flipContainerRef = useFlipReorder<HTMLDivElement>(orderKey);

  const barTone = (status: StageStatus, isAlt: boolean) => {
    if (status === 'done') return 'bg-[#5f8d68]/92 text-white border-emerald-700';
    if (status === 'blocked') return 'bg-red-600/90 text-white border-red-700';
    if (status === 'in_progress') {
      return isAlt
        ? 'bg-amber-600/90 text-white border-amber-700'
        : 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]';
    }
    return isAlt
      ? 'bg-[#f3debe] dark:bg-amber-950/60 text-[#232840] dark:text-amber-200 border-amber-400 dark:border-amber-800 border-dashed'
      : 'bg-[var(--surface-2)] text-[var(--ink)] border-[var(--line)]';
  };

  const statusToneChip = (status: StageStatus) => {
    if (status === 'done') return 'bg-[#5f8d68]/15 text-[#2e5a36] dark:text-emerald-200 border-[#5f8d68]/40';
    if (status === 'blocked') return 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/35';
    if (status === 'in_progress') return 'bg-[var(--wood)]/25 text-[var(--ink)] border-[var(--wood-dark)]/45';
    return 'bg-[var(--surface-2)] text-[var(--muted)] border-[var(--line)]';
  };

  const detectStatusPillAtPoint = (clientX: number, clientY: number): StageStatus | null => {
    for (const status of STATUS_ORDER) {
      const el = statusPillRefs.current[status];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (
        clientX >= rect.left - 4 &&
        clientX <= rect.right + 4 &&
        clientY >= rect.top - 4 &&
        clientY <= rect.bottom + 4
      ) {
        return status;
      }
    }
    return null;
  };

  const startBarDrag = (
    e: React.PointerEvent<HTMLElement>,
    project: ProjectRecord,
    stage: ProjectStage,
    mode: DragState['mode']
  ) => {
    e.stopPropagation();
    const trackEl = e.currentTarget.closest('[data-timeline-track="true"]') as HTMLElement | null;
    const trackWidth = trackEl?.getBoundingClientRect().width || 600;
    const initial: DragState = {
      stageId: stage.id,
      projectId: project.id,
      mode,
      originX: e.clientX,
      trackWidth,
      origStart: stage.startDate,
      origEnd: stage.endDate,
      previewStart: stage.startDate,
      previewEnd: stage.endDate,
      didMove: false,
      hoveredStatus: null,
    };
    dragRef.current = initial;
    setDragPreview(initial);

    const onMove = (ev: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;
      const dx = ev.clientX - cur.originX;
      const deltaDays = Math.round((dx / cur.trackWidth) * zoomDays);
      if (Math.abs(dx) > 4) cur.didMove = true;
      const hoveredStatus = cur.mode === 'move' && cur.didMove ? detectStatusPillAtPoint(ev.clientX, ev.clientY) : null;
      const next =
        cur.mode === 'move'
          ? shiftIsoDateRange(cur.origStart, cur.origEnd, deltaDays)
          : resizeIsoDateRange(
              cur.origStart,
              cur.origEnd,
              cur.mode === 'resize-start' ? 'start' : 'end',
              deltaDays
            );
      const updated: DragState = {
        ...cur,
        previewStart: next.startDate,
        previewEnd: next.endDate,
        hoveredStatus,
      };
      dragRef.current = updated;
      setDragPreview(updated);
      setHoverDropStatus(hoveredStatus);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const cur = dragRef.current;
      dragRef.current = null;
      setDragPreview(null);
      setHoverDropStatus(null);
      if (!cur) return;
      if (cur.hoveredStatus) {
        onUpdateStage(
          cur.stageId,
          cur.projectId,
          { status: cur.hoveredStatus },
          `Aşama durumu: ${STAGE_STATUS_LABELS[cur.hoveredStatus]}`
        );
        return;
      }
      if (cur.didMove && (cur.previewStart !== cur.origStart || cur.previewEnd !== cur.origEnd)) {
        onUpdateStage(
          cur.stageId,
          cur.projectId,
          {
            startDate: cur.previewStart,
            endDate: cur.previewEnd,
          },
          `Tarihler güncellendi: ${formatTurkishShortDate(cur.previewStart)} – ${formatTurkishShortDate(cur.previewEnd)}`
        );
      } else {
        setSelected({ project, stage });
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleCardDragStart = (
    e: React.DragEvent<HTMLDivElement>,
    project: ProjectRecord,
    stage: ProjectStage
  ) => {
    const payload: CardDragState = {
      stageId: stage.id,
      projectId: project.id,
      origStart: stage.startDate,
      origEnd: stage.endDate,
      title: stage.title,
    };
    setCardDrag(payload);
    setHoveredStageId(stage.id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-meridyen-stage', JSON.stringify(payload));
    e.dataTransfer.setData('text/plain', String(stage.id));
  };

  const clearDragState = () => {
    setCardDrag(null);
    setDropTargetRow(null);
    setTrackDropPreview(null);
    setHoverDropStatus(null);
    setHoveredStageId(null);
  };

  const handleRowDragOver = (
    e: React.DragEvent<HTMLDivElement>,
    project: ProjectRecord,
    targetStage: ProjectStage
  ) => {
    if (!cardDrag || cardDrag.projectId !== project.id || cardDrag.stageId === targetStage.id) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = e.currentTarget.getBoundingClientRect();
    const position = e.clientY - rect.top < rect.height / 2 ? 'top' : 'bottom';
    setDropTargetRow({ stageId: targetStage.id, position });
    setTrackDropPreview(null);
  };

  const handleRowDrop = (
    e: React.DragEvent<HTMLDivElement>,
    project: ProjectRecord,
    targetStage: ProjectStage
  ) => {
    e.preventDefault();
    const dragged = cardDrag;
    clearDragState();
    if (!dragged || dragged.projectId !== project.id || dragged.stageId === targetStage.id) return;
    if (!onReorderStages) return;
    const reordered = reorderStagesList(project.stages, dragged.stageId, targetStage.id);
    onReorderStages(
      project.id,
      reordered.map((s) => s.id)
    );
  };

  const handleTrackDragOver = (
    e: React.DragEvent<HTMLDivElement>,
    project: ProjectRecord,
    rowStage: ProjectStage
  ) => {
    if (!cardDrag || cardDrag.projectId !== project.id) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const dateIso = snapDateFromTimelineX(relX, rect.width, windowStart, zoomDays);
    const pct = (relX / Math.max(1, rect.width)) * 100;
    setTrackDropPreview({ stageId: rowStage.id, dateIso, pct });
    setDropTargetRow(null);
  };

  const handleTrackDrop = (
    e: React.DragEvent<HTMLDivElement>,
    project: ProjectRecord
  ) => {
    e.preventDefault();
    const dragged = cardDrag;
    if (!dragged || dragged.projectId !== project.id) {
      clearDragState();
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const newStart = snapDateFromTimelineX(relX, rect.width, windowStart, zoomDays);
    const nextRange = repositionStageDatesPreservingDuration(
      dragged.origStart,
      dragged.origEnd,
      newStart
    );
    clearDragState();
    onUpdateStage(
      dragged.stageId,
      dragged.projectId,
      nextRange,
      `Tarihe bırakıldı: ${formatTurkishShortDate(nextRange.startDate)} – ${formatTurkishShortDate(nextRange.endDate)}`
    );
  };

  const handleStatusPillDrop = (e: React.DragEvent<HTMLDivElement>, status: StageStatus) => {
    e.preventDefault();
    const dragged = cardDrag;
    clearDragState();
    if (!dragged) return;
    onUpdateStage(
      dragged.stageId,
      dragged.projectId,
      { status },
      `Aşama durumu: ${STAGE_STATUS_LABELS[status]}`
    );
  };

  const handleCardKeyboardReorder = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    project: ProjectRecord,
    stage: ProjectStage
  ) => {
    if (!onReorderStages) return;
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const ordered = sortStagesByOrder(project.stages);
    const idx = ordered.findIndex((s) => s.id === stage.id);
    if (idx === -1) return;
    const swapIdx = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= ordered.length) return;
    e.preventDefault();
    const target = ordered[swapIdx];
    const reordered = reorderStagesList(ordered, stage.id, target.id);
    onReorderStages(
      project.id,
      reordered.map((s) => s.id)
    );
  };

  const isAnyDragging = Boolean(cardDrag || (dragPreview && dragPreview.didMove));

  const activeSelection = selected
    ? (() => {
        const proj = projects.find((p) => p.id === selected.project.id);
        const stg = proj?.stages.find((s) => s.id === selected.stage.id);
        return proj && stg ? { project: proj, stage: stg } : null;
      })()
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between border-b border-[var(--line)] pb-5">
        <div>
          <div className="pro-eyebrow mb-2">
            <span className="pro-eyebrow-num">04 /</span>
            <span>SÜRÜKLE &amp; PLANLA</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">
            Zaman Çizelgesi
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Soldaki aşama kartlarını sürükleyip yeniden sıralayın, doğrudan bir tarihin üzerine bırakın veya çubukların kenarından süreyi ayarlayın.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="pro-segment" role="group" aria-label="Zaman ölçeği">
            {[
              { days: 28 as const, label: '4 Hafta' },
              { days: 56 as const, label: '8 Hafta' },
              { days: 90 as const, label: 'Çeyrek' },
            ].map((z) => (
              <button
                key={z.days}
                type="button"
                aria-pressed={zoomDays === z.days}
                onClick={() => setZoomDays(z.days)}
              >
                {z.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="timeline-plan-filter">Plan türü filtresi</label>
          <select
            id="timeline-plan-filter"
            value={planFilter}
            onChange={(e) => setPlanFilter(e.target.value as 'all' | 'primary' | 'alternative')}
            className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)]"
          >
            <option value="all">Tüm Planlar</option>
            <option value="primary">Sadece Ana Plan</option>
            <option value="alternative">Sadece Alternatif Plan B</option>
          </select>

          <label className="sr-only" htmlFor="timeline-dev-filter">Geliştirici filtresi</label>
          <select
            id="timeline-dev-filter"
            value={devFilter}
            onChange={(e) => setDevFilter(e.target.value as 'all' | 'dev1' | 'dev2')}
            className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)]"
          >
            <option value="all">Tüm Geliştiriciler</option>
            <option value="dev1">{settings.dev1Name}</option>
            <option value="dev2">{settings.dev2Name}</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--muted)]">
          <span>Ana Plan (düz çubuk)</span>
          <span aria-hidden="true">·</span>
          <span>Plan B (kesikli)</span>
          <span aria-hidden="true">·</span>
          <span className="text-[var(--accent)] font-medium tabular-nums">
            Bugün: {formatTurkishShortDate(TODAY_ISO)}
          </span>
        </div>
      </div>

      {/* Live Status Drop Targets shown smoothly during drag */}
      <div
        aria-label="Hızlı durum bırakma alanları"
        className={`grid grid-cols-2 sm:grid-cols-4 gap-2 transition-all duration-200 ${
          isAnyDragging
            ? 'opacity-100 translate-y-0 max-h-24 meridyen-pill-enter'
            : 'opacity-0 -translate-y-2 max-h-0 overflow-hidden pointer-events-none'
        }`}
      >
        {STATUS_ORDER.map((status) => {
          const isHovered = hoverDropStatus === status;
          return (
            <div
              key={status}
              ref={(el) => {
                statusPillRefs.current[status] = el;
              }}
              onDragOver={(e) => {
                if (!cardDrag) return;
                e.preventDefault();
                setHoverDropStatus(status);
              }}
              onDragLeave={() => {
                if (hoverDropStatus === status) setHoverDropStatus(null);
              }}
              onDrop={(e) => handleStatusPillDrop(e, status)}
              className={`rounded-xl border border-dashed px-3 py-2 text-center text-xs font-semibold transition-all duration-150 ${statusToneChip(
                status
              )} ${isHovered ? 'scale-[1.03] border-solid ring-2 ring-[var(--wood-dark)] shadow-md' : ''}`}
            >
              Bırak → {STAGE_STATUS_LABELS[status]}
            </div>
          );
        })}
      </div>

      <div className="pro-card overflow-x-auto">
        <div className="min-w-[840px]">
          <div className="grid grid-cols-[272px_1fr] border-b border-[var(--line)] bg-[var(--surface-2)]/55">
            <div className="px-4 py-3 text-xs font-semibold text-[var(--ink-2)] flex items-center gap-1.5">
              <CalendarDays className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
              <span>Proje / Aşama Kartları</span>
            </div>
            <div className="relative h-11 px-2">
              {tickDates.map((t, idx) => {
                if (idx === 0 || idx === tickDates.length - 1) return null;
                if (Math.abs(t.pct - todayPct) < 7) return null;
                return (
                  <div
                    key={`${t.label}-${idx}`}
                    className="absolute top-0 bottom-0 flex items-center text-[11px] font-mono text-[var(--muted)] tabular-nums -translate-x-1/2 whitespace-nowrap"
                    style={{ left: `${t.pct}%` }}
                  >
                    {t.label}
                  </div>
                );
              })}
              <div
                className="absolute top-0 bottom-0 w-px bg-[var(--accent)]"
                style={{ left: `${todayPct}%` }}
                aria-hidden="true"
              >
                <span className="absolute top-1.5 -translate-x-1/2 rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-[var(--accent)] text-white whitespace-nowrap">
                  Bugün
                </span>
              </div>
            </div>
          </div>

          {rows.length === 0 ? (
            <div className="p-10 text-center text-sm text-[var(--muted)]">
              Seçili filtreye uygun zaman çizelgesi aşaması bulunamadı.
            </div>
          ) : (
            <div ref={flipContainerRef} className="divide-y divide-[var(--line)]">
              {rows.map(({ project, planById, visibleStages }) => (
                <div key={project.id} className="divide-y divide-[var(--line)]/65">
                  <div className="grid grid-cols-[272px_1fr] bg-[var(--surface-2)]/38">
                    <button
                      type="button"
                      onClick={() => onOpenProject(project.id)}
                      className="px-4 py-2.5 text-left text-xs font-semibold text-[var(--ink)] hover:text-[var(--accent)] truncate transition-colors"
                    >
                      {project.title}
                    </button>
                    <div className="relative">
                      <div
                        className="absolute top-0 bottom-0 w-px bg-[var(--accent)]/35"
                        style={{ left: `${todayPct}%` }}
                        aria-hidden="true"
                      />
                    </div>
                  </div>
                  {visibleStages.map((stage) => {
                    const plan = stage.planId ? planById.get(stage.planId) : null;
                    const isAlt = plan?.kind === 'alternative';
                    const isDraggingBar = dragPreview?.stageId === stage.id;
                    const isDraggingCard = cardDrag?.stageId === stage.id;
                    const isSynced = hoveredStageId === stage.id && !isDraggingBar && !isDraggingCard;
                    const isDropTop = dropTargetRow?.stageId === stage.id && dropTargetRow.position === 'top';
                    const isDropBottom = dropTargetRow?.stageId === stage.id && dropTargetRow.position === 'bottom';
                    const isTrackActive = trackDropPreview?.stageId === stage.id;
                    const displayStart = isDraggingBar ? dragPreview.previewStart : stage.startDate;
                    const displayEnd = isDraggingBar ? dragPreview.previewEnd : stage.endDate;
                    const bar = computeTimelineBar(displayStart, displayEnd, windowStart, windowEnd);

                    return (
                      <div
                        key={stage.id}
                        data-flip-id={`tl-row-${stage.id}`}
                        data-stage-row={stage.id}
                        onMouseEnter={() => setHoveredStageId(stage.id)}
                        onMouseLeave={() => setHoveredStageId((prev) => (prev === stage.id ? null : prev))}
                        onDragOver={(e) => handleRowDragOver(e, project, stage)}
                        onDrop={(e) => handleRowDrop(e, project, stage)}
                        className={`grid grid-cols-[272px_1fr] items-center transition-colors duration-150 stage-drop-line ${
                          isDropTop ? 'stage-drop-line-top' : ''
                        } ${isDropBottom ? 'stage-drop-line-bottom' : ''} ${
                          isSynced ? 'bg-[var(--wood)]/10' : 'hover:bg-[var(--surface-2)]/30'
                        }`}
                      >
                        {/* Draggable Stage Card */}
                        <div className="px-2.5 py-2 min-w-0">
                          <div
                            draggable
                            onDragStart={(e) => handleCardDragStart(e, project, stage)}
                            onDragEnd={clearDragState}
                            onClick={() => setSelected({ project, stage })}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelected({ project, stage });
                              }
                            }}
                            aria-label={`${stage.title} aşama kartı (sıralamak veya tarihe bırakmak için sürükleyin)`}
                            className={`stage-card-draggable group flex items-start gap-2 rounded-xl border px-2.5 py-2 cursor-grab active:cursor-grabbing ${
                              isDraggingCard
                                ? 'stage-card-is-dragging bg-[var(--surface)]'
                                : isSynced
                                  ? 'stage-card-synced'
                                  : 'bg-[var(--surface)] border-[var(--line)]'
                            }`}
                          >
                            <button
                              type="button"
                              aria-label={`${stage.title} sırasını değiştir (yukarı/aşağı ok)`}
                              onClick={(e) => e.stopPropagation()}
                              onKeyDown={(e) => handleCardKeyboardReorder(e, project, stage)}
                              className="mt-0.5 text-[var(--muted)] group-hover:text-[var(--accent)] shrink-0 rounded focus:outline-none focus:ring-2 focus:ring-[var(--focus)]"
                              title="Yukarı/aşağı taşımak için sürükleyin veya ok tuşlarını kullanın"
                            >
                              <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[10px] font-mono font-semibold text-[var(--accent)] tabular-nums shrink-0">
                                  {stage.phaseOrder}.
                                </span>
                                <span className="text-xs font-semibold text-[var(--ink)] truncate">
                                  {stage.title}
                                </span>
                              </div>
                              <div className="text-[11px] text-[var(--muted)] tabular-nums mt-0.5 truncate">
                                {stage.assignee === 'dev1'
                                  ? settings.dev1Name
                                  : stage.assignee === 'dev2'
                                    ? settings.dev2Name
                                    : 'Ortak'}{' '}
                                · {STAGE_STATUS_LABELS[stage.status]}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Interactive Timeline Track (Drop Target for Stage Cards + Draggable Bars) */}
                        <div
                          className={`relative h-14 mx-2 my-0.5 transition-colors duration-150 ${
                            isTrackActive ? 'timeline-track-drop-active' : ''
                          }`}
                          data-timeline-track="true"
                          data-stage-track={stage.id}
                          onDragOver={(e) => handleTrackDragOver(e, project, stage)}
                          onDragLeave={() => {
                            if (trackDropPreview?.stageId === stage.id) {
                              setTrackDropPreview(null);
                            }
                          }}
                          onDrop={(e) => handleTrackDrop(e, project)}
                        >
                          <div
                            className="absolute top-0 bottom-0 w-px bg-[var(--accent)]/25"
                            style={{ left: `${todayPct}%` }}
                            aria-hidden="true"
                          />

                          {/* Drop guide marker when dragging a stage card over this track */}
                          {isTrackActive && (
                            <div
                              className="pointer-events-none absolute top-1 bottom-1 w-0.5 bg-[var(--accent)] z-20"
                              style={{ left: `${trackDropPreview.pct}%` }}
                            >
                              <span className="absolute -top-6 -translate-x-1/2 whitespace-nowrap rounded-md bg-[var(--ink)] px-2 py-0.5 text-[10px] font-mono text-[var(--bg)] shadow-md">
                                {formatTurkishShortDate(trackDropPreview.dateIso)}
                              </span>
                            </div>
                          )}

                          {bar.widthPct > 0 && (
                            <div
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setSelected({ project, stage });
                                }
                              }}
                              onPointerDown={(e) => startBarDrag(e, project, stage, 'move')}
                              aria-label={`${stage.title} (${formatTurkishShortDate(displayStart)} – ${formatTurkishShortDate(displayEnd)})`}
                              className={`group absolute top-3 h-8 rounded-lg border flex items-center select-none cursor-grab active:cursor-grabbing ${
                                isDraggingBar
                                  ? 'timeline-bar-dragging'
                                  : isSynced
                                    ? 'timeline-bar-smooth timeline-bar-synced'
                                    : 'timeline-bar-smooth'
                              } ${barTone(stage.status, isAlt)}`}
                              style={{
                                left: `${bar.leftPct}%`,
                                width: `${Math.max(bar.widthPct, 4.5)}%`,
                              }}
                            >
                              <span
                                role="presentation"
                                title="Başlangıç tarihini sürükle"
                                onPointerDown={(e) => startBarDrag(e, project, stage, 'resize-start')}
                                className="w-2.5 h-full cursor-ew-resize shrink-0 hover:bg-white/25 rounded-l-lg transition-colors"
                              />
                              <span className="flex-1 truncate text-[11px] font-semibold px-1">
                                {isAlt ? 'B · ' : ''}
                                {stage.title}
                              </span>
                              <span
                                role="presentation"
                                title="Bitiş tarihini sürükle"
                                onPointerDown={(e) => startBarDrag(e, project, stage, 'resize-end')}
                                className="w-2.5 h-full cursor-ew-resize shrink-0 hover:bg-white/25 rounded-r-lg transition-colors"
                              />
                              {isDraggingBar && (
                                <span className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-[var(--ink)] px-2 py-0.5 text-[10px] font-mono text-[var(--bg)] shadow-md">
                                  {dragPreview.hoveredStatus
                                    ? `→ ${STAGE_STATUS_LABELS[dragPreview.hoveredStatus]}`
                                    : `${formatTurkishShortDate(displayStart)} – ${formatTurkishShortDate(displayEnd)}`}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {activeSelection && (
        <section
          key={activeSelection.stage.id}
          className="pro-card meridyen-panel-enter p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-xs text-[var(--muted)]">{activeSelection.project.title}</div>
              <h2 className="text-base font-semibold text-[var(--ink)] mt-0.5">
                {activeSelection.stage.phaseOrder}. {activeSelection.stage.title}
              </h2>
            </div>
            <button
              type="button"
              aria-label="Aşama düzenleyiciyi kapat"
              onClick={() => setSelected(null)}
              className="pro-icon-btn"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="tl-status" className="block text-xs text-[var(--muted)] mb-1">Durum</label>
              <select
                id="tl-status"
                value={activeSelection.stage.status}
                onChange={(e) => {
                  const nextStatus = e.target.value as StageStatus;
                  onUpdateStage(
                    activeSelection.stage.id,
                    activeSelection.project.id,
                    { status: nextStatus },
                    `Aşama durumu: ${STAGE_STATUS_LABELS[nextStatus]}`
                  );
                }}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
              >
                {Object.entries(STAGE_STATUS_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="tl-assignee" className="block text-xs text-[var(--muted)] mb-1">Sorumlu</label>
              <select
                id="tl-assignee"
                value={activeSelection.stage.assignee}
                onChange={(e) =>
                  onUpdateStage(activeSelection.stage.id, activeSelection.project.id, {
                    assignee: e.target.value as AssigneeKey,
                  })
                }
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
              >
                <option value="both">Ortak</option>
                <option value="dev1">{settings.dev1Name}</option>
                <option value="dev2">{settings.dev2Name}</option>
              </select>
            </div>
            <div>
              <label htmlFor="tl-start" className="block text-xs text-[var(--muted)] mb-1">Başlangıç</label>
              <input
                id="tl-start"
                type="date"
                value={activeSelection.stage.startDate}
                onChange={(e) =>
                  onUpdateStage(activeSelection.stage.id, activeSelection.project.id, {
                    startDate: e.target.value,
                  })
                }
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)] tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="tl-end" className="block text-xs text-[var(--muted)] mb-1">Bitiş</label>
              <input
                id="tl-end"
                type="date"
                value={activeSelection.stage.endDate}
                onChange={(e) =>
                  onUpdateStage(activeSelection.stage.id, activeSelection.project.id, {
                    endDate: e.target.value,
                  })
                }
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)] tabular-nums"
              />
            </div>
          </div>
          {activeSelection.stage.acceptanceCriteria && (
            <p className="text-xs text-[var(--muted)]">
              Tamamlanma kriteri: {activeSelection.stage.acceptanceCriteria}
            </p>
          )}
        </section>
      )}
    </div>
  );
};
