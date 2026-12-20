import crypto from 'crypto';
import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { db } from './index.ts';
import {
  activityLogs,
  assistantMemories,
  assistantMessages,
  assistantModels,
  assistantProviders,
  diagrams,
  notes,
  projectPlans,
  projects,
  projectStages,
  reminders,
  users,
  userSettings,
  workspaceMembers,
  workspaces,
} from './schema.ts';
import { createSeedWorkspace } from '../data/seedData.ts';
import type {
  ActivityActionType,
  ActivityEntityType,
  ActivityEntry,
  AssistantActionProposal,
  AssistantMessage,
  CanvasElement,
  CanvasViewState,
  DevKey,
  DiagramRecord,
  MemoryEntry,
  ModelRecord,
  NoteRecord,
  ProjectPlan,
  ProjectRecord,
  ProjectStage,
  ProviderRecord,
  ReminderRecord,
  StageChecklistItem,
  VisibilityScope,
  WorkspaceInfo,
  WorkspaceMember,
  WorkspaceSettings,
  WorkspaceSnapshot,
} from '../types.ts';

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function generateInviteCode(): string {
  return `MRD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export async function getOrCreateUser(uid: string, email: string, displayName?: string) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName ?? '',
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: displayName ?? '',
          updatedAt: new Date(),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Veritabanı kullanıcı senkronizasyonu başarısız oldu.', { cause: error });
  }
}

export async function getOrCreateUserWorkspace(userId: number): Promise<WorkspaceInfo> {
  try {
    let [membership] = await db
      .select()
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, userId))
      .limit(1);

    if (!membership) {
      const inviteCode = generateInviteCode();
      const [ws] = await db
        .insert(workspaces)
        .values({
          name: 'Meridyen Ortak Alan',
          inviteCode,
          createdById: userId,
        })
        .returning();

      [membership] = await db
        .insert(workspaceMembers)
        .values({
          workspaceId: ws.id,
          userId,
          role: 'owner',
          devSlot: 'dev1',
        })
        .onConflictDoNothing({ target: workspaceMembers.userId })
        .returning();

      if (!membership) {
        [membership] = await db
          .select()
          .from(workspaceMembers)
          .where(eq(workspaceMembers.userId, userId))
          .limit(1);
      }
    }

    const wsId = membership.workspaceId;

    // Backfill legacy rows owned by this user that don't yet have workspace_id
    await Promise.all([
      db.update(projects).set({ workspaceId: wsId }).where(and(eq(projects.ownerId, userId), isNull(projects.workspaceId))),
      db.update(notes).set({ workspaceId: wsId }).where(and(eq(notes.ownerId, userId), isNull(notes.workspaceId))),
      db.update(reminders).set({ workspaceId: wsId }).where(and(eq(reminders.ownerId, userId), isNull(reminders.workspaceId))),
      db.update(diagrams).set({ workspaceId: wsId }).where(and(eq(diagrams.ownerId, userId), isNull(diagrams.workspaceId))),
      db.update(assistantMemories).set({ workspaceId: wsId }).where(and(eq(assistantMemories.ownerId, userId), isNull(assistantMemories.workspaceId))),
      db.update(assistantMessages).set({ workspaceId: wsId }).where(and(eq(assistantMessages.ownerId, userId), isNull(assistantMessages.workspaceId))),
    ]);

    const [wsRow] = await db.select().from(workspaces).where(eq(workspaces.id, wsId)).limit(1);
    const memberRows = await db
      .select({
        userId: workspaceMembers.userId,
        role: workspaceMembers.role,
        devSlot: workspaceMembers.devSlot,
        email: users.email,
        displayName: users.displayName,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(eq(workspaceMembers.workspaceId, wsId))
      .orderBy(asc(workspaceMembers.joinedAt));

    const members: WorkspaceMember[] = memberRows.map((m) => ({
      userId: m.userId,
      email: m.email,
      displayName: m.displayName || m.email.split('@')[0] || 'Geliştirici',
      role: m.role === 'owner' ? 'owner' : 'member',
      devSlot: m.devSlot === 'dev2' ? 'dev2' : 'dev1',
    }));

    return {
      id: wsRow.id,
      name: wsRow.name,
      inviteCode: wsRow.inviteCode,
      myUserId: userId,
      myDevSlot: membership.devSlot === 'dev2' ? 'dev2' : 'dev1',
      myRole: membership.role === 'owner' ? 'owner' : 'member',
      members,
    };
  } catch (error) {
    console.error('Failed to resolve workspace:', error);
    throw new Error('Ortak çalışma alanı yüklenemedi.', { cause: error });
  }
}

export async function joinWorkspaceByInviteCode(userId: number, rawCode: string): Promise<WorkspaceInfo> {
  const normalized = rawCode.trim().toUpperCase();
  const [targetWs] = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.inviteCode, normalized))
    .limit(1);

  if (!targetWs) {
    throw new Error('Davet kodu geçersiz veya bulunamadı.');
  }

  const existingMembers = await db
    .select()
    .from(workspaceMembers)
    .where(eq(workspaceMembers.workspaceId, targetWs.id));

  const alreadyMember = existingMembers.some((m) => m.userId === userId);
  if (!alreadyMember && existingMembers.length >= 2) {
    throw new Error('Bu ortak çalışma alanı en fazla 2 geliştirici kapasitesine ulaştı.');
  }

  const devSlot: DevKey = existingMembers.some((m) => m.devSlot === 'dev1' && m.userId !== userId)
    ? 'dev2'
    : 'dev1';

  await db
    .insert(workspaceMembers)
    .values({
      workspaceId: targetWs.id,
      userId,
      role: targetWs.createdById === userId ? 'owner' : 'member',
      devSlot,
    })
    .onConflictDoUpdate({
      target: workspaceMembers.userId,
      set: {
        workspaceId: targetWs.id,
        role: targetWs.createdById === userId ? 'owner' : 'member',
        devSlot,
        joinedAt: new Date(),
      },
    });

  // Preserve the user's private records in the new workspace view
  await Promise.all([
    db.update(notes).set({ workspaceId: targetWs.id }).where(and(eq(notes.ownerId, userId), eq(notes.visibility, 'personal'))),
    db.update(reminders).set({ workspaceId: targetWs.id }).where(and(eq(reminders.ownerId, userId), eq(reminders.visibility, 'personal'))),
    db.update(diagrams).set({ workspaceId: targetWs.id }).where(and(eq(diagrams.ownerId, userId), eq(diagrams.visibility, 'personal'))),
  ]);

  return getOrCreateUserWorkspace(userId);
}

export async function ensureWorkspaceSeeded(ownerId: number) {
  try {
    const wsInfo = await getOrCreateUserWorkspace(ownerId);

    const existingSettings = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.ownerId, ownerId))
      .limit(1);

    if (existingSettings.length > 0) {
      return wsInfo;
    }

    const seed = createSeedWorkspace();

    await db
      .insert(userSettings)
      .values({
        ownerId,
        dev1Name: seed.settings.dev1Name,
        dev1Role: seed.settings.dev1Role,
        dev2Name: seed.settings.dev2Name,
        dev2Role: seed.settings.dev2Role,
        activeModelId: seed.settings.activeModelId,
        activeVoice: seed.settings.activeVoice,
        assistantPersona: seed.settings.assistantPersona,
        autoSaveMemory: seed.settings.autoSaveMemory,
        autoApplyActions: false,
        theme: seed.settings.theme,
      })
      .onConflictDoNothing({ target: userSettings.ownerId });

    const providerIdMap = new Map<number, number>();
    for (const p of seed.providers) {
      const [inserted] = await db
        .insert(assistantProviders)
        .values({
          ownerId,
          name: p.name,
          providerType: p.providerType,
          baseUrl: p.baseUrl,
          envKeyRef: p.envKeyRef,
          notes: p.notes,
          isBuiltIn: p.isBuiltIn,
          isEnabled: p.isEnabled,
        })
        .returning();
      providerIdMap.set(p.id, inserted.id);
    }

    for (const m of seed.models) {
      const mappedProviderId = providerIdMap.get(m.providerId);
      if (!mappedProviderId) continue;
      await db.insert(assistantModels).values({
        ownerId,
        providerId: mappedProviderId,
        modelId: m.modelId,
        displayName: m.displayName,
        roleTag: m.roleTag,
        thinkingLevel: m.thinkingLevel,
        contextWindow: m.contextWindow,
        isDefault: m.isDefault,
      });
    }

    // Only seed demo projects/notes/diagrams if the workspace is currently empty
    const existingProjects = await db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.workspaceId, wsInfo.id))
      .limit(1);

    if (existingProjects.length > 0) {
      return wsInfo;
    }

    const projectIdMap = new Map<number, number>();
    const planIdMap = new Map<number, number>();
    const stageIdMap = new Map<number, number>();

    for (const proj of seed.projects) {
      const [insertedProj] = await db
        .insert(projects)
        .values({
          ownerId,
          workspaceId: wsInfo.id,
          visibility: 'shared',
          title: proj.title,
          summary: proj.summary,
          goal: proj.goal,
          status: proj.status,
          priority: proj.priority,
          leadDev: proj.leadDev,
          category: proj.category,
          targetDate: proj.targetDate,
          stalledReason: proj.stalledReason,
          nextCheckpoint: proj.nextCheckpoint,
          lastActivityAt: new Date(proj.lastActivityAt),
        })
        .returning();
      projectIdMap.set(proj.id, insertedProj.id);

      for (const plan of proj.plans) {
        const [insertedPlan] = await db
          .insert(projectPlans)
          .values({
            ownerId,
            projectId: insertedProj.id,
            name: plan.name,
            kind: plan.kind,
            rationale: plan.rationale,
            tradeoffs: plan.tradeoffs,
            status: plan.status,
          })
          .returning();
        planIdMap.set(plan.id, insertedPlan.id);
      }

      for (const stage of proj.stages) {
        const mappedPlanId = stage.planId ? (planIdMap.get(stage.planId) ?? null) : null;
        const [insertedStage] = await db
          .insert(projectStages)
          .values({
            ownerId,
            projectId: insertedProj.id,
            planId: mappedPlanId,
            title: stage.title,
            description: stage.description,
            phaseOrder: stage.phaseOrder,
            status: stage.status,
            assignee: stage.assignee,
            startDate: stage.startDate,
            endDate: stage.endDate,
            acceptanceCriteria: stage.acceptanceCriteria,
            nextStep: stage.nextStep,
            checklistJson: JSON.stringify(stage.checklist ?? []),
          })
          .returning();
        stageIdMap.set(stage.id, insertedStage.id);
      }
    }

    for (const note of seed.notes) {
      await db.insert(notes).values({
        ownerId,
        workspaceId: wsInfo.id,
        projectId: note.projectId ? (projectIdMap.get(note.projectId) ?? null) : null,
        stageId: note.stageId ? (stageIdMap.get(note.stageId) ?? null) : null,
        authorDev: note.authorDev,
        scope: note.scope,
        visibility: note.scope === 'personal' ? 'personal' : 'shared',
        title: note.title,
        content: note.content,
        pinned: note.pinned,
      });
    }

    for (const rem of seed.reminders) {
      await db.insert(reminders).values({
        ownerId,
        workspaceId: wsInfo.id,
        projectId: rem.projectId ? (projectIdMap.get(rem.projectId) ?? null) : null,
        stageId: rem.stageId ? (stageIdMap.get(rem.stageId) ?? null) : null,
        assignee: rem.assignee,
        visibility: 'shared',
        title: rem.title,
        dueDate: rem.dueDate,
        completed: rem.completed,
      });
    }

    for (const diag of seed.diagrams) {
      await db.insert(diagrams).values({
        ownerId,
        workspaceId: wsInfo.id,
        projectId: diag.projectId ? (projectIdMap.get(diag.projectId) ?? null) : null,
        visibility: 'shared',
        title: diag.title,
        description: diag.description,
        elementsJson: JSON.stringify(diag.elements),
        appStateJson: JSON.stringify(diag.viewState),
      });
    }

    for (const mem of seed.memories) {
      await db.insert(assistantMemories).values({
        ownerId,
        workspaceId: wsInfo.id,
        projectId: mem.projectId ? (projectIdMap.get(mem.projectId) ?? null) : null,
        layer: mem.layer,
        title: mem.title,
        content: mem.content,
        pinned: mem.pinned,
      });
    }

    for (const msg of seed.messages) {
      await db.insert(assistantMessages).values({
        ownerId,
        workspaceId: wsInfo.id,
        projectId: msg.projectId ? (projectIdMap.get(msg.projectId) ?? null) : null,
        role: msg.role,
        content: msg.content,
        inputMode: msg.inputMode,
        modelUsed: msg.modelUsed,
        memoryRefsJson: JSON.stringify(msg.memoryRefs),
        actionsJson: '[]',
      });
    }

    return wsInfo;
  } catch (error) {
    console.error('Workspace seed failed:', error);
    throw new Error('Çalışma alanı başlangıç verileri oluşturulamadı.', { cause: error });
  }
}

export async function loadWorkspaceSnapshot(userId: number): Promise<WorkspaceSnapshot> {
  try {
    const wsInfo = await getOrCreateUserWorkspace(userId);
    const wsId = wsInfo.id;

    const projectFilter = or(
      and(eq(projects.workspaceId, wsId), eq(projects.visibility, 'shared')),
      eq(projects.ownerId, userId)
    );

    const [
      settingsRows,
      projectRows,
      noteRows,
      reminderRows,
      diagramRows,
      providerRows,
      modelRows,
      memoryRows,
      messageRows,
      activityRows,
    ] = await Promise.all([
      db.select().from(userSettings).where(eq(userSettings.ownerId, userId)).limit(1),
      db.select().from(projects).where(projectFilter).orderBy(desc(projects.updatedAt)),
      db
        .select()
        .from(notes)
        .where(
          or(
            and(eq(notes.workspaceId, wsId), eq(notes.visibility, 'shared')),
            and(eq(notes.ownerId, userId), eq(notes.visibility, 'personal')),
            eq(notes.ownerId, userId)
          )
        )
        .orderBy(desc(notes.pinned), desc(notes.updatedAt)),
      db
        .select()
        .from(reminders)
        .where(
          or(
            and(eq(reminders.workspaceId, wsId), eq(reminders.visibility, 'shared')),
            eq(reminders.ownerId, userId)
          )
        )
        .orderBy(asc(reminders.completed), asc(reminders.dueDate)),
      db
        .select()
        .from(diagrams)
        .where(
          or(
            and(eq(diagrams.workspaceId, wsId), eq(diagrams.visibility, 'shared')),
            eq(diagrams.ownerId, userId)
          )
        )
        .orderBy(desc(diagrams.updatedAt)),
      db.select().from(assistantProviders).where(eq(assistantProviders.ownerId, userId)).orderBy(asc(assistantProviders.id)),
      db.select().from(assistantModels).where(eq(assistantModels.ownerId, userId)).orderBy(asc(assistantModels.id)),
      db
        .select()
        .from(assistantMemories)
        .where(or(eq(assistantMemories.workspaceId, wsId), eq(assistantMemories.ownerId, userId)))
        .orderBy(desc(assistantMemories.pinned), desc(assistantMemories.updatedAt)),
      db
        .select()
        .from(assistantMessages)
        .where(or(eq(assistantMessages.workspaceId, wsId), eq(assistantMessages.ownerId, userId)))
        .orderBy(asc(assistantMessages.createdAt)),
      db
        .select()
        .from(activityLogs)
        .where(or(eq(activityLogs.workspaceId, wsId), eq(activityLogs.ownerId, userId)))
        .orderBy(desc(activityLogs.createdAt))
        .limit(80),
    ]);

    const visibleProjectIds = projectRows.map((p) => p.id);
    const [planRows, stageRows] = visibleProjectIds.length
      ? await Promise.all([
          db
            .select()
            .from(projectPlans)
            .where(inArray(projectPlans.projectId, visibleProjectIds))
            .orderBy(asc(projectPlans.id)),
          db
            .select()
            .from(projectStages)
            .where(inArray(projectStages.projectId, visibleProjectIds))
            .orderBy(asc(projectStages.phaseOrder), asc(projectStages.id)),
        ])
      : [[], []];

    const plansByProject = new Map<number, ProjectPlan[]>();
    for (const p of planRows) {
      const list = plansByProject.get(p.projectId) ?? [];
      list.push({
        id: p.id,
        projectId: p.projectId,
        name: p.name,
        kind: p.kind as ProjectPlan['kind'],
        rationale: p.rationale,
        tradeoffs: p.tradeoffs,
        status: p.status as ProjectPlan['status'],
        createdAt: p.createdAt.toISOString(),
      });
      plansByProject.set(p.projectId, list);
    }

    const stagesByProject = new Map<number, ProjectStage[]>();
    for (const s of stageRows) {
      const list = stagesByProject.get(s.projectId) ?? [];
      list.push({
        id: s.id,
        projectId: s.projectId,
        planId: s.planId,
        title: s.title,
        description: s.description,
        phaseOrder: s.phaseOrder,
        status: s.status as ProjectStage['status'],
        assignee: s.assignee as ProjectStage['assignee'],
        startDate: s.startDate,
        endDate: s.endDate,
        acceptanceCriteria: s.acceptanceCriteria,
        nextStep: s.nextStep,
        checklist: safeJsonParse<StageChecklistItem[]>(s.checklistJson, []),
        updatedAt: s.updatedAt.toISOString(),
      });
      stagesByProject.set(s.projectId, list);
    }

    const projectRecords: ProjectRecord[] = projectRows.map((row) => ({
      id: row.id,
      title: row.title,
      summary: row.summary,
      goal: row.goal,
      status: row.status as ProjectRecord['status'],
      priority: row.priority as ProjectRecord['priority'],
      leadDev: row.leadDev as ProjectRecord['leadDev'],
      category: row.category,
      targetDate: row.targetDate,
      stalledReason: row.stalledReason,
      nextCheckpoint: row.nextCheckpoint,
      visibility: (row.visibility === 'personal' ? 'personal' : 'shared') as VisibilityScope,
      ownerId: row.ownerId,
      lastActivityAt: row.lastActivityAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      plans: plansByProject.get(row.id) ?? [],
      stages: stagesByProject.get(row.id) ?? [],
    }));

    const noteRecords: NoteRecord[] = noteRows.map((n) => ({
      id: n.id,
      projectId: n.projectId,
      stageId: n.stageId,
      authorDev: n.authorDev as NoteRecord['authorDev'],
      scope: n.scope as NoteRecord['scope'],
      visibility: (n.visibility === 'personal' ? 'personal' : 'shared') as VisibilityScope,
      ownerId: n.ownerId,
      title: n.title,
      content: n.content,
      pinned: n.pinned,
      createdAt: n.createdAt.toISOString(),
      updatedAt: n.updatedAt.toISOString(),
    }));

    const reminderRecords: ReminderRecord[] = reminderRows.map((r) => ({
      id: r.id,
      projectId: r.projectId,
      stageId: r.stageId,
      assignee: r.assignee as ReminderRecord['assignee'],
      visibility: (r.visibility === 'personal' ? 'personal' : 'shared') as VisibilityScope,
      ownerId: r.ownerId,
      title: r.title,
      dueDate: r.dueDate,
      completed: r.completed,
      createdAt: r.createdAt.toISOString(),
    }));

    const defaultViewState: CanvasViewState = {
      offsetX: 40,
      offsetY: 40,
      zoom: 1,
      gridSnap: true,
      handDrawn: false,
    };

    const diagramRecords: DiagramRecord[] = diagramRows.map((d) => ({
      id: d.id,
      projectId: d.projectId,
      visibility: (d.visibility === 'personal' ? 'personal' : 'shared') as VisibilityScope,
      ownerId: d.ownerId,
      title: d.title,
      description: d.description,
      elements: safeJsonParse<CanvasElement[]>(d.elementsJson, []),
      viewState: {
        ...defaultViewState,
        ...safeJsonParse<Partial<CanvasViewState>>(d.appStateJson, {}),
      },
      updatedAt: d.updatedAt.toISOString(),
    }));

    const providerRecords: ProviderRecord[] = providerRows.map((p) => ({
      id: p.id,
      name: p.name,
      providerType: p.providerType as ProviderRecord['providerType'],
      baseUrl: p.baseUrl,
      envKeyRef: p.envKeyRef,
      notes: p.notes,
      isBuiltIn: p.isBuiltIn,
      isEnabled: p.isEnabled,
    }));

    const modelRecords: ModelRecord[] = modelRows.map((m) => ({
      id: m.id,
      providerId: m.providerId,
      modelId: m.modelId,
      displayName: m.displayName,
      roleTag: m.roleTag,
      thinkingLevel: m.thinkingLevel as ModelRecord['thinkingLevel'],
      contextWindow: m.contextWindow,
      isDefault: m.isDefault,
    }));

    const memoryRecords: MemoryEntry[] = memoryRows.map((m) => ({
      id: m.id,
      projectId: m.projectId,
      layer: m.layer as MemoryEntry['layer'],
      title: m.title,
      content: m.content,
      pinned: m.pinned,
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
    }));

    const messageRecords: AssistantMessage[] = messageRows.map((m) => ({
      id: m.id,
      projectId: m.projectId,
      role: m.role as AssistantMessage['role'],
      content: m.content,
      inputMode: m.inputMode as AssistantMessage['inputMode'],
      modelUsed: m.modelUsed,
      memoryRefs: safeJsonParse<number[]>(m.memoryRefsJson, []),
      actions: safeJsonParse<AssistantActionProposal[]>(m.actionsJson, []),
      createdAt: m.createdAt.toISOString(),
    }));

    const s = settingsRows[0];
    const settings: WorkspaceSettings = s
      ? {
          dev1Name: s.dev1Name,
          dev1Role: s.dev1Role,
          dev2Name: s.dev2Name,
          dev2Role: s.dev2Role,
          activeModelId: s.activeModelId,
          activeVoice: s.activeVoice,
          assistantPersona: s.assistantPersona,
          autoSaveMemory: s.autoSaveMemory,
          autoApplyActions: s.autoApplyActions,
          theme: s.theme === 'dark' ? 'dark' : 'light',
        }
      : { ...createSeedWorkspace().settings, autoApplyActions: false };

    const activityRecords: ActivityEntry[] = activityRows.map((a) => ({
      id: a.id,
      projectId: a.projectId,
      entityType: a.entityType as ActivityEntityType,
      entityTitle: a.entityTitle,
      action: a.action as ActivityActionType,
      actorName: a.actorName,
      detail: a.detail,
      createdAt: a.createdAt.toISOString(),
    }));

    return {
      workspaceInfo: wsInfo,
      projects: projectRecords,
      notes: noteRecords,
      reminders: reminderRecords,
      diagrams: diagramRecords,
      providers: providerRecords,
      models: modelRecords,
      memories: memoryRecords,
      messages: messageRecords,
      activities: activityRecords,
      settings,
    };
  } catch (error) {
    console.error('Failed to load workspace snapshot:', error);
    throw new Error('Çalışma alanı verileri okunamadı.', { cause: error });
  }
}

export async function touchProjectActivity(userId: number, workspaceId: number, projectId: number) {
  await db
    .update(projects)
    .set({ lastActivityAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(projects.id, projectId),
        or(and(eq(projects.workspaceId, workspaceId), eq(projects.visibility, 'shared')), eq(projects.ownerId, userId))
      )
    );
}

export async function recordActivity(input: {
  ownerId: number;
  workspaceId: number | null;
  projectId: number | null;
  entityType: ActivityEntityType;
  entityTitle: string;
  action: ActivityActionType;
  actorName: string;
  detail: string;
}): Promise<ActivityEntry | null> {
  try {
    const [row] = await db
      .insert(activityLogs)
      .values({
        ownerId: input.ownerId,
        workspaceId: input.workspaceId,
        projectId: input.projectId,
        entityType: input.entityType,
        entityTitle: input.entityTitle.slice(0, 180),
        action: input.action,
        actorName: input.actorName.slice(0, 80),
        detail: input.detail.slice(0, 320),
      })
      .returning();
    return {
      id: row.id,
      projectId: row.projectId,
      entityType: row.entityType as ActivityEntityType,
      entityTitle: row.entityTitle,
      action: row.action as ActivityActionType,
      actorName: row.actorName,
      detail: row.detail,
      createdAt: row.createdAt.toISOString(),
    };
  } catch (error) {
    console.error('recordActivity failed:', error);
    return null;
  }
}

