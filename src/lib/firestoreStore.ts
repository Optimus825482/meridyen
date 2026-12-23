import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebaseClient';
import { createSeedWorkspace } from '../data/seedData';
import {
  DEFAULT_DEV1_ASSISTANT,
  DEFAULT_DEV2_ASSISTANT,
  normalizeAssistantProfile,
} from '../utils/assistantProfileHelpers';
import type {
  ActivityEntry,
  AssistantActionProposal,
  AssistantMessage,
  AuthUser,
  DevKey,
  DiagramRecord,
  MemoryEntry,
  ModelRecord,
  NoteRecord,
  PersonalAssistantMessage,
  ProjectPlan,
  ProjectRecord,
  ProjectStage,
  ProviderRecord,
  ReminderRecord,
  VisibilityScope,
  WorkspaceInfo,
  WorkspaceMember,
  WorkspaceSettings,
  WorkspaceSnapshot,
} from '../types';

const DEFAULT_PRIMARY_WORKSPACE_ID = 'meridyen-main';
const OWNER_EMAIL = 'erkanerdem8254@gmail.com';
const MAX_AVATAR_LEN = 200_000;
const MAX_AUDIO_LEN = 600_000;
const MAX_QUERY_LIMIT = 250;

let idCounter = 0;
export function generateNumericId(): number {
  idCounter = (idCounter + 1) % 999;
  const ts = Date.now() % 1_000_000_000_000;
  return ts * 1000 + idCounter + 1;
}

export function hashStringToNumericId(raw: string): number {
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const positive = h >>> 0;
  return Math.max(1, positive & 0x7fffffff);
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return cleaned || 'default';
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : fallback;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate?: unknown }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val.length > 0) return val;
  return new Date().toISOString();
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function safeAvatarUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  if (raw.length > MAX_AVATAR_LEN) return '';
  return raw;
}

function safeAudioUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  if (raw.length > MAX_AUDIO_LEN) return '';
  return raw;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) out[key] = value;
  }
  return out as T;
}

interface UserProfileDoc {
  uid: string;
  numericId: number;
  email: string;
  displayName: string;
  devSlot: DevKey;
  workspaceId: string;
  avatarUrl?: string;
}

let cachedContext: { uid: string; profile: UserProfileDoc } | null = null;

export function clearFirestoreUserCache(): void {
  cachedContext = null;
}

async function seedDefaultWorkspaceContents(
  workspaceId: string,
  ownerUid: string,
  ownerNumericId: number,
  displayName: string,
  avatarUrl: string,
  includeDemoProjects: boolean
): Promise<void> {
  const seed = createSeedWorkspace();
  const batch = writeBatch(db);

  const settingsRef = doc(db, 'workspaces', workspaceId, 'settings', 'main');
  batch.set(
    settingsRef,
    stripUndefined({
      ownerUid,
      dev1Name: clampStr(displayName || seed.settings.dev1Name, 120),
      dev1Role: clampStr(seed.settings.dev1Role, 120),
      dev1AvatarUrl: safeAvatarUrl(avatarUrl),
      dev1Assistant: { ...DEFAULT_DEV1_ASSISTANT },
      dev2Name: clampStr(seed.settings.dev2Name, 120),
      dev2Role: clampStr(seed.settings.dev2Role, 120),
      dev2AvatarUrl: '',
      dev2Assistant: { ...DEFAULT_DEV2_ASSISTANT },
      activeModelId: clampStr(seed.settings.activeModelId, 120),
      activeVoice: clampStr(seed.settings.activeVoice, 60),
      assistantPersona: clampStr(seed.settings.assistantPersona, 3000),
      autoSaveMemory: true,
      autoApplyActions: false,
      personalAssistantEnabled: true,
      theme: seed.settings.theme === 'dark' ? 'dark' : 'light',
      updatedAt: serverTimestamp(),
    })
  );

  // Built-in providers & models (small fixed set)
  for (const p of seed.providers.slice(0, 2)) {
    batch.set(doc(db, 'workspaces', workspaceId, 'providers', String(p.id)), {
      id: p.id,
      ownerUid,
      name: clampStr(p.name, 140),
      providerType: p.providerType,
      baseUrl: clampStr(p.baseUrl, 320),
      envKeyRef: clampStr(p.envKeyRef, 100),
      notes: clampStr(p.notes, 1000),
      isBuiltIn: Boolean(p.isBuiltIn),
      isEnabled: Boolean(p.isEnabled),
      createdAt: serverTimestamp(),
    });
  }

  for (const m of seed.models.slice(0, 4)) {
    batch.set(doc(db, 'workspaces', workspaceId, 'models', String(m.id)), {
      id: m.id,
      ownerUid,
      providerId: m.providerId,
      modelId: clampStr(m.modelId, 120),
      displayName: clampStr(m.displayName, 140),
      roleTag: clampStr(m.roleTag, 60),
      thinkingLevel: m.thinkingLevel,
      contextWindow: m.contextWindow,
      isDefault: Boolean(m.isDefault),
      createdAt: serverTimestamp(),
    });
  }

  // Keep initial seeding strictly minimal (<= 10 docs total)
  if (includeDemoProjects) {
    const firstProject = seed.projects[0];
    if (firstProject) {
      batch.set(doc(db, 'workspaces', workspaceId, 'projects', String(firstProject.id)), {
        id: firstProject.id,
        ownerUid,
        ownerId: ownerNumericId,
        visibility: 'shared',
        title: clampStr(firstProject.title, 180),
        summary: clampStr(firstProject.summary, 2500),
        goal: clampStr(firstProject.goal, 1200),
        status: firstProject.status,
        priority: firstProject.priority,
        leadDev: firstProject.leadDev,
        category: clampStr(firstProject.category, 80),
        targetDate: clampStr(firstProject.targetDate, 30),
        stalledReason: clampStr(firstProject.stalledReason, 600),
        nextCheckpoint: clampStr(firstProject.nextCheckpoint, 600),
        lastActivityAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const firstPlan = firstProject.plans[0];
      if (firstPlan) {
        batch.set(doc(db, 'workspaces', workspaceId, 'plans', String(firstPlan.id)), {
          id: firstPlan.id,
          ownerUid,
          projectId: firstProject.id,
          name: clampStr(firstPlan.name, 200),
          kind: firstPlan.kind,
          rationale: clampStr(firstPlan.rationale, 1500),
          tradeoffs: clampStr(firstPlan.tradeoffs, 1500),
          status: firstPlan.status,
          createdAt: serverTimestamp(),
        });
      }

      const firstStage = firstProject.stages[0];
      if (firstStage) {
        batch.set(doc(db, 'workspaces', workspaceId, 'stages', String(firstStage.id)), {
          id: firstStage.id,
          ownerUid,
          projectId: firstProject.id,
          planId: firstStage.planId ?? null,
          title: clampStr(firstStage.title, 200),
          description: clampStr(firstStage.description, 2500),
          phaseOrder: firstStage.phaseOrder,
          status: firstStage.status,
          assignee: firstStage.assignee,
          startDate: clampStr(firstStage.startDate, 20),
          endDate: clampStr(firstStage.endDate, 20),
          acceptanceCriteria: clampStr(firstStage.acceptanceCriteria, 1200),
          nextStep: clampStr(firstStage.nextStep, 800),
          checklist: (firstStage.checklist ?? []).slice(0, 60),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${workspaceId}/seed`);
  }
}

export async function ensureUserAndWorkspace(fbUser: User): Promise<AuthUser> {
  const uid = sanitizeId(fbUser.uid);
  const email = (fbUser.email || '').trim().toLowerCase();
  const isErkanEmail =
    email === OWNER_EMAIL || email === 'erkan@neksus.studio' || email === 'erkan@nexus.studio';
  const isYigitEmail = email === 'yigit@neksus.studio' || email === 'yigit@nexus.studio';
  if (!isErkanEmail && !isYigitEmail) {
    throw new Error('Bu uygulama yalnızca Erkan ve Yiğit hesaplarına açıktır.');
  }

  const fallbackName = isErkanEmail ? 'Erkan Erdem' : 'Yiğit Avcı';
  const defaultDevSlot: DevKey = isYigitEmail ? 'dev2' : 'dev1';
  const avatarUrl = safeAvatarUrl(fbUser.photoURL || '');
  const numericId = hashStringToNumericId(uid);
  const workspaceId = DEFAULT_PRIMARY_WORKSPACE_ID;

  const wsRef = doc(db, 'workspaces', workspaceId);
  const userRef = doc(db, 'users', uid);
  const memberRef = doc(db, 'workspaces', workspaceId, 'members', uid);

  let wsExists = false;
  let wsOwnerUid = '';
  let userData: Partial<UserProfileDoc> | null = null;
  let memberExists = false;

  try {
    const [wsSnap, userSnap, memberSnap] = await Promise.all([
      getDoc(wsRef),
      getDoc(userRef),
      getDoc(memberRef),
    ]);
    wsExists = wsSnap.exists();
    wsOwnerUid = wsExists ? String(wsSnap.data()?.ownerUid || '') : '';
    userData = userSnap.exists() ? (userSnap.data() as Partial<UserProfileDoc>) : null;
    memberExists = memberSnap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  const resolvedDisplayName = clampStr(userData?.displayName || fallbackName, 120);
  const resolvedAvatarUrl = safeAvatarUrl(userData?.avatarUrl || avatarUrl);
  const resolvedNumericId =
    typeof userData?.numericId === 'number' && userData.numericId > 0 ? userData.numericId : numericId;
  const resolvedDevSlot: DevKey = defaultDevSlot;

  if (!wsExists) {
    const wsNumericId = hashStringToNumericId(workspaceId);
    const b1 = writeBatch(db);
    b1.set(wsRef, {
      id: wsNumericId,
      name: 'Meridyen Ortak Alan',
      ownerUid: uid,
      demoDataCleared: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    b1.set(
      memberRef,
      stripUndefined({
        uid,
        userId: resolvedNumericId,
        displayName: resolvedDisplayName,
        avatarUrl: resolvedAvatarUrl,
        role: 'owner',
        devSlot: resolvedDevSlot,
        joinedAt: serverTimestamp(),
      })
    );
    if (!userData) {
      b1.set(
        userRef,
        stripUndefined({
          uid,
          numericId: resolvedNumericId,
          email: clampStr(email, 320),
          displayName: resolvedDisplayName,
          devSlot: resolvedDevSlot,
          workspaceId,
          avatarUrl: resolvedAvatarUrl,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      b1.update(userRef, {
        workspaceId,
        devSlot: resolvedDevSlot,
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await b1.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${workspaceId}`);
    }

    await seedDefaultWorkspaceContents(
      workspaceId,
      uid,
      resolvedNumericId,
      resolvedDisplayName,
      resolvedAvatarUrl,
      true
    );
  } else if (!memberExists || !userData || userData.workspaceId !== workspaceId || userData.devSlot !== resolvedDevSlot) {
    const b = writeBatch(db);
    if (!memberExists) {
      const role: 'owner' | 'member' = wsOwnerUid === uid ? 'owner' : 'member';
      b.set(
        memberRef,
        stripUndefined({
          uid,
          userId: resolvedNumericId,
          displayName: resolvedDisplayName,
          avatarUrl: resolvedAvatarUrl,
          role,
          devSlot: resolvedDevSlot,
          joinedAt: serverTimestamp(),
        })
      );
    }
    if (!userData) {
      b.set(
        userRef,
        stripUndefined({
          uid,
          numericId: resolvedNumericId,
          email: clampStr(email, 320),
          displayName: resolvedDisplayName,
          devSlot: resolvedDevSlot,
          workspaceId,
          avatarUrl: resolvedAvatarUrl,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } else if (userData.workspaceId !== workspaceId || userData.devSlot !== resolvedDevSlot) {
      b.update(userRef, {
        workspaceId,
        devSlot: resolvedDevSlot,
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await b.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${workspaceId}/members/${uid}`);
    }
  }

  const profile: UserProfileDoc = {
    uid,
    numericId: resolvedNumericId,
    email,
    displayName: resolvedDisplayName,
    devSlot: resolvedDevSlot,
    workspaceId,
    avatarUrl: resolvedAvatarUrl,
  };

  cachedContext = { uid, profile };
  return {
    id: profile.numericId,
    uid: profile.uid,
    username: isErkanEmail ? 'erkan' : 'yigit',
    email: profile.email,
    displayName: profile.displayName,
    devSlot: profile.devSlot,
    avatarUrl: profile.avatarUrl || undefined,
  };
}

async function getUserProfileContext(fbUser: User): Promise<UserProfileDoc> {
  if (cachedContext && cachedContext.uid === fbUser.uid) {
    return cachedContext.profile;
  }
  await ensureUserAndWorkspace(fbUser);
  if (!cachedContext) {
    throw new Error('Kullanıcı profili yüklenemedi.');
  }
  return cachedContext.profile;
}

async function fetchScopedCollection<T extends { id: number }>(
  workspaceId: string,
  subcol: string,
  uid: string
): Promise<T[]> {
  const path = `workspaces/${workspaceId}/${subcol}`;
  try {
    const colRef = collection(db, 'workspaces', workspaceId, subcol);
    const [sharedSnap, mineSnap] = await Promise.all([
      getDocs(query(colRef, where('visibility', '==', 'shared'), limit(MAX_QUERY_LIMIT))),
      getDocs(query(colRef, where('ownerUid', '==', uid), limit(MAX_QUERY_LIMIT))),
    ]);
    const map = new Map<string, T>();
    for (const d of [...sharedSnap.docs, ...mineSnap.docs]) {
      map.set(d.id, d.data() as T);
    }
    return Array.from(map.values());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

async function fetchMemberCollection<T>(
  workspaceId: string,
  subcol: string,
  maxDocs = MAX_QUERY_LIMIT
): Promise<T[]> {
  const path = `workspaces/${workspaceId}/${subcol}`;
  try {
    const snap = await getDocs(query(collection(db, 'workspaces', workspaceId, subcol), limit(maxDocs)));
    return snap.docs.map((d) => d.data() as T);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadWorkspaceSnapshotFirestore(fbUser: User): Promise<WorkspaceSnapshot> {
  const profile = await getUserProfileContext(fbUser);
  const { workspaceId, uid } = profile;

  const wsRef = doc(db, 'workspaces', workspaceId);
  let wsData: Record<string, unknown> = {};
  try {
    const wsSnap = await getDoc(wsRef);
    wsData = wsSnap.exists() ? (wsSnap.data() as Record<string, unknown>) : {};
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `workspaces/${workspaceId}`);
  }

  const settingsRef = doc(db, 'workspaces', workspaceId, 'settings', 'main');
  let settingsRaw: Record<string, unknown> = {};
  try {
    const sSnap = await getDoc(settingsRef);
    if (sSnap.exists()) {
      settingsRaw = sSnap.data() as Record<string, unknown>;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `workspaces/${workspaceId}/settings/main`);
  }

  const [
    memberDocs,
    projectDocs,
    planDocs,
    stageDocs,
    noteDocs,
    reminderDocs,
    diagramDocs,
    providerDocs,
    modelDocs,
    memoryDocs,
    messageDocs,
    activityDocs,
    personalMsgSnap,
  ] = await Promise.all([
    fetchMemberCollection<Record<string, unknown>>(workspaceId, 'members', 20),
    fetchScopedCollection<Record<string, unknown> & { id: number }>(workspaceId, 'projects', uid),
    fetchMemberCollection<Record<string, unknown>>(workspaceId, 'plans', 250),
    fetchMemberCollection<Record<string, unknown>>(workspaceId, 'stages', 250),
    fetchScopedCollection<Record<string, unknown> & { id: number }>(workspaceId, 'notes', uid),
    fetchScopedCollection<Record<string, unknown> & { id: number }>(workspaceId, 'reminders', uid),
    fetchScopedCollection<Record<string, unknown> & { id: number }>(workspaceId, 'diagrams', uid),
    fetchMemberCollection<Record<string, unknown>>(workspaceId, 'providers', 30),
    fetchMemberCollection<Record<string, unknown>>(workspaceId, 'models', 60),
    fetchMemberCollection<Record<string, unknown>>(workspaceId, 'memories', 200),
    fetchMemberCollection<Record<string, unknown>>(workspaceId, 'messages', 120),
    fetchMemberCollection<Record<string, unknown>>(workspaceId, 'activities', 120),
    getDocs(
      query(
        collection(db, 'workspaces', workspaceId, 'personalMessages'),
        where('ownerUid', '==', uid),
        limit(80)
      )
    ).catch((err) => handleFirestoreError(err, OperationType.LIST, `workspaces/${workspaceId}/personalMessages`)),
  ]);

  const members: WorkspaceMember[] = memberDocs.map((m) => ({
    userId: Number(m.userId) || 1,
    email: m.uid === uid ? profile.email : '',
    displayName: String(m.displayName || 'Geliştirici'),
    avatarUrl: typeof m.avatarUrl === 'string' && m.avatarUrl ? m.avatarUrl : undefined,
    role: m.role === 'owner' ? 'owner' : 'member',
    devSlot: m.devSlot === 'dev2' ? 'dev2' : 'dev1',
  }));

  const myMember = members.find((m) => m.userId === profile.numericId);
  const workspaceInfo: WorkspaceInfo = {
    id: Number(wsData.id) || hashStringToNumericId(workspaceId),
    name: String(wsData.name || 'Meridyen Ortak Alan'),
    myUserId: profile.numericId,
    myDevSlot: myMember?.devSlot ?? profile.devSlot,
    myRole: myMember?.role ?? (wsData.ownerUid === uid ? 'owner' : 'member'),
    demoDataCleared: Boolean(wsData.demoDataCleared),
    members,
  };

  const plansByProject = new Map<number, ProjectPlan[]>();
  for (const raw of planDocs) {
    const plan: ProjectPlan = {
      id: Number(raw.id),
      projectId: Number(raw.projectId),
      name: String(raw.name || ''),
      kind: raw.kind === 'alternative' ? 'alternative' : 'primary',
      rationale: String(raw.rationale || ''),
      tradeoffs: String(raw.tradeoffs || ''),
      status: raw.status === 'standby' || raw.status === 'archived' ? raw.status : 'active',
      createdAt: toIso(raw.createdAt),
    };
    const arr = plansByProject.get(plan.projectId) ?? [];
    arr.push(plan);
    plansByProject.set(plan.projectId, arr);
  }

  const stagesByProject = new Map<number, ProjectStage[]>();
  for (const raw of stageDocs) {
    const stage: ProjectStage = {
      id: Number(raw.id),
      projectId: Number(raw.projectId),
      planId: typeof raw.planId === 'number' ? raw.planId : null,
      title: String(raw.title || ''),
      description: String(raw.description || ''),
      phaseOrder: Number(raw.phaseOrder) || 1,
      status:
        raw.status === 'in_progress' || raw.status === 'blocked' || raw.status === 'done'
          ? raw.status
          : 'todo',
      assignee: raw.assignee === 'dev1' || raw.assignee === 'dev2' ? raw.assignee : 'both',
      startDate: String(raw.startDate || ''),
      endDate: String(raw.endDate || ''),
      acceptanceCriteria: String(raw.acceptanceCriteria || ''),
      nextStep: String(raw.nextStep || ''),
      checklist: Array.isArray(raw.checklist) ? raw.checklist : [],
      updatedAt: toIso(raw.updatedAt),
    };
    const arr = stagesByProject.get(stage.projectId) ?? [];
    arr.push(stage);
    stagesByProject.set(stage.projectId, arr);
  }

  const projects: ProjectRecord[] = projectDocs
    .map((p) => {
      const pid = Number(p.id);
      const stages = (stagesByProject.get(pid) ?? []).sort((a, b) => a.phaseOrder - b.phaseOrder);
      return {
        id: pid,
        title: String(p.title || ''),
        summary: String(p.summary || ''),
        goal: String(p.goal || ''),
        status: (p.status as ProjectRecord['status']) || 'idea',
        priority: (p.priority as ProjectRecord['priority']) || 'medium',
        leadDev: (p.leadDev as ProjectRecord['leadDev']) || 'both',
        category: String(p.category || 'Yazılım'),
        targetDate: String(p.targetDate || ''),
        stalledReason: String(p.stalledReason || ''),
        nextCheckpoint: String(p.nextCheckpoint || ''),
        visibility: (p.visibility === 'personal' ? 'personal' : 'shared') as VisibilityScope,
        ownerId: Number(p.ownerId) || profile.numericId,
        lastActivityAt: toIso(p.lastActivityAt),
        createdAt: toIso(p.createdAt),
        updatedAt: toIso(p.updatedAt),
        plans: plansByProject.get(pid) ?? [],
        stages,
      };
    })
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));

  const notes: NoteRecord[] = noteDocs
    .map((n) => ({
      id: Number(n.id),
      projectId: typeof n.projectId === 'number' ? n.projectId : null,
      stageId: typeof n.stageId === 'number' ? n.stageId : null,
      authorDev: (n.authorDev === 'dev2' ? 'dev2' : 'dev1') as DevKey,
      scope: (n.scope === 'personal' || n.scope === 'shared' ? n.scope : 'project') as NoteRecord['scope'],
      visibility: (n.visibility === 'personal' ? 'personal' : 'shared') as VisibilityScope,
      ownerId: Number(n.ownerId) || profile.numericId,
      title: String(n.title || ''),
      content: String(n.content || ''),
      audioDataUrl: typeof n.audioDataUrl === 'string' && n.audioDataUrl ? n.audioDataUrl : undefined,
      audioDurationSec: Number(n.audioDurationSec) || 0,
      pinned: Boolean(n.pinned),
      createdAt: toIso(n.createdAt),
      updatedAt: toIso(n.updatedAt),
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const reminders: ReminderRecord[] = reminderDocs
    .map((r) => ({
      id: Number(r.id),
      projectId: typeof r.projectId === 'number' ? r.projectId : null,
      stageId: typeof r.stageId === 'number' ? r.stageId : null,
      assignee: (r.assignee === 'dev1' || r.assignee === 'dev2' ? r.assignee : 'both') as ReminderRecord['assignee'],
      visibility: (r.visibility === 'personal' ? 'personal' : 'shared') as VisibilityScope,
      ownerId: Number(r.ownerId) || profile.numericId,
      title: String(r.title || ''),
      dueDate: String(r.dueDate || ''),
      completed: Boolean(r.completed),
      createdAt: toIso(r.createdAt),
    }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const diagrams: DiagramRecord[] = diagramDocs
    .map((d) => ({
      id: Number(d.id),
      projectId: typeof d.projectId === 'number' ? d.projectId : null,
      visibility: (d.visibility === 'personal' ? 'personal' : 'shared') as VisibilityScope,
      ownerId: Number(d.ownerId) || profile.numericId,
      title: String(d.title || ''),
      description: String(d.description || ''),
      elements: Array.isArray(d.elements) ? (d.elements as DiagramRecord['elements']) : [],
      viewState:
        d.viewState && typeof d.viewState === 'object'
          ? (d.viewState as DiagramRecord['viewState'])
          : { offsetX: 0, offsetY: 0, zoom: 1, gridSnap: true, handDrawn: true },
      updatedAt: toIso(d.updatedAt),
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const providers: ProviderRecord[] = providerDocs.map((p) => ({
    id: Number(p.id),
    name: String(p.name || ''),
    providerType: (p.providerType as ProviderRecord['providerType']) || 'gemini_server',
    baseUrl: String(p.baseUrl || ''),
    envKeyRef: String(p.envKeyRef || ''),
    notes: String(p.notes || ''),
    isBuiltIn: Boolean(p.isBuiltIn),
    isEnabled: Boolean(p.isEnabled),
  }));

  const models: ModelRecord[] = modelDocs.map((m) => ({
    id: Number(m.id),
    providerId: Number(m.providerId) || 1,
    modelId: String(m.modelId || 'gemini-helium'),
    displayName: String(m.displayName || 'Gemini Helium'),
    roleTag: String(m.roleTag || 'general'),
    thinkingLevel: (m.thinkingLevel as ModelRecord['thinkingLevel']) || 'medium',
    contextWindow: Number(m.contextWindow) || 1_000_000,
    isDefault: Boolean(m.isDefault),
  }));

  const memories: MemoryEntry[] = memoryDocs
    .map((m) => ({
      id: Number(m.id),
      projectId: typeof m.projectId === 'number' ? m.projectId : null,
      layer: (m.layer as MemoryEntry['layer']) || 'decisions',
      title: String(m.title || ''),
      content: String(m.content || ''),
      pinned: Boolean(m.pinned),
      createdAt: toIso(m.createdAt),
      updatedAt: toIso(m.updatedAt),
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const messages: AssistantMessage[] = messageDocs
    .map((m) => ({
      id: Number(m.id),
      projectId: typeof m.projectId === 'number' ? m.projectId : null,
      role: (m.role === 'assistant' ? 'assistant' : 'user') as AssistantMessage['role'],
      content: String(m.content || ''),
      inputMode: (m.inputMode === 'voice' ? 'voice' : 'text') as AssistantMessage['inputMode'],
      modelUsed: String(m.modelUsed || 'gemini-helium'),
      memoryRefs: Array.isArray(m.memoryRefs) ? (m.memoryRefs as number[]) : [],
      actions: Array.isArray(m.actions) ? (m.actions as AssistantActionProposal[]) : [],
      createdAt: toIso(m.createdAt),
    }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const activities: ActivityEntry[] = activityDocs
    .map((a) => ({
      id: Number(a.id),
      projectId: typeof a.projectId === 'number' ? a.projectId : null,
      entityType: (a.entityType as ActivityEntry['entityType']) || 'project',
      entityTitle: String(a.entityTitle || ''),
      action: (a.action as ActivityEntry['action']) || 'updated',
      actorName: String(a.actorName || 'Geliştirici'),
      detail: String(a.detail || ''),
      createdAt: toIso(a.createdAt),
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const personalMessages: PersonalAssistantMessage[] = personalMsgSnap.docs
    .map((d) => {
      const m = d.data() as Record<string, unknown>;
      return {
        id: String(m.id || d.id),
        devKey: (m.devKey === 'dev2' ? 'dev2' : 'dev1') as DevKey,
        role: (m.role === 'assistant' ? 'assistant' : 'user') as PersonalAssistantMessage['role'],
        content: String(m.content || ''),
        inputMode: (m.inputMode === 'voice' ? 'voice' : 'text') as PersonalAssistantMessage['inputMode'],
        researchMode: m.researchMode as PersonalAssistantMessage['researchMode'],
        modelUsed: String(m.modelUsed || 'gemini-helium'),
        actions: Array.isArray(m.actions) ? (m.actions as PersonalAssistantMessage['actions']) : [],
        sources: Array.isArray(m.sources) ? (m.sources as PersonalAssistantMessage['sources']) : undefined,
        createdAt: toIso(m.createdAt),
      };
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const settings: WorkspaceSettings = {
    dev1Name: String(settingsRaw.dev1Name || profile.displayName || 'Erkan Erdem'),
    dev1Role: String(settingsRaw.dev1Role || 'Sistem & Backend'),
    dev1AvatarUrl: typeof settingsRaw.dev1AvatarUrl === 'string' && settingsRaw.dev1AvatarUrl ? settingsRaw.dev1AvatarUrl : undefined,
    dev1Assistant: normalizeAssistantProfile(
      settingsRaw.dev1Assistant as Partial<typeof DEFAULT_DEV1_ASSISTANT> | undefined,
      'dev1'
    ),
    dev2Name: String(settingsRaw.dev2Name || 'Yiğit Avcı'),
    dev2Role: String(settingsRaw.dev2Role || 'Ürün & Arayüz'),
    dev2AvatarUrl: typeof settingsRaw.dev2AvatarUrl === 'string' && settingsRaw.dev2AvatarUrl ? settingsRaw.dev2AvatarUrl : undefined,
    dev2Assistant: normalizeAssistantProfile(
      settingsRaw.dev2Assistant as Partial<typeof DEFAULT_DEV2_ASSISTANT> | undefined,
      'dev2'
    ),
    activeModelId: String(settingsRaw.activeModelId || 'gemini-helium'),
    activeVoice: String(settingsRaw.activeVoice || 'Kore'),
    assistantPersona: String(
      settingsRaw.assistantPersona ||
        'İki yazılım geliştiriciye fikir aşamasından canlıya almaya kadar eşlik eden Türkçe proje asistanısın.'
    ),
    autoSaveMemory: settingsRaw.autoSaveMemory !== false,
    autoApplyActions: Boolean(settingsRaw.autoApplyActions),
    personalAssistantEnabled: settingsRaw.personalAssistantEnabled !== false,
    theme: settingsRaw.theme === 'dark' ? 'dark' : 'light',
  };

  return {
    settings,
    workspaceInfo,
    providers,
    models,
    projects,
    notes,
    reminders,
    diagrams,
    memories,
    messages,
    personalMessages,
    activities,
  };
}

export async function updateProfileInFirestore(
  fbUser: User,
  patch: { displayName?: string; avatarDataUrl?: string }
): Promise<AuthUser> {
  const profile = await getUserProfileContext(fbUser);
  const nextName =
    typeof patch.displayName === 'string' && patch.displayName.trim().length > 0
      ? clampStr(patch.displayName.trim(), 120)
      : profile.displayName;
  const nextAvatar =
    patch.avatarDataUrl !== undefined ? safeAvatarUrl(patch.avatarDataUrl) : profile.avatarUrl || '';

  const userRef = doc(db, 'users', profile.uid);
  const memberRef = doc(db, 'workspaces', profile.workspaceId, 'members', profile.uid);
  const settingsRef = doc(db, 'workspaces', profile.workspaceId, 'settings', 'main');

  try {
    await Promise.all([
      updateDoc(userRef, {
        displayName: nextName,
        avatarUrl: nextAvatar,
        updatedAt: serverTimestamp(),
      }),
      updateDoc(memberRef, {
        displayName: nextName,
        avatarUrl: nextAvatar,
      }),
      updateDoc(
        settingsRef,
        profile.devSlot === 'dev2'
          ? { dev2Name: nextName, dev2AvatarUrl: nextAvatar, updatedAt: serverTimestamp() }
          : { dev1Name: nextName, dev1AvatarUrl: nextAvatar, updatedAt: serverTimestamp() }
      ),
    ]);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
  }

  profile.displayName = nextName;
  profile.avatarUrl = nextAvatar;
  cachedContext = { uid: profile.uid, profile };

  return {
    id: profile.numericId,
    uid: profile.uid,
    username: profile.email.split('@')[0] || profile.uid.slice(0, 12),
    email: profile.email,
    displayName: nextName,
    devSlot: profile.devSlot,
    avatarUrl: nextAvatar || undefined,
  };
}

export function isFirestoreHandledRoute(rawUrl: string): boolean {
  const path = rawUrl.split('?')[0];
  if (path === '/api/workspace' || path.startsWith('/api/workspace/')) return true;
  if (path === '/api/projects' || path.startsWith('/api/projects/')) return true;
  if (path === '/api/plans' || path.startsWith('/api/plans/')) return true;
  if (path === '/api/stages' || path.startsWith('/api/stages/')) return true;
  if (path === '/api/notes' || path.startsWith('/api/notes/')) return true;
  if (path === '/api/reminders' || path.startsWith('/api/reminders/')) return true;
  if (path === '/api/diagrams' || path.startsWith('/api/diagrams/')) {
    return path !== '/api/diagrams/generate';
  }
  if (path === '/api/providers' || path.startsWith('/api/providers/')) return true;
  if (path === '/api/models' || path.startsWith('/api/models/')) return true;
  if (path === '/api/settings') return true;
  if (path === '/api/memories' || path.startsWith('/api/memories/')) return true;
  if (path === '/api/activities') return true;
  if (path === '/api/assistant/personal-messages') return true;
  return false;
}

export async function handleFirestoreApiRequest(
  rawUrl: string,
  init: RequestInit,
  fbUser: User
): Promise<Response> {
  const path = rawUrl.split('?')[0];
  const method = (init.method || 'GET').toUpperCase();
  const body =
    typeof init.body === 'string' && init.body.trim()
      ? (JSON.parse(init.body) as Record<string, unknown>)
      : {};

  const profile = await getUserProfileContext(fbUser);
  const { workspaceId, uid, numericId } = profile;

  try {
    // Workspace snapshot & management
    if (path === '/api/workspace' && method === 'GET') {
      const snapshot = await loadWorkspaceSnapshotFirestore(fbUser);
      return jsonResponse({ snapshot });
    }

    if (path === '/api/workspace/name' && method === 'PATCH') {
      const name = clampStr(String(body.name || '').trim(), 120);
      if (name.length < 2) return jsonResponse({ error: 'Çalışma alanı adı en az 2 karakter olmalı.' }, 400);
      await updateDoc(doc(db, 'workspaces', workspaceId), { name, updatedAt: serverTimestamp() });
      const snapshot = await loadWorkspaceSnapshotFirestore(fbUser);
      return jsonResponse({ workspaceInfo: snapshot.workspaceInfo });
    }

    if (path === '/api/workspace/clear-demo-data' && method === 'POST') {
      const colNames = ['projects', 'plans', 'stages', 'notes', 'reminders', 'diagrams', 'memories', 'messages', 'activities'];
      for (const colName of colNames) {
        const snap = await getDocs(query(collection(db, 'workspaces', workspaceId, colName), limit(250)));
        if (snap.empty) continue;
        const b = writeBatch(db);
        snap.docs.forEach((d) => b.delete(d.ref));
        await b.commit();
      }
      await updateDoc(doc(db, 'workspaces', workspaceId), {
        demoDataCleared: true,
        updatedAt: serverTimestamp(),
      });
      const snapshot = await loadWorkspaceSnapshotFirestore(fbUser);
      return jsonResponse({ ok: true, snapshot });
    }

    // Projects
    if (path === '/api/projects' && method === 'POST') {
      const id = generateNumericId();
      const visibility: VisibilityScope = body.visibility === 'personal' ? 'personal' : 'shared';
      const nowIso = new Date().toISOString();
      const projectDoc = {
        id,
        ownerUid: uid,
        ownerId: numericId,
        visibility,
        title: clampStr(String(body.title || 'Yeni Proje').trim(), 180),
        summary: clampStr(body.summary, 2500),
        goal: clampStr(body.goal, 1200),
        status: String(body.status || 'idea'),
        priority: String(body.priority || 'medium'),
        leadDev: String(body.leadDev || 'both'),
        category: clampStr(body.category || 'Yazılım', 80),
        targetDate: clampStr(body.targetDate, 30),
        stalledReason: clampStr(body.stalledReason, 600),
        nextCheckpoint: clampStr(body.nextCheckpoint, 600),
        lastActivityAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'workspaces', workspaceId, 'projects', String(id)), projectDoc);
      const plans: ProjectPlan[] = [];
      if (typeof body.primaryPlanName === 'string' && body.primaryPlanName.trim()) {
        const pid = generateNumericId();
        const plan = {
          id: pid,
          ownerUid: uid,
          projectId: id,
          name: clampStr(body.primaryPlanName.trim(), 200),
          kind: 'primary' as const,
          rationale: clampStr(body.primaryPlanRationale, 1500),
          tradeoffs: '',
          status: 'active' as const,
          createdAt: serverTimestamp(),
        };
        await setDoc(doc(db, 'workspaces', workspaceId, 'plans', String(pid)), plan);
        plans.push({ ...plan, createdAt: nowIso });
      }
      if (typeof body.altPlanName === 'string' && body.altPlanName.trim()) {
        const pid = generateNumericId();
        const plan = {
          id: pid,
          ownerUid: uid,
          projectId: id,
          name: clampStr(body.altPlanName.trim(), 200),
          kind: 'alternative' as const,
          rationale: clampStr(body.altPlanRationale, 1500),
          tradeoffs: '',
          status: 'standby' as const,
          createdAt: serverTimestamp(),
        };
        await setDoc(doc(db, 'workspaces', workspaceId, 'plans', String(pid)), plan);
        plans.push({ ...plan, createdAt: nowIso });
      }
      const created: ProjectRecord = {
        ...projectDoc,
        status: projectDoc.status as ProjectRecord['status'],
        priority: projectDoc.priority as ProjectRecord['priority'],
        leadDev: projectDoc.leadDev as ProjectRecord['leadDev'],
        lastActivityAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
        plans,
        stages: [],
      };
      return jsonResponse({ project: created }, 201);
    }

    const projectMatch = path.match(/^\/api\/projects\/([^/]+)$/);
    if (projectMatch) {
      const id = sanitizeId(projectMatch[1]);
      const ref = doc(db, 'workspaces', workspaceId, 'projects', id);
      if (method === 'PATCH') {
        const patch = stripUndefined({
          title: body.title !== undefined ? clampStr(body.title, 180) : undefined,
          summary: body.summary !== undefined ? clampStr(body.summary, 2500) : undefined,
          goal: body.goal !== undefined ? clampStr(body.goal, 1200) : undefined,
          status: body.status,
          priority: body.priority,
          leadDev: body.leadDev,
          category: body.category !== undefined ? clampStr(body.category, 80) : undefined,
          targetDate: body.targetDate !== undefined ? clampStr(body.targetDate, 30) : undefined,
          stalledReason: body.stalledReason !== undefined ? clampStr(body.stalledReason, 600) : undefined,
          nextCheckpoint: body.nextCheckpoint !== undefined ? clampStr(body.nextCheckpoint, 600) : undefined,
          visibility: body.visibility,
          lastActivityAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await updateDoc(ref, patch);
        return jsonResponse({ ok: true });
      }
      if (method === 'DELETE') {
        await deleteDoc(ref);
        return jsonResponse({ ok: true });
      }
    }

    // Plans
    if (path === '/api/plans' && method === 'POST') {
      const id = generateNumericId();
      const nowIso = new Date().toISOString();
      const docData = {
        id,
        ownerUid: uid,
        projectId: Number(body.projectId),
        name: clampStr(body.name || 'Yeni Plan', 200),
        kind: body.kind === 'primary' ? 'primary' : 'alternative',
        rationale: clampStr(body.rationale, 1500),
        tradeoffs: clampStr(body.tradeoffs, 1500),
        status: String(body.status || 'standby'),
        createdAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'workspaces', workspaceId, 'plans', String(id)), docData);
      return jsonResponse({ plan: { ...docData, createdAt: nowIso } }, 201);
    }

    const planPromoteMatch = path.match(/^\/api\/plans\/([^/]+)\/promote$/);
    if (planPromoteMatch && method === 'POST') {
      const planId = sanitizeId(planPromoteMatch[1]);
      const planRef = doc(db, 'workspaces', workspaceId, 'plans', planId);
      const snap = await getDoc(planRef);
      if (!snap.exists()) return jsonResponse({ error: 'Plan bulunamadı.' }, 404);
      const targetProjectId = Number(snap.data().projectId);
      const allSnap = await getDocs(
        query(collection(db, 'workspaces', workspaceId, 'plans'), where('projectId', '==', targetProjectId), limit(50))
      );
      const b = writeBatch(db);
      for (const d of allSnap.docs) {
        if (d.id === planId) {
          b.update(d.ref, { kind: 'primary', status: 'active' });
        } else if (d.data().kind === 'primary') {
          b.update(d.ref, { kind: 'alternative', status: 'standby' });
        }
      }
      await b.commit();
      return jsonResponse({ ok: true });
    }

    const planMatch = path.match(/^\/api\/plans\/([^/]+)$/);
    if (planMatch) {
      const id = sanitizeId(planMatch[1]);
      const ref = doc(db, 'workspaces', workspaceId, 'plans', id);
      if (method === 'PATCH') {
        await updateDoc(
          ref,
          stripUndefined({
            name: body.name !== undefined ? clampStr(body.name, 200) : undefined,
            kind: body.kind,
            rationale: body.rationale !== undefined ? clampStr(body.rationale, 1500) : undefined,
            tradeoffs: body.tradeoffs !== undefined ? clampStr(body.tradeoffs, 1500) : undefined,
            status: body.status,
          })
        );
        return jsonResponse({ ok: true });
      }
      if (method === 'DELETE') {
        await deleteDoc(ref);
        return jsonResponse({ ok: true });
      }
    }

    // Stages
    if (path === '/api/stages/reorder' && method === 'POST') {
      const orderedIds = Array.isArray(body.orderedStageIds) ? body.orderedStageIds : [];
      const b = writeBatch(db);
      orderedIds.forEach((rawId, idx) => {
        const ref = doc(db, 'workspaces', workspaceId, 'stages', sanitizeId(String(rawId)));
        b.update(ref, { phaseOrder: idx + 1, updatedAt: serverTimestamp() });
      });
      await b.commit();
      return jsonResponse({ ok: true });
    }

    if (path === '/api/stages' && method === 'POST') {
      const id = generateNumericId();
      const nowIso = new Date().toISOString();
      const docData = {
        id,
        ownerUid: uid,
        projectId: Number(body.projectId),
        planId: typeof body.planId === 'number' ? body.planId : null,
        title: clampStr(body.title || 'Yeni Aşama', 200),
        description: clampStr(body.description, 2500),
        phaseOrder: Number(body.phaseOrder) || 1,
        status: String(body.status || 'todo'),
        assignee: String(body.assignee || 'both'),
        startDate: clampStr(body.startDate || nowIso.slice(0, 10), 20),
        endDate: clampStr(body.endDate || nowIso.slice(0, 10), 20),
        acceptanceCriteria: clampStr(body.acceptanceCriteria, 1200),
        nextStep: clampStr(body.nextStep, 800),
        checklist: Array.isArray(body.checklist) ? body.checklist.slice(0, 60) : [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'workspaces', workspaceId, 'stages', String(id)), docData);
      return jsonResponse({ stage: { ...docData, updatedAt: nowIso } }, 201);
    }

    const stageMatch = path.match(/^\/api\/stages\/([^/]+)$/);
    if (stageMatch) {
      const id = sanitizeId(stageMatch[1]);
      const ref = doc(db, 'workspaces', workspaceId, 'stages', id);
      if (method === 'PATCH') {
        await updateDoc(
          ref,
          stripUndefined({
            planId: body.planId !== undefined ? body.planId : undefined,
            title: body.title !== undefined ? clampStr(body.title, 200) : undefined,
            description: body.description !== undefined ? clampStr(body.description, 2500) : undefined,
            phaseOrder: body.phaseOrder !== undefined ? Number(body.phaseOrder) : undefined,
            status: body.status,
            assignee: body.assignee,
            startDate: body.startDate !== undefined ? clampStr(body.startDate, 20) : undefined,
            endDate: body.endDate !== undefined ? clampStr(body.endDate, 20) : undefined,
            acceptanceCriteria: body.acceptanceCriteria !== undefined ? clampStr(body.acceptanceCriteria, 1200) : undefined,
            nextStep: body.nextStep !== undefined ? clampStr(body.nextStep, 800) : undefined,
            checklist: Array.isArray(body.checklist) ? body.checklist.slice(0, 60) : undefined,
            updatedAt: serverTimestamp(),
          })
        );
        return jsonResponse({ ok: true });
      }
      if (method === 'DELETE') {
        await deleteDoc(ref);
        return jsonResponse({ ok: true });
      }
    }

    // Notes
    if (path === '/api/notes' && method === 'POST') {
      const id = generateNumericId();
      const nowIso = new Date().toISOString();
      const scope = body.scope === 'personal' || body.scope === 'shared' ? body.scope : 'project';
      const visibility: VisibilityScope = body.visibility === 'personal' || scope === 'personal' ? 'personal' : 'shared';
      const docData = {
        id,
        ownerUid: uid,
        ownerId: numericId,
        projectId: typeof body.projectId === 'number' ? body.projectId : null,
        stageId: typeof body.stageId === 'number' ? body.stageId : null,
        authorDev: body.authorDev === 'dev2' ? 'dev2' : 'dev1',
        scope,
        visibility,
        title: clampStr(body.title || 'Not', 200),
        content: clampStr(body.content, 16000),
        audioDataUrl: safeAudioUrl(body.audioDataUrl),
        audioDurationSec: Math.min(600, Math.max(0, Number(body.audioDurationSec) || 0)),
        pinned: Boolean(body.pinned),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'workspaces', workspaceId, 'notes', String(id)), docData);
      return jsonResponse({ note: { ...docData, createdAt: nowIso, updatedAt: nowIso } }, 201);
    }

    const noteMatch = path.match(/^\/api\/notes\/([^/]+)$/);
    if (noteMatch) {
      const id = sanitizeId(noteMatch[1]);
      const ref = doc(db, 'workspaces', workspaceId, 'notes', id);
      if (method === 'PATCH') {
        await updateDoc(
          ref,
          stripUndefined({
            projectId: body.projectId !== undefined ? body.projectId : undefined,
            stageId: body.stageId !== undefined ? body.stageId : undefined,
            authorDev: body.authorDev,
            scope: body.scope,
            visibility: body.visibility,
            title: body.title !== undefined ? clampStr(body.title, 200) : undefined,
            content: body.content !== undefined ? clampStr(body.content, 16000) : undefined,
            audioDataUrl: body.audioDataUrl !== undefined ? safeAudioUrl(body.audioDataUrl) : undefined,
            audioDurationSec: body.audioDurationSec !== undefined ? Math.min(600, Math.max(0, Number(body.audioDurationSec) || 0)) : undefined,
            pinned: body.pinned !== undefined ? Boolean(body.pinned) : undefined,
            updatedAt: serverTimestamp(),
          })
        );
        return jsonResponse({ ok: true });
      }
      if (method === 'DELETE') {
        await deleteDoc(ref);
        return jsonResponse({ ok: true });
      }
    }

    // Reminders
    if (path === '/api/reminders' && method === 'POST') {
      const id = generateNumericId();
      const nowIso = new Date().toISOString();
      const docData = {
        id,
        ownerUid: uid,
        ownerId: numericId,
        projectId: typeof body.projectId === 'number' ? body.projectId : null,
        stageId: typeof body.stageId === 'number' ? body.stageId : null,
        assignee: body.assignee === 'dev1' || body.assignee === 'dev2' ? body.assignee : 'both',
        visibility: body.visibility === 'personal' ? 'personal' : 'shared',
        title: clampStr(body.title || 'Hatırlatma', 280),
        dueDate: clampStr(body.dueDate || nowIso.slice(0, 10), 20),
        completed: Boolean(body.completed),
        createdAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'workspaces', workspaceId, 'reminders', String(id)), docData);
      return jsonResponse({ reminder: { ...docData, createdAt: nowIso } }, 201);
    }

    const remMatch = path.match(/^\/api\/reminders\/([^/]+)$/);
    if (remMatch) {
      const id = sanitizeId(remMatch[1]);
      const ref = doc(db, 'workspaces', workspaceId, 'reminders', id);
      if (method === 'PATCH') {
        await updateDoc(
          ref,
          stripUndefined({
            projectId: body.projectId !== undefined ? body.projectId : undefined,
            stageId: body.stageId !== undefined ? body.stageId : undefined,
            assignee: body.assignee,
            visibility: body.visibility,
            title: body.title !== undefined ? clampStr(body.title, 280) : undefined,
            dueDate: body.dueDate !== undefined ? clampStr(body.dueDate, 20) : undefined,
            completed: body.completed !== undefined ? Boolean(body.completed) : undefined,
          })
        );
        return jsonResponse({ ok: true });
      }
      if (method === 'DELETE') {
        await deleteDoc(ref);
        return jsonResponse({ ok: true });
      }
    }

    // Diagrams
    if (path === '/api/diagrams' && method === 'POST') {
      const id = generateNumericId();
      const nowIso = new Date().toISOString();
      const docData = {
        id,
        ownerUid: uid,
        ownerId: numericId,
        projectId: typeof body.projectId === 'number' ? body.projectId : null,
        visibility: body.visibility === 'personal' ? 'personal' : 'shared',
        title: clampStr(body.title || 'Yeni Diyagram', 200),
        description: clampStr(body.description, 1200),
        elements: Array.isArray(body.elements) ? body.elements.slice(0, 250) : [],
        viewState:
          body.viewState && typeof body.viewState === 'object'
            ? body.viewState
            : { offsetX: 0, offsetY: 0, zoom: 1, gridSnap: true, handDrawn: true },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'workspaces', workspaceId, 'diagrams', String(id)), docData);
      return jsonResponse({ diagram: { ...docData, updatedAt: nowIso } }, 201);
    }

    const diagMatch = path.match(/^\/api\/diagrams\/([^/]+)$/);
    if (diagMatch) {
      const id = sanitizeId(diagMatch[1]);
      const ref = doc(db, 'workspaces', workspaceId, 'diagrams', id);
      if (method === 'PATCH') {
        await updateDoc(
          ref,
          stripUndefined({
            projectId: body.projectId !== undefined ? body.projectId : undefined,
            visibility: body.visibility,
            title: body.title !== undefined ? clampStr(body.title, 200) : undefined,
            description: body.description !== undefined ? clampStr(body.description, 1200) : undefined,
            elements: Array.isArray(body.elements) ? body.elements.slice(0, 250) : undefined,
            viewState: body.viewState && typeof body.viewState === 'object' ? body.viewState : undefined,
            updatedAt: serverTimestamp(),
          })
        );
        return jsonResponse({ ok: true });
      }
      if (method === 'DELETE') {
        await deleteDoc(ref);
        return jsonResponse({ ok: true });
      }
    }

    // Settings
    if (path === '/api/settings' && method === 'PATCH') {
      await updateDoc(
        doc(db, 'workspaces', workspaceId, 'settings', 'main'),
        stripUndefined({
          dev1Name: body.dev1Name !== undefined ? clampStr(body.dev1Name, 120) : undefined,
          dev1Role: body.dev1Role !== undefined ? clampStr(body.dev1Role, 120) : undefined,
          dev1Assistant:
            body.dev1Assistant && typeof body.dev1Assistant === 'object'
              ? normalizeAssistantProfile(body.dev1Assistant as Partial<typeof DEFAULT_DEV1_ASSISTANT>, 'dev1')
              : undefined,
          dev2Name: body.dev2Name !== undefined ? clampStr(body.dev2Name, 120) : undefined,
          dev2Role: body.dev2Role !== undefined ? clampStr(body.dev2Role, 120) : undefined,
          dev2Assistant:
            body.dev2Assistant && typeof body.dev2Assistant === 'object'
              ? normalizeAssistantProfile(body.dev2Assistant as Partial<typeof DEFAULT_DEV2_ASSISTANT>, 'dev2')
              : undefined,
          activeModelId: body.activeModelId !== undefined ? clampStr(body.activeModelId, 120) : undefined,
          activeVoice: body.activeVoice !== undefined ? clampStr(body.activeVoice, 60) : undefined,
          assistantPersona: body.assistantPersona !== undefined ? clampStr(body.assistantPersona, 3000) : undefined,
          autoSaveMemory: body.autoSaveMemory !== undefined ? Boolean(body.autoSaveMemory) : undefined,
          autoApplyActions: body.autoApplyActions !== undefined ? Boolean(body.autoApplyActions) : undefined,
          personalAssistantEnabled: body.personalAssistantEnabled !== undefined ? Boolean(body.personalAssistantEnabled) : undefined,
          theme: body.theme === 'dark' || body.theme === 'light' ? body.theme : undefined,
          updatedAt: serverTimestamp(),
        })
      );
      return jsonResponse({ ok: true });
    }

    // Providers
    if (path === '/api/providers' && method === 'POST') {
      const id = generateNumericId();
      const docData = {
        id,
        ownerUid: uid,
        name: clampStr(body.name || 'Sağlayıcı', 140),
        providerType: String(body.providerType || 'custom'),
        baseUrl: clampStr(body.baseUrl, 320),
        envKeyRef: clampStr(body.envKeyRef, 100),
        notes: clampStr(body.notes, 1000),
        isBuiltIn: false,
        isEnabled: body.isEnabled !== false,
        createdAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'workspaces', workspaceId, 'providers', String(id)), docData);
      return jsonResponse({ provider: docData }, 201);
    }

    const provMatch = path.match(/^\/api\/providers\/([^/]+)$/);
    if (provMatch && method === 'DELETE') {
      await deleteDoc(doc(db, 'workspaces', workspaceId, 'providers', sanitizeId(provMatch[1])));
      return jsonResponse({ ok: true });
    }

    // Models
    if (path === '/api/models' && method === 'POST') {
      const id = generateNumericId();
      const docData = {
        id,
        ownerUid: uid,
        providerId: Number(body.providerId) || 1,
        modelId: clampStr(body.modelId || 'gemini-helium', 120),
        displayName: clampStr(body.displayName || 'Model', 140),
        roleTag: clampStr(body.roleTag || 'general', 60),
        thinkingLevel: String(body.thinkingLevel || 'medium'),
        contextWindow: Math.max(1000, Number(body.contextWindow) || 128000),
        isDefault: Boolean(body.isDefault),
        createdAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'workspaces', workspaceId, 'models', String(id)), docData);
      return jsonResponse({ model: docData }, 201);
    }

    const modelMatch = path.match(/^\/api\/models\/([^/]+)$/);
    if (modelMatch && method === 'DELETE') {
      await deleteDoc(doc(db, 'workspaces', workspaceId, 'models', sanitizeId(modelMatch[1])));
      return jsonResponse({ ok: true });
    }

    // Memories
    if (path === '/api/memories' && method === 'POST') {
      const id = generateNumericId();
      const nowIso = new Date().toISOString();
      const docData = {
        id,
        ownerUid: uid,
        projectId: typeof body.projectId === 'number' ? body.projectId : null,
        layer: String(body.layer || 'decisions'),
        title: clampStr(body.title || 'Hafıza Notu', 200),
        content: clampStr(body.content, 6000),
        pinned: Boolean(body.pinned),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'workspaces', workspaceId, 'memories', String(id)), docData);
      return jsonResponse({ memory: { ...docData, createdAt: nowIso, updatedAt: nowIso } }, 201);
    }

    const memMatch = path.match(/^\/api\/memories\/([^/]+)$/);
    if (memMatch) {
      const id = sanitizeId(memMatch[1]);
      const ref = doc(db, 'workspaces', workspaceId, 'memories', id);
      if (method === 'PATCH') {
        await updateDoc(
          ref,
          stripUndefined({
            projectId: body.projectId !== undefined ? body.projectId : undefined,
            layer: body.layer,
            title: body.title !== undefined ? clampStr(body.title, 200) : undefined,
            content: body.content !== undefined ? clampStr(body.content, 6000) : undefined,
            pinned: body.pinned !== undefined ? Boolean(body.pinned) : undefined,
            updatedAt: serverTimestamp(),
          })
        );
        return jsonResponse({ ok: true });
      }
      if (method === 'DELETE') {
        await deleteDoc(ref);
        return jsonResponse({ ok: true });
      }
    }

    // Activities
    if (path === '/api/activities' && method === 'GET') {
      const rows = await fetchMemberCollection<Record<string, unknown>>(workspaceId, 'activities', 120);
      const activities = rows
        .map((a) => ({
          id: Number(a.id),
          projectId: typeof a.projectId === 'number' ? a.projectId : null,
          entityType: a.entityType,
          entityTitle: a.entityTitle,
          action: a.action,
          actorName: a.actorName,
          detail: a.detail,
          createdAt: toIso(a.createdAt),
        }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return jsonResponse({ activities });
    }

    if (path === '/api/activities' && method === 'POST') {
      const id = generateNumericId();
      const nowIso = new Date().toISOString();
      const docData = {
        id,
        ownerUid: uid,
        projectId: typeof body.projectId === 'number' ? body.projectId : null,
        entityType: String(body.entityType || 'project'),
        entityTitle: clampStr(body.entityTitle, 200),
        action: String(body.action || 'updated'),
        actorName: clampStr(body.actorName || profile.displayName, 120),
        detail: clampStr(body.detail, 500),
        createdAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'workspaces', workspaceId, 'activities', String(id)), docData);
      return jsonResponse({ activity: { ...docData, createdAt: nowIso } }, 201);
    }

    // Personal assistant messages clear
    if (path === '/api/assistant/personal-messages' && method === 'DELETE') {
      const snap = await getDocs(
        query(
          collection(db, 'workspaces', workspaceId, 'personalMessages'),
          where('ownerUid', '==', uid),
          limit(100)
        )
      );
      if (!snap.empty) {
        const b = writeBatch(db);
        snap.docs.forEach((d) => b.delete(d.ref));
        await b.commit();
      }
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: `Desteklenmeyen Firestore uç noktası: ${method} ${path}` }, 404);
  } catch (err) {
    console.error('Firestore API error:', path, err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Veritabanı işlemi başarısız oldu.' },
      500
    );
  }
}

export async function saveAssistantMessageToFirestore(
  fbUser: User,
  msg: AssistantMessage
): Promise<void> {
  const profile = await getUserProfileContext(fbUser);
  const path = `workspaces/${profile.workspaceId}/messages/${msg.id}`;
  try {
    await setDoc(doc(db, 'workspaces', profile.workspaceId, 'messages', String(msg.id)), {
      id: msg.id,
      ownerUid: profile.uid,
      projectId: msg.projectId ?? null,
      role: msg.role,
      content: clampStr(msg.content, 32000),
      inputMode: msg.inputMode === 'voice' ? 'voice' : 'text',
      modelUsed: clampStr(msg.modelUsed || 'gemini-helium', 120),
      memoryRefs: Array.isArray(msg.memoryRefs) ? msg.memoryRefs.slice(0, 50) : [],
      actions: Array.isArray(msg.actions) ? msg.actions.slice(0, 20) : [],
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function savePersonalMessageToFirestore(
  fbUser: User,
  msg: PersonalAssistantMessage
): Promise<void> {
  const profile = await getUserProfileContext(fbUser);
  const safeMsgId = sanitizeId(msg.id);
  const path = `workspaces/${profile.workspaceId}/personalMessages/${safeMsgId}`;
  try {
    await setDoc(
      doc(db, 'workspaces', profile.workspaceId, 'personalMessages', safeMsgId),
      stripUndefined({
        id: safeMsgId,
        ownerUid: profile.uid,
        devKey: msg.devKey === 'dev2' ? 'dev2' : 'dev1',
        role: msg.role,
        content: clampStr(msg.content, 32000),
        inputMode: msg.inputMode === 'voice' ? 'voice' : 'text',
        researchMode: msg.researchMode || 'chat',
        modelUsed: clampStr(msg.modelUsed || 'gemini-helium', 120),
        actions: Array.isArray(msg.actions) ? msg.actions.slice(0, 20) : [],
        sources: Array.isArray(msg.sources) ? msg.sources.slice(0, 40) : undefined,
        createdAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}
