import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  Copy,
  Download,
  GitBranch,
  GripVertical,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  FileText,
  CalendarRange,
  PenTool,
  LayoutList,
  Columns3,
  X,
} from 'lucide-react';
import {
  PRIORITY_LABELS,
  STAGE_STATUS_LABELS,
  STATUS_LABELS,
  type AssigneeKey,
  type DevKey,
  type NoteRecord,
  type PlanKind,
  type ProjectPlan,
  type ProjectRecord,
  type ProjectStage,
  type ProjectStatus,
  type StageChecklistItem,
  type StageStatus,
  type WorkspaceSettings,
} from '../types';
import {
  addDaysIso,
  computeProjectProgress,
  computeTimelineBar,
  daysBetweenIso,
  formatTurkishShortDate,
  reorderStagesList,
  repositionStageDatesPreservingDuration,
  shiftIsoDateRange,
  snapDateFromTimelineX,
  sortStagesByOrder,
} from '../utils/projectMetrics';
import {
  addChecklistItem,
  computeChecklistProgress,
  deleteChecklistItem,
  formatProjectMarkdown,
  toggleChecklistItem,
} from '../utils/deskHelpers';
import { useFlipReorder } from '../hooks/useFlipReorder';
import { ConfirmDialog } from './ConfirmDialog';
import { VoiceNotePlayer } from './VoiceNotePlayer';
import { VoiceNoteRecorder } from './VoiceNoteRecorder';
import { ProjectsPerformanceChart } from './ProjectsPerformanceChart';
import { TaskRatesSummaryCard } from './TaskRatesSummaryCard';
import { MyTasksBoard } from './MyTasksBoard';

interface ProjectsViewProps {
  isAuthenticated?: boolean;
  currentDevSlot?: DevKey;
  projects: ProjectRecord[];
  notes: NoteRecord[];
  settings: WorkspaceSettings;
  selectedProjectId: number | null;
  rescuingProjectId?: number | null;
  onSelectProject: (id: number | null) => void;
  onNewProject: () => void;
  onUpdateProject: (id: number, patch: Partial<ProjectRecord>) => void;
  onDeleteProject: (id: number) => void;
  onAddPlan: (projectId: number, plan: { name: string; kind: PlanKind; rationale: string; tradeoffs: string }) => void;
  onUpdatePlan?: (planId: number, projectId: number, patch: Partial<ProjectPlan>) => void;
  onDeletePlan?: (planId: number, projectId: number) => void;
  onPromotePlan?: (projectId: number, planId: number) => void;
  onAddStage: (
    projectId: number,
    stage: {
      title: string;
      description: string;
      planId: number | null;
      assignee: AssigneeKey;
      startDate: string;
      endDate: string;
      acceptanceCriteria: string;
      nextStep: string;
    }
  ) => void;
  onUpdateStage: (
    stageId: number,
    projectId: number,
    patch: {
      title?: string;
      description?: string;
      assignee?: AssigneeKey;
      acceptanceCriteria?: string;
      status?: StageStatus;
      nextStep?: string;
      startDate?: string;
      endDate?: string;
      checklist?: StageChecklistItem[];
    },
    toastMsg?: string
  ) => void;
  onDeleteStage?: (stageId: number, projectId: number) => void;
  onReorderStages?: (projectId: number, orderedStageIds: number[]) => void;
  onAddNote: (note: {
    projectId: number;
    stageId: number | null;
    scope: 'project';
    title: string;
    content: string;
    authorDev: 'dev1' | 'dev2';
    audioDataUrl?: string;
    audioDurationSec?: number;
  }) => void;
  onUpdateNote?: (noteId: number, patch: { title?: string; content?: string }) => void;
  onDeleteNote?: (noteId: number) => void;
  onRescueProject?: (project: ProjectRecord) => void;
  onToast?: (msg: string) => void;
  onJumpToDiagram: (projectId: number) => void;
  onJumpToTimeline: () => void;
}

const FILTER_OPTIONS: Array<{ key: 'all' | ProjectStatus; label: string }> = [
  { key: 'all', label: 'Tümü' },
  { key: 'idea', label: 'Fikir' },
  { key: 'planning', label: 'Planlama' },
  { key: 'active', label: 'Aktif' },
  { key: 'paused', label: 'Beklemede' },
  { key: 'done', label: 'Tamamlandı' },
];

const KANBAN_STATUSES: StageStatus[] = ['todo', 'in_progress', 'blocked', 'done'];
const TODAY_ISO = '2026-12-19';
const MINI_WINDOW_DAYS = 42;

interface MiniBarDragState {
  stageId: number;
  projectId: number;
  originX: number;
  trackWidth: number;
  origStart: string;
  origEnd: string;
  previewStart: string;
  previewEnd: string;
  didMove: boolean;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  isAuthenticated = false,
  currentDevSlot = 'dev1',
  projects,
  notes,
  settings,
  selectedProjectId,
  rescuingProjectId,
  onSelectProject,
  onNewProject,
  onUpdateProject,
  onDeleteProject,
  onAddPlan,
  onUpdatePlan,
  onDeletePlan,
  onPromotePlan,
  onAddStage,
  onUpdateStage,
  onDeleteStage,
  onReorderStages,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
  onRescueProject,
  onToast,
  onJumpToDiagram,
  onJumpToTimeline,
}) => {
  const [sectionMode, setSectionMode] = useState<'projects' | 'tasks'>('projects');
  const [filterStatus, setFilterStatus] = useState<'all' | ProjectStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [stageViewMode, setStageViewMode] = useState<'list' | 'board'>('list');
  const [showStageForm, setShowStageForm] = useState(false);
  const [showPlanForm, setShowPlanForm] = useState(false);
  const [showNoteForm, setShowNoteForm] = useState(false);

  const [draggedStage, setDraggedStage] = useState<ProjectStage | null>(null);
  const [dropTargetStage, setDropTargetStage] = useState<{ stageId: number; position: 'top' | 'bottom' } | null>(null);
  const [dropTargetColumn, setDropTargetColumn] = useState<StageStatus | null>(null);
  const [hoveredStageId, setHoveredStageId] = useState<number | null>(null);
  const [miniDropPreview, setMiniDropPreview] = useState<{ dateIso: string; pct: number } | null>(null);

  const [miniBarDrag, setMiniBarDrag] = useState<MiniBarDragState | null>(null);
  const miniBarDragRef = useRef<MiniBarDragState | null>(null);

  const [stageTitle, setStageTitle] = useState('');
  const [stageDesc, setStageDesc] = useState('');
  const [stagePlanId, setStagePlanId] = useState<string>('');
  const [stageAssignee, setStageAssignee] = useState<AssigneeKey>('both');
  const [stageStart, setStageStart] = useState('2026-12-20');
  const [stageEnd, setStageEnd] = useState('2026-12-30');
  const [stageCriteria, setStageCriteria] = useState('');

  const [planName, setPlanName] = useState('');
  const [planKind, setPlanKind] = useState<PlanKind>('alternative');
  const [planRationale, setPlanRationale] = useState('');
  const [planTradeoffs, setPlanTradeoffs] = useState('');

  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteAuthor, setNoteAuthor] = useState<DevKey>(currentDevSlot);

  const [editingProject, setEditingProject] = useState(false);
  const [editProjTitle, setEditProjTitle] = useState('');
  const [editProjSummary, setEditProjSummary] = useState('');
  const [editProjGoal, setEditProjGoal] = useState('');
  const [editProjCheckpoint, setEditProjCheckpoint] = useState('');
  const [editProjStalledReason, setEditProjStalledReason] = useState('');
  const [editProjTargetDate, setEditProjTargetDate] = useState('');

  const [editingPlanId, setEditingPlanId] = useState<number | null>(null);
  const [editPlanName, setEditPlanName] = useState('');
  const [editPlanKind, setEditPlanKind] = useState<PlanKind>('alternative');
  const [editPlanRationale, setEditPlanRationale] = useState('');
  const [editPlanTradeoffs, setEditPlanTradeoffs] = useState('');

  const [editingStageId, setEditingStageId] = useState<number | null>(null);
  const [editStageTitle, setEditStageTitle] = useState('');
  const [editStageDesc, setEditStageDesc] = useState('');
  const [editStageAssignee, setEditStageAssignee] = useState<AssigneeKey>('both');
  const [editStageCriteria, setEditStageCriteria] = useState('');
  const [editStageNextStep, setEditStageNextStep] = useState('');
  const [checklistDrafts, setChecklistDrafts] = useState<Record<number, string>>({});

  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [editNoteTitle, setEditNoteTitle] = useState('');
  const [editNoteContent, setEditNoteContent] = useState('');

  const [copiedMd, setCopiedMd] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (filterStatus !== 'all' && p.status !== filterStatus) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q) ||
        p.goal.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [projects, filterStatus, searchQuery]);

  const activeProject = projects.find((p) => p.id === selectedProjectId) ?? filtered[0] ?? null;
  const orderedStages = useMemo(
    () => (activeProject ? sortStagesByOrder(activeProject.stages) : []),
    [activeProject]
  );
  const projectNotes = activeProject ? notes.filter((n) => n.projectId === activeProject.id) : [];

  const stageOrderKey = `${activeProject?.id ?? 'none'}:${stageViewMode}:${orderedStages.map((s) => `${s.id}:${s.status}`).join(',')}`;
  const listFlipRef = useFlipReorder<HTMLDivElement>(stageOrderKey);

  const miniWindowStart = useMemo(() => addDaysIso(TODAY_ISO, -10), []);
  const miniWindowEnd = useMemo(() => addDaysIso(miniWindowStart, MINI_WINDOW_DAYS), [miniWindowStart]);
  const miniTodayPct = useMemo(
    () => Math.max(0, Math.min(100, (daysBetweenIso(miniWindowStart, TODAY_ISO) / MINI_WINDOW_DAYS) * 100)),
    [miniWindowStart]
  );

  const miniTicks = useMemo(() => {
    return [4, 11, 18, 25, 32, 39].map((dayOffset) => ({
      pct: (dayOffset / MINI_WINDOW_DAYS) * 100,
      label: formatTurkishShortDate(addDaysIso(miniWindowStart, dayOffset)),
    }));
  }, [miniWindowStart]);

  const devName = (key: AssigneeKey) =>
    key === 'dev1' ? settings.dev1Name : key === 'dev2' ? settings.dev2Name : `${settings.dev1Name} & ${settings.dev2Name}`;

  const clearStageDrag = () => {
    setDraggedStage(null);
    setDropTargetStage(null);
    setDropTargetColumn(null);
    setMiniDropPreview(null);
    setHoveredStageId(null);
  };

  const handleStageDragStart = (e: React.DragEvent<HTMLDivElement>, stage: ProjectStage) => {
    setDraggedStage(stage);
    setHoveredStageId(stage.id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-meridyen-stage-id', String(stage.id));
    e.dataTransfer.setData('text/plain', String(stage.id));
  };

  const handleStageDropOnCard = (e: React.DragEvent<HTMLDivElement>, targetStage: ProjectStage) => {
    e.preventDefault();
    const dragged = draggedStage;
    clearStageDrag();
    if (!activeProject || !dragged || dragged.id === targetStage.id || !onReorderStages) return;
    const reordered = reorderStagesList(activeProject.stages, dragged.id, targetStage.id);
    onReorderStages(
      activeProject.id,
      reordered.map((s) => s.id)
    );
  };

  const handleStageDropOnColumn = (e: React.DragEvent<HTMLDivElement>, nextStatus: StageStatus) => {
    e.preventDefault();
    const dragged = draggedStage;
    clearStageDrag();
    if (!activeProject || !dragged) return;
    if (dragged.status === nextStatus) return;
    onUpdateStage(
      dragged.id,
      activeProject.id,
      { status: nextStatus },
      `Aşama durumu: ${STAGE_STATUS_LABELS[nextStatus]}`
    );
  };

  const handleMiniTimelineDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!draggedStage || !activeProject) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const dateIso = snapDateFromTimelineX(relX, rect.width, miniWindowStart, MINI_WINDOW_DAYS);
    setMiniDropPreview({ dateIso, pct: (relX / Math.max(1, rect.width)) * 100 });
  };

  const handleMiniTimelineDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const dragged = draggedStage;
    const proj = activeProject;
    if (!dragged || !proj) {
      clearStageDrag();
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const newStart = snapDateFromTimelineX(relX, rect.width, miniWindowStart, MINI_WINDOW_DAYS);
    const nextRange = repositionStageDatesPreservingDuration(
      dragged.startDate,
      dragged.endDate,
      newStart
    );
    clearStageDrag();
    onUpdateStage(
      dragged.id,
      proj.id,
      nextRange,
      `Mini çizelgede güncellendi: ${formatTurkishShortDate(nextRange.startDate)} – ${formatTurkishShortDate(nextRange.endDate)}`
    );
  };

  const startMiniBarDrag = (e: React.PointerEvent<HTMLDivElement>, stage: ProjectStage) => {
    if (!activeProject) return;
    e.stopPropagation();
    const trackEl = e.currentTarget.closest('[data-mini-timeline="true"]') as HTMLElement | null;
    const trackWidth = trackEl?.getBoundingClientRect().width || 500;
    const init: MiniBarDragState = {
      stageId: stage.id,
      projectId: activeProject.id,
      originX: e.clientX,
      trackWidth,
      origStart: stage.startDate,
      origEnd: stage.endDate,
      previewStart: stage.startDate,
      previewEnd: stage.endDate,
      didMove: false,
    };
    miniBarDragRef.current = init;
    setMiniBarDrag(init);

    const onMove = (ev: PointerEvent) => {
      const cur = miniBarDragRef.current;
      if (!cur) return;
      const dx = ev.clientX - cur.originX;
      if (Math.abs(dx) > 4) cur.didMove = true;
      const deltaDays = Math.round((dx / cur.trackWidth) * MINI_WINDOW_DAYS);
      const shifted = shiftIsoDateRange(cur.origStart, cur.origEnd, deltaDays);
      const next: MiniBarDragState = {
        ...cur,
        previewStart: shifted.startDate,
        previewEnd: shifted.endDate,
      };
      miniBarDragRef.current = next;
      setMiniBarDrag(next);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const cur = miniBarDragRef.current;
      miniBarDragRef.current = null;
      setMiniBarDrag(null);
      if (cur && cur.didMove && (cur.previewStart !== cur.origStart || cur.previewEnd !== cur.origEnd)) {
        onUpdateStage(
          cur.stageId,
          cur.projectId,
          { startDate: cur.previewStart, endDate: cur.previewEnd },
          `Tarihler kaydırıldı: ${formatTurkishShortDate(cur.previewStart)} – ${formatTurkishShortDate(cur.previewEnd)}`
        );
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleStageKeyReorder = (e: React.KeyboardEvent<HTMLButtonElement>, stage: ProjectStage) => {
    if (!activeProject || !onReorderStages) return;
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const idx = orderedStages.findIndex((s) => s.id === stage.id);
    const swapIdx = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= orderedStages.length) return;
    e.preventDefault();
    const reordered = reorderStagesList(orderedStages, stage.id, orderedStages[swapIdx].id);
    onReorderStages(
      activeProject.id,
      reordered.map((s) => s.id)
    );
  };

  const miniBarTone = (status: StageStatus) => {
    if (status === 'done') return 'bg-[#5f8d68] text-white border-emerald-700';
    if (status === 'blocked') return 'bg-red-600 text-white border-red-700';
    if (status === 'in_progress') return 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]';
    return 'bg-[var(--surface-2)] text-[var(--ink)] border-[var(--line)]';
  };

  const handleStageSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !stageTitle.trim()) return;
    onAddStage(activeProject.id, {
      title: stageTitle.trim(),
      description: stageDesc.trim(),
      planId: stagePlanId ? Number(stagePlanId) : null,
      assignee: stageAssignee,
      startDate: stageStart,
      endDate: stageEnd >= stageStart ? stageEnd : stageStart,
      acceptanceCriteria: stageCriteria.trim(),
      nextStep: '',
    });
    setStageTitle('');
    setStageDesc('');
    setStageCriteria('');
    setShowStageForm(false);
  };

  const handlePlanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !planName.trim()) return;
    onAddPlan(activeProject.id, {
      name: planName.trim(),
      kind: planKind,
      rationale: planRationale.trim(),
      tradeoffs: planTradeoffs.trim(),
    });
    setPlanName('');
    setPlanRationale('');
    setPlanTradeoffs('');
    setShowPlanForm(false);
  };

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !noteTitle.trim()) return;
    onAddNote({
      projectId: activeProject.id,
      stageId: null,
      scope: 'project',
      title: noteTitle.trim(),
      content: noteContent.trim(),
      authorDev: noteAuthor,
    });
    setNoteTitle('');
    setNoteContent('');
    setShowNoteForm(false);
  };

  const openProjectEditor = (project: ProjectRecord) => {
    setEditProjTitle(project.title);
    setEditProjSummary(project.summary);
    setEditProjGoal(project.goal);
    setEditProjCheckpoint(project.nextCheckpoint);
    setEditProjStalledReason(project.stalledReason);
    setEditProjTargetDate(project.targetDate);
    setEditingProject(true);
  };

  const saveProjectEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !editProjTitle.trim()) return;
    onUpdateProject(activeProject.id, {
      title: editProjTitle.trim(),
      summary: editProjSummary.trim(),
      goal: editProjGoal.trim(),
      nextCheckpoint: editProjCheckpoint.trim(),
      stalledReason: editProjStalledReason.trim(),
      targetDate: editProjTargetDate || activeProject.targetDate,
    });
    setEditingProject(false);
    onToast?.('Proje bilgileri güncellendi');
  };

  const startEditPlan = (plan: ProjectPlan) => {
    setEditingPlanId(plan.id);
    setEditPlanName(plan.name);
    setEditPlanKind(plan.kind);
    setEditPlanRationale(plan.rationale);
    setEditPlanTradeoffs(plan.tradeoffs);
  };

  const savePlanEdit = (e: React.FormEvent, plan: ProjectPlan) => {
    e.preventDefault();
    if (!activeProject || !editPlanName.trim() || !onUpdatePlan) return;
    onUpdatePlan(plan.id, activeProject.id, {
      name: editPlanName.trim(),
      kind: editPlanKind,
      rationale: editPlanRationale.trim(),
      tradeoffs: editPlanTradeoffs.trim(),
    });
    setEditingPlanId(null);
  };

  const startEditStage = (stage: ProjectStage) => {
    setEditingStageId(stage.id);
    setEditStageTitle(stage.title);
    setEditStageDesc(stage.description);
    setEditStageAssignee(stage.assignee);
    setEditStageCriteria(stage.acceptanceCriteria);
    setEditStageNextStep(stage.nextStep);
  };

  const saveStageEdit = (e: React.FormEvent, stage: ProjectStage) => {
    e.preventDefault();
    if (!activeProject || !editStageTitle.trim()) return;
    onUpdateStage(
      stage.id,
      activeProject.id,
      {
        title: editStageTitle.trim(),
        description: editStageDesc.trim(),
        assignee: editStageAssignee,
        acceptanceCriteria: editStageCriteria.trim(),
        nextStep: editStageNextStep.trim(),
      },
      'Aşama güncellendi'
    );
    setEditingStageId(null);
  };

  const handleAddChecklist = (stage: ProjectStage) => {
    if (!activeProject) return;
    const text = (checklistDrafts[stage.id] ?? '').trim();
    if (!text) return;
    const next = addChecklistItem(stage.checklist, text);
    setChecklistDrafts((prev) => ({ ...prev, [stage.id]: '' }));
    onUpdateStage(stage.id, activeProject.id, { checklist: next }, 'Alt görev eklendi');
  };

  const handleToggleChecklist = (stage: ProjectStage, itemId: string) => {
    if (!activeProject) return;
    const next = toggleChecklistItem(stage.checklist, itemId);
    onUpdateStage(stage.id, activeProject.id, { checklist: next });
  };

  const handleDeleteChecklist = (stage: ProjectStage, itemId: string) => {
    if (!activeProject) return;
    const next = deleteChecklistItem(stage.checklist, itemId);
    onUpdateStage(stage.id, activeProject.id, { checklist: next });
  };

  const startEditNote = (note: NoteRecord) => {
    setEditingNoteId(note.id);
    setEditNoteTitle(note.title);
    setEditNoteContent(note.content);
  };

  const saveNoteEdit = (e: React.FormEvent, note: NoteRecord) => {
    e.preventDefault();
    if (!editNoteTitle.trim() || !onUpdateNote) return;
    onUpdateNote(note.id, {
      title: editNoteTitle.trim(),
      content: editNoteContent.trim(),
    });
    setEditingNoteId(null);
  };

  const handleCopyMarkdown = async (project: ProjectRecord) => {
    const md = formatProjectMarkdown(project, projectNotes, settings);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedMd(true);
      onToast?.('Markdown özeti panoya kopyalandı');
      window.setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      onToast?.('Panoya kopyalanamadı, İndir seçeneğini kullanın.');
    }
  };

  const handleDownloadMarkdown = (project: ProjectRecord) => {
    const md = formatProjectMarkdown(project, projectNotes, settings);
    const slug = project.title
      .toLowerCase()
      .replace(/[^a-z0-9çğıöşü]+/gi, '-')
      .replace(/^-|-$/g, '') || 'proje';
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast?.('Markdown dosyası indirildi');
  };

  const overdueTaskCount = useMemo(() => {
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
    let count = 0;
    for (const p of projects) {
      for (const s of p.stages) {
        if (s.status !== 'done' && s.endDate) {
          const endMs = Date.parse(`${s.endDate.slice(0, 10)}T00:00:00Z`);
          if (Number.isFinite(endMs) && endMs < todayMs) count += 1;
        }
      }
    }
    return count;
  }, [projects]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between border-b border-[var(--line)] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">
            {sectionMode === 'projects' ? 'Projeler & Alternatif Planlar' : 'Görevlerim & Geciken İşler'}
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {sectionMode === 'projects'
              ? 'Hedefleri, ana/alternatif planları, aşama kartlarını ve proje notlarını tek yerden yönetin.'
              : 'Tüm projelerdeki size atanan, engelli ve geciken aşamaları tek listede takip edin.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto">
          <div className="pro-segment" role="tablist" aria-label="Proje görünümü">
            <button
              type="button"
              role="tab"
              aria-selected={sectionMode === 'projects'}
              onClick={() => setSectionMode('projects')}
            >
              Projeler
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sectionMode === 'tasks'}
              onClick={() => setSectionMode('tasks')}
              className="inline-flex items-center gap-1.5"
            >
              <span>Görevlerim</span>
              {overdueTaskCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-[#c4493b] dark:bg-[#e47b6e] px-1 text-[10px] font-bold text-white dark:text-[#161a2b] tabular-nums leading-none">
                  {overdueTaskCount}
                </span>
              )}
            </button>
          </div>
          <button
            type="button"
            onClick={onNewProject}
            className="pro-btn pro-btn-primary"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Yeni Proje</span>
          </button>
        </div>
      </div>

      {sectionMode === 'tasks' ? (
        <MyTasksBoard
          projects={projects}
          settings={settings}
          currentDevSlot={currentDevSlot}
          onOpenProject={(projectId) => {
            onSelectProject(projectId);
            setSectionMode('projects');
          }}
          onUpdateStageStatus={(stageId, projectId, status) =>
            onUpdateStage(stageId, projectId, { status }, 'Görev durumu güncellendi')
          }
        />
      ) : (
        <>
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="pro-segment w-fit flex-wrap" role="tablist" aria-label="Proje durum filtresi">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              role="tab"
              aria-selected={filterStatus === opt.key}
              onClick={() => setFilterStatus(opt.key)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <label className="relative block w-full md:w-72">
          <span className="sr-only">Projelerde ara</span>
          <Search className="h-4 w-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Proje, hedef veya kategori ara..."
            className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] pl-9 pr-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--focus)]/40"
          />
        </label>
      </div>

      <TaskRatesSummaryCard projects={filtered} />

      <ProjectsPerformanceChart
        projects={filtered}
        selectedProjectId={activeProject?.id ?? null}
        onSelectProject={(projectId) => onSelectProject(projectId)}
        collapsible
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-4 pro-card divide-y divide-[var(--line)] overflow-hidden">
          {filtered.length === 0 ? (
            <div className="p-6 text-sm text-[var(--muted)]">
              Filtreye uygun proje bulunamadı.
            </div>
          ) : (
            filtered.map((p) => {
              const isSelected = activeProject?.id === p.id;
              const pct = computeProjectProgress(p);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectProject(p.id)}
                  className={`w-full text-left px-4 py-4 transition-colors ${
                    isSelected
                      ? 'bg-[var(--surface-2)]'
                      : 'hover:bg-[var(--surface-2)]/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--ink)] truncate">
                        {p.title}
                      </div>
                      <div className="mt-1 text-xs text-[var(--muted)] tabular-nums">
                        {STATUS_LABELS[p.status]} · {PRIORITY_LABELS[p.priority]} · %{pct}
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-[var(--muted)] shrink-0 mt-0.5" aria-hidden="true" />
                  </div>
                </button>
              );
            })
          )}
        </aside>

        <section className="lg:col-span-8 space-y-6">
          {!activeProject ? (
            <div className="pro-card p-10 text-center">
              <p className="text-sm text-[var(--muted)]">Detaylarını görüntülemek için bir proje seçin veya yeni fikir oluşturun.</p>
            </div>
          ) : (
            <>
              <div className="pro-card p-6 space-y-5">
                {editingProject ? (
                  <form onSubmit={saveProjectEdit} className="space-y-3 meridyen-panel-enter">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-[var(--ink)]">Proje Bilgilerini Düzenle</h2>
                      <button
                        type="button"
                        onClick={() => setEditingProject(false)}
                        className="text-xs text-[var(--muted)] hover:text-[var(--ink)]"
                      >
                        Kapat
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <input
                        required
                        value={editProjTitle}
                        onChange={(e) => setEditProjTitle(e.target.value)}
                        placeholder="Proje başlığı"
                        aria-label="Proje başlığı"
                        className="sm:col-span-2 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                      />
                      <input
                        type="date"
                        value={editProjTargetDate}
                        onChange={(e) => setEditProjTargetDate(e.target.value)}
                        aria-label="Hedef tarih"
                        className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)] tabular-nums"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={editProjSummary}
                      onChange={(e) => setEditProjSummary(e.target.value)}
                      placeholder="Kısa özet"
                      aria-label="Kısa özet"
                      className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <textarea
                        rows={2}
                        value={editProjGoal}
                        onChange={(e) => setEditProjGoal(e.target.value)}
                        placeholder="Net hedef"
                        aria-label="Net hedef"
                        className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                      />
                      <textarea
                        rows={2}
                        value={editProjCheckpoint}
                        onChange={(e) => setEditProjCheckpoint(e.target.value)}
                        placeholder="Kaldığımız nokta / sonraki adım"
                        aria-label="Kaldığımız nokta"
                        className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                      />
                    </div>
                    <input
                      value={editProjStalledReason}
                      onChange={(e) => setEditProjStalledReason(e.target.value)}
                      placeholder="Varsa tıkanma sebebi"
                      aria-label="Tıkanma sebebi"
                      className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingProject(false)}
                        className="px-3 py-1.5 text-xs font-medium text-[var(--ink-2)]"
                      >
                        İptal
                      </button>
                      <button type="submit" className="pro-btn pro-btn-primary h-8 px-4 text-xs">
                        Kaydet
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-[var(--muted)]">
                          {activeProject.category} · {devName(activeProject.leadDev)} · Hedef tarih: {formatTurkishShortDate(activeProject.targetDate)}
                        </div>
                        <h2 className="mt-1 text-xl font-semibold text-[var(--ink)]">
                          {activeProject.title}
                        </h2>
                        <p className="mt-2 text-sm text-[var(--muted)] leading-relaxed">
                          {activeProject.summary || 'Proje açıklaması henüz eklenmedi.'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <label className="sr-only" htmlFor="project-status-select">Proje durumu</label>
                        <select
                          id="project-status-select"
                          value={activeProject.status}
                          onChange={(e) => onUpdateProject(activeProject.id, { status: e.target.value as ProjectStatus })}
                          className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--ink)]"
                        >
                          {Object.entries(STATUS_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>{v}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          aria-label={`${activeProject.title} projesini düzenle`}
                          onClick={() => openProjectEditor(activeProject)}
                          className="rounded-lg border border-[var(--line)] p-2 text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] transition-colors"
                          title="Proje bilgilerini düzenle"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`${activeProject.title} projesini sil`}
                          onClick={() =>
                            setConfirmState({
                              title: 'Projeyi silmek istediğinize emin misiniz?',
                              description: `"${activeProject.title}" projesi ve bağlı plan/aşama kayıtları kaldırılacak. Bu işlem geri alınamaz.`,
                              confirmLabel: 'Evet, Projeyi Sil',
                              onConfirm: () => {
                                onDeleteProject(activeProject.id);
                                setConfirmState(null);
                              },
                            })
                          }
                          className="rounded-lg border border-[var(--line)] p-2 text-[var(--muted)] hover:text-red-600 hover:border-red-200 dark:hover:border-red-900 transition-colors"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="border-t border-[var(--line)] pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                      <div>
                        <div className="text-xs font-medium text-[var(--muted)]">Net Hedef</div>
                        <p className="mt-1 text-[var(--ink)] leading-relaxed">
                          {activeProject.goal || 'Henüz somut hedef tanımlanmadı.'}
                        </p>
                      </div>
                      <div>
                        <div className="text-xs font-medium text-[var(--muted)]">Kaldığımız Nokta</div>
                        <p className="mt-1 text-[var(--ink)] leading-relaxed">
                          {activeProject.nextCheckpoint || activeProject.stalledReason || 'Sonraki kontrol noktası belirtilmemiş.'}
                        </p>
                      </div>
                    </div>
                  </>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--line)]">
                  <button
                    type="button"
                    onClick={() => onJumpToDiagram(activeProject.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0 transition-colors"
                  >
                    <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Diyagramını Aç</span>
                  </button>
                  <button
                    type="button"
                    onClick={onJumpToTimeline}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0 transition-colors"
                  >
                    <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Zaman Çizelgesi</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPlanForm((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0 transition-colors"
                  >
                    <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Plan B Ekle</span>
                  </button>
                  {onRescueProject && (
                    <button
                      type="button"
                      disabled={rescuingProjectId === activeProject.id}
                      onClick={() => onRescueProject(activeProject)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--wood-dark)]/50 bg-[var(--wood)]/25 px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--wood)]/40 disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                      <span>{rescuingProjectId === activeProject.id ? 'Hazırlanıyor...' : 'Plan B Kurtar'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDownloadMarkdown(activeProject)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Markdown İndir</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyMarkdown(activeProject)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0 transition-colors"
                  >
                    {copiedMd ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                    <span>{copiedMd ? 'Kopyalandı' : 'Kopyala'}</span>
                  </button>
                </div>
              </div>

              {showPlanForm && (
                <form onSubmit={handlePlanSubmit} className="pro-card meridyen-panel-enter p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-[var(--ink)]">Yeni Ana / Alternatif Plan</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      required
                      value={planName}
                      onChange={(e) => setPlanName(e.target.value)}
                      placeholder="Örn. Plan B — Sunucusuz Akış"
                      className="sm:col-span-2 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                    />
                    <select
                      aria-label="Plan türü"
                      value={planKind}
                      onChange={(e) => setPlanKind(e.target.value as PlanKind)}
                      className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                    >
                      <option value="alternative">Alternatif Plan (B)</option>
                      <option value="primary">Ana Plan</option>
                    </select>
                  </div>
                  <input
                    value={planRationale}
                    onChange={(e) => setPlanRationale(e.target.value)}
                    placeholder="Neden bu plan gerekebilir?"
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                  />
                  <input
                    value={planTradeoffs}
                    onChange={(e) => setPlanTradeoffs(e.target.value)}
                    placeholder="Riskler veya ödünler"
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setShowPlanForm(false)} className="px-3 py-1.5 text-xs font-medium text-[var(--ink-2)]">İptal</button>
                    <button type="submit" className="pro-btn pro-btn-primary h-8 px-4 text-xs">Planı Kaydet</button>
                  </div>
                </form>
              )}

              <div className="pro-card">
                <div className="flex items-center justify-between border-b border-[var(--line)] px-6 py-4">
                  <h3 className="text-sm font-semibold text-[var(--ink)]">
                    Planlar &amp; Alternatif Senaryolar ({activeProject.plans.length})
                  </h3>
                </div>
                <div className="divide-y divide-[var(--line)]">
                  {activeProject.plans.length === 0 ? (
                    <div className="px-6 py-5 text-xs text-[var(--muted)]">
                      Henüz plan eklenmedi. Yukarıdan “Plan B Ekle” veya “Plan B Kurtar” seçeneğini kullanabilirsiniz.
                    </div>
                  ) : (
                    activeProject.plans.map((plan) => (
                      <div key={plan.id} className="px-6 py-4">
                        {editingPlanId === plan.id ? (
                          <form onSubmit={(e) => savePlanEdit(e, plan)} className="space-y-2.5">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <input
                                required
                                value={editPlanName}
                                onChange={(e) => setEditPlanName(e.target.value)}
                                aria-label="Plan adı"
                                className="sm:col-span-2 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-sm text-[var(--ink)]"
                              />
                              <select
                                value={editPlanKind}
                                onChange={(e) => setEditPlanKind(e.target.value as PlanKind)}
                                aria-label="Plan türü"
                                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                              >
                                <option value="primary">Ana Plan</option>
                                <option value="alternative">Alternatif Plan</option>
                              </select>
                            </div>
                            <input
                              value={editPlanRationale}
                              onChange={(e) => setEditPlanRationale(e.target.value)}
                              placeholder="Gerekçe"
                              className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)]"
                            />
                            <input
                              value={editPlanTradeoffs}
                              onChange={(e) => setEditPlanTradeoffs(e.target.value)}
                              placeholder="Ödün / risk"
                              className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)]"
                            />
                            <div className="flex justify-end gap-2">
                              <button type="button" onClick={() => setEditingPlanId(null)} className="px-2.5 py-1 text-xs text-[var(--muted)]">
                                İptal
                              </button>
                              <button type="submit" className="pro-btn pro-btn-primary h-7 px-3 text-xs">
                                Kaydet
                              </button>
                            </div>
                          </form>
                        ) : (
                          <>
                            <div className="flex items-center justify-between gap-2">
                              <div className="font-medium text-sm text-[var(--ink)]">{plan.name}</div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-xs text-[var(--muted)] mr-1">
                                  {plan.kind === 'primary' ? 'Ana Plan' : 'Alternatif Plan'} · {plan.status === 'active' ? 'Aktif' : plan.status === 'standby' ? 'Yedekte' : 'Arşiv'}
                                </span>
                                {onPromotePlan && plan.status !== 'active' && (
                                  <button
                                    type="button"
                                    onClick={() => onPromotePlan(activeProject.id, plan.id)}
                                    className="rounded-md border border-[var(--wood-dark)]/40 px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--surface-2)] transition-colors"
                                  >
                                    Ana Plan Yap
                                  </button>
                                )}
                                {onUpdatePlan && (
                                  <button
                                    type="button"
                                    aria-label={`${plan.name} planını düzenle`}
                                    onClick={() => startEditPlan(plan)}
                                    className="rounded-md p-1 text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)]"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {onDeletePlan && (
                                  <button
                                    type="button"
                                    aria-label={`${plan.name} planını sil`}
                                    onClick={() =>
                                      setConfirmState({
                                        title: 'Planı silmek istediğinize emin misiniz?',
                                        description: `"${plan.name}" planı kaldırılacak.`,
                                        confirmLabel: 'Planı Sil',
                                        onConfirm: () => {
                                          onDeletePlan(plan.id, activeProject.id);
                                          setConfirmState(null);
                                        },
                                      })
                                    }
                                    className="rounded-md p-1 text-[var(--muted)] hover:text-red-600 hover:bg-[var(--surface-2)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                            {plan.rationale && (
                              <p className="mt-1 text-xs text-[var(--muted)] leading-relaxed">{plan.rationale}</p>
                            )}
                            {plan.tradeoffs && (
                              <p className="mt-1 text-xs text-[var(--muted)]">Ödün: {plan.tradeoffs}</p>
                            )}
                          </>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* ===== Aşamalar: Drag-and-Drop Liste / Pano + Mini Zaman Şeridi ===== */}
              <div className="pro-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-6 py-4">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--ink)]">
                      Aşamalar ({orderedStages.length})
                    </h3>
                    <p className="text-[11px] text-[var(--muted)] mt-0.5">
                      Kartları sürükleyip sıralayın, sütunlara taşıyın veya aşağıdaki zaman şeridine bırakın.
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="pro-segment" role="group" aria-label="Aşama görünümü">
                      <button
                        type="button"
                        aria-pressed={stageViewMode === 'list'}
                        onClick={() => setStageViewMode('list')}
                        className="inline-flex items-center gap-1"
                      >
                        <LayoutList className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Liste</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={stageViewMode === 'board'}
                        onClick={() => setStageViewMode('board')}
                        className="inline-flex items-center gap-1"
                      >
                        <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Pano</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowStageForm((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Aşama Ekle</span>
                    </button>
                  </div>
                </div>

                {showStageForm && (
                  <form onSubmit={handleStageSubmit} className="meridyen-panel-enter border-b border-[var(--line)] bg-[var(--surface-2)]/40 p-5 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        required
                        value={stageTitle}
                        onChange={(e) => setStageTitle(e.target.value)}
                        placeholder="Aşama başlığı"
                        className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                      />
                      <select
                        aria-label="Bağlı plan"
                        value={stagePlanId}
                        onChange={(e) => setStagePlanId(e.target.value)}
                        className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                      >
                        <option value="">Tüm planlar</option>
                        {activeProject.plans.map((pl) => (
                          <option key={pl.id} value={pl.id}>{pl.name}</option>
                        ))}
                      </select>
                    </div>
                    <input
                      value={stageDesc}
                      onChange={(e) => setStageDesc(e.target.value)}
                      placeholder="Bu aşamada ne yapılacak?"
                      className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <select
                        aria-label="Sorumlu geliştirici"
                        value={stageAssignee}
                        onChange={(e) => setStageAssignee(e.target.value as AssigneeKey)}
                        className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                      >
                        <option value="both">Ortak</option>
                        <option value="dev1">{settings.dev1Name}</option>
                        <option value="dev2">{settings.dev2Name}</option>
                      </select>
                      <input
                        type="date"
                        aria-label="Başlangıç tarihi"
                        value={stageStart}
                        onChange={(e) => setStageStart(e.target.value)}
                        className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)] tabular-nums"
                      />
                      <input
                        type="date"
                        aria-label="Bitiş tarihi"
                        value={stageEnd}
                        onChange={(e) => setStageEnd(e.target.value)}
                        className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)] tabular-nums"
                      />
                    </div>
                    <input
                      value={stageCriteria}
                      onChange={(e) => setStageCriteria(e.target.value)}
                      placeholder="Tamamlanma kriteri (ölçülebilir çıktı)"
                      className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                    />
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setShowStageForm(false)} className="px-3 py-1.5 text-xs font-medium text-[var(--ink-2)]">İptal</button>
                      <button type="submit" className="pro-btn pro-btn-primary h-8 px-4 text-xs">Aşama Kaydet</button>
                    </div>
                  </form>
                )}

                {/* Synchronized Interactive Mini Timeline Strip */}
                {orderedStages.length > 0 && (
                  <div
                    data-mini-timeline="true"
                    onDragOver={handleMiniTimelineDragOver}
                    onDragLeave={() => setMiniDropPreview(null)}
                    onDrop={handleMiniTimelineDrop}
                    className={`border-b border-[var(--line)] px-6 py-4 transition-colors duration-150 ${
                      miniDropPreview
                        ? 'stage-drop-zone-active'
                        : 'bg-[var(--surface-2)]/30'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] mb-2">
                      <span className="font-semibold text-[var(--ink-2)] flex items-center gap-1.5">
                        <CalendarRange className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                        <span>Proje Zaman Şeridi</span>
                      </span>
                      <span className="text-[var(--muted)] tabular-nums">
                        {miniDropPreview
                          ? `Bırak → ${formatTurkishShortDate(miniDropPreview.dateIso)}`
                          : 'Aşama kartını buraya sürükleyip tarih atayabilirsiniz'}
                      </span>
                    </div>

                    <div className="relative rounded-xl border border-[var(--line)] bg-[var(--surface)] px-2 pt-5 pb-2.5 overflow-hidden">
                      {/* Tick labels */}
                      <div className="absolute top-1 left-2 right-2 h-3.5 pointer-events-none">
                        {miniTicks.map((t) => (
                          <span
                            key={t.label}
                            style={{ left: `${t.pct}%` }}
                            className="absolute -translate-x-1/2 text-[9px] font-mono text-[var(--muted)] tabular-nums whitespace-nowrap"
                          >
                            {t.label}
                          </span>
                        ))}
                      </div>

                      {/* Today hairline */}
                      <div
                        className="absolute top-0 bottom-0 w-px bg-[var(--accent)]/60 pointer-events-none z-10"
                        style={{ left: `${miniTodayPct}%` }}
                        aria-hidden="true"
                      />

                      {/* Drop preview vertical guide */}
                      {miniDropPreview && (
                        <div
                          className="absolute top-0 bottom-0 w-0.5 bg-[var(--accent)] pointer-events-none z-20"
                          style={{ left: `${miniDropPreview.pct}%` }}
                        />
                      )}

                      <div className="space-y-1.5 relative">
                        {orderedStages.map((stage) => {
                          const isDraggingThisBar = miniBarDrag?.stageId === stage.id;
                          const displayStart = isDraggingThisBar ? miniBarDrag.previewStart : stage.startDate;
                          const displayEnd = isDraggingThisBar ? miniBarDrag.previewEnd : stage.endDate;
                          const bar = computeTimelineBar(displayStart, displayEnd, miniWindowStart, miniWindowEnd);
                          const isSynced = hoveredStageId === stage.id && !isDraggingThisBar;

                          return (
                            <div
                              key={stage.id}
                              onMouseEnter={() => setHoveredStageId(stage.id)}
                              onMouseLeave={() => setHoveredStageId((prev) => (prev === stage.id ? null : prev))}
                              className="relative h-6 rounded-md bg-[var(--surface-2)]/45"
                            >
                              {bar.widthPct > 0 && (
                                <div
                                  onPointerDown={(e) => startMiniBarDrag(e, stage)}
                                  title={`${stage.title} (${formatTurkishShortDate(displayStart)} – ${formatTurkishShortDate(displayEnd)})`}
                                  className={`absolute top-0.5 h-5 rounded-md border flex items-center px-1.5 text-[10px] font-semibold select-none cursor-grab active:cursor-grabbing ${
                                    isDraggingThisBar
                                      ? 'timeline-bar-dragging'
                                      : isSynced
                                        ? 'timeline-bar-smooth timeline-bar-synced'
                                        : 'timeline-bar-smooth'
                                  } ${miniBarTone(stage.status)}`}
                                  style={{
                                    left: `${bar.leftPct}%`,
                                    width: `${Math.max(bar.widthPct, 6)}%`,
                                  }}
                                >
                                  <span className="truncate">
                                    {stage.phaseOrder}. {stage.title}
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {orderedStages.length === 0 ? (
                  <div className="p-6 text-sm text-[var(--muted)]">
                    Henüz aşama tanımlanmadı. Zaman çizelgesinde görünmesi için ilk aşamayı ekleyin.
                  </div>
                ) : stageViewMode === 'list' ? (
                  <div ref={listFlipRef} className="p-4 space-y-2.5">
                    {orderedStages.map((stage) => {
                      const isDragging = draggedStage?.id === stage.id;
                      const isSynced = hoveredStageId === stage.id && !isDragging;
                      const isDropTop = dropTargetStage?.stageId === stage.id && dropTargetStage.position === 'top';
                      const isDropBottom = dropTargetStage?.stageId === stage.id && dropTargetStage.position === 'bottom';
                      const checklist = stage.checklist ?? [];
                      const chkProgress = computeChecklistProgress(checklist);
                      const isEditing = editingStageId === stage.id;

                      return (
                        <div
                          key={stage.id}
                          data-flip-id={`pv-stage-${stage.id}`}
                          draggable={!isEditing}
                          onDragStart={(e) => {
                            if (isEditing) {
                              e.preventDefault();
                              return;
                            }
                            handleStageDragStart(e, stage);
                          }}
                          onDragEnd={clearStageDrag}
                          onMouseEnter={() => setHoveredStageId(stage.id)}
                          onMouseLeave={() => setHoveredStageId((prev) => (prev === stage.id ? null : prev))}
                          onDragOver={(e) => {
                            if (!draggedStage || draggedStage.id === stage.id) return;
                            e.preventDefault();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setDropTargetStage({
                              stageId: stage.id,
                              position: e.clientY - rect.top < rect.height / 2 ? 'top' : 'bottom',
                            });
                          }}
                          onDrop={(e) => handleStageDropOnCard(e, stage)}
                          className={`stage-card-draggable stage-drop-line rounded-2xl border px-4 py-3.5 space-y-2.5 ${
                            isEditing ? '' : 'cursor-grab active:cursor-grabbing'
                          } ${isDropTop ? 'stage-drop-line-top' : ''} ${isDropBottom ? 'stage-drop-line-bottom' : ''} ${
                            isDragging
                              ? 'stage-card-is-dragging bg-[var(--surface)]'
                              : isSynced
                                ? 'stage-card-synced'
                                : 'bg-[var(--surface)] border-[var(--line)]'
                          }`}
                        >
                          {isEditing ? (
                            <form onSubmit={(e) => saveStageEdit(e, stage)} className="space-y-2.5">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <input
                                  required
                                  value={editStageTitle}
                                  onChange={(e) => setEditStageTitle(e.target.value)}
                                  aria-label="Aşama başlığı"
                                  className="sm:col-span-2 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-sm text-[var(--ink)]"
                                />
                                <select
                                  value={editStageAssignee}
                                  onChange={(e) => setEditStageAssignee(e.target.value as AssigneeKey)}
                                  aria-label="Aşama sorumlusu"
                                  className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                                >
                                  <option value="both">Ortak</option>
                                  <option value="dev1">{settings.dev1Name}</option>
                                  <option value="dev2">{settings.dev2Name}</option>
                                </select>
                              </div>
                              <input
                                value={editStageDesc}
                                onChange={(e) => setEditStageDesc(e.target.value)}
                                placeholder="Açıklama"
                                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)]"
                              />
                              <input
                                value={editStageCriteria}
                                onChange={(e) => setEditStageCriteria(e.target.value)}
                                placeholder="Kabul kriteri"
                                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)]"
                              />
                              <input
                                value={editStageNextStep}
                                onChange={(e) => setEditStageNextStep(e.target.value)}
                                placeholder="Bir sonraki küçük adım"
                                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)]"
                              />
                              <div className="flex justify-end gap-2">
                                <button type="button" onClick={() => setEditingStageId(null)} className="px-2.5 py-1 text-xs text-[var(--muted)]">
                                  İptal
                                </button>
                                <button type="submit" className="pro-btn pro-btn-primary h-7 px-3 text-xs">
                                  Kaydet
                                </button>
                              </div>
                            </form>
                          ) : (
                            <>
                              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                <div className="flex items-start gap-2.5 min-w-0">
                                  <button
                                    type="button"
                                    aria-label={`${stage.title} sırasını değiştir (yukarı/aşağı ok)`}
                                    onKeyDown={(e) => handleStageKeyReorder(e, stage)}
                                    className="mt-0.5 text-[var(--muted)] hover:text-[var(--accent)] shrink-0 rounded focus:outline-none focus:ring-2 focus:ring-[var(--focus)]"
                                    title="Sıralamak için sürükleyin veya ok tuşlarını kullanın"
                                  >
                                    <GripVertical className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-sm font-semibold text-[var(--ink)]">
                                        <span className="text-[var(--accent)] font-mono mr-1.5">{stage.phaseOrder}.</span>
                                        {stage.title}
                                      </span>
                                      {chkProgress.total > 0 && (
                                        <span className="rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 text-[10px] font-mono text-[var(--ink-2)] tabular-nums">
                                          {chkProgress.done}/{chkProgress.total} alt görev
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs text-[var(--muted)] tabular-nums">
                                      {devName(stage.assignee)} · {formatTurkishShortDate(stage.startDate)} – {formatTurkishShortDate(stage.endDate)}
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 self-start sm:self-auto shrink-0">
                                  <select
                                    aria-label={`${stage.title} durumu`}
                                    value={stage.status}
                                    onChange={(e) => {
                                      const nextStatus = e.target.value as StageStatus;
                                      onUpdateStage(
                                        stage.id,
                                        activeProject.id,
                                        { status: nextStatus },
                                        `Aşama durumu: ${STAGE_STATUS_LABELS[nextStatus]}`
                                      );
                                    }}
                                    className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1 text-xs font-medium text-[var(--ink)]"
                                  >
                                    {Object.entries(STAGE_STATUS_LABELS).map(([k, v]) => (
                                      <option key={k} value={k}>{v}</option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    aria-label={`${stage.title} aşamasını düzenle`}
                                    onClick={() => startEditStage(stage)}
                                    className="rounded-md p-1.5 text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)]"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  {onDeleteStage && (
                                    <button
                                      type="button"
                                      aria-label={`${stage.title} aşamasını sil`}
                                      onClick={() =>
                                        setConfirmState({
                                          title: 'Aşamayı silmek istediğinize emin misiniz?',
                                          description: `"${stage.title}" aşaması ve alt görevleri kaldırılacak.`,
                                          confirmLabel: 'Aşamayı Sil',
                                          onConfirm: () => {
                                            onDeleteStage(stage.id, activeProject.id);
                                            setConfirmState(null);
                                          },
                                        })
                                      }
                                      className="rounded-md p-1.5 text-[var(--muted)] hover:text-red-600 hover:bg-[var(--surface-2)]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                              {stage.description && (
                                <p className="text-xs text-[var(--muted)] pl-6">{stage.description}</p>
                              )}
                              {stage.acceptanceCriteria && (
                                <p className="text-xs text-[var(--muted)] pl-6">
                                  Kabul kriteri: {stage.acceptanceCriteria}
                                </p>
                              )}

                              {/* Alt Görev Tikleme (Checklist) */}
                              <div className="pl-6 pt-2 border-t border-[var(--line)]/60 space-y-1.5">
                                {checklist.map((item) => (
                                  <div key={item.id} className="flex items-center justify-between gap-2 group">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleChecklist(stage, item.id)}
                                      className="flex items-center gap-2 text-left text-xs min-w-0 flex-1"
                                    >
                                      <span
                                        className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                          item.done
                                            ? 'bg-[#5f8d68] border-[#5f8d68] text-white'
                                            : 'border-[var(--line)] bg-[var(--bg)]'
                                        }`}
                                      >
                                        {item.done && <Check className="h-3 w-3" strokeWidth={3} />}
                                      </span>
                                      <span className={`truncate ${item.done ? 'line-through text-[var(--muted)]' : 'text-[var(--ink-2)]'}`}>
                                        {item.text}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`${item.text} alt görevini sil`}
                                      onClick={() => handleDeleteChecklist(stage, item.id)}
                                      className="opacity-60 hover:opacity-100 text-[var(--muted)] hover:text-red-600 p-0.5"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </div>
                                ))}
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    handleAddChecklist(stage);
                                  }}
                                  className="flex items-center gap-1.5 pt-0.5"
                                >
                                  <input
                                    type="text"
                                    value={checklistDrafts[stage.id] ?? ''}
                                    onChange={(e) =>
                                      setChecklistDrafts((prev) => ({ ...prev, [stage.id]: e.target.value }))
                                    }
                                    placeholder="+ Alt görev ekle..."
                                    aria-label={`${stage.title} için alt görev ekle`}
                                    className="flex-1 min-w-0 rounded-md border border-dashed border-[var(--line)] bg-[var(--bg)]/60 px-2.5 py-1 text-xs text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[var(--accent)]"
                                  />
                                  {(checklistDrafts[stage.id] ?? '').trim() && (
                                    <button
                                      type="submit"
                                      className="rounded-md bg-[var(--ink)] text-[var(--bg)] px-2 py-1 text-[11px] font-medium shrink-0"
                                    >
                                      Ekle
                                    </button>
                                  )}
                                </form>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5 meridyen-panel-enter">
                    {KANBAN_STATUSES.map((statusKey) => {
                      const colStages = orderedStages.filter((s) => s.status === statusKey);
                      const isColActive = dropTargetColumn === statusKey;
                      return (
                        <div
                          key={statusKey}
                          data-kanban-col={statusKey}
                          onDragOver={(e) => {
                            if (!draggedStage) return;
                            e.preventDefault();
                            setDropTargetColumn(statusKey);
                          }}
                          onDragLeave={() => {
                            if (dropTargetColumn === statusKey) setDropTargetColumn(null);
                          }}
                          onDrop={(e) => handleStageDropOnColumn(e, statusKey)}
                          className={`rounded-2xl border border-dashed p-2.5 min-h-[140px] flex flex-col gap-2 transition-all duration-150 ${
                            isColActive
                              ? 'stage-drop-zone-active border-solid'
                              : 'border-[var(--line)] bg-[var(--surface-2)]/35'
                          }`}
                        >
                          <div className="flex items-center justify-between px-1.5 py-1">
                            <span className="text-[11px] font-semibold text-[var(--ink-2)]">
                              {STAGE_STATUS_LABELS[statusKey]}
                            </span>
                            <span className="text-[10px] font-mono text-[var(--muted)] tabular-nums">
                              {colStages.length}
                            </span>
                          </div>
                          {colStages.map((stage) => {
                            const isDragging = draggedStage?.id === stage.id;
                            const isSynced = hoveredStageId === stage.id && !isDragging;
                            return (
                              <div
                                key={stage.id}
                                draggable
                                onDragStart={(e) => handleStageDragStart(e, stage)}
                                onDragEnd={clearStageDrag}
                                onMouseEnter={() => setHoveredStageId(stage.id)}
                                onMouseLeave={() => setHoveredStageId((prev) => (prev === stage.id ? null : prev))}
                                className={`meridyen-card-enter stage-card-draggable rounded-xl border p-2.5 cursor-grab active:cursor-grabbing ${
                                  isDragging
                                    ? 'stage-card-is-dragging bg-[var(--surface)]'
                                    : isSynced
                                      ? 'stage-card-synced'
                                      : 'bg-[var(--surface)] border-[var(--line)]'
                                }`}
                              >
                                <div className="flex items-start gap-1.5">
                                  <GripVertical className="h-3.5 w-3.5 mt-0.5 text-[var(--muted)] shrink-0" aria-hidden="true" />
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-[var(--ink)] leading-snug">
                                      <span className="text-[var(--accent)] font-mono mr-1">{stage.phaseOrder}.</span>
                                      {stage.title}
                                    </div>
                                    <div className="flex items-center gap-2 text-[10px] text-[var(--muted)] tabular-nums mt-1">
                                      <span>{formatTurkishShortDate(stage.startDate)} – {formatTurkishShortDate(stage.endDate)}</span>
                                      {(stage.checklist?.length ?? 0) > 0 && (
                                        <span className="rounded bg-[var(--surface-2)] px-1 py-0.5 font-mono text-[var(--ink-2)]">
                                          {computeChecklistProgress(stage.checklist).done}/{stage.checklist!.length}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                          {colStages.length === 0 && (
                            <div className="flex-1 flex items-center justify-center text-[11px] text-[var(--muted)]/75 py-4">
                              Kart bırakın
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="pro-card">
                <div className="flex items-center justify-between border-b border-[var(--line)] px-6 py-4">
                  <h3 className="text-sm font-semibold text-[var(--ink)] flex items-center gap-2">
                    <FileText className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" />
                    <span>Proje Notları ({projectNotes.length})</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowNoteForm((v) => !v)}
                    className="text-xs font-medium text-[var(--accent)] hover:underline"
                  >
                    + Not Ekle
                  </button>
                </div>
                {showNoteForm && (
                  <div className="meridyen-panel-enter border-b border-[var(--line)] bg-[var(--surface-2)]/40 p-5 space-y-3">
                    <form onSubmit={handleNoteSubmit} className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <input
                          required
                          value={noteTitle}
                          onChange={(e) => setNoteTitle(e.target.value)}
                          placeholder="Not başlığı"
                          className="sm:col-span-2 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                        />
                        <select
                          aria-label="Yazar"
                          value={noteAuthor}
                          onChange={(e) => setNoteAuthor(e.target.value as 'dev1' | 'dev2')}
                          className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                        >
                          <option value="dev1">{settings.dev1Name}</option>
                          <option value="dev2">{settings.dev2Name}</option>
                        </select>
                      </div>
                      <textarea
                        rows={3}
                        value={noteContent}
                        onChange={(e) => setNoteContent(e.target.value)}
                        placeholder="Aklınıza gelen iyileştirme, karar veya kaldığınız nokta..."
                        className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                      />
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => setShowNoteForm(false)} className="px-3 py-1.5 text-xs font-medium text-[var(--ink-2)]">İptal</button>
                        <button type="submit" className="pro-btn pro-btn-primary h-8 px-4 text-xs">Notu Kaydet</button>
                      </div>
                    </form>
                    <VoiceNoteRecorder
                      compact
                      triggerLabel="Projeye Sesli Not Kaydet"
                      isAuthenticated={isAuthenticated}
                      onSaveVoiceNote={(payload) => {
                        onAddNote({
                          projectId: activeProject.id,
                          stageId: null,
                          scope: 'project',
                          authorDev: noteAuthor,
                          title: payload.title,
                          content: payload.content,
                          audioDataUrl: payload.audioDataUrl,
                          audioDurationSec: payload.audioDurationSec,
                        });
                        setShowNoteForm(false);
                      }}
                    />
                  </div>
                )}
                <div className="divide-y divide-[var(--line)]">
                  {projectNotes.length === 0 ? (
                    <div className="p-6 text-sm text-[var(--muted)]">Bu projeye bağlı not henüz yok.</div>
                  ) : (
                    projectNotes.map((n) => (
                      <div key={n.id} className="px-6 py-4">
                        {editingNoteId === n.id ? (
                          <form onSubmit={(e) => saveNoteEdit(e, n)} className="space-y-2.5">
                            <input
                              required
                              value={editNoteTitle}
                              onChange={(e) => setEditNoteTitle(e.target.value)}
                              aria-label="Not başlığı"
                              className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-sm text-[var(--ink)]"
                            />
                            <textarea
                              rows={3}
                              value={editNoteContent}
                              onChange={(e) => setEditNoteContent(e.target.value)}
                              aria-label="Not içeriği"
                              className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)]"
                            />
                            <div className="flex justify-end gap-2">
                              <button type="button" onClick={() => setEditingNoteId(null)} className="px-2.5 py-1 text-xs text-[var(--muted)]">
                                İptal
                              </button>
                              <button type="submit" className="pro-btn pro-btn-primary h-7 px-3 text-xs">
                                Kaydet
                              </button>
                            </div>
                          </form>
                        ) : (
                          <>
                            <div className="flex items-center justify-between gap-2">
                              <div className="text-sm font-medium text-[var(--ink)]">{n.title}</div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-xs text-[var(--muted)] tabular-nums mr-1">
                                  {n.authorDev === 'dev1' ? settings.dev1Name : settings.dev2Name} · {formatTurkishShortDate(n.updatedAt)}
                                </span>
                                {onUpdateNote && (
                                  <button
                                    type="button"
                                    aria-label={`${n.title} notunu düzenle`}
                                    onClick={() => startEditNote(n)}
                                    className="rounded-md p-1 text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)]"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {onDeleteNote && (
                                  <button
                                    type="button"
                                    aria-label={`${n.title} notunu sil`}
                                    onClick={() =>
                                      setConfirmState({
                                        title: 'Notu silmek istediğinize emin misiniz?',
                                        description: `"${n.title}" notu projeden kaldırılacak.`,
                                        confirmLabel: 'Notu Sil',
                                        onConfirm: () => {
                                          onDeleteNote(n.id);
                                          setConfirmState(null);
                                        },
                                      })
                                    }
                                    className="rounded-md p-1 text-[var(--muted)] hover:text-red-600 hover:bg-[var(--surface-2)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                            {n.audioDataUrl && (
                              <div className="mt-2">
                                <VoiceNotePlayer
                                  compact
                                  audioDataUrl={n.audioDataUrl}
                                  durationSec={n.audioDurationSec}
                                  hasTranscript={Boolean(n.content.trim())}
                                  isAuthenticated={isAuthenticated}
                                  onTranscribed={
                                    onUpdateNote
                                      ? (transcript) => onUpdateNote(n.id, { content: transcript })
                                      : undefined
                                  }
                                />
                              </div>
                            )}
                            {n.content && (
                              <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)] whitespace-pre-line">{n.content}</p>
                            )}
                          </>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel={confirmState?.confirmLabel ?? 'Sil'}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => confirmState?.onConfirm()}
      />
    </div>
  );
};
