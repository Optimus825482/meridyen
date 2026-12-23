import React, { useEffect, useState } from 'react';
import {
  Bell,
  Bot,
  Box,
  CalendarRange,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  FolderKanban,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Maximize2,
  Menu,
  Minimize2,
  Moon,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  PanelTopClose,
  PanelTopOpen,
  PenTool,
  Phone,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  Video,
  X,
} from 'lucide-react';
import { auth, authFetch, getFreshIdToken, logOut, restoreSession } from './lib/firebase';
import {
  saveAssistantMessageToFirestore,
  savePersonalMessageToFirestore,
} from './lib/firestoreStore';
import { createSeedWorkspace } from './data/seedData';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useAppVersionUpdater } from './hooks/useAppVersionUpdater';
import {
  AVATAR_DEV1,
  AVATAR_DEV2,
  type ActivityActionType,
  type ActivityEntityType,
  type ActivityEntry,
  type AssigneeKey,
  type AssistantActionProposal,
  type AssistantAttachment,
  type AuthUser,
  CanvasElement,
  CanvasViewState,
  DevKey,
  DevPresenceStatus,
  DiagramRecord,
  DirectCallInvite,
  DirectCallMode,
  FocusTimerMode,
  MemoryLayer,
  NavSection,
  NoteRecord,
  NoteScope,
  PersonalAssistantAction,
  PersonalAssistantMessage,
  PersonalResearchMode,
  PlanKind,
  ProjectPlan,
  ProjectRecord,
  ProjectStage,
  ProviderType,
  ReminderRecord,
  RescuePlanDraft,
  StageChecklistItem,
  StageStatus,
  StudioLiveState,
  VisibilityScope,
  WorkspaceModule,
  WorkspaceSettings,
  WorkspaceSnapshot,
} from './types';
import { buildAutoDiagramElements } from './utils/assistantActions';
import { createInitialStudioLiveState, getDefaultDueDateIso } from './utils/meetingHelpers';
import { buildRescuePlanDraft, formatDeskNoteTitle, parseDeskNote } from './utils/deskHelpers';
import {
  buildPersonalModuleScope,
  buildSharedMemoryLayerContext,
  canAccessPersonalModule,
  filterVisibleNotesForUser,
  filterVisibleRemindersForUser,
  migrateLegacyDefaultSettings,
} from './utils/personalModuleHelpers';
import { getAssistantProfile } from './utils/assistantProfileHelpers';
import { OverviewView } from './components/OverviewView';
import { ProjectsView } from './components/ProjectsView';
import { NotesRemindersView } from './components/NotesRemindersView';
import { TimelineView } from './components/TimelineView';
import { DiagramCanvasView } from './components/DiagramCanvasView';
import { AssistantView } from './components/AssistantView';
import { SettingsView } from './components/SettingsView';
import { PersonalModuleView } from './components/PersonalModuleView';
import { NewProjectModal, type NewProjectPayload } from './components/NewProjectModal';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { ActivityDrawer } from './components/ActivityDrawer';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PixelBanner } from './components/PixelBanner';
import { OfficeScene3D } from './components/OfficeScene3D';
import { OfficeZoneDrawer } from './components/OfficeZoneDrawer';
import { MobileDeskView } from './components/MobileDeskView';
import { AppUpdateDialog } from './components/AppUpdateDialog';
import { MeetingModeModal, type MeetingApplyPayload } from './components/MeetingModeModal';
import { StudioPresenceFocusBar } from './components/StudioPresenceFocusBar';
import { LiveCallRoomView } from './components/LiveCallRoomView';
import { GoogleWorkspaceView } from './components/GoogleWorkspaceView';
import { DirectCallOverlay } from './components/DirectCallOverlay';
import { NexusLogo } from './components/NexusLogo';
import { LoginScreen } from './components/LoginScreen';
import { AvatarImage } from './components/AvatarImage';
import { shortDeskLabel, type InteractiveOfficeZone } from './utils/officeSceneData';
import type { AmbientSoundscapeId } from './utils/studioAmbientAudio';

const OVERVIEW_MODE_KEY = 'meridyen_overview_mode_v1';
const PERSONAL_CHATS_KEY = 'tezgah_personal_chats_v1';
const PREVIEW_DEV_SLOT_KEY = 'tezgah_preview_dev_slot_v1';
const PERSONAL_ASSISTANT_ENABLED_KEY = 'tezgah_personal_assistant_enabled_v1';

type NavItemDef = { key: NavSection; label: string; icon: React.ComponentType<{ className?: string }> };

const PRIMARY_NAV_ITEMS: NavItemDef[] = [
  { key: 'overview', label: 'Ofis & Ortak Masa', icon: LayoutDashboard },
  { key: 'projects', label: 'Projeler & Planlar', icon: FolderKanban },
  { key: 'notes', label: 'Notlar & Belgeler', icon: NotebookPen },
  { key: 'assistant', label: 'Dijital Asistanım', icon: Bot },
];

const SECONDARY_NAV_ITEMS: NavItemDef[] = [
  { key: 'call', label: 'Toplantı Odası', icon: Video },
  { key: 'google', label: 'Google Workspace', icon: Mail },
  { key: 'timeline', label: 'Zaman Çizelgesi', icon: CalendarRange },
  { key: 'canvas', label: 'Diyagram Kanvası', icon: PenTool },
  { key: 'settings', label: 'Ayarlar', icon: Settings },
];

const NAV_ITEMS: NavItemDef[] = [...PRIMARY_NAV_ITEMS, ...SECONDARY_NAV_ITEMS];

const PREVIEW_STORAGE_KEY = 'meridyen_preview_workspace_v1';
const LAST_READ_ACTIVITY_KEY = 'meridyen_last_read_activity_ts';
const LAST_SEEN_DESK_NOTE_PREFIX = 'meridyen_last_seen_desk_note_ts_';

function loadLastSeenDeskNoteTs(devSlot: DevKey): string {
  try {
    return localStorage.getItem(`${LAST_SEEN_DESK_NOTE_PREFIX}${devSlot}`) || '';
  } catch {
    return '';
  }
}

function loadInitialPreview(): WorkspaceSnapshot {
  const freshSeed = createSeedWorkspace();
  try {
    const saved = localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as WorkspaceSnapshot;
      if (parsed && Array.isArray(parsed.projects) && parsed.settings) {
        const migratedSettings = migrateLegacyDefaultSettings(parsed.settings);
        const migratedNotes = Array.isArray(parsed.notes)
          ? parsed.notes.map((n) =>
              n.title === 'Deniz’in arayüz defteri'
                ? { ...n, title: 'Yiğit’in arayüz defteri' }
                : n
            )
          : freshSeed.notes;
        const hasMeetingDoc = migratedNotes.some((n) => n.id === 8);
        const seedMeetingDoc = freshSeed.notes.find((n) => n.id === 8);
        return {
          ...parsed,
          settings: migratedSettings,
          notes: !hasMeetingDoc && seedMeetingDoc ? [seedMeetingDoc, ...migratedNotes] : migratedNotes,
          activities: Array.isArray(parsed.activities)
            ? parsed.activities
            : freshSeed.activities,
        };
      }
    }
  } catch {
    // Fall back to fresh deterministic seed data
  }
  return freshSeed;
}

function loadPersonalChats(): Record<DevKey, PersonalAssistantMessage[]> {
  try {
    const saved = localStorage.getItem(PERSONAL_CHATS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<Record<DevKey, PersonalAssistantMessage[]>>;
      return {
        dev1: Array.isArray(parsed.dev1) ? parsed.dev1 : [],
        dev2: Array.isArray(parsed.dev2) ? parsed.dev2 : [],
      };
    }
  } catch {
    // Ignore parse errors
  }
  return { dev1: [], dev2: [] };
}

function loadLastReadActivityTs(): string {
  try {
    return localStorage.getItem(LAST_READ_ACTIVITY_KEY) || '';
  } catch {
    return '';
  }
}

function loadPreviewDevSlot(): DevKey {
  try {
    const saved = localStorage.getItem(PREVIEW_DEV_SLOT_KEY);
    return saved === 'dev2' ? 'dev2' : 'dev1';
  } catch {
    return 'dev1';
  }
}

function loadPreviewAssistantEnabled(): Record<DevKey, boolean> {
  try {
    const saved = localStorage.getItem(PERSONAL_ASSISTANT_ENABLED_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<Record<DevKey, boolean>>;
      return {
        dev1: typeof parsed.dev1 === 'boolean' ? parsed.dev1 : true,
        dev2: typeof parsed.dev2 === 'boolean' ? parsed.dev2 : true,
      };
    }
  } catch {
    // Ignore parse errors
  }
  return { dev1: true, dev2: true };
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot>(() => loadInitialPreview());
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [apiError, setApiError] = useState('');

  const [activeModule, setActiveModule] = useState<WorkspaceModule>('shared');
  const [previewDevSlot, setPreviewDevSlot] = useState<DevKey>(() => loadPreviewDevSlot());
  const [previewAssistantEnabled, setPreviewAssistantEnabled] = useState<Record<DevKey, boolean>>(() =>
    loadPreviewAssistantEnabled()
  );
  const [personalChats, setPersonalChats] = useState<Record<DevKey, PersonalAssistantMessage[]>>(() =>
    loadPersonalChats()
  );
  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('nexus_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [headerCollapsed, setHeaderCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('nexus_header_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(1);
  const [activeDiagramId, setActiveDiagramId] = useState<number | null>(1);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [meetingModalOpen, setMeetingModalOpen] = useState(false);
  const [meetingInitialProjectId, setMeetingInitialProjectId] = useState<number | null>(null);
  const [meetingPrefill, setMeetingPrefill] = useState<{
    title: string;
    transcript: string;
    autoRun: boolean;
  }>({ title: '', transcript: '', autoRun: false });
  const [studioLive, setStudioLive] = useState<StudioLiveState>(() => createInitialStudioLiveState());
  const [activeAmbientSound, setActiveAmbientSound] = useState<AmbientSoundscapeId | null>(null);
  const [celebrationSeq, setCelebrationSeq] = useState(0);
  const [liveCallParticipantCount, setLiveCallParticipantCount] = useState(0);
  const [isInLiveCall, setIsInLiveCall] = useState(false);
  const [pendingDirectCall, setPendingDirectCall] = useState<{ callId: string; mode: DirectCallMode } | null>(null);
  const handledDirectCallStatusRef = React.useRef<string>('');
  const prevStatusBeforeMeetingRef = React.useRef<DevPresenceStatus | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [activityDrawerOpen, setActivityDrawerOpen] = useState(false);
  const [lastReadActivityTs, setLastReadActivityTs] = useState<string>(() => loadLastReadActivityTs());
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [lastSeenDeskNoteTs, setLastSeenDeskNoteTs] = useState<string>(() =>
    loadLastSeenDeskNoteTs('dev1')
  );
  const deskToastInitRef = React.useRef<boolean>(false);
  const seenDeskToastIdsRef = React.useRef<Set<number>>(new Set());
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
  const {
    currentVersion,
    pendingUpdate,
    isUpdating,
    confirmUpdateAndReset,
    updatedNotice,
    dismissUpdatedNotice,
    isChecking: checkingUpdate,
    checkForUpdate,
    forceResetCacheAndReload,
  } = useAppVersionUpdater();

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
    if (!user) {
      try {
        localStorage.setItem(PERSONAL_CHATS_KEY, JSON.stringify(personalChats));
      } catch {
        // Ignore storage quota issues
      }
    }
  }, [personalChats, user]);

  useEffect(() => {
    try {
      localStorage.setItem(PREVIEW_DEV_SLOT_KEY, previewDevSlot);
    } catch {
      // Ignore storage quota issues
    }
  }, [previewDevSlot]);

  useEffect(() => {
    try {
      localStorage.setItem(PERSONAL_ASSISTANT_ENABLED_KEY, JSON.stringify(previewAssistantEnabled));
    } catch {
      // Ignore storage quota issues
    }
  }, [previewAssistantEnabled]);

  useEffect(() => {
    let cancelled = false;
    restoreSession().then(async (restored) => {
      if (cancelled) return;
      setUser(restored);
      setAuthReady(true);
      if (restored) {
        await fetchCloudWorkspace();
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault();
        setSidebarCollapsed((prev) => {
          const next = !prev;
          try {
            localStorage.setItem('nexus_sidebar_collapsed', next ? '1' : '0');
          } catch {
            // ignore
          }
          return next;
        });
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
      if (e.shiftKey && key === 'f') {
        e.preventDefault();
        setSidebarCollapsed((prevSide) => {
          const shouldExpand = prevSide && headerCollapsed;
          const next = !shouldExpand;
          setHeaderCollapsed(next);
          try {
            localStorage.setItem('nexus_sidebar_collapsed', next ? '1' : '0');
            localStorage.setItem('nexus_header_collapsed', next ? '1' : '0');
          } catch {
            // ignore
          }
          return next;
        });
        return;
      }
      if (key === 'n') {
        e.preventDefault();
        setNewProjectOpen(true);
      } else if (key === 'm') {
        e.preventDefault();
        setActiveModule('shared');
        setActiveNav('call');
      } else if (key === 'p') {
        e.preventDefault();
        const slot: DevKey = user ? workspace.workspaceInfo?.myDevSlot ?? 'dev1' : previewDevSlot;
        setActiveModule(slot);
      } else if (key === 'c') {
        e.preventDefault();
        setActiveModule('shared');
        setActiveNav('canvas');
      } else if (key === 't') {
        e.preventDefault();
        setActiveModule('shared');
        setActiveNav('timeline');
      } else if (key === 'a') {
        e.preventDefault();
        setActiveModule('shared');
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
  }, [newProjectOpen, paletteOpen, headerCollapsed, user, workspace.workspaceInfo?.myDevSlot, previewDevSlot]);

  const handleToggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('nexus_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleToggleHeader = () => {
    setHeaderCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('nexus_header_collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleToggleCleanChrome = () => {
    const nextCollapsed = !(sidebarCollapsed && headerCollapsed);
    setSidebarCollapsed(nextCollapsed);
    setHeaderCollapsed(nextCollapsed);
    try {
      localStorage.setItem('nexus_sidebar_collapsed', nextCollapsed ? '1' : '0');
      localStorage.setItem('nexus_header_collapsed', nextCollapsed ? '1' : '0');
    } catch {
      // ignore
    }
  };

  const currentDevSlot: DevKey = user
    ? user.devSlot ?? workspace.workspaceInfo?.myDevSlot ?? 'dev1'
    : previewDevSlot;
  const currentDevName =
    currentDevSlot === 'dev1' ? workspace.settings.dev1Name : workspace.settings.dev2Name;
  const personalAssistantEnabled: boolean = user
    ? workspace.settings.personalAssistantEnabled ?? true
    : previewAssistantEnabled[currentDevSlot];

  const visibleNotes = filterVisibleNotesForUser(workspace.notes, currentDevSlot);
  const visibleReminders = filterVisibleRemindersForUser(workspace.reminders, currentDevSlot);

  useEffect(() => {
    if (activeModule !== 'shared' && !canAccessPersonalModule(currentDevSlot, activeModule)) {
      setActiveModule('shared');
    }
  }, [currentDevSlot, activeModule]);

  useEffect(() => {
    setLastSeenDeskNoteTs(loadLastSeenDeskNoteTs(currentDevSlot));
    deskToastInitRef.current = false;
    seenDeskToastIdsRef.current = new Set();
  }, [currentDevSlot]);

  useEffect(() => {
    if (SECONDARY_NAV_ITEMS.some((item) => item.key === activeNav)) {
      setToolsMenuOpen(true);
    }
  }, [activeNav]);

  const incomingDeskNotes = workspace.notes.filter((n) => {
    const parsed = parseDeskNote(n);
    return Boolean(parsed && parsed.targetDev === currentDevSlot && n.authorDev !== currentDevSlot);
  });

  const unreadDeskNoteCount = incomingDeskNotes.filter((n) =>
    lastSeenDeskNoteTs ? n.createdAt > lastSeenDeskNoteTs : true
  ).length;

  const overdueTaskCount = React.useMemo(() => {
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
    let count = 0;
    for (const p of workspace.projects) {
      for (const s of p.stages) {
        if (s.status !== 'done' && s.endDate) {
          const endMs = Date.parse(`${s.endDate.slice(0, 10)}T00:00:00Z`);
          if (Number.isFinite(endMs) && endMs < todayMs) count += 1;
        }
      }
    }
    return count;
  }, [workspace.projects]);

  const handleMarkDeskNotesRead = React.useCallback(() => {
    const nowIso = new Date().toISOString();
    const latestTs = incomingDeskNotes.reduce(
      (max, n) => (n.createdAt > max ? n.createdAt : max),
      nowIso
    );
    setLastSeenDeskNoteTs((prev) => (prev >= latestTs ? prev : latestTs));
    try {
      localStorage.setItem(`${LAST_SEEN_DESK_NOTE_PREFIX}${currentDevSlot}`, latestTs);
    } catch {
      // Ignore storage quota issues
    }
  }, [incomingDeskNotes, currentDevSlot]);

  useEffect(() => {
    if (!user) return;
    if (!deskToastInitRef.current) {
      if (loadingWorkspace) return;
      for (const n of incomingDeskNotes) {
        seenDeskToastIdsRef.current.add(n.id);
      }
      deskToastInitRef.current = true;
      return;
    }
    const newlyArrived = incomingDeskNotes.filter((n) => !seenDeskToastIdsRef.current.has(n.id));
    if (newlyArrived.length > 0) {
      for (const n of newlyArrived) {
        seenDeskToastIdsRef.current.add(n.id);
      }
      const latest = newlyArrived[0];
      const parsed = parseDeskNote(latest);
      const senderName =
        latest.authorDev === 'dev1' ? workspace.settings.dev1Name : workspace.settings.dev2Name;
      showToast(
        `${senderName} masana yeni not bıraktı${parsed?.displayTitle ? `: ${parsed.displayTitle}` : ''}`
      );
    }
  }, [incomingDeskNotes, user, loadingWorkspace, workspace.settings.dev1Name, workspace.settings.dev2Name]);

  useEffect(() => {
    if (!user || !isOnline) return;
    let cancelled = false;
    const syncNotesSilently = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const resp = await authFetch('/api/workspace');
        if (!resp.ok || cancelled) return;
        const data = await resp.json();
        const remoteNotes = data?.snapshot?.notes;
        const remoteActivities = data?.snapshot?.activities;
        if (!cancelled && Array.isArray(remoteNotes)) {
          setWorkspace((prev) => {
            const prevSig = prev.notes.map((n) => `${n.id}:${n.updatedAt ?? ''}`).join('|');
            const nextSig = remoteNotes.map((n: NoteRecord) => `${n.id}:${n.updatedAt ?? ''}`).join('|');
            const prevActs = prev.activities ?? [];
            const nextActs = Array.isArray(remoteActivities) ? remoteActivities : prevActs;
            const prevActSig = prevActs.map((a) => `${a.id}`).join('|');
            const nextActSig = nextActs.map((a: ActivityEntry) => `${a.id}`).join('|');
            if (prevSig === nextSig && prevActSig === nextActSig) return prev;
            return {
              ...prev,
              notes: remoteNotes,
              ...(Array.isArray(remoteActivities) ? { activities: remoteActivities } : {}),
            };
          });
        }
      } catch {
        // Silent background poll
      }
    };
    const timer = window.setInterval(() => {
      void syncNotesSilently();
    }, 18000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [user, isOnline]);

  const fetchCloudWorkspace = async () => {
    setLoadingWorkspace(true);
    setApiError('');
    try {
      const resp = await authFetch('/api/workspace');
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Çalışma alanı yüklenemedi.');
      setWorkspace(data.snapshot);
      const mySlot: DevKey = data.snapshot.workspaceInfo?.myDevSlot ?? 'dev1';
      const cloudPersonalMsgs: PersonalAssistantMessage[] = Array.isArray(
        data.snapshot.personalMessages
      )
        ? data.snapshot.personalMessages
        : [];
      setPersonalChats({
        dev1: mySlot === 'dev1' ? cloudPersonalMsgs : [],
        dev2: mySlot === 'dev2' ? cloudPersonalMsgs : [],
      });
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

  const handleLoginSuccess = async (authedUser: AuthUser) => {
    setApiError('');
    setUser(authedUser);
    setAuthReady(true);
    await fetchCloudWorkspace();
    showToast(`Hoş geldin, ${authedUser.displayName}`);
  };

  const handleProfileUpdated = (updatedUser: AuthUser) => {
    setUser(updatedUser);
    setWorkspace((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        ...(updatedUser.devSlot === 'dev2'
          ? {
              dev2Name: updatedUser.displayName,
              dev2AvatarUrl: updatedUser.avatarUrl,
            }
          : {
              dev1Name: updatedUser.displayName,
              dev1AvatarUrl: updatedUser.avatarUrl,
            }),
      },
      workspaceInfo: prev.workspaceInfo
        ? {
            ...prev.workspaceInfo,
            members: prev.workspaceInfo.members.map((m) =>
              m.userId === updatedUser.id
                ? { ...m, displayName: updatedUser.displayName, avatarUrl: updatedUser.avatarUrl }
                : m
            ),
          }
        : prev.workspaceInfo,
    }));
  };

  const handleSignOut = async () => {
    await logOut();
    setUser(null);
    setWorkspace(loadInitialPreview());
    setPersonalChats(loadPersonalChats());
    setActiveModule('shared');
    setActiveNav('overview');
  };

  const handleNavigate = (section: NavSection) => {
    setActiveModule('shared');
    setActiveNav(section);
    setMobileMenuOpen(false);
  };

  const handleSelectModule = (mod: WorkspaceModule) => {
    if (mod !== 'shared' && !canAccessPersonalModule(currentDevSlot, mod)) {
      showToast('Yalnızca kendi kişisel dijital asistanınıza erişebilirsiniz.');
      return;
    }
    setActiveModule(mod);
    setActiveOfficeZone(null);
    setMobileMenuOpen(false);
  };

  const handleSwitchPreviewDevSlot = (nextSlot: DevKey) => {
    if (user || nextSlot === previewDevSlot) return;
    setPreviewDevSlot(nextSlot);
    setActiveOfficeZone(null);
    if (activeModule !== 'shared') {
      setActiveModule(nextSlot);
    }
    const nextName =
      nextSlot === 'dev1' ? workspace.settings.dev1Name : workspace.settings.dev2Name;
    showToast(`Aktif hesap önizlemesi: ${nextName}`);
  };

  const handleTogglePersonalAssistant = async (enabled: boolean) => {
    if (user) {
      await handleUpdateSettings({ personalAssistantEnabled: enabled });
    } else {
      setPreviewAssistantEnabled((prev) => ({ ...prev, [currentDevSlot]: enabled }));
    }
    showToast(
      enabled
        ? '2. katman kişisel dijital asistan aktif edildi'
        : '2. katman kişisel dijital asistan pasif (kapalı) konuma alındı'
    );
  };

  const actorLabel = user?.displayName || currentDevName;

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

  const handleCreateProject = async (payload: NewProjectPayload): Promise<number | null> => {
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
        return data.project.id as number;
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Proje kaydedilemedi.');
      }
      return null;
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
    return tempId;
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
    if (patch.status === 'done' && existingStage?.status !== 'done') {
      setCelebrationSeq((s) => s + 1);
    }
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
    audioDataUrl?: string;
    audioDurationSec?: number;
    pinned?: boolean;
  }) => {
    const now = new Date().toISOString();
    const normalizedNote =
      note.scope === 'personal'
        ? { ...note, authorDev: currentDevSlot, visibility: 'personal' as VisibilityScope }
        : { ...note, visibility: 'shared' as VisibilityScope };
    const isVoiceNote = Boolean(normalizedNote.audioDataUrl);
    if (user) {
      try {
        const resp = await authFetch('/api/notes', {
          method: 'POST',
          body: JSON.stringify(normalizedNote),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error);
        setWorkspace((prev) => ({ ...prev, notes: [data.note, ...prev.notes] }));
        if (isVoiceNote) showToast('Sesli not kaydedildi');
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
          ...normalizedNote,
          pinned: Boolean(normalizedNote.pinned),
          createdAt: now,
          updatedAt: now,
        },
        ...prev.notes,
      ],
    }));
    if (isVoiceNote) showToast('Sesli not kaydedildi');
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
    const assignee: AssigneeKey = visibility === 'personal' ? currentDevSlot : rem.assignee;
    if (user) {
      try {
        const resp = await authFetch('/api/reminders', {
          method: 'POST',
          body: JSON.stringify({ ...rem, assignee, visibility, stageId: null, completed: false }),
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
        { id: Date.now(), stageId: null, completed: false, ...rem, assignee, visibility },
      ],
    }));
  };

  const handleToggleReminder = async (id: number) => {
    const target = workspace.reminders.find((r) => r.id === id);
    if (!target) return;
    if (!target.completed) {
      setCelebrationSeq((s) => s + 1);
    }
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
    if (completed) {
      setCelebrationSeq((s) => s + 1);
    }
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

  const handleCreateDiagramWithElements = async (
    title: string,
    projectId: number | null,
    elements: CanvasElement[],
    viewState: CanvasViewState
  ): Promise<number | null> => {
    if (user) {
      try {
        const resp = await authFetch('/api/diagrams', {
          method: 'POST',
          body: JSON.stringify({
            title,
            projectId,
            visibility: 'shared',
            description: 'Canlı toplantı ortak diyagram tahtasından kaydedildi',
            elements,
            viewState,
          }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error);
        setWorkspace((prev) => ({ ...prev, diagrams: [data.diagram, ...prev.diagrams] }));
        setActiveDiagramId(data.diagram.id);
        return data.diagram.id as number;
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Diyagram kaydedilemedi.');
        return null;
      }
    }

    const tempId = Date.now();
    setWorkspace((prev) => ({
      ...prev,
      diagrams: [
        {
          id: tempId,
          projectId,
          visibility: 'shared',
          title,
          description: 'Canlı toplantı ortak diyagram tahtasından kaydedildi',
          elements,
          viewState,
          updatedAt: new Date().toISOString(),
        },
        ...prev.diagrams,
      ],
    }));
    setActiveDiagramId(tempId);
    return tempId;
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
    let savedDiagram = data.diagram;
    if (data.persistToClient && auth.currentUser) {
      const saveResp = await authFetch('/api/diagrams', {
        method: 'POST',
        body: JSON.stringify({
          projectId: savedDiagram.projectId,
          visibility: savedDiagram.visibility,
          title: savedDiagram.title,
          description: savedDiagram.description,
          elements: savedDiagram.elements,
          viewState: savedDiagram.viewState,
        }),
      });
      if (saveResp.ok) {
        const savedJson = await saveResp.json();
        if (savedJson?.diagram) savedDiagram = savedJson.diagram;
      }
    }
    setWorkspace((prev) => ({ ...prev, diagrams: [savedDiagram, ...prev.diagrams] }));
    setActiveDiagramId(savedDiagram.id);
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

  const handleAddSharedDeskDoc = async (
    authorDev: DevKey,
    title: string,
    content: string,
    audio?: { audioDataUrl?: string; audioDurationSec?: number }
  ) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    await handleAddNote({
      projectId: null,
      stageId: null,
      authorDev,
      scope: 'shared',
      title: trimmed,
      content: content.trim(),
      audioDataUrl: audio?.audioDataUrl,
      audioDurationSec: audio?.audioDurationSec,
      pinned: false,
    });
    const isVoice = Boolean(audio?.audioDataUrl);
    showToast(isVoice ? 'Sesli not ortak masaya bırakıldı' : 'Ortak belge masaya kaydedildi');
    logActivity({
      entityType: 'desk',
      action: 'created',
      summary: trimmed,
      detail: `${authorDev === 'dev1' ? workspace.settings.dev1Name : workspace.settings.dev2Name} ortak masaya ${
        isVoice ? 'sesli not' : 'belge'
      } bıraktı`,
    });
  };

  const handleLeaveDeskNote = async (
    targetDev: DevKey,
    title: string,
    content: string,
    audio?: { audioDataUrl?: string; audioDurationSec?: number }
  ) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    await handleAddNote({
      projectId: null,
      stageId: null,
      authorDev: currentDevSlot,
      scope: 'shared',
      title: formatDeskNoteTitle(targetDev, trimmed),
      content: content.trim(),
      audioDataUrl: audio?.audioDataUrl,
      audioDurationSec: audio?.audioDurationSec,
      pinned: false,
    });
    const senderName =
      currentDevSlot === 'dev1' ? workspace.settings.dev1Name : workspace.settings.dev2Name;
    const recipientName =
      targetDev === 'dev1' ? workspace.settings.dev1Name : workspace.settings.dev2Name;
    const isVoice = Boolean(audio?.audioDataUrl);
    showToast(
      isVoice
        ? `${recipientName} masasına sesli not bırakıldı`
        : `${recipientName} masasına not bırakıldı`
    );
    logActivity({
      entityType: 'desk',
      action: 'created',
      summary: trimmed,
      detail: `${senderName}, ${recipientName} masasına ${isVoice ? 'sesli not' : 'not'} bıraktı`,
    });
  };

  const handleSendPersonalAssistantMessage = async (
    devKey: DevKey,
    text: string,
    inputMode: 'text' | 'voice' = 'text',
    researchMode: PersonalResearchMode = 'chat',
    attachments: AssistantAttachment[] = []
  ): Promise<PersonalAssistantMessage> => {
    if (!canAccessPersonalModule(currentDevSlot, devKey)) {
      throw new Error('Yalnızca kendi kişisel dijital asistanınıza erişebilirsiniz.');
    }
    if (!personalAssistantEnabled) {
      throw new Error('2. katman kişisel dijital asistan şu an pasif (kapalı). Önce aktif hale getirin.');
    }

    const scope = buildPersonalModuleScope(
      devKey,
      workspace.settings,
      workspace.projects,
      visibleNotes,
      visibleReminders
    );
    const sharedMemory = buildSharedMemoryLayerContext(
      workspace.projects,
      visibleNotes,
      workspace.diagrams,
      workspace.memories
    );
    const sharedDeskCount =
      visibleNotes.filter((n) => n.projectId === null && n.scope !== 'personal').length +
      workspace.diagrams.filter((d) => d.projectId === null).length;

    const userMsg: PersonalAssistantMessage = {
      id: `pmsg-u-${Date.now()}`,
      devKey,
      role: 'user',
      content: text,
      inputMode,
      researchMode,
      attachments: attachments.map((att) => ({
        id: att.id,
        name: att.name,
        mimeType: att.mimeType,
        kind: att.kind,
        sizeBytes: att.sizeBytes,
      })),
      createdAt: new Date().toISOString(),
    };

    const existingHistory = personalChats[devKey].slice(-8).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setPersonalChats((prev) => ({
      ...prev,
      [devKey]: [...prev[devKey], userMsg],
    }));

    const myAssistant = getAssistantProfile(workspace.settings, devKey);
    const payloadBody = JSON.stringify({
      devKey,
      personName: scope.personName,
      personRole: scope.personRole,
      partnerName: scope.partnerName,
      message: text,
      modelId: workspace.settings.activeModelId,
      researchMode,
      assistantEnabled: personalAssistantEnabled,
      assistantProfile: myAssistant,
      history: existingHistory,
      sharedMemory,
      attachments,
      context: {
        personalNotes: scope.personalNotes.slice(0, 12).map((n) => ({
          title: n.title,
          content: n.content.slice(0, 600),
        })),
        personalReminders: scope.personalReminders.slice(0, 12).map((r) => ({
          title: r.title,
          dueDate: r.dueDate,
          completed: r.completed,
        })),
        assignedStages: scope.assignedStages.slice(0, 12).map(({ project, stage }) => ({
          projectTitle: project.title,
          stageTitle: stage.title,
          status: stage.status,
          endDate: stage.endDate,
        })),
        sharedDeskCount,
      },
    });

    const resp = user
      ? await authFetch('/api/assistant/personal-chat', {
          method: 'POST',
          body: payloadBody,
        })
      : await fetch('/api/assistant/personal-chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payloadBody,
        });

    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(data.error || 'Kişisel dijital asistan şu an yanıt veremedi.');
    }

    const assistantMsg: PersonalAssistantMessage = {
      id: `pmsg-a-${Date.now()}`,
      devKey,
      role: 'assistant',
      content: data.reply,
      researchMode: data.researchMode ?? researchMode,
      modelUsed: data.modelUsed,
      actions: Array.isArray(data.actions) ? data.actions : [],
      sources: Array.isArray(data.sources) ? data.sources : [],
      searchQueries: Array.isArray(data.searchQueries) ? data.searchQueries : [],
      researchAngles: Array.isArray(data.researchAngles) ? data.researchAngles : [],
      createdAt: new Date().toISOString(),
    };

    setPersonalChats((prev) => ({
      ...prev,
      [devKey]: [...prev[devKey], assistantMsg],
    }));

    if (auth.currentUser) {
      void savePersonalMessageToFirestore(auth.currentUser, userMsg).catch(() => {});
      void savePersonalMessageToFirestore(auth.currentUser, assistantMsg).catch(() => {});
    }

    return assistantMsg;
  };

  const handleConvertResearchToProject = async (title: string, content: string) => {
    const body = JSON.stringify({
      devKey: currentDevSlot,
      kind: 'project',
      title,
      content,
    });
    const resp = user
      ? await authFetch('/api/assistant/research-to-artifact', { method: 'POST', body })
      : await fetch('/api/assistant/research-to-artifact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
        });
    const data = await resp.json();
    if (!resp.ok || !data?.draft) {
      throw new Error(data?.error || 'Araştırma raporu proje planına dönüştürülemedi.');
    }

    const draft = data.draft as {
      title: string;
      summary: string;
      goal: string;
      category: string;
      primaryPlanName: string;
      primaryPlanRationale: string;
      altPlanName: string;
      altPlanRationale: string;
      stages?: Array<{
        title: string;
        description: string;
        assignee: AssigneeKey;
        startDate: string;
        endDate: string;
        nextStep: string;
      }>;
    };

    const createdProjectId = await handleCreateProject({
      title: draft.title,
      summary: draft.summary,
      goal: draft.goal,
      status: 'planning',
      priority: 'medium',
      leadDev: currentDevSlot,
      category: draft.category || 'Araştırma & Ar-Ge',
      targetDate: getDefaultDueDateIso(21),
      primaryPlanName: draft.primaryPlanName || 'Plan A · Ana Uygulama',
      primaryPlanRationale: draft.primaryPlanRationale || '',
      altPlanName: draft.altPlanName || 'Plan B · Hızlı MVP',
      altPlanRationale: draft.altPlanRationale || '',
    });

    if (createdProjectId && Array.isArray(draft.stages)) {
      for (const stage of draft.stages.slice(0, 5)) {
        await handleAddStage(createdProjectId, {
          title: stage.title,
          description: stage.description,
          planId: null,
          assignee: stage.assignee,
          startDate: stage.startDate,
          endDate: stage.endDate,
          acceptanceCriteria: '',
          nextStep: stage.nextStep,
        });
      }
    }

    setActiveModule('shared');
    setActiveNav('projects');
    if (createdProjectId) setSelectedProjectId(createdProjectId);
    showToast(`Proje planı oluşturuldu: ${draft.title}`);
  };

  const handleConvertResearchToDiagram = async (title: string, content: string) => {
    const body = JSON.stringify({
      devKey: currentDevSlot,
      kind: 'diagram',
      title,
      content,
    });
    const resp = user
      ? await authFetch('/api/assistant/research-to-artifact', { method: 'POST', body })
      : await fetch('/api/assistant/research-to-artifact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
        });
    const data = await resp.json();
    if (!resp.ok || !data?.draft) {
      throw new Error(data?.error || 'Araştırma raporu diyagrama dönüştürülemedi.');
    }

    const draft = data.draft as {
      title: string;
      description: string;
      elements: CanvasElement[];
    };
    const viewState: CanvasViewState = {
      offsetX: 60,
      offsetY: 40,
      zoom: 1,
      gridSnap: true,
      handDrawn: false,
    };

    if (user) {
      const saveResp = await authFetch('/api/diagrams', {
        method: 'POST',
        body: JSON.stringify({
          title: draft.title,
          description: draft.description,
          projectId: null,
          visibility: 'shared',
          elements: draft.elements,
          viewState,
        }),
      });
      const saveData = await saveResp.json();
      if (!saveResp.ok || !saveData?.diagram) {
        throw new Error(saveData?.error || 'Diyagram kaydedilemedi.');
      }
      setWorkspace((prev) => ({ ...prev, diagrams: [saveData.diagram, ...prev.diagrams] }));
      setActiveDiagramId(saveData.diagram.id);
    } else {
      const tempId = Date.now() + 77;
      setWorkspace((prev) => ({
        ...prev,
        diagrams: [
          {
            id: tempId,
            projectId: null,
            visibility: 'shared',
            title: draft.title,
            description: draft.description,
            elements: draft.elements,
            viewState,
            updatedAt: new Date().toISOString(),
          },
          ...prev.diagrams,
        ],
      }));
      setActiveDiagramId(tempId);
    }

    setActiveModule('shared');
    setActiveNav('canvas');
    showToast(`Diyagram oluşturuldu: ${draft.title}`);
  };

  const handleApplyPersonalAction = async (
    devKey: DevKey,
    messageId: string,
    action: PersonalAssistantAction
  ) => {
    if (!canAccessPersonalModule(currentDevSlot, devKey)) return;
    if (action.type === 'add_personal_note') {
      await handleAddNote({
        projectId: null,
        stageId: null,
        authorDev: devKey,
        scope: 'personal',
        title: action.title,
        content: action.content || '',
      });
      showToast('Kişisel masaya not eklendi');
    } else if (action.type === 'add_personal_reminder') {
      await handleAddReminder({
        projectId: null,
        assignee: devKey,
        visibility: 'personal',
        title: action.title,
        dueDate: action.dueDate || '2026-12-23',
      });
      showToast('Kişisel hatırlatma kuruldu');
    } else if (action.type === 'draft_to_shared_desk') {
      await handleAddSharedDeskDoc(devKey, action.title, action.content || '');
    }

    setPersonalChats((prev) => ({
      ...prev,
      [devKey]: prev[devKey].map((m) =>
        m.id === messageId
          ? {
              ...m,
              actions: (m.actions ?? []).map((a) =>
                a.id === action.id ? { ...a, applied: true } : a
              ),
            }
          : m
      ),
    }));
  };

  const handleClearPersonalChat = async (devKey: DevKey) => {
    if (!canAccessPersonalModule(currentDevSlot, devKey)) return;
    setPersonalChats((prev) => ({ ...prev, [devKey]: [] }));
    if (user) {
      await authFetch('/api/assistant/personal-messages', { method: 'DELETE' }).catch(() => {});
    }
    showToast('Kişisel asistan sohbeti temizlendi');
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

  // ===== Live Team Presence & Shared Pomodoro Focus Sync (Server-Authoritative SSE) =====
  useEffect(() => {
    let cancelled = false;
    let reconnectTimer: number | null = null;
    let activeController: AbortController | null = null;
    let retryDelay = 1200;

    const connectStream = async () => {
      if (cancelled) return;
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;

      try {
        const headers: Record<string, string> = { Accept: 'text/event-stream' };
        if (user) {
          const token = await getFreshIdToken();
          if (token) {
            headers.Authorization = `Bearer ${token}`;
          }
        }
        const resp = await fetch(`/api/studio/stream?devKey=${currentDevSlot}`, {
          headers,
          credentials: 'include',
          signal: controller.signal,
        });
        if (!resp.ok || !resp.body) {
          throw new Error(`Stream status ${resp.status}`);
        }
        retryDelay = 1200;
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!cancelled) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const dataLine = frame
              .split('\n')
              .find((l) => l.startsWith('data:'));
            if (!dataLine) continue;
            const rawJson = dataLine.slice(5).trim();
            if (!rawJson) continue;
            try {
              const parsed = JSON.parse(rawJson) as StudioLiveState;
              if (parsed?.presence && parsed?.focus) {
                setStudioLive(parsed);
              }
            } catch {
              // Ignore malformed SSE frame
            }
          }
        }
      } catch {
        // Reconnect cleanly with backoff on transient drop
      }

      if (!cancelled) {
        reconnectTimer = window.setTimeout(() => {
          retryDelay = Math.min(12000, Math.round(retryDelay * 1.6));
          void connectStream();
        }, retryDelay);
      }
    };

    void connectStream();

    return () => {
      cancelled = true;
      activeController?.abort();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    };
  }, [user, currentDevSlot]);

  // React to direct voice/video call state transitions across ALL tabs
  useEffect(() => {
    const call = studioLive.activeCall;
    if (!call) return;
    const key = `${call.callId}:${call.status}`;
    if (handledDirectCallStatusRef.current === key) return;

    const isCaller = call.fromDevKey === currentDevSlot;
    const isCallee = call.toDevKey === currentDevSlot;
    if (!isCaller && !isCallee) return;

    if (call.status === 'accepted') {
      handledDirectCallStatusRef.current = key;
      setActiveModule('shared');
      setActiveNav('call');
      setPendingDirectCall({ callId: call.callId, mode: call.mode });
      showToast(
        call.mode === 'video'
          ? 'Görüntülü arama yanıtlandı — odaya bağlanılıyor.'
          : 'Sesli arama yanıtlandı — odaya bağlanılıyor.'
      );
    } else if (call.status === 'rejected') {
      handledDirectCallStatusRef.current = key;
      if (isCaller) showToast(`${call.toName} aramayı reddetti.`);
    } else if (call.status === 'cancelled') {
      handledDirectCallStatusRef.current = key;
      if (isCallee) showToast(`${call.fromName} aramayı iptal etti.`);
    } else if (call.status === 'missed') {
      handledDirectCallStatusRef.current = key;
      showToast(isCaller ? `${call.toName} aramayı yanıtlamadı.` : `${call.fromName} kişisinden cevapsız arama.`);
    }
  }, [studioLive.activeCall, currentDevSlot]);

  const handleStartDirectCall = React.useCallback(
    async (mode: DirectCallMode) => {
      const fromName = currentDevSlot === 'dev2' ? workspace.settings.dev2Name : workspace.settings.dev1Name;
      const toName = currentDevSlot === 'dev2' ? workspace.settings.dev1Name : workspace.settings.dev2Name;
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
          void Notification.requestPermission().catch(() => {});
        }
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (user) {
          const token = await getFreshIdToken();
          if (token) headers.Authorization = `Bearer ${token}`;
        }
        const resp = await fetch('/api/call/direct/invite', {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ mode, devKey: currentDevSlot, fromName, toName }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          showToast(data.error || 'Arama başlatılamadı.');
          return;
        }
        if (data.studio) setStudioLive(data.studio as StudioLiveState);
        showToast(`${toName} ${mode === 'video' ? 'görüntülü' : 'sesli'} aranıyor...`);
      } catch {
        showToast('Arama bağlantısı kurulamadı.');
      }
    },
    [currentDevSlot, user, workspace.settings.dev1Name, workspace.settings.dev2Name]
  );

  const handleRespondDirectCall = React.useCallback(
    async (call: DirectCallInvite, action: 'accept' | 'reject' | 'cancel') => {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (user) {
          const token = await getFreshIdToken();
          if (token) headers.Authorization = `Bearer ${token}`;
        }
        const resp = await fetch('/api/call/direct/respond', {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ callId: call.callId, action, devKey: currentDevSlot }),
        });
        const data = await resp.json();
        if (resp.ok && data.studio) {
          setStudioLive(data.studio as StudioLiveState);
        }
        if (action === 'accept') {
          handledDirectCallStatusRef.current = `${call.callId}:accepted`;
          setActiveModule('shared');
          setActiveNav('call');
          setPendingDirectCall({ callId: call.callId, mode: call.mode });
        }
      } catch {
        showToast('Arama yanıtı gönderilemedi.');
      }
    },
    [currentDevSlot, user]
  );

  const handleUpdatePresence = React.useCallback(
    async (patch: { status?: DevPresenceStatus; statusText?: string; activeZone?: string }) => {
      setStudioLive((prev) => ({
        ...prev,
        presence: {
          ...prev.presence,
          [currentDevSlot]: {
            ...prev.presence[currentDevSlot],
            status: patch.status ?? prev.presence[currentDevSlot].status,
            statusText:
              patch.statusText !== undefined
                ? patch.statusText.trim().slice(0, 80)
                : prev.presence[currentDevSlot].statusText,
            activeZone: patch.activeZone ?? prev.presence[currentDevSlot].activeZone,
            online: true,
            updatedAt: new Date().toISOString(),
          },
        },
      }));
      try {
        const fetcher = user ? authFetch : fetch;
        const resp = await fetcher('/api/studio/presence', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ devKey: currentDevSlot, ...patch }),
        });
        const data = (await resp.json().catch(() => ({}))) as { studio?: StudioLiveState };
        if (resp.ok && data.studio) {
          setStudioLive(data.studio);
        }
      } catch {
        // Keep optimistic state; SSE reconnect will reconcile
      }
    },
    [user, currentDevSlot]
  );

  const handleMutateFocus = React.useCallback(
    async (
      action: 'start' | 'pause' | 'reset' | 'switch' | 'complete',
      mode?: FocusTimerMode
    ) => {
      if (action === 'complete') {
        setCelebrationSeq((s) => s + 1);
      }
      try {
        const fetcher = user ? authFetch : fetch;
        const resp = await fetcher('/api/studio/focus', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ devKey: currentDevSlot, action, mode }),
        });
        const data = (await resp.json().catch(() => ({}))) as { studio?: StudioLiveState };
        if (resp.ok && data.studio) {
          setStudioLive(data.studio);
        }
      } catch {
        // Non-blocking fallback
      }
    },
    [user, currentDevSlot]
  );

  const openMeetingMode = (
    projectId: number | null = null,
    prefill?: { title?: string; transcript?: string; autoRun?: boolean }
  ) => {
    setMeetingInitialProjectId(projectId);
    setMeetingPrefill({
      title: prefill?.title ?? '',
      transcript: prefill?.transcript ?? '',
      autoRun: Boolean(prefill?.autoRun),
    });
    const currentStatus = studioLive.presence[currentDevSlot].status;
    if (currentStatus !== 'meeting') {
      prevStatusBeforeMeetingRef.current = currentStatus;
      void handleUpdatePresence({ status: 'meeting', statusText: 'Ortak masa toplantısı' });
    }
    setMeetingModalOpen(true);
  };

  const closeMeetingMode = () => {
    setMeetingModalOpen(false);
    setMeetingPrefill({ title: '', transcript: '', autoRun: false });
    if (prevStatusBeforeMeetingRef.current) {
      const restore = prevStatusBeforeMeetingRef.current;
      prevStatusBeforeMeetingRef.current = null;
      void handleUpdatePresence({ status: restore, statusText: '' });
    }
  };

  const handleLiveCallActiveChange = React.useCallback(
    (active: boolean) => {
      setIsInLiveCall(active);
      if (active) {
        void handleUpdatePresence({ status: 'meeting', statusText: 'Canlı iletişim odasında' });
      } else {
        void handleUpdatePresence({ status: 'available', statusText: '' });
      }
    },
    [handleUpdatePresence]
  );

  useEffect(() => {
    let cancelled = false;
    const pollCallStatus = async () => {
      try {
        const res = await authFetch(`/api/call/status?devKey=${currentDevSlot}`);
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { room?: { activeCount?: number } };
        if (typeof data.room?.activeCount === 'number' && !cancelled) {
          setLiveCallParticipantCount(data.room.activeCount);
        }
      } catch {
        // Ignore transient status poll errors
      }
    };
    void pollCallStatus();
    const timer = window.setInterval(pollCallStatus, 12000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [currentDevSlot, isInLiveCall]);

  const handleApplyMeetingExtraction = async (payload: MeetingApplyPayload) => {
    const { extraction, projectId, authorDev, saveSummaryNote, summaryMarkdown, audioDataUrl, audioDurationSec } =
      payload;
    let createdCounts = { note: 0, decisions: 0, actions: 0, diagram: 0, project: 0 };

    // 1. Optional new project creation (if loose meeting proposed one and user checked it)
    let effectiveProjectId = projectId;
    if (!effectiveProjectId && extraction.suggestedProject?.selected) {
      const sp = extraction.suggestedProject;
      await handleCreateProject({
        title: sp.title,
        summary: sp.summary || extraction.summary,
        goal: sp.goal || `${sp.title} projesini hayata geçir.`,
        status: 'planning',
        priority: 'medium',
        leadDev: sp.leadDev,
        category: 'Toplantı Çıkarımı',
        targetDate: getDefaultDueDateIso(21),
        primaryPlanName: 'Ana Plan — Toplantı Taslağı',
        primaryPlanRationale: 'Toplantı akıllı çıkarımından oluşturuldu.',
        altPlanName: '',
        altPlanRationale: '',
      });
      createdCounts.project = 1;
    }

    // 2. Save meeting summary note (with optional attached voice audio)
    if (saveSummaryNote) {
      await handleAddNote({
        projectId: effectiveProjectId,
        stageId: null,
        authorDev,
        scope: effectiveProjectId ? 'project' : 'shared',
        title: extraction.meetingTitle,
        content: summaryMarkdown,
        audioDataUrl: audioDataUrl || '',
        audioDurationSec: audioDurationSec || 0,
        pinned: true,
      });
      createdCounts.note = 1;
    }

    // 3. Save selected decisions to Shared Memory (decisions layer)
    const selectedDecisions = extraction.decisions.filter((d) => d.selected);
    for (const dec of selectedDecisions) {
      await handleAddMemory({
        projectId: effectiveProjectId,
        layer: 'decisions',
        title: dec.title,
        content: dec.detail || `${extraction.meetingTitle} toplantısında alındı.`,
        pinned: false,
      });
      createdCounts.decisions += 1;
    }

    // 4. Save selected actions as Reminders or Project Stages
    const selectedActions = extraction.actions.filter((a) => a.selected);
    const todayIso = getDefaultDueDateIso(0);
    for (const act of selectedActions) {
      if (effectiveProjectId && act.kind === 'stage') {
        await handleAddStage(effectiveProjectId, {
          title: act.title,
          description: `${extraction.meetingTitle} toplantısından çıkarılan iş adımı.`,
          planId: null,
          assignee: act.assignee,
          startDate: todayIso,
          endDate: act.dueDate >= todayIso ? act.dueDate : getDefaultDueDateIso(4),
          acceptanceCriteria: '',
          nextStep: '',
        });
      } else {
        await handleAddReminder({
          projectId: effectiveProjectId,
          assignee: act.assignee,
          visibility: 'shared',
          title: act.title,
          dueDate: act.dueDate,
        });
      }
      createdCounts.actions += 1;
    }

    // 5. Save extracted diagram blueprint onto Canvas
    if (extraction.diagram?.selected && extraction.diagram.nodes.length >= 2) {
      const elements = buildAutoDiagramElements(
        extraction.diagram.nodes,
        extraction.diagram.edges
      );
      const viewState: CanvasViewState = {
        offsetX: 60,
        offsetY: 40,
        zoom: 1,
        gridSnap: true,
        handDrawn: false,
      };
      if (user) {
        const resp = await authFetch('/api/diagrams', {
          method: 'POST',
          body: JSON.stringify({
            title: extraction.diagram.title,
            description: extraction.diagram.summary,
            projectId: effectiveProjectId,
            visibility: 'shared',
            elements,
            viewState,
          }),
        });
        const data = await resp.json().catch(() => ({}));
        if (resp.ok && data.diagram) {
          setWorkspace((prev) => ({ ...prev, diagrams: [data.diagram, ...prev.diagrams] }));
          setActiveDiagramId(data.diagram.id);
          createdCounts.diagram = 1;
        }
      } else {
        const tempId = Date.now() + 99;
        setWorkspace((prev) => ({
          ...prev,
          diagrams: [
            {
              id: tempId,
              projectId: effectiveProjectId,
              visibility: 'shared',
              title: extraction.diagram!.title,
              description: extraction.diagram!.summary,
              elements,
              viewState,
              updatedAt: new Date().toISOString(),
            },
            ...prev.diagrams,
          ],
        }));
        setActiveDiagramId(tempId);
        createdCounts.diagram = 1;
      }
    }

    const parts: string[] = [];
    if (createdCounts.note) parts.push('özet not');
    if (createdCounts.decisions) parts.push(`${createdCounts.decisions} karar`);
    if (createdCounts.actions) parts.push(`${createdCounts.actions} aksiyon`);
    if (createdCounts.diagram) parts.push('1 diyagram');
    if (createdCounts.project) parts.push('1 proje');

    logActivity({
      entityType: 'desk',
      projectId: effectiveProjectId,
      action: 'created',
      summary: extraction.meetingTitle,
      detail: `Toplantı çıkarımı işlendi: ${parts.join(', ')}`,
    });
    showToast(`Toplantı işlendi: ${parts.join(', ')}`);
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
    autoApplyActions: boolean,
    attachments: AssistantAttachment[] = []
  ) => {
    if (!user) {
      throw new Error('Canlı yapay zeka yanıtları için lütfen Google hesabınızla giriş yapın.');
    }
    const ownerName = currentDevSlot === 'dev2' ? workspace.settings.dev2Name : workspace.settings.dev1Name;
    const partnerName = currentDevSlot === 'dev2' ? workspace.settings.dev1Name : workspace.settings.dev2Name;
    const summaryLines = [
      ...workspace.projects.slice(0, 12).map((p) => `- Proje: ${p.title} [${p.status}] ${p.goal ? `— ${p.goal.slice(0, 120)}` : ''}`),
      ...workspace.memories.slice(0, 10).map((m) => `- Hafıza (${m.layer}): ${m.title}: ${m.content.slice(0, 160)}`),
    ];
    const historyText = workspace.messages
      .slice(-8)
      .map((m) => `${m.role === 'user' ? 'Geliştirici' : 'Asistan'}: ${m.content.slice(0, 500)}`)
      .join('\n');

    const resp = await authFetch('/api/assistant/chat', {
      method: 'POST',
      body: JSON.stringify({
        message,
        projectId,
        inputMode,
        modelId: workspace.settings.activeModelId,
        autoApplyActions,
        attachments,
        workspaceContext: {
          ownerName,
          partnerName,
          persona: workspace.settings.assistantPersona,
          summaryText: summaryLines.join('\n'),
          historyText,
        },
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(data.error || 'Asistan yanıt veremedi.');
    }
    let persistedMemory = data.createdMemory;
    if (auth.currentUser) {
      void saveAssistantMessageToFirestore(auth.currentUser, data.userMessage).catch(() => {});
      void saveAssistantMessageToFirestore(auth.currentUser, data.assistantMessage).catch(() => {});
      if (data.createdMemory) {
        try {
          const mResp = await authFetch('/api/memories', {
            method: 'POST',
            body: JSON.stringify({
              projectId: data.createdMemory.projectId,
              layer: data.createdMemory.layer,
              title: data.createdMemory.title,
              content: data.createdMemory.content,
              pinned: false,
            }),
          });
          if (mResp.ok) {
            const mJson = await mResp.json();
            if (mJson?.memory) persistedMemory = mJson.memory;
          }
        } catch {
          // Ignore optional memory persistence error
        }
      }
    }
    setWorkspace((prev) => {
      let next: WorkspaceSnapshot = {
        ...prev,
        messages: [...prev.messages, data.userMessage, data.assistantMessage],
        memories: persistedMemory ? [persistedMemory, ...prev.memories] : prev.memories,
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

  const handleRenameWorkspace = async (name: string) => {
    const resp = await authFetch('/api/workspace/name', {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Çalışma alanı adı güncellenemedi.');
    setWorkspace((prev) =>
      prev.workspaceInfo
        ? { ...prev, workspaceInfo: { ...prev.workspaceInfo, name: data.workspaceInfo?.name || data.name || name } }
        : prev
    );
  };

  const handleClearDemoData = async () => {
    const resp = await authFetch('/api/workspace/clear-demo-data', {
      method: 'POST',
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.status === 409 && data?.workspace) {
      setWorkspace(data.workspace as WorkspaceSnapshot);
      showToast('Demo verileri zaten temizlendi.');
      return;
    }
    if (!resp.ok) {
      throw new Error(data?.error || 'Demo verileri temizlenemedi.');
    }
    const nextSnapshot = data.workspace as WorkspaceSnapshot;
    setWorkspace(nextSnapshot);
    setLastReadActivityTs(new Date().toISOString());
    setSelectedProjectId(null);
    setActiveDiagramId(null);
    setPersonalChats({ dev1: [], dev2: [] });
    try {
      localStorage.removeItem(PERSONAL_CHATS_KEY);
      localStorage.removeItem(PREVIEW_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    showToast('Tüm demo verileri kalıcı olarak temizlendi.');
  };

  const activeNavLabel =
    activeModule === 'dev1'
      ? `${workspace.settings.dev1Name} Modülü`
      : activeModule === 'dev2'
        ? `${workspace.settings.dev2Name} Modülü`
        : NAV_ITEMS.find((i) => i.key === activeNav)?.label ?? 'Ofis & Ortak Masa';

  const moduleEntries: Array<{
    key: WorkspaceModule;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    privateBadge?: boolean;
  }> = [
    {
      key: 'shared',
      title: 'Ortak Stüdyo',
      subtitle: 'Ofis, Masa & Projeler',
      icon: FolderKanban,
    },
    {
      key: currentDevSlot,
      title: currentDevName,
      subtitle: personalAssistantEnabled
        ? 'Kişisel Asistan · Aktif'
        : 'Kişisel Asistan · Pasif',
      icon: Bot,
      privateBadge: true,
    },
  ];

  const SidebarContent = (
    <div className="flex h-full flex-col bg-[var(--surface)]">
      <div className="flex h-[60px] items-center justify-between px-4 border-b border-[var(--line)]">
        <NexusLogo size={30} showWordmark subtitle="STUDIO OS" />
        <button
          type="button"
          aria-label="Sol menüyü gizle"
          title="Sol menüyü gizle (⌘\)"
          onClick={handleToggleSidebar}
          className="hidden lg:inline-flex pro-icon-btn w-8 h-8"
        >
          <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Menüyü kapat"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden pro-icon-btn w-8 h-8"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Private-isolated Module Switcher: Shared Studio + Active User's Own Personal Assistant ONLY */}
      <div className="px-3 pt-3.5 pb-3 border-b border-[var(--line)] space-y-1.5" aria-label="Çalışma Modülleri">
        <div className="px-2 text-[10px] font-mono uppercase tracking-wider text-[var(--muted)]">
          Çalışma Modülleri
        </div>
        {moduleEntries.map(({ key, title, subtitle, icon: Icon, privateBadge }) => {
          const selected = activeModule === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={selected}
              onClick={() => handleSelectModule(key)}
              className={`w-full flex items-center gap-2.5 rounded-[12px] px-2.5 py-2 text-left transition-colors ${
                selected
                  ? 'bg-[var(--ink)] text-[var(--bg)] shadow-sm'
                  : 'bg-[var(--bg)]/60 text-[var(--ink)] hover:bg-[var(--surface-2)] border border-[var(--line)]'
              }`}
            >
              <div
                className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 ${
                  selected ? 'bg-[var(--wood)] text-[#232840]' : 'bg-[var(--surface-2)] text-[var(--accent)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold truncate">{title}</span>
                  {privateBadge && (
                    <Lock
                      className={`h-3 w-3 shrink-0 ${
                        selected ? 'text-[var(--wood)]' : 'text-[var(--muted)]'
                      }`}
                      aria-label="Yalnızca size özel"
                    />
                  )}
                </div>
                <div
                  className={`text-[10px] truncate ${
                    selected ? 'text-[var(--bg)]/75' : 'text-[var(--muted)]'
                  }`}
                >
                  {subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1" aria-label="Ana menü">
        {activeModule === 'shared' ? (
          <>
            {PRIMARY_NAV_ITEMS.map(({ key, label, icon: Icon }) => {
              const isActive = activeNav === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => handleNavigate(key)}
                  className={`relative w-full flex items-center gap-3 rounded-[11px] px-3 py-2.5 text-[13.5px] transition-colors whitespace-nowrap shrink-0 ${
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
                  {key === 'overview' && unreadDeskNoteCount > 0 && (
                    <span
                      className="ml-auto inline-flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-white tabular-nums leading-none"
                      aria-label={`${unreadDeskNoteCount} okunmamış masa notu`}
                    >
                      {unreadDeskNoteCount}
                    </span>
                  )}
                  {key === 'projects' && overdueTaskCount > 0 && (
                    <span
                      className="ml-auto inline-flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-[#c4493b]/15 px-1 text-[10px] font-bold text-[#9e3529] dark:bg-[#e47b6e]/20 dark:text-[#eb958a] tabular-nums leading-none"
                      aria-label={`${overdueTaskCount} geciken görev`}
                    >
                      {overdueTaskCount}
                    </span>
                  )}
                </button>
              );
            })}

            <div className="pt-3 mt-2 border-t border-[var(--line)]">
              <button
                type="button"
                aria-expanded={toolsMenuOpen}
                onClick={() => setToolsMenuOpen((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-1.5 text-[10.5px] font-mono uppercase tracking-wider text-[var(--muted)] hover:text-[var(--ink)] transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <span>Araçlar</span>
                  {!toolsMenuOpen && (isInLiveCall || liveCallParticipantCount > 0) && (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
                  )}
                </span>
                {toolsMenuOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>

              {toolsMenuOpen && (
                <div className="mt-1 space-y-0.5">
                  {SECONDARY_NAV_ITEMS.map(({ key, label, icon: Icon }) => {
                    const isActive = activeNav === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-current={isActive ? 'page' : undefined}
                        onClick={() => handleNavigate(key)}
                        className={`relative w-full flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13px] transition-colors whitespace-nowrap shrink-0 ${
                          isActive
                            ? 'bg-[var(--surface-2)] text-[var(--ink)] font-semibold'
                            : 'text-[var(--muted)] font-medium hover:bg-[var(--surface-2)]/60 hover:text-[var(--ink)]'
                        }`}
                      >
                        {isActive && (
                          <span
                            className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-[var(--accent)]"
                            aria-hidden="true"
                          />
                        )}
                        <Icon
                          className={`h-4 w-4 shrink-0 ${isActive ? 'text-[var(--accent)]' : ''}`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{label}</span>
                        {key === 'call' && (isInLiveCall || liveCallParticipantCount > 0) && (
                          <span className="ml-auto inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-300">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            {Math.max(liveCallParticipantCount, isInLiveCall ? 1 : 0)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3.5 space-y-2.5">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--accent)]">
              Bağımsız Kişisel Alan
            </div>
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              {activeModule === 'dev1' ? workspace.settings.dev1Name : workspace.settings.dev2Name} için özel LLM dijital asistan, kişisel notlar ve hatırlatma uyarısı bu modülde ayrı tutulur.
            </p>
            <button
              type="button"
              onClick={() => handleSelectModule('shared')}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-2)] transition-colors"
            >
              Ortak Ofise Geç
            </button>
          </div>
        )}
      </nav>

      <div className="border-t border-[var(--line)] p-4 space-y-3">
        <PWAInstallButton compact />

        {user && (
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => handleNavigate('settings')}
              className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-85 transition-opacity"
              title="Profil ve güvenlik ayarları"
            >
              <AvatarImage
                src={
                  user.avatarUrl ||
                  (currentDevSlot === 'dev2'
                    ? workspace.settings.dev2AvatarUrl || AVATAR_DEV2
                    : workspace.settings.dev1AvatarUrl || AVATAR_DEV1)
                }
                alt={user.displayName}
                fallbackText={user.displayName}
                sizeClass="h-8 w-8"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--ink)] truncate">
                  {user.displayName}
                </div>
                <div className="text-[11px] font-mono text-[var(--muted)] truncate">
                  @{user.username}
                </div>
              </div>
            </button>
            <button
              type="button"
              aria-label="Çıkış yap"
              title="Çıkış yap"
              onClick={handleSignOut}
              className="pro-icon-btn w-8 h-8 shrink-0"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (!authReady) {
    return (
      <div className="min-h-screen w-full bg-[var(--bg)] text-[var(--ink)] flex flex-col items-center justify-center gap-4 px-4">
        <NexusLogo size={38} />
        <p className="text-xs font-mono text-[var(--muted)]">Oturum kontrol ediliyor...</p>
      </div>
    );
  }

  const AppUpdatedBanner = updatedNotice ? (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-[max(0.85rem,env(safe-area-inset-top,0px))] left-1/2 -translate-x-1/2 z-[120] max-w-[calc(100vw-2rem)] flex items-center gap-3 rounded-2xl border border-[var(--accent)]/50 bg-[var(--surface)]/95 backdrop-blur-md px-4 py-2.5 shadow-xl text-sm text-[var(--ink)]"
    >
      <Sparkles className="h-4 w-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
      <div className="min-w-0 leading-snug">
        <span className="font-semibold">
          {updatedNotice.reason === 'manual_reset'
            ? 'Önbellek sıfırlandı ve uygulama yenilendi'
            : 'Uygulama güncellendi'}
        </span>
        <span className="ml-2 font-mono text-xs text-[var(--accent)] tabular-nums">
          v{updatedNotice.version}
        </span>
      </div>
      <button
        type="button"
        onClick={dismissUpdatedNotice}
        aria-label="Güncelleme bildirimini kapat"
        className="ml-1 inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)] shrink-0"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  ) : null;

  const updateDialogElement = (
    <AppUpdateDialog
      update={pendingUpdate}
      isUpdating={isUpdating}
      onConfirm={() => {
        void confirmUpdateAndReset();
      }}
    />
  );

  if (!user) {
    return (
      <>
        {AppUpdatedBanner}
        {updateDialogElement}
        <LoginScreen onAuthenticated={handleLoginSuccess} />
      </>
    );
  }

  return (
    <div className="min-h-screen flex bg-[var(--bg)] text-[var(--ink)]">
      <a href="#main-content" className="pro-skip">İçeriğe geç</a>

      {!sidebarCollapsed && (
        <aside className="hidden lg:block w-[248px] shrink-0 border-r border-[var(--line)] bg-[var(--surface)] sticky top-0 h-screen">
          {SidebarContent}
        </aside>
      )}

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#161a2b]/50 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-[272px] max-w-[85vw] bg-[var(--surface)] border-r border-[var(--line)] h-full pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] shadow-2xl">
            {SidebarContent}
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        {headerCollapsed && !(activeModule === 'shared' && activeNav === 'call') && (
          <div
            className="fixed top-0 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1 rounded-b-[12px] border border-t-0 border-[var(--line)] bg-[var(--surface)]/95 backdrop-blur-sm px-2 py-1 shadow-sm"
            role="toolbar"
            aria-label="Arayüz çubuk kontrolleri"
          >
            <button
              type="button"
              onClick={handleToggleSidebar}
              aria-label={sidebarCollapsed ? 'Sol menüyü göster' : 'Sol menüyü gizle'}
              title={sidebarCollapsed ? 'Sol menüyü göster (⌘\\)' : 'Sol menüyü gizle (⌘\\)'}
              className={`hidden lg:inline-flex items-center gap-1 rounded-[8px] px-2 py-1 text-[11px] font-medium transition-colors ${
                !sidebarCollapsed
                  ? 'bg-[var(--surface-2)] text-[var(--ink)]'
                  : 'text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)]'
              }`}
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Sol Menü</span>
            </button>
            <button
              type="button"
              onClick={handleToggleHeader}
              aria-label="Üst çubuğu göster"
              title="Üst çubuğu göster"
              className="inline-flex items-center gap-1 rounded-[8px] px-2 py-1 text-[11px] font-medium text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)] transition-colors"
            >
              <PanelTopOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Üst Çubuk</span>
            </button>
            {sidebarCollapsed && (
              <button
                type="button"
                onClick={handleToggleCleanChrome}
                aria-label="Tüm menüleri göster"
                title="Tüm menüleri göster (Shift+F)"
                className="hidden lg:inline-flex items-center gap-1 rounded-[8px] bg-[var(--ink)] text-[var(--bg)] px-2 py-1 text-[11px] font-semibold transition-colors"
              >
                <Minimize2 className="h-3 w-3" aria-hidden="true" />
                <span>Normal</span>
              </button>
            )}
          </div>
        )}

        {!headerCollapsed && (
          <header className="pro-header flex items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6 lg:px-8">
            <div
              className="pro-progress-bar"
              style={{ transform: `scaleX(${scrollProgress})` }}
              aria-hidden="true"
            />
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              <button
                type="button"
                aria-label="Navigasyon menüsünü aç"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden pro-icon-btn w-8 h-8 sm:w-9 sm:h-9 shrink-0"
              >
                <Menu className="h-4 w-4 sm:h-5 sm:w-5" />
              </button>
              {sidebarCollapsed && (
                <button
                  type="button"
                  aria-label="Sol menüyü göster"
                  title="Sol menüyü göster (⌘\)"
                  onClick={handleToggleSidebar}
                  className="hidden lg:inline-flex pro-icon-btn w-8 h-8 shrink-0"
                >
                  <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="font-head font-bold tracking-[0.04em] uppercase text-[var(--muted)] hidden sm:inline whitespace-nowrap shrink-0 text-[13px]">
                  Nexus
                </span>
                <span className="text-[var(--accent)] hidden sm:inline" aria-hidden="true">/</span>
                <span className="font-head font-bold text-[14px] sm:text-[15px] text-[var(--ink)] truncate whitespace-nowrap">
                  {activeNavLabel}
                </span>
              </div>
            </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <StudioPresenceFocusBar
              studioLive={studioLive}
              settings={workspace.settings}
              currentDevSlot={currentDevSlot}
              onUpdatePresence={(patch) => {
                void handleUpdatePresence(patch);
              }}
              onMutateFocus={(action, mode) => {
                void handleMutateFocus(action, mode);
              }}
              onAmbientChange={setActiveAmbientSound}
            />
            <div className="inline-flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  void handleStartDirectCall('audio');
                }}
                title={`${currentDevSlot === 'dev2' ? workspace.settings.dev1Name : workspace.settings.dev2Name} kişisini sesli ara`}
                aria-label="Sesli arama başlat"
                className="inline-flex items-center justify-center rounded-[10px] border border-[var(--line)] bg-[var(--surface)] w-8 h-8 sm:w-9 sm:h-9 text-emerald-600 dark:text-emerald-400 hover:border-emerald-500 hover:bg-emerald-500/10 transition-colors shrink-0"
              >
                <Phone className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  void handleStartDirectCall('video');
                }}
                title={`${currentDevSlot === 'dev2' ? workspace.settings.dev1Name : workspace.settings.dev2Name} kişisini görüntülü ara`}
                aria-label="Görüntülü arama başlat"
                className="inline-flex items-center justify-center rounded-[10px] border border-[var(--line)] bg-[var(--surface)] w-8 h-8 sm:w-9 sm:h-9 text-[var(--accent)] hover:border-[var(--accent)] hover:bg-[var(--accent)]/10 transition-colors shrink-0"
              >
                <Video className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveModule('shared');
                  handleNavigate('call');
                }}
                aria-label="Canlı toplantı odasını aç"
                className={`relative inline-flex items-center justify-center gap-1.5 rounded-[10px] border w-8 h-8 sm:w-auto sm:h-9 sm:px-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeNav === 'call' || isInLiveCall
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink-2)] hover:border-emerald-500 hover:text-emerald-600'
                }`}
              >
                <Video className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                <span className="hidden md:inline">Toplantı</span>
                {(isInLiveCall || liveCallParticipantCount > 0) && (
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
                )}
              </button>
            </div>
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
              aria-label="Üst çubuğu gizle"
              title="Üst çubuğu gizle (Shift+F ile tam odak)"
              onClick={handleToggleHeader}
              className="pro-icon-btn w-8 h-8 sm:w-9 sm:h-9 hidden sm:inline-flex"
            >
              <PanelTopClose className="h-4 w-4" aria-hidden="true" />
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
        )}

        {!(
          activeModule === 'shared' &&
          ((activeNav === 'overview' && overviewMode === 'office3d') || activeNav === 'call')
        ) && <PixelBanner />}

        <main
          id="main-content"
          className={`flex-1 w-full mx-auto ${
            activeModule === 'shared' && activeNav === 'call'
              ? `px-2.5 pt-2.5 pb-[calc(5.75rem+env(safe-area-inset-bottom,0px))] sm:px-4 lg:px-5 lg:pb-2.5 ${sidebarCollapsed ? 'max-w-none' : 'max-w-[1440px]'}`
              : activeModule === 'shared' && activeNav === 'overview' && overviewMode === 'office3d'
              ? `px-2.5 py-2.5 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] lg:pb-8 sm:px-5 lg:px-6 ${sidebarCollapsed ? 'max-w-none' : 'max-w-[1440px]'}`
              : 'px-3.5 py-5 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] lg:pb-8 sm:py-8 sm:px-7 lg:px-10 max-w-[1180px]'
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
          ) : activeModule === currentDevSlot ? (
            <PersonalModuleView
              devKey={currentDevSlot}
              isAuthenticated={Boolean(user)}
              projects={workspace.projects}
              notes={visibleNotes}
              reminders={visibleReminders}
              diagrams={workspace.diagrams}
              memories={workspace.memories}
              settings={workspace.settings}
              messages={personalChats[currentDevSlot]}
              assistantEnabled={personalAssistantEnabled}
              onToggleAssistantEnabled={handleTogglePersonalAssistant}
              onChangeVoice={(voice) => handleUpdateSettings({ activeVoice: voice })}
              onUpdateAssistantProfile={(targetKey, prof) => {
                void handleUpdateSettings(
                  targetKey === 'dev2' ? { dev2Assistant: prof } : { dev1Assistant: prof }
                );
                showToast(`${prof.name} kimlik ve karakter ayarları kaydedildi.`);
              }}
              sharedDeskCount={
                visibleNotes.filter((n) => n.projectId === null && n.scope !== 'personal').length +
                workspace.diagrams.filter((d) => d.projectId === null).length
              }
              onSendMessage={handleSendPersonalAssistantMessage}
              onClearHistory={handleClearPersonalChat}
              onApplyAction={handleApplyPersonalAction}
              onConvertResearchToProject={handleConvertResearchToProject}
              onConvertResearchToDiagram={handleConvertResearchToDiagram}
              onAddPersonalNote={(authorDev, title, content, audio) =>
                handleAddNote({
                  projectId: null,
                  stageId: null,
                  authorDev,
                  scope: 'personal',
                  title,
                  content,
                  audioDataUrl: audio?.audioDataUrl,
                  audioDurationSec: audio?.audioDurationSec,
                })
              }
              onUpdateNote={handleUpdateNote}
              onDeleteNote={handleDeleteNote}
              onAddPersonalReminder={handleAddReminder}
              onToggleReminder={handleToggleReminderById}
              onDeleteReminder={handleDeleteReminder}
              onUpdateStageStatus={(stageId, projectId, status) =>
                handleUpdateStage(stageId, projectId, { status }, 'Durum güncellendi')
              }
              onOpenProjectInShared={(projectId) => {
                setSelectedProjectId(projectId);
                setActiveModule('shared');
                setActiveNav('projects');
              }}
              onBackToSharedOffice={() => {
                setActiveModule('shared');
                setActiveNav('overview');
              }}
            />
          ) : (
            <>
              {activeNav === 'overview' && (
                <>
                  {overviewMode === 'office3d' ? (
                    <OfficeScene3D
                      projects={workspace.projects}
                      notes={visibleNotes}
                      diagrams={workspace.diagrams}
                      reminders={visibleReminders}
                      settings={workspace.settings}
                      currentDevSlot={currentDevSlot}
                      unreadDeskNoteCount={unreadDeskNoteCount}
                      activeZone={activeOfficeZone}
                      studioLive={studioLive}
                      activeAmbientSound={activeAmbientSound}
                      celebrationSeq={celebrationSeq}
                      isMobile={!isDesktop}
                      onSelectZone={(z) => setActiveOfficeZone(z)}
                      onSwitchToClassic={() => setAndSaveOverviewMode('classic')}
                      onOpenMeetingMode={() => {
                        setActiveModule('shared');
                        handleNavigate('call');
                      }}
                    />
                  ) : isDesktop ? (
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
                        notes={visibleNotes}
                        diagrams={workspace.diagrams}
                        reminders={visibleReminders}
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
                  ) : (
                    <MobileDeskView
                      projects={workspace.projects}
                      notes={visibleNotes}
                      diagrams={workspace.diagrams}
                      reminders={visibleReminders}
                      settings={workspace.settings}
                      currentDevSlot={currentDevSlot}
                      personalAssistantEnabled={personalAssistantEnabled}
                      onOpenZone={(z) => setActiveOfficeZone(z)}
                      onOpenPersonalModule={(devKey) => handleSelectModule(devKey)}
                      onDropQuickDeskNote={handleDropQuickDeskNote}
                      onStartBlankDeskDiagram={handleStartBlankDeskDiagram}
                      onSwitchTo3DOffice={() => setAndSaveOverviewMode('office3d')}
                      onToggleReminder={handleToggleReminderById}
                      onUpdateStageStatus={(stageId, projectId, status) =>
                        handleUpdateStage(stageId, projectId, { status }, 'Durum güncellendi')
                      }
                    />
                  )}
                </>
              )}

              {activeNav === 'projects' && (
                <ProjectsView
                  isAuthenticated={Boolean(user)}
                  currentDevSlot={currentDevSlot}
                  projects={workspace.projects}
                  notes={visibleNotes}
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

              {activeNav === 'notes' && (
                <NotesRemindersView
                  isAuthenticated={Boolean(user)}
                  currentDevSlot={currentDevSlot}
                  notes={visibleNotes}
                  reminders={visibleReminders}
                  projects={workspace.projects}
                  settings={workspace.settings}
                  onAddNote={handleAddNote}
                  onUpdateNote={handleUpdateNote}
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
                  onRequireSignIn={() => { void handleSignOut(); }}
                />
              )}

              {activeNav === 'call' && (
                <LiveCallRoomView
                  isAuthenticated={Boolean(user)}
                  currentDevSlot={currentDevSlot}
                  settings={workspace.settings}
                  projects={workspace.projects}
                  personalNotes={visibleNotes}
                  sharedContextSummary={buildSharedMemoryLayerContext(
                    workspace.projects,
                    visibleNotes,
                    workspace.diagrams,
                    workspace.memories
                  )
                    .sharedProjects.slice(0, 6)
                    .map((p) => `- ${p.title} [${p.status}]${p.goal ? `: ${p.goal}` : ''}`)
                    .join('\n')}
                  personalAssistantEnabled={personalAssistantEnabled}
                  sidebarCollapsed={sidebarCollapsed}
                  headerCollapsed={headerCollapsed}
                  onToggleSidebar={handleToggleSidebar}
                  onToggleHeader={handleToggleHeader}
                  onToggleCleanChrome={handleToggleCleanChrome}
                  onCallActiveChange={handleLiveCallActiveChange}
                  onSaveNote={(payload) => handleAddNote(payload)}
                  onAddReminder={(payload) => handleAddReminder(payload)}
                  onOpenMeetingExtraction={(projectId, prefill) => openMeetingMode(projectId, prefill)}
                  pendingDirectCall={pendingDirectCall}
                  onPendingDirectCallConsumed={() => setPendingDirectCall(null)}
                  onStartDirectCall={(mode) => {
                    void handleStartDirectCall(mode);
                  }}
                  partnerOnline={Boolean(studioLive.presence[currentDevSlot === 'dev2' ? 'dev1' : 'dev2']?.online)}
                  diagrams={workspace.diagrams}
                  onSaveDiagram={handleSaveDiagram}
                  onCreateDiagramWithElements={handleCreateDiagramWithElements}
                  onToast={showToast}
                />
              )}

              {activeNav === 'assistant' && (
                <AssistantView
                  isAuthenticated={Boolean(user)}
                  currentDevSlot={currentDevSlot}
                  messages={workspace.messages}
                  memories={workspace.memories}
                  projects={workspace.projects}
                  models={workspace.models}
                  settings={workspace.settings}
                  sharedContextSummary={buildSharedMemoryLayerContext(
                    workspace.projects,
                    visibleNotes,
                    workspace.diagrams,
                    workspace.memories
                  )
                    .sharedProjects.slice(0, 6)
                    .map((p) => `- ${p.title} [${p.status}]${p.goal ? `: ${p.goal}` : ''}`)
                    .join('\n')}
                  onRequireSignIn={() => { void handleSignOut(); }}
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

              {activeNav === 'google' && (
                <GoogleWorkspaceView
                  currentDevSlot={currentDevSlot}
                  notes={visibleNotes}
                  onSaveNote={(payload) => handleAddNote(payload)}
                  onAddReminder={(payload) => handleAddReminder(payload)}
                  onOpenCallRoom={() => handleNavigate('call')}
                  onToast={showToast}
                />
              )}

              {activeNav === 'settings' && (
                <SettingsView
                  isAuthenticated={Boolean(user)}
                  currentUser={user}
                  currentDevSlot={currentDevSlot}
                  workspaceInfo={workspace.workspaceInfo}
                  settings={workspace.settings}
                  personalAssistantEnabled={personalAssistantEnabled}
                  providers={workspace.providers}
                  models={workspace.models}
                  onProfileUpdated={handleProfileUpdated}
                  onSignOut={handleSignOut}
                  onUpdateSettings={handleUpdateSettings}
                  onTogglePersonalAssistant={handleTogglePersonalAssistant}
                  onRenameWorkspace={handleRenameWorkspace}
                  onClearDemoData={handleClearDemoData}
                  appVersion={currentVersion}
                  checkingUpdate={checkingUpdate}
                  onCheckForUpdate={async () => {
                    const status = await checkForUpdate(true);
                    if (status === 'latest') {
                      showToast(`Uygulama güncel · v${currentVersion}`);
                    } else if (status === 'offline') {
                      showToast('Çevrimdışı olduğu için güncelleme kontrol edilemedi.');
                    }
                    return status;
                  }}
                  onResetCache={forceResetCacheAndReload}
                  onAddProvider={handleAddProvider}
                  onDeleteProvider={handleDeleteProvider}
                  onAddModel={handleAddModel}
                  onDeleteModel={handleDeleteModel}
                />
              )}
            </>
          )}
        </main>

        {!(activeModule === 'shared' && activeNav === 'call' && headerCollapsed) && (
        <footer
          className={`${
            activeModule === 'shared' && activeNav === 'call'
              ? 'mt-4 py-3.5 max-w-[1440px]'
              : 'mt-10 sm:mt-16 py-5 sm:py-6 max-w-[1180px]'
          } pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] lg:pb-6 border-t border-[var(--line)] px-4 sm:px-7 lg:px-10 w-full mx-auto flex flex-wrap items-center justify-between gap-3 sm:gap-4 text-[13px] sm:text-[13.5px] text-[var(--muted)]`}
        >
          <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1">
            <span className="font-head font-semibold tracking-wide text-[var(--ink-2)]">© 2026 NEXUS</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[11.5px] text-[var(--muted)] tabular-nums">v{currentVersion}</span>
            <span aria-hidden="true">·</span>
            <span className="font-hand text-[20px] sm:text-[22px] text-[var(--accent)] leading-none" style={{ transform: 'rotate(-2deg)', display: 'inline-block' }}>
              birlikte üretiyoruz — {workspace.settings.dev1Name} &amp; {workspace.settings.dev2Name}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-[12px]">Kısayollar: ⌘K · ⌘\ · Shift+F · M · P · N · C · T · A · D</span>
            <button
              type="button"
              onClick={() =>
                handleUpdateSettings({ theme: workspace.settings.theme === 'light' ? 'dark' : 'light' })
              }
              className="pro-icon-btn w-9 h-9 sm:w-8 sm:h-8"
              aria-label={workspace.settings.theme === 'light' ? 'Koyu temaya geç' : 'Açık temaya geç'}
            >
              {workspace.settings.theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
          </div>
        </footer>
        )}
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
        notes={visibleNotes}
        reminders={visibleReminders}
        diagrams={workspace.diagrams}
        memories={workspace.memories}
        theme={workspace.settings.theme}
        onClose={() => setPaletteOpen(false)}
        onNavigate={(nav) => {
          setActiveModule('shared');
          handleNavigate(nav);
        }}
        onOpenPersonalModule={() => handleSelectModule(currentDevSlot)}
        onOpenProject={(projectId) => {
          setActiveModule('shared');
          setSelectedProjectId(projectId);
          setActiveNav('projects');
        }}
        onOpenDiagram={(diagramId) => {
          setActiveModule('shared');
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
        reminders={visibleReminders}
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
        isAuthenticated={Boolean(user)}
        projects={workspace.projects}
        notes={visibleNotes}
        diagrams={workspace.diagrams}
        reminders={visibleReminders}
        settings={workspace.settings}
        currentDevSlot={currentDevSlot}
        personalAssistantEnabled={personalAssistantEnabled}
        rescuingProjectId={rescuingProjectId}
        onClose={() => setActiveOfficeZone(null)}
        onNavigate={handleNavigate}
        onOpenProject={(projectId) => {
          setSelectedProjectId(projectId);
          setActiveModule('shared');
          setActiveNav('projects');
        }}
        onOpenDiagram={(diagramId) => {
          setActiveDiagramId(diagramId);
          setActiveModule('shared');
          setActiveNav('canvas');
        }}
        onNewProject={() => setNewProjectOpen(true)}
        onDropQuickDeskNote={handleDropQuickDeskNote}
        onAddSharedDeskDoc={handleAddSharedDeskDoc}
        onUpdateNote={handleUpdateNote}
        onStartBlankDeskDiagram={handleStartBlankDeskDiagram}
        onAddPersonalNote={(authorDev, title, content, audio) =>
          handleAddNote({
            projectId: null,
            stageId: null,
            authorDev,
            scope: 'personal',
            title,
            content,
            audioDataUrl: audio?.audioDataUrl,
            audioDurationSec: audio?.audioDurationSec,
          })
        }
        onLeaveDeskNote={handleLeaveDeskNote}
        onOpenPersonalModule={(devKey) => handleSelectModule(devKey)}
        onPromoteNoteToProject={handlePromoteNoteToProject}
        onAttachNoteToProject={handleAttachNoteToProject}
        onDeleteNote={handleDeleteNote}
        onPromoteDiagramToProject={handlePromoteDiagramToProject}
        onAttachDiagramToProject={handleAttachDiagramToProject}
        onDeleteDiagram={handleDeleteDiagram}
        onUpdateStageStatus={(stageId, projectId, status) =>
          handleUpdateStage(stageId, projectId, { status }, `Durum güncellendi`)
        }
        onToggleReminder={handleToggleReminderById}
        onAddReminder={handleAddReminder}
        onRescueProject={handleRescueProject}
        onOpenMeetingMode={() => {
          setActiveOfficeZone(null);
          setActiveModule('shared');
          handleNavigate('call');
        }}
        onMarkDeskNotesRead={handleMarkDeskNotesRead}
      />

      <MeetingModeModal
        open={meetingModalOpen}
        isAuthenticated={Boolean(user)}
        projects={workspace.projects}
        settings={workspace.settings}
        currentDevSlot={currentDevSlot}
        initialProjectId={meetingInitialProjectId}
        initialTitle={meetingPrefill.title}
        initialTranscript={meetingPrefill.transcript}
        autoRunExtract={meetingPrefill.autoRun}
        onClose={closeMeetingMode}
        onApplyExtraction={handleApplyMeetingExtraction}
      />

      {/* Mobile-only fixed bottom tab bar (thumb zone ergonomics + safe-area inset) */}
      <nav
        aria-label="Mobil hızlı gezinme"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-[calc(4rem+env(safe-area-inset-bottom,0px))] pb-[env(safe-area-inset-bottom,0px)] grid grid-cols-5 items-stretch border-t border-[var(--line)] bg-[var(--surface)]/95 backdrop-blur-md px-1 shadow-[0_-4px_20px_rgba(35,40,64,0.08)]"
      >
        {[
          {
            key: 'overview',
            label: 'Ortak',
            icon: LayoutDashboard,
            active: activeModule === 'shared' && activeNav === 'overview' && !activeOfficeZone,
            onClick: () => {
              setActiveOfficeZone(null);
              handleNavigate('overview');
            },
          },
          {
            key: 'projects',
            label: 'Projeler',
            icon: FolderKanban,
            active: activeModule === 'shared' && activeNav === 'projects',
            onClick: () => {
              setActiveOfficeZone(null);
              handleNavigate('projects');
            },
          },
          {
            key: 'personal',
            label: 'Asistanım',
            icon: Bot,
            active: activeModule === currentDevSlot,
            onClick: () => handleSelectModule(currentDevSlot),
          },
          {
            key: 'notes',
            label: 'Notlar',
            icon: NotebookPen,
            active: activeModule === 'shared' && activeNav === 'notes',
            onClick: () => {
              setActiveOfficeZone(null);
              handleNavigate('notes');
            },
          },
          {
            key: 'menu',
            label: 'Menü',
            icon: Menu,
            active: mobileMenuOpen,
            onClick: () => setMobileMenuOpen(true),
          },
        ].map(({ key, label, icon: Icon, active, onClick }) => (
          <button
            key={key}
            type="button"
            aria-current={active && key !== 'menu' ? 'page' : undefined}
            onClick={onClick}
            className={`relative flex flex-col items-center justify-center min-h-[48px] gap-1 text-[10.5px] tracking-tight transition-transform active:scale-[0.94] ${
              active ? 'text-[var(--accent)] font-semibold' : 'text-[var(--muted)] font-medium'
            }`}
          >
            {active && key !== 'menu' && (
              <span
                className="absolute top-0 left-1/2 -translate-x-1/2 h-[2.5px] w-7 rounded-b-full bg-[var(--accent)]"
                aria-hidden="true"
              />
            )}
            <Icon className="h-[21px] w-[21px]" aria-hidden="true" />
            {key === 'overview' && unreadDeskNoteCount > 0 && (
              <span
                className="absolute top-1.5 right-[calc(50%-14px)] min-w-[16px] h-[16px] inline-flex items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[9px] font-bold text-white tabular-nums leading-none"
                aria-label={`${unreadDeskNoteCount} okunmamış masa notu`}
              >
                {unreadDeskNoteCount}
              </span>
            )}
            {key === 'projects' && overdueTaskCount > 0 && (
              <span
                className="absolute top-1.5 right-[calc(50%-14px)] min-w-[16px] h-[16px] inline-flex items-center justify-center rounded-full bg-[#c4493b] dark:bg-[#e47b6e] px-1 text-[9px] font-bold text-white dark:text-[#161a2b] tabular-nums leading-none"
                aria-label={`${overdueTaskCount} geciken görev`}
              >
                {overdueTaskCount}
              </span>
            )}
            <span className="leading-none">{label}</span>
          </button>
        ))}
      </nav>

      {AppUpdatedBanner}
      {updateDialogElement}

      <DirectCallOverlay
        activeCall={studioLive.activeCall ?? null}
        currentDevSlot={currentDevSlot}
        settings={workspace.settings}
        onAccept={(call) => {
          void handleRespondDirectCall(call, 'accept');
        }}
        onReject={(call) => {
          void handleRespondDirectCall(call, 'reject');
        }}
        onCancel={(call) => {
          void handleRespondDirectCall(call, 'cancel');
        }}
      />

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
