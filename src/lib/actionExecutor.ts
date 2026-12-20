import { and, eq, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  diagrams,
  notes,
  projectPlans,
  projects,
  projectStages,
  reminders,
} from '../db/schema.ts';
import { buildAutoDiagramElements } from '../utils/assistantActions.ts';
import { addDaysIso } from '../utils/projectMetrics.ts';
import type { AssistantActionProposal } from '../types.ts';

function str(val: unknown, fallback = '', max = 400): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, max) : fallback;
}

function posIntOrNull(val: unknown): number | null {
  if (typeof val === 'number' && Number.isSafeInteger(val) && val > 0) return val;
  if (typeof val === 'string' && /^\d+$/.test(val.trim())) {
    const n = Number(val.trim());
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

function validDate(val: unknown, fallbackDays = 3): string {
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
    return val.trim();
  }
  return addDaysIso(new Date().toISOString().slice(0, 10), fallbackDays);
}

export interface ExecutedActionResult {
  action: AssistantActionProposal;
  entityType: 'project' | 'plan' | 'stage' | 'note' | 'reminder' | 'diagram';
  entity: unknown;
}

export async function executeValidatedAction(params: {
  action: AssistantActionProposal;
  userId: number;
  workspaceId: number;
  myDevSlot: 'dev1' | 'dev2';
  fallbackProjectId: number | null;
}): Promise<ExecutedActionResult> {
  const { action, userId, workspaceId, myDevSlot, fallbackProjectId } = params;
  const p = action.payload ?? {};

  const resolveProjectId = async (candidate: unknown): Promise<number | null> => {
    const id = posIntOrNull(candidate) ?? fallbackProjectId;
    if (!id) return null;
    const [row] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.id, id),
          or(and(eq(projects.workspaceId, workspaceId), eq(projects.visibility, 'shared')), eq(projects.ownerId, userId))
        )
      )
      .limit(1);
    return row ? row.id : null;
  };

  switch (action.type) {
    case 'create_project': {
      const title = str(p.title, action.label, 160);
      const goal = str(p.goal, '', 1000);
      const summary = str(p.summary, '', 2000);
      const statusRaw = str(p.status, 'idea', 20);
      const status = ['idea', 'planning', 'active', 'paused', 'review', 'done'].includes(statusRaw)
        ? statusRaw
        : 'idea';
      const priorityRaw = str(p.priority, 'medium', 20);
      const priority = ['low', 'medium', 'high'].includes(priorityRaw) ? priorityRaw : 'medium';
      const vis = str(p.visibility, 'shared', 20) === 'personal' ? 'personal' : 'shared';

      const [created] = await db
        .insert(projects)
        .values({
          ownerId: userId,
          workspaceId,
          visibility: vis,
          title,
          summary,
          goal,
          status,
          priority,
          leadDev: 'both',
          category: str(p.category, 'Yazılım', 80),
          targetDate: validDate(p.targetDate, 21),
          stalledReason: '',
          nextCheckpoint: goal ? `İlk adım: ${goal.slice(0, 72)}` : 'İlk aşama planını belirleyin.',
          lastActivityAt: new Date(),
        })
        .returning();

      const plans = [];
      const primaryPlanName = str(p.primaryPlanName, '', 180);
      if (primaryPlanName) {
        const [pl] = await db
          .insert(projectPlans)
          .values({
            ownerId: userId,
            projectId: created.id,
            name: primaryPlanName,
            kind: 'primary',
            rationale: str(p.primaryPlanRationale, '', 800),
            tradeoffs: '',
            status: 'active',
          })
          .returning();
        plans.push(pl);
      }
      const altPlanName = str(p.altPlanName, '', 180);
      if (altPlanName) {
        const [pl] = await db
          .insert(projectPlans)
          .values({
            ownerId: userId,
            projectId: created.id,
            name: altPlanName,
            kind: 'alternative',
            rationale: str(p.altPlanRationale, '', 800),
            tradeoffs: '',
            status: 'standby',
          })
          .returning();
        plans.push(pl);
      }

      return {
        entityType: 'project',
        action: { ...action, status: 'applied', createdEntityId: created.id },
        entity: {
          ...created,
          lastActivityAt: created.lastActivityAt.toISOString(),
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
          plans,
          stages: [],
        },
      };
    }

    case 'create_plan': {
      const targetProjId = await resolveProjectId(p.projectId);
      if (!targetProjId) throw new Error('Plan eklemek için geçerli bir proje seçilmeli.');
      const kind = str(p.kind, 'alternative', 20) === 'primary' ? 'primary' : 'alternative';
      const [created] = await db
        .insert(projectPlans)
        .values({
          ownerId: userId,
          projectId: targetProjId,
          name: str(p.name, action.label, 180),
          kind,
          rationale: str(p.rationale, '', 1200),
          tradeoffs: str(p.tradeoffs, '', 1200),
          status: kind === 'primary' ? 'active' : 'standby',
        })
        .returning();

      return {
        entityType: 'plan',
        action: { ...action, status: 'applied', createdEntityId: created.id },
        entity: { ...created, createdAt: created.createdAt.toISOString() },
      };
    }

    case 'create_stage': {
      const targetProjId = await resolveProjectId(p.projectId);
      if (!targetProjId) throw new Error('Aşama eklemek için geçerli bir proje seçilmeli.');
      const existingStages = await db
        .select({ id: projectStages.id })
        .from(projectStages)
        .where(eq(projectStages.projectId, targetProjId));
      const startDate = validDate(p.startDate, 0);
      const endDate = validDate(p.endDate, 7);
      const assigneeRaw = str(p.assignee, 'both', 12);
      const assignee = ['dev1', 'dev2', 'both'].includes(assigneeRaw) ? assigneeRaw : 'both';

      const [created] = await db
        .insert(projectStages)
        .values({
          ownerId: userId,
          projectId: targetProjId,
          planId: posIntOrNull(p.planId),
          title: str(p.title, action.label, 180),
          description: str(p.description, '', 1200),
          phaseOrder: existingStages.length + 1,
          status: 'todo',
          assignee,
          startDate,
          endDate: endDate >= startDate ? endDate : addDaysIso(startDate, 5),
          acceptanceCriteria: str(p.acceptanceCriteria, '', 600),
          nextStep: str(p.nextStep, '', 400),
        })
        .returning();

      return {
        entityType: 'stage',
        action: { ...action, status: 'applied', createdEntityId: created.id },
        entity: { ...created, updatedAt: created.updatedAt.toISOString() },
      };
    }

    case 'create_note': {
      const targetProjId = await resolveProjectId(p.projectId);
      const scopeRaw = str(p.scope, targetProjId ? 'project' : 'shared', 20);
      const scope = scopeRaw === 'personal' ? 'personal' : scopeRaw === 'shared' ? 'shared' : 'project';
      const visibility = scope === 'personal' || str(p.visibility, '', 20) === 'personal' ? 'personal' : 'shared';

      const [created] = await db
        .insert(notes)
        .values({
          ownerId: userId,
          workspaceId,
          projectId: targetProjId,
          stageId: null,
          authorDev: myDevSlot,
          scope,
          visibility,
          title: str(p.title, action.label, 180),
          content: str(p.content, action.summary, 6000),
          pinned: Boolean(p.pinned),
        })
        .returning();

      return {
        entityType: 'note',
        action: { ...action, status: 'applied', createdEntityId: created.id },
        entity: {
          ...created,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        },
      };
    }

    case 'create_reminder': {
      const targetProjId = await resolveProjectId(p.projectId);
      const assigneeRaw = str(p.assignee, 'both', 12);
      const assignee = ['dev1', 'dev2', 'both'].includes(assigneeRaw) ? assigneeRaw : 'both';
      const visibility = str(p.visibility, 'shared', 20) === 'personal' ? 'personal' : 'shared';

      const [created] = await db
        .insert(reminders)
        .values({
          ownerId: userId,
          workspaceId,
          projectId: targetProjId,
          stageId: null,
          assignee,
          visibility,
          title: str(p.title, action.label, 240),
          dueDate: validDate(p.dueDate, 2),
          completed: false,
        })
        .returning();

      return {
        entityType: 'reminder',
        action: { ...action, status: 'applied', createdEntityId: created.id },
        entity: { ...created, createdAt: created.createdAt.toISOString() },
      };
    }

    case 'create_diagram': {
      const targetProjId = await resolveProjectId(p.projectId);
      const visibility = str(p.visibility, 'shared', 20) === 'personal' ? 'personal' : 'shared';
      const elements = buildAutoDiagramElements(p.nodes, p.edges);
      const viewState = { offsetX: 40, offsetY: 40, zoom: 1, gridSnap: true, handDrawn: false };

      const [created] = await db
        .insert(diagrams)
        .values({
          ownerId: userId,
          workspaceId,
          projectId: targetProjId,
          visibility,
          title: str(p.title, action.label, 180),
          description: str(p.description, action.summary, 600),
          elementsJson: JSON.stringify(elements),
          appStateJson: JSON.stringify(viewState),
        })
        .returning();

      return {
        entityType: 'diagram',
        action: { ...action, status: 'applied', createdEntityId: created.id },
        entity: {
          id: created.id,
          projectId: created.projectId,
          visibility: created.visibility,
          ownerId: created.ownerId,
          title: created.title,
          description: created.description,
          elements,
          viewState,
          updatedAt: created.updatedAt.toISOString(),
        },
      };
    }
  }
}
