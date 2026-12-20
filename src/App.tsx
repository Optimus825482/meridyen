import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Bell,
  Bot,
  Box,
  CalendarRange,
  CheckSquare,
  FolderKanban,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Moon,
  NotebookPen,
  PenTool,
  Plus,
  Search,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase';
import { createSeedWorkspace } from './data/seedData';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import type {
  ActivityActionType,
  ActivityEntityType,
  ActivityEntry,
  AssigneeKey,
  AssistantActionProposal,
  CanvasElement,
  CanvasViewState,
  DevKey,
  DiagramRecord,
  MemoryLayer,
  NavSection,
  NoteRecord,
  NoteScope,
  PlanKind,
  ProjectPlan,
  ProjectRecord,
  ProjectStage,
  ProviderType,
  ReminderRecord,
  RescuePlanDraft,
  StageChecklistItem,
  StageStatus,
  VisibilityScope,
  WorkspaceSettings,
  WorkspaceSnapshot,
} from './types';
import { buildRescuePlanDraft } from './utils/deskHelpers';
import { OverviewView } from './components/OverviewView';
import { ProjectsView } from './components/ProjectsView';
import { DeveloperPanelsView } from './components/DeveloperPanelsView';
import { NotesRemindersView } from './components/NotesRemindersView';
import { TimelineView } from './components/TimelineView';
import { DiagramCanvasView } from './components/DiagramCanvasView';
import { AssistantView } from './components/AssistantView';
import { SettingsView } from './components/SettingsView';
import { NewProjectModal, type NewProjectPayload } from './components/NewProjectModal';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { ActivityDrawer } from './components/ActivityDrawer';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PixelBanner } from './components/PixelBanner';
import { OfficeScene3D } from './components/OfficeScene3D';
import { OfficeZoneDrawer } from './components/OfficeZoneDrawer';
import { MobileDeskView } from './components/MobileDeskView';
import type { InteractiveOfficeZone } from './utils/officeSceneData';

const OVERVIEW_MODE_KEY = 'meridyen_overview_mode_v1';

const NAV_ITEMS: Array<{ key: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'overview', label: 'Genel Bakış', icon: LayoutDashboard },
  { key: 'projects', label: 'Projeler', icon: FolderKanban },
  { key: 'panels', label: 'Geliştirici Panelleri', icon: Users },
  { key: 'notes', label: 'Notlar & Hatırlatıcı', icon: NotebookPen },
  { key: 'timeline', label: 'Zaman Çizelgesi', icon: CalendarRange },
  { key: 'canvas', label: 'Diyagram Kanvası', icon: PenTool },
  { key: 'assistant', label: 'Asistan & Hafıza', icon: Bot },
  { key: 'settings', label: 'Ayarlar', icon: Settings },
];

const PREVIEW_STORAGE_KEY = 'meridyen_preview_workspace_v1';
const LAST_READ_ACTIVITY_KEY = 'meridyen_last_read_activity_ts';

function loadInitialPreview(): WorkspaceSnapshot {
  try {
    const saved = localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as WorkspaceSnapshot;
      if (parsed && Array.isArray(parsed.projects) && parsed.settings) {
        return {
          ...parsed,
          activities: Array.isArray(parsed.activities)
            ? parsed.activities
            : createSeedWorkspace().activities,
        };
      }
    }
  } catch {
    // Fall back to fresh deterministic seed data
  }
  return createSeedWorkspace();
}

function loadLastReadActivityTs(): string {
  try {
    return localStorage.getItem(LAST_READ_ACTIVITY_KEY) || '';
  } catch {
    return '';
  }
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot>(() => loadInitialPreview());
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [apiError, setApiError] = useState('');

  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(1);
  const [activeDiagramId, setActiveDiagramId] = useState<number | null>(1);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [activityDrawerOpen, setActivityDrawerOpen] = useState(false);
  const [lastReadActivityTs, setLastReadActivityTs] = useState<string>(() => loadLastReadActivityTs());
  const [rescuingProjectId, setRescuingProjectId] = useState<number | null>(null);
  const [overviewMode, setOverviewMode] = useState<'office3d' | 'classic'>(() => {
    try {
      const saved = localStorage.getItem(OVERVIEW_MODE_KEY);
      return saved === 'classic' ? 'classic' : 'office3d';
    } catch {
      return 'office3d';
    }
  });
  const [activeOfficeZone, setActiveOfficeZone] = useState<InteractiveOfficeZone | null>(null);
  const [forceMobile3D, setForceMobile3D] = useState(false);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const setAndSaveOverviewMode = (mode: 'office3d' | 'classic') => {
    setOverviewMode(mode);
    setForceMobile3D(mode === 'office3d');
    try {
      localStorage.setItem(OVERVIEW_MODE_KEY, mode);
    } catch {
      // Ignore storage quota issues
    }
  };
  const [scrollProgress, setScrollProgress] = useState(0);
  const [toastMessage, setToastMessage] = useState('');

  const showToast = (message: string) => {
    setToastMessage(message);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === message ? '' : prev));
    }, 2400);
  };

  const isOnline = useOnlineStatus();

  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement;
      const max = doc.scrollHeight - doc.clientHeight;
      setScrollProgress(max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, [activeNav]);

  useEffect(() => {
    const root = document.documentElement;
    if (workspace.settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [workspace.settings.theme]);

  useEffect(() => {
    if (!user && authReady) {
      try {
        localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(workspace));
      } catch {
        // Ignore storage quota issues
      }
    }
  }, [workspace, user, authReady]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        await fetchCloudWorkspace();
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (newProjectOpen || paletteOpen) return;

      const key = e.key.toLowerCase();
      if (key === 'n') {
        e.preventDefault();
        setNewProjectOpen(true);
      } else if (key === 'c') {
        e.preventDefault();
        setActiveNav('canvas');
      } else if (key === 't') {
        e.preventDefault();
        setActiveNav('timeline');
      } else if (key === 'a') {
        e.preventDefault();
        setActiveNav('assistant');
      } else if (key === 'd') {
        e.preventDefault();
        setWorkspace((prev) => ({
          ...prev,
          settings: {
            ...prev.settings,
            theme: prev.settings.theme === 'light' ? 'dark' : 'light',
          },
        }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [newProjectOpen, paletteOpen]);

  const fetchCloudWorkspace = async () => {
    setLoadingWorkspace(true);
    setApiError('');
    try {
      const resp = await authFetch('/api/workspace');
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Çalışma alanı yüklenemedi.');
      setWorkspace(data.snapshot);
      if (data.snapshot.projects?.[0]) {
        setSelectedProjectId(data.snapshot.projects[0].id);
      }
      if (data.snapshot.diagrams?.[0]) {
        setActiveDiagramId(data.snapshot.diagrams[0].id);
      }
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Veritabanı bağlantısı kurulamadı.');
    } finally {
      setLoadingWorkspace(false);
    }
  };

  const handleSignIn = async () => {
    setApiError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Google ile giriş tamamlanamadı.');
    }
  };

  const handleSignOut = async () => {
    await logOut();
    setWorkspace(loadInitialPreview());
  };

  const handleNavigate = (section: NavSection) => {
    setActiveNav(section);
    setMobileMenuOpen(false);
  };

  const actorLabel = user?.displayName || workspace.settings.dev1Name;

  const activities = workspace.activities ?? [];
  const unreadActivityCount = activities.filter((a) =>
    lastReadActivityTs ? a.createdAt > lastReadActivityTs : true
  ).length;

  const handleMarkAllActivitiesRead = () => {
    const nowIso = new Date().toISOString();
    const latestTs = activities.reduce(
      (max, a) => (a.createdAt > max ? a.createdAt : max),
      nowIso
    );
    setLastReadActivityTs(latestTs);
    try {
      localStorage.setItem(LAST_READ_ACTIVITY_KEY, latestTs);
    } catch {
      // Ignore storage quota issues
    }
    showToast('Tüm hareketler okundu işaretlendi');
  };

  const logActivity = async (entry: {
    entityType: ActivityEntityType;
    entityId?: number | null;
    projectId?: number | null;
    action: ActivityActionType;
    summary: string;
    detail?: string;
  }) => {
    const now = new Date().toISOString();
    const optimistic: ActivityEntry = {
      id: Date.now() + Math.floor(Math.random() * 1000),
      projectId: entry.projectId ?? null,
      entityType: entry.entityType,
      entityTitle: entry.summary,
      action: entry.action,
      actorName: actorLabel,
      detail: entry.detail ?? '',
      createdAt: now,
    };
    setWorkspace((prev) => ({
      ...prev,
      activities: [optimistic, ...(prev.activities ?? [])].slice(0, 80),
    }));
    if (user) {
      await authFetch('/api/activities', {
        method: 'POST',
        body: JSON.stringify({
          projectId: entry.projectId ?? null,
          entityType: entry.entityType,
          entityTitle: entry.summary,
          action: entry.action,
          actorName: actorLabel,
          detail: entry.detail ?? '',
        }),
      }).catch(() => {});
    }
  };

  const handleCreateProject = async (payload: NewProjectPayload) => {
    const now = new Date().toISOString();
    if (user) {
      try {
        const resp = await authFetch('/api/projects', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'Proje eklenemedi.');
        setWorkspace((prev) => ({
          ...prev,
          projects: [data.project, ...prev.projects],
        }));
        setSelectedProjectId(data.project.id);
        setActiveNav('projects');
        logActivity({
          entityType: 'project',
          entityId: data.project.id,
          projectId: data.project.id,
          action: 'created',
          summary: `${data.project.title}`,
          detail: 'Yeni proje oluşturuldu',
        });
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Proje kaydedilemedi.');
      }
      return;
    }

    const tempId = Date.now();
    const plans = [];
    if (payload.primaryPlanName) {
      plans.push({
        id: tempId + 1,
        projectId: tempId,
        name: payload.primaryPlanName,
        kind: 'primary' as const,
        rationale: payload.primaryPlanRationale,
        tradeoffs: '',
        status: 'active' as const,
      });
    }
    if (payload.altPlanName) {
      plans.push({
        id: tempId + 2,
        projectId: tempId,
        name: payload.altPlanName,
        kind: 'alternative' as const,
        rationale: payload.altPlanRationale,
        tradeoffs: '',
        status: 'standby' as const,
      });
    }

    const nextProj: ProjectRecord = {
      id: tempId,
      title: payload.title,
      summary: payload.summary,
      goal: payload.goal,
      status: payload.status,
      priority: payload.priority,
      leadDev: payload.leadDev,
      category: payload.category,
      targetDate: payload.targetDate,
      stalledReason: '',
      nextCheckpoint: payload.goal ? `İlk adım: ${payload.goal.slice(0, 72)}` : 'İlk aşamayı ekleyin.',
      lastActivityAt: now,
      plans,
      stages: [],
    };
    setWorkspace((prev) => ({ ...prev, projects: [nextProj, ...prev.projects] }));
    setSelectedProjectId(tempId);
    setActiveNav('projects');
    logActivity({
      entityType: 'project',
      entityId: tempId,
      projectId: tempId,
      action: 'created',
      summary: nextProj.title,
      detail: 'Yeni proje oluşturuldu',
    });
  };

  const handleUpdateProject = async (id: number, patch: Partial<ProjectRecord>) => {
    const existing = workspace.projects.find((p) => p.id === id);
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === id ? { ...p, ...patch, lastActivityAt: new Date().toISOString() } : p
      ),
    }));
    logActivity({
      entityType: 'project',
      entityId: id,
      projectId: id,
      action: 'updated',
      summary: patch.title || existing?.title || 'Proje',
      detail: patch.status ? `Durum: ${patch.status}` : 'Proje bilgileri güncellendi',
    });
    if (user) {
      await authFetch(`/api/projects/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }).catch((err) => setApiError(err.message));
    }
  };

  const handleDeleteProject = async (id: number) => {
    const existing = workspace.projects.find((p) => p.id === id);
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.filter((p) => p.id !== id),
    }));
    if (selectedProjectId === id) setSelectedProjectId(null);
    showToast('Proje silindi');
    logActivity({
      entityType: 'project',
      entityId: id,
      projectId: null,
      action: 'deleted',
      summary: existing?.title || 'Proje',
      detail: 'Proje kaldırıldı',
    });
    if (user) {
      await authFetch(`/api/projects/${id}`, { method: 'DELETE' }).catch((err) =>
        setApiError(err.message)
      );
    }
  };

  const handleAddPlan = async (
    projectId: number,
    plan: { name: string; kind: PlanKind; rationale: string; tradeoffs: string }
  ) => {
    if (user) {
      try {
        const resp = await authFetch('/api/plans', {
          method: 'POST',
          body: JSON.stringify({ projectId, ...plan, status: plan.kind === 'primary' ? 'active' : 'standby' }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error);
        setWorkspace((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId ? { ...p, plans: [...p.plans, data.plan] } : p
          ),
        }));
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Plan eklenemedi.');
      }
      return;
    }

    const tempId = Date.now();
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId
          ? {
              ...p,
              plans: [
                ...p.plans,
                {
                  id: tempId,
                  projectId,
                  ...plan,
                  status: plan.kind === 'primary' ? 'active' : 'standby',
                },
              ],
            }
          : p
      ),
    }));
    showToast('Plan eklendi');
    logActivity({
      entityType: 'plan',
      entityId: tempId,
      projectId,
      action: 'created',
      summary: plan.name,
      detail: plan.kind === 'primary' ? 'Ana plan eklendi' : 'Alternatif plan eklendi',
    });
  };

  const handleUpdatePlan = async (
    planId: number,
    projectId: number,
    patch: Partial<ProjectPlan>
  ) => {
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId
          ? {
              ...p,
              lastActivityAt: new Date().toISOString(),
              plans: p.plans.map((pl) => (pl.id === planId ? { ...pl, ...patch } : pl)),
            }
          : p
      ),
    }));
    showToast('Plan güncellendi');
    logActivity({
      entityType: 'plan',
      entityId: planId,
      projectId,
      action: 'updated',
      summary: patch.name || 'Plan',
      detail: 'Plan detayları düzenlendi',
    });
    if (user) {
      await authFetch(`/api/plans/${planId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }).catch((err) => setApiError(err.message));
    }
  };

  const handleDeletePlan = async (planId: number, projectId: number) => {
    const planName =
      workspace.projects.find((p) => p.id === projectId)?.plans.find((pl) => pl.id === planId)?.name ||
      'Plan';
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId ? { ...p, plans: p.plans.filter((pl) => pl.id !== planId) } : p
      ),
    }));
    showToast('Plan silindi');
    logActivity({
      entityType: 'plan',
      entityId: planId,
      projectId,
      action: 'deleted',
      summary: planName,
      detail: 'Plan kaldırıldı',
    });
    if (user) {
      await authFetch(`/api/plans/${planId}`, { method: 'DELETE' }).catch((err) =>
        setApiError(err.message)
      );
    }
  };

  const handlePromotePlan = async (projectId: number, planId: number) => {
    const planName =
      workspace.projects.find((p) => p.id === projectId)?.plans.find((pl) => pl.id === planId)?.name ||
      'Plan';
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId
          ? {
              ...p,
              lastActivityAt: new Date().toISOString(),
              plans: p.plans.map((pl) =>
                pl.id === planId
                  ? { ...pl, kind: 'primary' as const, status: 'active' as const }
                  : { ...pl, kind: 'alternative' as const, status: 'standby' as const }
              ),
            }
          : p
      ),
    }));
    showToast('Ana plan güncellendi');
    logActivity({
      entityType: 'plan',
      entityId: planId,
      projectId,
      action: 'promoted',
      summary: planName,
      detail: 'Aktif ana plan yapıldı',
    });
    if (user) {
      try {
        const resp = await authFetch(`/api/plans/${planId}/promote`, { method: 'POST' });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'Plan geçişi yapılamadı.');
        if (Array.isArray(data.plans)) {
          setWorkspace((prev) => ({
            ...prev,
            projects: prev.projects.map((p) =>
              p.id === projectId ? { ...p, plans: data.plans } : p
            ),
          }));
        }
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Plan geçişi yapılamadı.');
      }
    }
  };

  const handleAddStage = async (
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
  ) => {
    const proj = workspace.projects.find((p) => p.id === projectId);
    const phaseOrder = (proj?.stages.length ?? 0) + 1;
    if (user) {
      try {
        const resp = await authFetch('/api/stages', {
          method: 'POST',
          body: JSON.stringify({ projectId, phaseOrder, status: 'todo', ...stage }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error);
        setWorkspace((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId ? { ...p, stages: [...p.stages, data.stage] } : p
          ),
        }));
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Aşama eklenemedi.');
      }
      return;
    }

    const tempId = Date.now();
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId
          ? {
              ...p,
              stages: [
                ...p.stages,
                { id: tempId, projectId, phaseOrder, status: 'todo', ...stage },
              ],
            }
          : p
      ),
    }));
  };

  const handleUpdateStage = async (
    stageId: number,
    projectId: number,
    patch: {
      title?: string;
      description?: string;
      acceptanceCriteria?: string;
      status?: StageStatus;
      assignee?: AssigneeKey;
      startDate?: string;
      endDate?: string;
      nextStep?: string;
      phaseOrder?: number;
      planId?: number | null;
      checklist?: StageChecklistItem[];
    },
    toastMsg?: string
  ) => {
    const existingStage = workspace.projects
      .find((p) => p.id === projectId)
      ?.stages.find((s) => s.id === stageId);
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId
          ? {
              ...p,
              lastActivityAt: new Date().toISOString(),
              stages: p.stages.map((s) => (s.id === stageId ? { ...s, ...patch } : s)),
            }
          : p
      ),
    }));
    if (toastMsg) showToast(toastMsg);
    if (patch.status || patch.title || patch.startDate || patch.endDate) {
      logActivity({
        entityType: 'stage',
        entityId: stageId,
        projectId,
        action: 'updated',
        summary: patch.title || existingStage?.title || 'Aşama',
        detail: toastMsg || 'Aşama güncellendi',
      });
    }
    if (user) {
      await authFetch(`/api/stages/${stageId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }).catch((err) => setApiError(err.message));
    }
  };

  const handleDeleteStage = async (stageId: number, projectId: number) => {
    const stageTitle =
      workspace.projects.find((p) => p.id === projectId)?.stages.find((s) => s.id === stageId)
        ?.title || 'Aşama';
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId
          ? { ...p, stages: p.stages.filter((s) => s.id !== stageId) }
          : p
      ),
    }));
    showToast('Aşama silindi');
    logActivity({
      entityType: 'stage',
      entityId: stageId,
      projectId,
      action: 'deleted',
      summary: stageTitle,
      detail: 'Aşama kaldırıldı',
    });
    if (user) {
      await authFetch(`/api/stages/${stageId}`, { method: 'DELETE' }).catch((err) =>
        setApiError(err.message)
      );
    }
  };

  const handleReorderStages = async (projectId: number, orderedStageIds: number[]) => {
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => {
        if (p.id !== projectId) return p;
        const byId = new Map(p.stages.map((s) => [s.id, s]));
        const reordered = orderedStageIds
          .map((id, idx) => {
            const found = byId.get(id);
            return found ? { ...found, phaseOrder: idx + 1 } : null;
          })
          .filter((s): s is NonNullable<typeof s> => s !== null);
        // Append any stages not included in orderedStageIds preserving their order
        const seen = new Set(orderedStageIds);
        const rest = p.stages
          .filter((s) => !seen.has(s.id))
          .map((s, idx) => ({ ...s, phaseOrder: reordered.length + idx + 1 }));
        return {
          ...p,
          lastActivityAt: new Date().toISOString(),
          stages: [...reordered, ...rest],
        };
      }),
    }));
    showToast('Aşama sırası güncellendi');
    if (user) {
      await authFetch('/api/stages/reorder', {
        method: 'POST',
        body: JSON.stringify({ projectId, orderedStageIds }),
      }).catch((err) => setApiError(err.message));
    }
  };

  const handleAddNote = async (note: {
    projectId: number | null;
    stageId: number | null;
    authorDev: DevKey;
    scope: NoteScope;
    title: string;
    content: string;
    pinned?: boolean;
  }) => {
    const now = new Date().toISOString();
    if (user) {
      try {
        const resp = await authFetch('/api/notes', {
          method: 'POST',
          body: JSON.stringify(note),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error);
        setWorkspace((prev) => ({ ...prev, notes: [data.note, ...prev.notes] }));
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Not kaydedilemedi.');
      }
      return;
    }

    setWorkspace((prev) => ({
      ...prev,
      notes: [
        {
          id: Date.now(),
          ...note,
          pinned: Boolean(note.pinned),
          createdAt: now,
          updatedAt: now,
        },
        ...prev.notes,
      ],
    }));
  };

  const handleTogglePinNote = async (id: number) => {
    const target = workspace.notes.find((n) => n.id === id);
    if (!target) return;
    setWorkspace((prev) => ({
      ...prev,
      notes: prev.notes.map((n) => (n.id === id ? { ...n, pinned: !n.pinned } : n)),
    }));
    if (user) {
      await authFetch(`/api/notes/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ pinned: !target.pinned }),
      }).catch((err) => setApiError(err.message));
    }
  };

  const handleUpdateNote = async (
    id: number,
    patch: { title?: string; content?: string; projectId?: number | null; scope?: NoteScope }
  ) => {
    const existing = workspace.notes.find((n) => n.id === id);
    setWorkspace((prev) => ({
      ...prev,
      notes: prev.notes.map((n) =>
        n.id === id ? { ...n, ...patch, updatedAt: new Date().toISOString() } : n
      ),
    }));
    showToast('Not güncellendi');
    logActivity({
      entityType: 'note',
      entityId: id,
      projectId: patch.projectId !== undefined ? patch.projectId : existing?.projectId ?? null,
      action: patch.projectId !== undefined ? 'triaged' : 'updated',
      summary: patch.title || existing?.title || 'Not',
      detail: patch.projectId !== undefined ? 'Projeye bağlandı' : 'Not düzenlendi',
    });
    if (user) {
      await authFetch(`/api/notes/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }).catch((err) => setApiError(err.message));
    }
  };

  const handleDeleteNote = async (id: number) => {
    const existing = workspace.notes.find((n) => n.id === id);
    setWorkspace((prev) => ({ ...prev, notes: prev.notes.filter((n) => n.id !== id) }));
    showToast('Not silindi');
    logActivity({
      entityType: 'note',
      entityId: id,
      projectId: existing?.projectId ?? null,
      action: 'deleted',
      summary: existing?.title || 'Not',
      detail: 'Not kaldırıldı',
    });
    if (user) {
      await authFetch(`/api/notes/${id}`, { method: 'DELETE' }).catch((err) =>
        setApiError(err.message)
      );
    }
  };

  const handleAddReminder = async (rem: {
    projectId: number | null;
    assignee: AssigneeKey;
    visibility?: VisibilityScope;
    title: string;
    dueDate: string;
  }) => {
    const visibility: VisibilityScope = rem.visibility ?? 'shared';
    if (user) {
      try {
        const resp = await authFetch('/api/reminders', {
          method: 'POST',
          body: JSON.stringify({ ...rem, visibility, stageId: null, completed: false }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error);
        setWorkspace((prev) => ({ ...prev, reminders: [...prev.reminders, data.reminder] }));
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Hatırlatıcı eklenemedi.');
      }
      return;
    }

    setWorkspace((prev) => ({
      ...prev,
      reminders: [
        ...prev.reminders,
        { id: Date.now(), stageId: null, completed: false, ...rem, visibility },
      ],
    }));
  };

  const handleToggleReminder = async (id: number) => {
    const target = workspace.reminders.find((r) => r.id === id);
    if (!target) return;
    setWorkspace((prev) => ({
      ...prev,
      reminders: prev.reminders.map((r) => (r.id === id ? { ...r, completed: !r.completed } : r)),
    }));
    if (user) {
      await authFetch(`/api/reminders/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ completed: !target.completed }),
      }).catch((err) => setApiError(err.message));
    }
  };

  const handleToggleReminderById = async (id: number, completed: boolean) => {
    setWorkspace((prev) => ({
      ...prev,
      reminders: prev.reminders.map((r) => (r.id === id ? { ...r, completed } : r)),
    }));
    if (user) {
      await authFetch(`/api/reminders/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ completed }),
      }).catch((err) => setApiError(err.message));
    }
  };

  const handleDeleteReminder = async (id: number) => {
    setWorkspace((prev) => ({ ...prev, reminders: prev.reminders.filter((r) => r.id !== id) }));
    if (user) {
      await authFetch(`/api/reminders/${id}`, { method: 'DELETE' }).catch((err) =>
        setApiError(err.message)
      );
    }
  };

  const handleCreateDiagram = async (
    title: string,
    projectId: number | null,
    visibility: VisibilityScope = 'shared'
  ) => {
    const viewState: CanvasViewState = { offsetX: 60, offsetY: 40, zoom: 1, gridSnap: true, handDrawn: false };
    if (user) {
      try {
        const resp = await authFetch('/api/diagrams', {
          method: 'POST',
          body: JSON.stringify({ title, projectId, visibility, description: '', elements: [], viewState }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error);
        setWorkspace((prev) => ({ ...prev, diagrams: [data.diagram, ...prev.diagrams] }));
        setActiveDiagramId(data.diagram.id);
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Diyagram oluşturulamadı.');
      }
      return;
    }

    const tempId = Date.now();
    setWorkspace((prev) => ({
      ...prev,
      diagrams: [
        {
          id: tempId,
          projectId,
          visibility,
          title,
          description: '',
          elements: [],
          viewState,
          updatedAt: new Date().toISOString(),
        },
        ...prev.diagrams,
      ],
    }));
    setActiveDiagramId(tempId);
  };

  const handleGenerateDiagram = async (
    prompt: string,
    projectId: number | null,
    visibility: VisibilityScope
  ) => {
    if (!user) {
      throw new Error('Yapay zeka ile diyagram çizmek için Google hesabınızla giriş yapın.');
    }
    const resp = await authFetch('/api/diagrams/generate', {
      method: 'POST',
      body: JSON.stringify({ prompt, projectId, visibility }),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Diyagram otomatik oluşturulamadı.');
    setWorkspace((prev) => ({ ...prev, diagrams: [data.diagram, ...prev.diagrams] }));
    setActiveDiagramId(data.diagram.id);
  };

  const handleSaveDiagram = async (
    id: number,
    patch: {
      title?: string;
      elements?: CanvasElement[];
      viewState?: CanvasViewState;
      visibility?: VisibilityScope;
    }
  ) => {
    setWorkspace((prev) => ({
      ...prev,
      diagrams: prev.diagrams.map((d) =>
        d.id === id ? { ...d, ...patch, updatedAt: new Date().toISOString() } : d
      ),
    }));
    if (user) {
      await authFetch(`/api/diagrams/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }).catch((err) => setApiError(err.message));
    }
  };

  const handleDeleteDiagram = async (id: number) => {
    const existing = workspace.diagrams.find((d) => d.id === id);
    const remaining = workspace.diagrams.filter((d) => d.id !== id);
    setWorkspace((prev) => ({ ...prev, diagrams: remaining }));
    setActiveDiagramId(remaining[0]?.id ?? null);
    showToast('Diyagram silindi');
    logActivity({
      entityType: 'diagram',
      entityId: id,
      projectId: existing?.projectId ?? null,
      action: 'deleted',
      summary: existing?.title || 'Diyagram',
      detail: 'Masa diyagramı silindi',
    });
    if (user) {
      await authFetch(`/api/diagrams/${id}`, { method: 'DELETE' }).catch((err) =>
        setApiError(err.message)
      );
    }
  };

  // ===== Ortak Masa Triage & Plan B Kurtarma =====
  const handleDropQuickDeskNote = async (title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    await handleAddNote({
      projectId: null,
      stageId: null,
      authorDev: 'dev1',
      scope: 'shared',
      title: trimmed,
      content: 'Masaya hızlı bırakıldı — birkaç gün sonra gözden geçirip projeye bağlayın veya dönüştürün.',
      pinned: false,
    });
    showToast('Masaya not bırakıldı');
    logActivity({
      entityType: 'desk',
      action: 'created',
      summary: trimmed,
      detail: 'Ortak masaya hızlı not bırakıldı',
    });
  };

  const handleStartBlankDeskDiagram = async () => {
    const count = workspace.diagrams.filter((d) => d.projectId === null).length + 1;
    await handleCreateDiagram(`Masa Taslağı #${count}`, null, 'shared');
    setActiveNav('canvas');
    showToast('Boş masa diyagramı açıldı');
    logActivity({
      entityType: 'diagram',
      action: 'created',
      summary: `Masa Taslağı #${count}`,
      detail: 'Ortak masada serbest çizim başlatıldı',
    });
  };

  const handlePromoteNoteToProject = async (note: NoteRecord) => {
    const now = new Date().toISOString();
    const targetDate = '2027-01-15';
    const payload: NewProjectPayload = {
      title: note.title,
      summary: note.content || 'Ortak masadan projeye dönüştürüldü.',
      goal: note.content ? note.content.slice(0, 140) : `${note.title} fikrini çalışan ilk sürüme taşı.`,
      status: 'idea',
      priority: 'medium',
      leadDev: 'both',
      category: 'Masa Fikri',
      targetDate,
      primaryPlanName: 'Ana Plan — İlk Deneme',
      primaryPlanRationale: 'Masadaki nottan başlatıldı.',
      altPlanName: '',
      altPlanRationale: '',
    };

    let createdProjectId: number | null = null;
    if (user) {
      try {
        const resp = await authFetch('/api/projects', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'Proje oluşturulamadı.');
        createdProjectId = data.project.id;
        setWorkspace((prev) => ({
          ...prev,
          projects: [data.project, ...prev.projects],
          notes: prev.notes.map((n) =>
            n.id === note.id ? { ...n, projectId: data.project.id, scope: 'project', updatedAt: now } : n
          ),
        }));
        await authFetch(`/api/notes/${note.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ projectId: data.project.id, scope: 'project' }),
        }).catch(() => {});
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Not projeye çevrilemedi.');
        return;
      }
    } else {
      const tempId = Date.now();
      createdProjectId = tempId;
      const nextProj: ProjectRecord = {
        id: tempId,
        title: payload.title,
        summary: payload.summary,
        goal: payload.goal,
        status: 'idea',
        priority: 'medium',
        leadDev: 'both',
        category: payload.category,
        targetDate,
        stalledReason: '',
        nextCheckpoint: 'İlk aşamaları belirleyip planlayın.',
        lastActivityAt: now,
        plans: [
          {
            id: tempId + 1,
            projectId: tempId,
            name: payload.primaryPlanName,
            kind: 'primary',
            rationale: payload.primaryPlanRationale,
            tradeoffs: '',
            status: 'active',
          },
        ],
        stages: [],
      };
      setWorkspace((prev) => ({
        ...prev,
        projects: [nextProj, ...prev.projects],
        notes: prev.notes.map((n) =>
          n.id === note.id ? { ...n, projectId: tempId, scope: 'project', updatedAt: now } : n
        ),
      }));
    }

    if (createdProjectId) {
      setSelectedProjectId(createdProjectId);
      setActiveNav('projects');
      showToast('Not projeye çevrildi');
      logActivity({
        entityType: 'project',
        entityId: createdProjectId,
        projectId: createdProjectId,
        action: 'triaged',
        summary: note.title,
        detail: 'Masadaki not projeye dönüştürüldü',
      });
    }
  };

  const handleAttachNoteToProject = async (noteId: number, projectId: number) => {
    await handleUpdateNote(noteId, { projectId, scope: 'project' });
  };

  const handlePromoteDiagramToProject = async (diagram: DiagramRecord) => {
    const now = new Date().toISOString();
    const targetDate = '2027-01-15';
    const payload: NewProjectPayload = {
      title: diagram.title,
      summary: diagram.description || 'Ortak masa diyagramından projeye dönüştürüldü.',
      goal: `${diagram.title} mimarisini çalışan aşamalara böl.`,
      status: 'planning',
      priority: 'medium',
      leadDev: 'both',
      category: 'Diyagram Fikri',
      targetDate,
      primaryPlanName: 'Ana Plan — Çizim Mimarisi',
      primaryPlanRationale: 'Diyagram üzerinden başlatıldı.',
      altPlanName: '',
      altPlanRationale: '',
    };

    let createdProjectId: number | null = null;
    if (user) {
      try {
        const resp = await authFetch('/api/projects', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'Proje oluşturulamadı.');
        createdProjectId = data.project.id;
        setWorkspace((prev) => ({
          ...prev,
          projects: [data.project, ...prev.projects],
          diagrams: prev.diagrams.map((d) =>
            d.id === diagram.id ? { ...d, projectId: data.project.id, updatedAt: now } : d
          ),
        }));
        await authFetch(`/api/diagrams/${diagram.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ projectId: data.project.id }),
        }).catch(() => {});
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Diyagram projeye çevrilemedi.');
        return;
      }
    } else {
      const tempId = Date.now();
      createdProjectId = tempId;
      const nextProj: ProjectRecord = {
        id: tempId,
        title: payload.title,
        summary: payload.summary,
        goal: payload.goal,
        status: 'planning',
        priority: 'medium',
        leadDev: 'both',
        category: payload.category,
        targetDate,
        stalledReason: '',
        nextCheckpoint: 'Diyagramdaki blokları aşamalara çevirin.',
        lastActivityAt: now,
        plans: [
          {
            id: tempId + 1,
            projectId: tempId,
            name: payload.primaryPlanName,
            kind: 'primary',
            rationale: payload.primaryPlanRationale,
            tradeoffs: '',
            status: 'active',
          },
        ],
        stages: [],
      };
      setWorkspace((prev) => ({
        ...prev,
        projects: [nextProj, ...prev.projects],
        diagrams: prev.diagrams.map((d) =>
          d.id === diagram.id ? { ...d, projectId: tempId, updatedAt: now } : d
        ),
      }));
    }

    if (createdProjectId) {
      setSelectedProjectId(createdProjectId);
      setActiveNav('projects');
      showToast('Diyagram projeye çevrildi');
      logActivity({
        entityType: 'diagram',
        entityId: diagram.id,
        projectId: createdProjectId,
        action: 'triaged',
        summary: diagram.title,
        detail: 'Masadaki diyagram projeye dönüştürüldü',
      });
    }
  };

  const handleAttachDiagramToProject = async (diagramId: number, projectId: number) => {
    const existing = workspace.diagrams.find((d) => d.id === diagramId);
    setWorkspace((prev) => ({
      ...prev,
      diagrams: prev.diagrams.map((d) =>
        d.id === diagramId ? { ...d, projectId, updatedAt: new Date().toISOString() } : d
      ),
    }));
    showToast('Diyagram projeye bağlandı');
    logActivity({
      entityType: 'diagram',
      entityId: diagramId,
      projectId,
      action: 'triaged',
      summary: existing?.title || 'Diyagram',
      detail: 'Mevcut projeye bağlandı',
    });
    if (user) {
      await authFetch(`/api/diagrams/${diagramId}`, {
        method: 'PATCH',
        body: JSON.stringify({ projectId }),
      }).catch((err) => setApiError(err.message));
    }
  };

  const handleRescueProject = async (project: ProjectRecord) => {
    setRescuingProjectId(project.id);
    try {
      let draft: RescuePlanDraft;
      if (user) {
        const resp = await authFetch('/api/assistant/rescue-project', {
          method: 'POST',
          body: JSON.stringify({ projectId: project.id }),
        });
        const data = await resp.json();
        if (resp.ok && data.draft) {
          draft = data.draft as RescuePlanDraft;
        } else {
          draft = buildRescuePlanDraft(project, new Date().toISOString());
        }
      } else {
        draft = buildRescuePlanDraft(project, new Date().toISOString());
      }

      const planPayload = {
        name: draft.planName,
        kind: 'alternative' as PlanKind,
        rationale: draft.rationale,
        tradeoffs: draft.tradeoffs,
      };

      let createdPlanId: number | null = null;
      if (user) {
        const pResp = await authFetch('/api/plans', {
          method: 'POST',
          body: JSON.stringify({ projectId: project.id, ...planPayload, status: 'standby' }),
        });
        const pData = await pResp.json();
        if (pResp.ok && pData.plan) {
          createdPlanId = pData.plan.id;
          setWorkspace((prev) => ({
            ...prev,
            projects: prev.projects.map((p) =>
              p.id === project.id ? { ...p, plans: [...p.plans, pData.plan] } : p
            ),
          }));
        }
      } else {
        createdPlanId = Date.now();
        setWorkspace((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === project.id
              ? {
                  ...p,
                  plans: [
                    ...p.plans,
                    { id: createdPlanId!, projectId: project.id, ...planPayload, status: 'standby' },
                  ],
                }
              : p
          ),
        }));
      }

      const existingCount = project.stages.length;
      for (let i = 0; i < draft.stages.length; i++) {
        const st = draft.stages[i];
        const stageBody = {
          projectId: project.id,
          planId: createdPlanId,
          phaseOrder: existingCount + i + 1,
          title: st.title,
          description: st.description,
          assignee: st.assignee,
          status: 'todo' as StageStatus,
          startDate: st.startDate,
          endDate: st.endDate,
          acceptanceCriteria: st.acceptanceCriteria,
          nextStep: '',
          checklist: [],
        };
        if (user) {
          const sResp = await authFetch('/api/stages', {
            method: 'POST',
            body: JSON.stringify(stageBody),
          });
          const sData = await sResp.json();
          if (sResp.ok && sData.stage) {
            setWorkspace((prev) => ({
              ...prev,
              projects: prev.projects.map((p) =>
                p.id === project.id ? { ...p, stages: [...p.stages, sData.stage] } : p
              ),
            }));
          }
        } else {
          const stageId = Date.now() + i + 10;
          setWorkspace((prev) => ({
            ...prev,
            projects: prev.projects.map((p) =>
              p.id === project.id
                ? { ...p, stages: [...p.stages, { id: stageId, ...stageBody }] }
                : p
            ),
          }));
        }
      }

      await handleUpdateProject(project.id, { nextCheckpoint: draft.nextCheckpoint });
      setSelectedProjectId(project.id);
      setActiveNav('projects');
      showToast('Plan B kurtarma taslağı eklendi');
      logActivity({
        entityType: 'project',
        entityId: project.id,
        projectId: project.id,
        action: 'rescued',
        summary: project.title,
        detail: `${draft.planName} ve ${draft.stages.length} küçük aşama eklendi`,
      });
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Plan B kurtarma taslağı oluşturulamadı.');
    } finally {
      setRescuingProjectId(null);
    }
  };

  const handleUpdateSettings = async (patch: Partial<WorkspaceSettings>) => {
    setWorkspace((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
    if (user) {
      await authFetch('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }).catch((err) => setApiError(err.message));
    }
  };

  const handleAddProvider = async (provider: {
    name: string;
    providerType: ProviderType;
    baseUrl: string;
    envKeyRef: string;
    notes: string;
  }) => {
    if (user) {
      try {
        const resp = await authFetch('/api/providers', {
          method: 'POST',
          body: JSON.stringify({ ...provider, isEnabled: true }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error);
        setWorkspace((prev) => ({ ...prev, providers: [...prev.providers, data.provider] }));
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Sağlayıcı eklenemedi.');
      }
      return;
    }

    setWorkspace((prev) => ({
      ...prev,
      providers: [
        ...prev.providers,
        { id: Date.now(), ...provider, isBuiltIn: false, isEnabled: true },
      ],
    }));
  };

  const handleDeleteProvider = async (id: number) => {
    setWorkspace((prev) => ({
      ...prev,
      providers: prev.providers.filter((p) => p.id !== id),
      models: prev.models.filter((m) => m.providerId !== id),
    }));
    if (user) {
      await authFetch(`/api/providers/${id}`, { method: 'DELETE' }).catch((err) =>
        setApiError(err.message)
      );
    }
  };

  const handleAddModel = async (model: {
    providerId: number;
    modelId: string;
    displayName: string;
    roleTag: string;
    thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
    contextWindow: number;
  }) => {
    if (user) {
      try {
        const resp = await authFetch('/api/models', {
          method: 'POST',
          body: JSON.stringify({ ...model, isDefault: false }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error);
        setWorkspace((prev) => ({ ...prev, models: [...prev.models, data.model] }));
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Model eklenemedi.');
      }
      return;
    }

    setWorkspace((prev) => ({
      ...prev,
      models: [...prev.models, { id: Date.now(), ...model, isDefault: false }],
    }));
  };

  const handleDeleteModel = async (id: number) => {
    setWorkspace((prev) => ({
      ...prev,
      models: prev.models.filter((m) => m.id !== id),
    }));
    if (user) {
      await authFetch(`/api/models/${id}`, { method: 'DELETE' }).catch((err) =>
        setApiError(err.message)
      );
    }
  };

  const handleAddMemory = async (mem: {
    projectId: number | null;
    layer: MemoryLayer;
    title: string;
    content: string;
    pinned: boolean;
  }) => {
    const now = new Date().toISOString();
    if (user) {
      try {
        const resp = await authFetch('/api/memories', {
          method: 'POST',
          body: JSON.stringify(mem),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error);
        setWorkspace((prev) => ({ ...prev, memories: [data.memory, ...prev.memories] }));
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Hafıza kaydı eklenemedi.');
      }
      return;
    }

    setWorkspace((prev) => ({
      ...prev,
      memories: [{ id: Date.now(), ...mem, createdAt: now, updatedAt: now }, ...prev.memories],
    }));
  };

  const handleTogglePinMemory = async (id: number) => {
    const target = workspace.memories.find((m) => m.id === id);
    if (!target) return;
    setWorkspace((prev) => ({
      ...prev,
      memories: prev.memories.map((m) => (m.id === id ? { ...m, pinned: !m.pinned } : m)),
    }));
    if (user) {
      await authFetch(`/api/memories/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ pinned: !target.pinned }),
      }).catch((err) => setApiError(err.message));
    }
  };

  const handleDeleteMemory = async (id: number) => {
    setWorkspace((prev) => ({
      ...prev,
      memories: prev.memories.filter((m) => m.id !== id),
    }));
    if (user) {
      await authFetch(`/api/memories/${id}`, { method: 'DELETE' }).catch((err) =>
        setApiError(err.message)
      );
    }
  };

  const mergeExecutedEntity = (prev: WorkspaceSnapshot, entityType: string, entity: unknown): WorkspaceSnapshot => {
    if (!entity || typeof entity !== 'object') return prev;
    switch (entityType) {
      case 'project':
        return { ...prev, projects: [entity as ProjectRecord, ...prev.projects] };
      case 'plan': {
        const plan = entity as ProjectPlan;
        return {
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === plan.projectId ? { ...p, plans: [...p.plans, plan] } : p
          ),
        };
      }
      case 'stage': {
        const stage = entity as ProjectStage;
        return {
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === stage.projectId ? { ...p, stages: [...p.stages, stage] } : p
          ),
        };
      }
      case 'note':
        return { ...prev, notes: [entity as NoteRecord, ...prev.notes] };
      case 'reminder':
        return { ...prev, reminders: [...prev.reminders, entity as ReminderRecord] };
      case 'diagram':
        return { ...prev, diagrams: [entity as DiagramRecord, ...prev.diagrams] };
      default:
        return prev;
    }
  };

  const handleSendAssistantMessage = async (
    message: string,
    projectId: number | null,
    inputMode: 'text' | 'voice',
    autoApplyActions: boolean
  ) => {
    if (!user) {
      throw new Error('Canlı yapay zeka yanıtları için lütfen Google hesabınızla giriş yapın.');
    }
    const resp = await authFetch('/api/assistant/chat', {
      method: 'POST',
      body: JSON.stringify({
        message,
        projectId,
        inputMode,
        modelId: workspace.settings.activeModelId,
        autoApplyActions,
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(data.error || 'Asistan yanıt veremedi.');
    }
    setWorkspace((prev) => {
      let next: WorkspaceSnapshot = {
        ...prev,
        messages: [...prev.messages, data.userMessage, data.assistantMessage],
        memories: data.createdMemory ? [data.createdMemory, ...prev.memories] : prev.memories,
      };
      if (Array.isArray(data.executedEntities)) {
        for (const item of data.executedEntities) {
          next = mergeExecutedEntity(next, item.entityType, item.entity);
        }
      }
      return next;
    });
  };

  const handleApplyAssistantAction = async (messageId: number, actionId: string) => {
    const resp = await authFetch('/api/assistant/actions/apply', {
      method: 'POST',
      body: JSON.stringify({ messageId, actionId }),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Aksiyon uygulanamadı.');
    setWorkspace((prev) => {
      const withEntity = mergeExecutedEntity(prev, data.entityType, data.entity);
      return {
        ...withEntity,
        messages: withEntity.messages.map((m) =>
          m.id === messageId ? { ...m, actions: data.actions } : m
        ),
      };
    });
  };

  const handleDismissAssistantAction = async (messageId: number, actionId: string) => {
    const resp = await authFetch('/api/assistant/actions/dismiss', {
      method: 'POST',
      body: JSON.stringify({ messageId, actionId }),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Aksiyon kapatılamadı.');
    setWorkspace((prev) => ({
      ...prev,
      messages: prev.messages.map((m) =>
        m.id === messageId ? { ...m, actions: data.actions } : m
      ),
    }));
  };

  const handleOpenCreatedEntity = (action: AssistantActionProposal) => {
    if (!action.createdEntityId) return;
    if (action.type === 'create_project') {
      setSelectedProjectId(action.createdEntityId);
      setActiveNav('projects');
    } else if (action.type === 'create_diagram') {
      setActiveDiagramId(action.createdEntityId);
      setActiveNav('canvas');
    }
  };

  const handleJoinWorkspace = async (inviteCode: string) => {
    const resp = await authFetch('/api/workspace/join', {
      method: 'POST',
      body: JSON.stringify({ inviteCode }),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Çalışma alanına katılınamadı.');
    setWorkspace(data.snapshot);
    if (data.snapshot.projects?.[0]) setSelectedProjectId(data.snapshot.projects[0].id);
    if (data.snapshot.diagrams?.[0]) setActiveDiagramId(data.snapshot.diagrams[0].id);
  };

  const handleRegenerateInvite = async () => {
    const resp = await authFetch('/api/workspace/regenerate-invite', { method: 'POST' });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Davet kodu yenilenemedi.');
    setWorkspace((prev) =>
      prev.workspaceInfo
        ? { ...prev, workspaceInfo: { ...prev.workspaceInfo, inviteCode: data.inviteCode } }
        : prev
    );
  };

  const handleRenameWorkspace = async (name: string) => {
    const resp = await authFetch('/api/workspace/name', {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Çalışma alanı adı güncellenemedi.');
    setWorkspace((prev) =>
      prev.workspaceInfo
        ? { ...prev, workspaceInfo: { ...prev.workspaceInfo, name: data.name } }
        : prev
    );
  };

  const activeNavLabel = NAV_ITEMS.find((i) => i.key === activeNav)?.label ?? 'Genel Bakış';

  const SidebarContent = (
    <div className="flex h-full flex-col bg-[var(--surface)]">
      <div className="flex h-[60px] items-center justify-between px-5 border-b border-[var(--line)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-3 h-3 bg-[var(--wood-dark)] shrink-0"
            style={{ boxShadow: '4px 0 0 var(--wood)' }}
            aria-hidden="true"
          />
          <span className="font-head text-[18px] font-bold tracking-[-0.02em] text-[var(--ink)] whitespace-nowrap shrink-0 ml-1">
            Meridyen
          </span>
        </div>
        <button
          type="button"
          aria-label="Menüyü kapat"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden pro-icon-btn w-8 h-8"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Ana menü">
        {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
          const isActive = activeNav === key;
          return (
            <button
              key={key}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => handleNavigate(key)}
              className={`relative w-full flex items-center gap-3 rounded-[11px] px-3 py-2.5 text-[14px] transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-[var(--surface-2)] text-[var(--ink)] font-semibold'
                  : 'text-[var(--muted)] font-medium hover:bg-[var(--surface-2)]/60 hover:text-[var(--ink)]'
              }`}
            >
              {isActive && (
                <span
                  className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r bg-[var(--accent)]"
                  aria-hidden="true"
                />
              )}
              <Icon
                className={`h-4 w-4 shrink-0 ${isActive ? 'text-[var(--accent)]' : ''}`}
                aria-hidden="true"
              />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </nav>

      <div className="border-t border-[var(--line)] p-4 space-y-3">
        <PWAInstallButton compact />

        {user ? (
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--ink)] truncate">
                {user.displayName || user.email}
              </div>
              <div className="text-[11px] text-[var(--muted)]">PostgreSQL Eşitli</div>
            </div>
            <button
              type="button"
              aria-label="Çıkış yap"
              onClick={handleSignOut}
              className="pro-icon-btn w-8 h-8"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="space-y-2 pt-1">
            <div className="text-[11px] text-[var(--muted)]">
              Yerel önizleme · Bulut kaydı için giriş yapın
            </div>
            <button
              type="button"
              onClick={handleSignIn}
              className="w-full pro-btn pro-btn-primary h-9 text-xs"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Google ile Giriş Yap</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[var(--bg)] text-[var(--ink)]">
      <a href="#main-content" className="pro-skip">İçeriğe geç</a>

      <aside className="hidden lg:block w-[248px] shrink-0 border-r border-[var(--line)] bg-[var(--surface)] sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-[#161a2b]/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 w-[264px] max-w-[85vw] bg-[var(--surface)] border-r border-[var(--line)] h-full">
            {SidebarContent}
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="pro-header flex items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6 lg:px-8">
          <div
            className="pro-progress-bar"
            style={{ transform: `scaleX(${scrollProgress})` }}
            aria-hidden="true"
          />
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              aria-label="Navigasyon menüsünü aç"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden pro-icon-btn w-8 h-8 sm:w-9 sm:h-9 shrink-0"
            >
              <Menu className="h-4 w-4 sm:h-5 sm:w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-medium text-[var(--muted)] hidden sm:inline whitespace-nowrap shrink-0">
                Meridyen
              </span>
              <span className="text-[var(--accent)] hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-head font-bold text-[14px] sm:text-[15px] text-[var(--ink)] truncate whitespace-nowrap">
                {activeNavLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Hızlı arama paletini aç"
              className="inline-flex items-center justify-center gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] w-8 h-8 sm:w-auto sm:h-auto sm:px-2.5 sm:py-1.5 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
              <span className="hidden md:inline">Ara</span>
              <kbd className="hidden md:inline rounded-[5px] border border-[var(--line)] bg-[var(--surface-2)] px-1 py-0.5 text-[10px] font-mono text-[var(--muted)]">
                ⌘K
              </kbd>
            </button>
            <button
              type="button"
              onClick={() => setActivityDrawerOpen(true)}
              aria-label={`Bildirimler ve değişiklik geçmişi (${unreadActivityCount} okunmamış)`}
              className="relative pro-icon-btn w-8 h-8 sm:w-9 sm:h-9"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {unreadActivityCount > 0 && (
                <span
                  data-unread-badge="true"
                  className="absolute -top-1 -right-1 min-w-[16px] h-[16px] rounded-full bg-[var(--accent)] px-1 text-[9.5px] font-bold leading-[16px] text-white tabular-nums text-center"
                >
                  {unreadActivityCount > 9 ? '9+' : unreadActivityCount}
                </span>
              )}
            </button>
            <button
              type="button"
              aria-label={workspace.settings.theme === 'light' ? 'Koyu temaya geç' : 'Açık temaya geç'}
              onClick={() =>
                handleUpdateSettings({ theme: workspace.settings.theme === 'light' ? 'dark' : 'light' })
              }
              className="pro-icon-btn w-8 h-8 sm:w-9 sm:h-9 hidden sm:inline-flex"
            >
              {workspace.settings.theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setNewProjectOpen(true)}
              className="pro-village-btn !px-2.5 sm:!px-3.5 !h-8 sm:!h-[38px]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">YENİ FİKİR</span>
              <span className="sm:hidden">YENİ</span>
            </button>
          </div>
        </header>

        {!(activeNav === 'overview' && ((isDesktop && overviewMode === 'office3d') || (!isDesktop && forceMobile3D))) && (
          <PixelBanner />
        )}

        <main
          id="main-content"
          className={`flex-1 w-full mx-auto pb-24 lg:pb-8 ${
            activeNav === 'overview' && ((isDesktop && overviewMode === 'office3d') || (!isDesktop && forceMobile3D))
              ? 'px-3 py-4 sm:px-5 lg:px-6 max-w-[1440px]'
              : 'px-4 py-6 sm:py-8 sm:px-7 lg:px-10 max-w-[1180px]'
          }`}
        >
          {apiError && (
            <div role="alert" className="mb-6 flex items-center justify-between gap-4 rounded-[12px] border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-4 py-3 text-xs font-medium text-[var(--accent)]">
              <span>{apiError}</span>
              <button type="button" onClick={() => setApiError('')} className="underline shrink-0">Kapat</button>
            </div>
          )}

          {loadingWorkspace ? (
            <div className="space-y-4 animate-pulse" aria-busy="true">
              <div className="h-10 w-64 rounded-[10px] bg-[var(--surface-2)]" />
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-24 rounded-[18px] bg-[var(--surface-2)]" />
                ))}
              </div>
              <div className="h-72 rounded-[18px] bg-[var(--surface-2)]" />
            </div>
          ) : (
            <>
              {activeNav === 'overview' && (
                <>
                  {isDesktop ? (
                    overviewMode === 'office3d' ? (
                      <OfficeScene3D
                        projects={workspace.projects}
                        notes={workspace.notes}
                        diagrams={workspace.diagrams}
                        reminders={workspace.reminders}
                        settings={workspace.settings}
                        activeZone={activeOfficeZone}
                        onSelectZone={(z) => setActiveOfficeZone(z)}
                        onSwitchToClassic={() => setAndSaveOverviewMode('classic')}
                      />
                    ) : (
                      <div className="space-y-6">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setActiveOfficeZone('todo_board')}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink-2)] hover:bg-[var(--surface-2)]"
                          >
                            <CheckSquare className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                            <span>To-Do Tahtası</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAndSaveOverviewMode('office3d')}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ink)] text-[var(--bg)] px-3.5 py-2 text-xs font-semibold hover:opacity-90"
                          >
                            <Box className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>3D Ofis Görünümü</span>
                          </button>
                        </div>
                        <OverviewView
                          projects={workspace.projects}
                          notes={workspace.notes}
                          diagrams={workspace.diagrams}
                          reminders={workspace.reminders}
                          settings={workspace.settings}
                          rescuingProjectId={rescuingProjectId}
                          onNavigate={handleNavigate}
                          onOpenProject={(id) => {
                            setSelectedProjectId(id);
                            setActiveNav('projects');
                          }}
                          onOpenDiagram={(id) => {
                            setActiveDiagramId(id);
                            setActiveNav('canvas');
                          }}
                          onNewProject={() => setNewProjectOpen(true)}
                          onToggleReminder={handleToggleReminder}
                          onDropQuickDeskNote={handleDropQuickDeskNote}
                          onStartBlankDeskDiagram={handleStartBlankDeskDiagram}
                          onPromoteNoteToProject={handlePromoteNoteToProject}
                          onAttachNoteToProject={handleAttachNoteToProject}
                          onDeleteNote={handleDeleteNote}
                          onPromoteDiagramToProject={handlePromoteDiagramToProject}
                          onAttachDiagramToProject={handleAttachDiagramToProject}
                          onDeleteDiagram={handleDeleteDiagram}
                          onRescueProject={handleRescueProject}
                        />
                      </div>
                    )
                  ) : forceMobile3D ? (
                    <div className="space-y-3">
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setForceMobile3D(false)}
                          className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)]"
                        >
                          Mobil Görünüme Dön
                        </button>
                      </div>
                      <OfficeScene3D
                        projects={workspace.projects}
                        notes={workspace.notes}
                        diagrams={workspace.diagrams}
                        reminders={workspace.reminders}
                        settings={workspace.settings}
                        activeZone={activeOfficeZone}
                        onSelectZone={(z) => setActiveOfficeZone(z)}
                        onSwitchToClassic={() => setForceMobile3D(false)}
                      />
                    </div>
                  ) : (
                    <MobileDeskView
                      projects={workspace.projects}
                      notes={workspace.notes}
                      diagrams={workspace.diagrams}
                      reminders={workspace.reminders}
                      settings={workspace.settings}
                      onOpenZone={(z) => setActiveOfficeZone(z)}
                      onDropQuickDeskNote={handleDropQuickDeskNote}
                      onStartBlankDeskDiagram={handleStartBlankDeskDiagram}
                      onSwitchTo3DOffice={() => setForceMobile3D(true)}
                    />
                  )}
                </>
              )}

              {activeNav === 'projects' && (
                <ProjectsView
                  projects={workspace.projects}
                  notes={workspace.notes}
                  settings={workspace.settings}
                  selectedProjectId={selectedProjectId}
                  rescuingProjectId={rescuingProjectId}
                  onSelectProject={setSelectedProjectId}
                  onNewProject={() => setNewProjectOpen(true)}
                  onUpdateProject={handleUpdateProject}
                  onDeleteProject={handleDeleteProject}
                  onAddPlan={handleAddPlan}
                  onUpdatePlan={handleUpdatePlan}
                  onDeletePlan={handleDeletePlan}
                  onPromotePlan={handlePromotePlan}
                  onAddStage={handleAddStage}
                  onUpdateStage={handleUpdateStage}
                  onDeleteStage={handleDeleteStage}
                  onReorderStages={handleReorderStages}
                  onAddNote={(n) => handleAddNote({ ...n })}
                  onUpdateNote={handleUpdateNote}
                  onDeleteNote={handleDeleteNote}
                  onRescueProject={handleRescueProject}
                  onToast={showToast}
                  onJumpToDiagram={(projectId) => {
                    const existing = workspace.diagrams.find((d) => d.projectId === projectId);
                    if (existing) setActiveDiagramId(existing.id);
                    setActiveNav('canvas');
                  }}
                  onJumpToTimeline={() => setActiveNav('timeline')}
                />
              )}

              {activeNav === 'panels' && (
                <DeveloperPanelsView
                  projects={workspace.projects}
                  notes={workspace.notes}
                  reminders={workspace.reminders}
                  settings={workspace.settings}
                  onAddPersonalNote={(authorDev, title, content) =>
                    handleAddNote({
                      projectId: null,
                      stageId: null,
                      authorDev,
                      scope: 'personal',
                      title,
                      content,
                    })
                  }
                  onToggleReminder={handleToggleReminder}
                  onOpenProject={(id) => {
                    setSelectedProjectId(id);
                    setActiveNav('projects');
                  }}
                />
              )}

              {activeNav === 'notes' && (
                <NotesRemindersView
                  notes={workspace.notes}
                  reminders={workspace.reminders}
                  projects={workspace.projects}
                  settings={workspace.settings}
                  onAddNote={handleAddNote}
                  onTogglePinNote={handleTogglePinNote}
                  onDeleteNote={handleDeleteNote}
                  onAddReminder={handleAddReminder}
                  onToggleReminder={handleToggleReminder}
                  onDeleteReminder={handleDeleteReminder}
                />
              )}

              {activeNav === 'timeline' && (
                <TimelineView
                  projects={workspace.projects}
                  settings={workspace.settings}
                  onUpdateStage={handleUpdateStage}
                  onReorderStages={handleReorderStages}
                  onOpenProject={(id) => {
                    setSelectedProjectId(id);
                    setActiveNav('projects');
                  }}
                />
              )}

              {activeNav === 'canvas' && (
                <DiagramCanvasView
                  isAuthenticated={Boolean(user)}
                  diagrams={workspace.diagrams}
                  projects={workspace.projects}
                  activeDiagramId={activeDiagramId}
                  onSelectDiagram={setActiveDiagramId}
                  onCreateDiagram={handleCreateDiagram}
                  onGenerateDiagram={handleGenerateDiagram}
                  onSaveDiagram={handleSaveDiagram}
                  onDeleteDiagram={handleDeleteDiagram}
                  onOpenProject={(projectId) => {
                    setSelectedProjectId(projectId);
                    setActiveNav('projects');
                  }}
                  onRequireSignIn={handleSignIn}
                />
              )}

              {activeNav === 'assistant' && (
                <AssistantView
                  isAuthenticated={Boolean(user)}
                  messages={workspace.messages}
                  memories={workspace.memories}
                  projects={workspace.projects}
                  models={workspace.models}
                  settings={workspace.settings}
                  onRequireSignIn={handleSignIn}
                  onSendMessage={handleSendAssistantMessage}
                  onApplyAction={handleApplyAssistantAction}
                  onDismissAction={handleDismissAssistantAction}
                  onOpenCreatedEntity={handleOpenCreatedEntity}
                  onToggleAutoApply={(enabled) => handleUpdateSettings({ autoApplyActions: enabled })}
                  onAddMemory={handleAddMemory}
                  onTogglePinMemory={handleTogglePinMemory}
                  onDeleteMemory={handleDeleteMemory}
                  onSelectModel={(modelId) => handleUpdateSettings({ activeModelId: modelId })}
                />
              )}

              {activeNav === 'settings' && (
                <SettingsView
                  isAuthenticated={Boolean(user)}
                  workspaceInfo={workspace.workspaceInfo}
                  settings={workspace.settings}
                  providers={workspace.providers}
                  models={workspace.models}
                  onRequireSignIn={handleSignIn}
                  onUpdateSettings={handleUpdateSettings}
                  onJoinWorkspace={handleJoinWorkspace}
                  onRegenerateInvite={handleRegenerateInvite}
                  onRenameWorkspace={handleRenameWorkspace}
                  onAddProvider={handleAddProvider}
                  onDeleteProvider={handleDeleteProvider}
                  onAddModel={handleAddModel}
                  onDeleteModel={handleDeleteModel}
                />
              )}
            </>
          )}
        </main>

        <footer className="mt-16 border-t border-[var(--line)] px-4 sm:px-7 lg:px-10 py-6 max-w-[1180px] w-full mx-auto flex flex-wrap items-center justify-between gap-4 text-[13.5px] text-[var(--muted)]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>© 2026 Meridyen</span>
            <span aria-hidden="true">·</span>
            <span className="font-hand text-[22px] text-[var(--accent)] leading-none" style={{ transform: 'rotate(-2deg)', display: 'inline-block' }}>
              birlikte üretiyoruz — {workspace.settings.dev1Name} &amp; {workspace.settings.dev2Name}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[12px]">Kısayollar: ⌘K · N · C · T · A · D</span>
            <button
              type="button"
              onClick={() =>
                handleUpdateSettings({ theme: workspace.settings.theme === 'light' ? 'dark' : 'light' })
              }
              className="pro-icon-btn w-8 h-8"
              aria-label={workspace.settings.theme === 'light' ? 'Koyu temaya geç' : 'Açık temaya geç'}
            >
              {workspace.settings.theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
          </div>
        </footer>
      </div>

      <NewProjectModal
        open={newProjectOpen}
        settings={workspace.settings}
        onClose={() => setNewProjectOpen(false)}
        onCreate={handleCreateProject}
      />

      <CommandPaletteModal
        open={paletteOpen}
        projects={workspace.projects}
        notes={workspace.notes}
        reminders={workspace.reminders}
        diagrams={workspace.diagrams}
        memories={workspace.memories}
        theme={workspace.settings.theme}
        onClose={() => setPaletteOpen(false)}
        onNavigate={handleNavigate}
        onOpenProject={(projectId) => {
          setSelectedProjectId(projectId);
          setActiveNav('projects');
        }}
        onOpenDiagram={(diagramId) => {
          setActiveDiagramId(diagramId);
          setActiveNav('canvas');
        }}
        onNewProject={() => setNewProjectOpen(true)}
        onToggleTheme={() =>
          handleUpdateSettings({ theme: workspace.settings.theme === 'light' ? 'dark' : 'light' })
        }
      />

      <ActivityDrawer
        open={activityDrawerOpen}
        activities={activities}
        reminders={workspace.reminders}
        projects={workspace.projects}
        unreadCount={unreadActivityCount}
        onClose={() => setActivityDrawerOpen(false)}
        onMarkAllRead={handleMarkAllActivitiesRead}
        onToggleReminder={handleToggleReminderById}
        onOpenProject={(projectId) => {
          setSelectedProjectId(projectId);
          setActiveNav('projects');
        }}
      />

      <OfficeZoneDrawer
        zone={activeOfficeZone}
        projects={workspace.projects}
        notes={workspace.notes}
        diagrams={workspace.diagrams}
        reminders={workspace.reminders}
        settings={workspace.settings}
        rescuingProjectId={rescuingProjectId}
        onClose={() => setActiveOfficeZone(null)}
        onNavigate={handleNavigate}
        onOpenProject={(projectId) => {
          setSelectedProjectId(projectId);
          setActiveNav('projects');
        }}
        onOpenDiagram={(diagramId) => {
          setActiveDiagramId(diagramId);
          setActiveNav('canvas');
        }}
        onNewProject={() => setNewProjectOpen(true)}
        onDropQuickDeskNote={handleDropQuickDeskNote}
        onStartBlankDeskDiagram={handleStartBlankDeskDiagram}
        onAddPersonalNote={(authorDev, title, content) =>
          handleAddNote({
            projectId: null,
            stageId: null,
            authorDev,
            scope: 'personal',
            title,
            content,
          })
        }
        onPromoteNoteToProject={handlePromoteNoteToProject}
        onAttachNoteToProject={handleAttachNoteToProject}
        onDeleteNote={handleDeleteNote}
        onPromoteDiagramToProject={handlePromoteDiagramToProject}
        onDeleteDiagram={handleDeleteDiagram}
        onUpdateStageStatus={(stageId, projectId, status) =>
          handleUpdateStage(stageId, projectId, { status }, `Durum güncellendi`)
        }
        onToggleReminder={handleToggleReminderById}
        onAddReminder={handleAddReminder}
        onRescueProject={handleRescueProject}
      />

      {/* Mobile-only fixed bottom tab bar (thumb zone ergonomics, <= 15% sticky height cap) */}
      <nav
        aria-label="Mobil hızlı gezinme"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 grid grid-cols-5 items-center border-t border-[var(--line)] bg-[var(--surface)] px-1 shadow-[0_-4px_16px_rgba(35,40,64,0.06)]"
      >
        <button
          type="button"
          onClick={() => {
            setActiveOfficeZone(null);
            handleNavigate('overview');
          }}
          className={`flex flex-col items-center justify-center min-h-[48px] gap-0.5 text-[10px] font-medium ${
            activeNav === 'overview' && !activeOfficeZone ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
          }`}
        >
          <LayoutDashboard className="h-5 w-5" aria-hidden="true" />
          <span>Masa</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveOfficeZone(null);
            handleNavigate('projects');
          }}
          className={`flex flex-col items-center justify-center min-h-[48px] gap-0.5 text-[10px] font-medium ${
            activeNav === 'projects' ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
          }`}
        >
          <FolderKanban className="h-5 w-5" aria-hidden="true" />
          <span>Projeler</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveOfficeZone('todo_board')}
          className={`flex flex-col items-center justify-center min-h-[48px] gap-0.5 text-[10px] font-medium ${
            activeOfficeZone === 'todo_board' ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
          }`}
        >
          <CheckSquare className="h-5 w-5" aria-hidden="true" />
          <span>To-Do</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveOfficeZone(null);
            handleNavigate('timeline');
          }}
          className={`flex flex-col items-center justify-center min-h-[48px] gap-0.5 text-[10px] font-medium ${
            activeNav === 'timeline' ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
          }`}
        >
          <CalendarRange className="h-5 w-5" aria-hidden="true" />
          <span>Çizelge</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center min-h-[48px] gap-0.5 text-[10px] font-medium text-[var(--muted)]"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
          <span>Menü</span>
        </button>
      </nav>

      {toastMessage && isOnline && (
        <div role="status" aria-live="polite" className="pro-toast meridyen-pill-enter">
          {toastMessage}
        </div>
      )}

      {!isOnline && (
        <div role="status" className="pro-toast">
          Çevrimdışı mod — önbellek verileri görüntüleniyor.
        </div>
      )}
    </div>
  );
}
