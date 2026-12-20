import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { and, desc, eq, or } from 'drizzle-orm';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { db } from './src/db/index.ts';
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
  userSettings,
  workspaces,
} from './src/db/schema.ts';
import {
  ensureWorkspaceSeeded,
  generateInviteCode,
  getOrCreateUser,
  getOrCreateUserWorkspace,
  joinWorkspaceByInviteCode,
  loadWorkspaceSnapshot,
  recordActivity,
  touchProjectActivity,
} from './src/db/repository.ts';
import {
  ai,
  ALLOWED_VOICES,
  audioAi,
  buildLayeredMemoryContext,
  resolveSafeModel,
} from './src/lib/geminiServer.ts';
import { executeValidatedAction } from './src/lib/actionExecutor.ts';
import {
  buildAutoDiagramElements,
  extractJsonObject,
  parseAssistantEnvelope,
} from './src/utils/assistantActions.ts';
import { buildRescuePlanDraft } from './src/utils/deskHelpers.ts';
import type { AssistantActionProposal, RescuePlanDraft, StageChecklistItem } from './src/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '12mb' }));

function parsePositiveId(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function isSafeHttpUrl(raw: string): boolean {
  if (!raw) return true;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function resolveOwner(req: AuthRequest) {
  const uid = req.user!.uid;
  const email = req.user!.email ?? '';
  const displayName = typeof req.user!.name === 'string' ? req.user!.name : '';
  return getOrCreateUser(uid, email, displayName);
}

const projectCreateSchema = z.object({
  title: z.string().trim().min(2).max(160),
  summary: z.string().max(2000).optional().default(''),
  goal: z.string().max(1000).optional().default(''),
  status: z.enum(['idea', 'planning', 'active', 'paused', 'review', 'done']).optional().default('idea'),
  priority: z.enum(['low', 'medium', 'high']).optional().default('medium'),
  leadDev: z.enum(['dev1', 'dev2', 'both']).optional().default('both'),
  visibility: z.enum(['shared', 'personal']).optional().default('shared'),
  category: z.string().max(80).optional().default('Yazılım'),
  targetDate: z.string().max(20).optional().default(''),
  stalledReason: z.string().max(500).optional().default(''),
  nextCheckpoint: z.string().max(500).optional().default(''),
  primaryPlanName: z.string().max(180).optional(),
  primaryPlanRationale: z.string().max(800).optional(),
  altPlanName: z.string().max(180).optional(),
  altPlanRationale: z.string().max(800).optional(),
});

const projectPatchSchema = projectCreateSchema.partial();

const planSchema = z.object({
  projectId: z.number().int().positive(),
  name: z.string().trim().min(2).max(180),
  kind: z.enum(['primary', 'alternative']).default('alternative'),
  rationale: z.string().max(1200).optional().default(''),
  tradeoffs: z.string().max(1200).optional().default(''),
  status: z.enum(['active', 'standby', 'archived']).optional().default('standby'),
});

const planPatchSchema = planSchema.partial().omit({ projectId: true });

const checklistItemSchema = z.object({
  id: z.string().min(1).max(80),
  text: z.string().trim().min(1).max(240),
  done: z.boolean(),
});

const stageCreateSchema = z.object({
  projectId: z.number().int().positive(),
  planId: z.number().int().positive().nullable().optional().default(null),
  title: z.string().trim().min(2).max(180),
  description: z.string().max(2000).optional().default(''),
  phaseOrder: z.number().int().min(1).max(200).optional().default(1),
  status: z.enum(['todo', 'in_progress', 'blocked', 'done']).optional().default('todo'),
  assignee: z.enum(['dev1', 'dev2', 'both']).optional().default('both'),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  acceptanceCriteria: z.string().max(1000).optional().default(''),
  nextStep: z.string().max(600).optional().default(''),
  checklist: z.array(checklistItemSchema).max(50).optional().default([]),
});

const stagePatchSchema = stageCreateSchema.partial().omit({ projectId: true });

const noteCreateSchema = z.object({
  projectId: z.number().int().positive().nullable().optional().default(null),
  stageId: z.number().int().positive().nullable().optional().default(null),
  authorDev: z.enum(['dev1', 'dev2']).default('dev1'),
  scope: z.enum(['personal', 'project', 'shared']).default('project'),
  visibility: z.enum(['shared', 'personal']).optional(),
  title: z.string().trim().min(1).max(180),
  content: z.string().max(12000).default(''),
  pinned: z.boolean().optional().default(false),
});

const notePatchSchema = noteCreateSchema.partial();

const reminderCreateSchema = z.object({
  projectId: z.number().int().positive().nullable().optional().default(null),
  stageId: z.number().int().positive().nullable().optional().default(null),
  assignee: z.enum(['dev1', 'dev2', 'both']).default('both'),
  visibility: z.enum(['shared', 'personal']).optional().default('shared'),
  title: z.string().trim().min(2).max(240),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  completed: z.boolean().optional().default(false),
});

const reminderPatchSchema = reminderCreateSchema.partial();

const diagramCreateSchema = z.object({
  projectId: z.number().int().positive().nullable().optional().default(null),
  visibility: z.enum(['shared', 'personal']).optional().default('shared'),
  title: z.string().trim().min(2).max(180),
  description: z.string().max(1000).optional().default(''),
  elements: z.array(z.unknown()).optional().default([]),
  viewState: z.record(z.string(), z.unknown()).optional().default({}),
});

const diagramPatchSchema = diagramCreateSchema.partial();

const providerCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  providerType: z.enum([
    'gemini_server',
    'openai_compatible',
    'anthropic_compatible',
    'local_ollama',
    'custom',
  ]),
  baseUrl: z.string().max(300).optional().default(''),
  envKeyRef: z.string().max(80).optional().default(''),
  notes: z.string().max(800).optional().default(''),
  isEnabled: z.boolean().optional().default(true),
});

const modelCreateSchema = z.object({
  providerId: z.number().int().positive(),
  modelId: z.string().trim().min(2).max(120),
  displayName: z.string().trim().min(2).max(140),
  roleTag: z.string().max(40).optional().default('general'),
  thinkingLevel: z.enum(['minimal', 'low', 'medium', 'high']).optional().default('medium'),
  contextWindow: z.number().int().min(1024).max(4000000).optional().default(128000),
  isDefault: z.boolean().optional().default(false),
});

const memoryCreateSchema = z.object({
  projectId: z.number().int().positive().nullable().optional().default(null),
  layer: z.enum(['working', 'decisions', 'developer', 'archive']).default('decisions'),
  title: z.string().trim().min(2).max(180),
  content: z.string().trim().min(2).max(4000),
  pinned: z.boolean().optional().default(false),
});

const memoryPatchSchema = memoryCreateSchema.partial();

const settingsPatchSchema = z.object({
  dev1Name: z.string().trim().min(1).max(60).optional(),
  dev1Role: z.string().trim().max(80).optional(),
  dev2Name: z.string().trim().min(1).max(60).optional(),
  dev2Role: z.string().trim().max(80).optional(),
  activeModelId: z.string().trim().min(2).max(120).optional(),
  activeVoice: z.string().trim().min(2).max(40).optional(),
  assistantPersona: z.string().max(2000).optional(),
  autoSaveMemory: z.boolean().optional(),
  autoApplyActions: z.boolean().optional(),
  theme: z.enum(['light', 'dark']).optional(),
});

const chatSchema = z.object({
  message: z.string().trim().min(1).max(6000),
  projectId: z.number().int().positive().nullable().optional().default(null),
  inputMode: z.enum(['text', 'voice']).optional().default('text'),
  modelId: z.string().max(120).optional(),
  autoApplyActions: z.boolean().optional(),
});

const joinWorkspaceSchema = z.object({
  inviteCode: z.string().trim().min(4).max(40),
});

const workspaceNameSchema = z.object({
  name: z.string().trim().min(2).max(80),
});

const actionUpdateSchema = z.object({
  messageId: z.number().int().positive(),
  actionId: z.string().trim().min(2).max(80),
});

const diagramGenerateSchema = z.object({
  prompt: z.string().trim().min(3).max(1000),
  title: z.string().trim().min(2).max(180).optional(),
  projectId: z.number().int().positive().nullable().optional().default(null),
  visibility: z.enum(['shared', 'personal']).optional().default('shared'),
});

const transcribeSchema = z.object({
  audioBase64: z.string().min(10).max(10_000_000),
  mimeType: z.enum(['audio/webm', 'audio/mp3', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4']).default('audio/webm'),
});

const ttsSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  voice: z.string().optional().default('Kore'),
});

// Workspace health endpoint (no DB probe, zero secrets)
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'meridyen-api' });
});

// Load entire workspace (bootstraps initial seed atomically on first sign-in)
app.get('/api/workspace', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveOwner(req);
    await ensureWorkspaceSeeded(user.id);
    const snapshot = await loadWorkspaceSnapshot(user.id);
    res.json({
      user: {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
      },
      snapshot,
    });
  } catch (error) {
    console.error('GET /api/workspace error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Sunucu hatası.' });
  }
});

// WORKSPACE SHARING & INVITES
app.post('/api/workspace/join', requireAuth, async (req: AuthRequest, res) => {
  const parsed = joinWorkspaceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Lütfen geçerli bir davet kodu girin.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    await joinWorkspaceByInviteCode(user.id, parsed.data.inviteCode);
    const snapshot = await loadWorkspaceSnapshot(user.id);
    res.json({ snapshot });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Çalışma alanına katılınamadı.' });
  }
});

app.post('/api/workspace/regenerate-invite', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    if (ws.myRole !== 'owner') {
      res.status(403).json({ error: 'Davet kodunu yalnızca çalışma alanı kurucusu yenileyebilir.' });
      return;
    }
    const newCode = generateInviteCode();
    await db.update(workspaces).set({ inviteCode: newCode }).where(eq(workspaces.id, ws.id));
    res.json({ inviteCode: newCode });
  } catch (error) {
    console.error('POST /api/workspace/regenerate-invite error:', error);
    res.status(500).json({ error: 'Davet kodu yenilenemedi.' });
  }
});

app.patch('/api/workspace/name', requireAuth, async (req: AuthRequest, res) => {
  const parsed = workspaceNameSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz çalışma alanı adı.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    await db.update(workspaces).set({ name: parsed.data.name }).where(eq(workspaces.id, ws.id));
    res.json({ name: parsed.data.name });
  } catch (error) {
    console.error('PATCH /api/workspace/name error:', error);
    res.status(500).json({ error: 'Çalışma alanı adı güncellenemedi.' });
  }
});

// PROJECTS
app.post('/api/projects', requireAuth, async (req: AuthRequest, res) => {
  const parsed = projectCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz proje bilgileri.', details: parsed.error.flatten() });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const d = parsed.data;
    const [created] = await db
      .insert(projects)
      .values({
        ownerId: user.id,
        workspaceId: ws.id,
        visibility: d.visibility,
        title: d.title,
        summary: d.summary,
        goal: d.goal,
        status: d.status,
        priority: d.priority,
        leadDev: d.leadDev,
        category: d.category,
        targetDate: d.targetDate,
        stalledReason: d.stalledReason,
        nextCheckpoint: d.nextCheckpoint,
        lastActivityAt: new Date(),
      })
      .returning();

    const createdPlans = [];
    if (d.primaryPlanName?.trim()) {
      const [primary] = await db
        .insert(projectPlans)
        .values({
          ownerId: user.id,
          projectId: created.id,
          name: d.primaryPlanName.trim(),
          kind: 'primary',
          rationale: d.primaryPlanRationale?.trim() ?? '',
          status: 'active',
        })
        .returning();
      createdPlans.push(primary);
    }
    if (d.altPlanName?.trim()) {
      const [alt] = await db
        .insert(projectPlans)
        .values({
          ownerId: user.id,
          projectId: created.id,
          name: d.altPlanName.trim(),
          kind: 'alternative',
          rationale: d.altPlanRationale?.trim() ?? '',
          status: 'standby',
        })
        .returning();
      createdPlans.push(alt);
    }

    res.status(201).json({
      project: {
        ...created,
        lastActivityAt: created.lastActivityAt.toISOString(),
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
        plans: createdPlans,
        stages: [],
      },
    });
  } catch (error) {
    console.error('POST /api/projects error:', error);
    res.status(500).json({ error: 'Proje oluşturulamadı.' });
  }
});

app.patch('/api/projects/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz proje kimliği.' });
    return;
  }
  const parsed = projectPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz güncelleme verisi.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const d = parsed.data;
    const [updated] = await db
      .update(projects)
      .set({
        ...(d.title !== undefined ? { title: d.title } : {}),
        ...(d.summary !== undefined ? { summary: d.summary } : {}),
        ...(d.goal !== undefined ? { goal: d.goal } : {}),
        ...(d.status !== undefined ? { status: d.status } : {}),
        ...(d.priority !== undefined ? { priority: d.priority } : {}),
        ...(d.leadDev !== undefined ? { leadDev: d.leadDev } : {}),
        ...(d.visibility !== undefined ? { visibility: d.visibility } : {}),
        ...(d.category !== undefined ? { category: d.category } : {}),
        ...(d.targetDate !== undefined ? { targetDate: d.targetDate } : {}),
        ...(d.stalledReason !== undefined ? { stalledReason: d.stalledReason } : {}),
        ...(d.nextCheckpoint !== undefined ? { nextCheckpoint: d.nextCheckpoint } : {}),
        lastActivityAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(projects.id, id),
          or(and(eq(projects.workspaceId, ws.id), eq(projects.visibility, 'shared')), eq(projects.ownerId, user.id))
        )
      )
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Proje bulunamadı.' });
      return;
    }
    res.json({ project: updated });
  } catch (error) {
    console.error('PATCH /api/projects error:', error);
    res.status(500).json({ error: 'Proje güncellenemedi.' });
  }
});

app.delete('/api/projects/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz proje kimliği.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [deleted] = await db
      .delete(projects)
      .where(
        and(
          eq(projects.id, id),
          or(and(eq(projects.workspaceId, ws.id), eq(projects.visibility, 'shared')), eq(projects.ownerId, user.id))
        )
      )
      .returning();
    if (!deleted) {
      res.status(404).json({ error: 'Proje bulunamadı.' });
      return;
    }
    res.json({ ok: true, id });
  } catch (error) {
    console.error('DELETE /api/projects error:', error);
    res.status(500).json({ error: 'Proje silinemedi.' });
  }
});

// PLANS
app.post('/api/plans', requireAuth, async (req: AuthRequest, res) => {
  const parsed = planSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz plan verisi.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const ownedProj = await db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.id, parsed.data.projectId),
          or(and(eq(projects.workspaceId, ws.id), eq(projects.visibility, 'shared')), eq(projects.ownerId, user.id))
        )
      )
      .limit(1);
    if (!ownedProj.length) {
      res.status(404).json({ error: 'Proje bulunamadı.' });
      return;
    }
    const [plan] = await db
      .insert(projectPlans)
      .values({ ...parsed.data, ownerId: user.id })
      .returning();
    await touchProjectActivity(user.id, ws.id, parsed.data.projectId);
    res.status(201).json({ plan });
  } catch (error) {
    console.error('POST /api/plans error:', error);
    res.status(500).json({ error: 'Plan kaydedilemedi.' });
  }
});

app.post('/api/plans/:id/promote', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz plan kimliği.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [target] = await db.select().from(projectPlans).where(eq(projectPlans.id, id)).limit(1);
    if (!target) {
      res.status(404).json({ error: 'Plan bulunamadı.' });
      return;
    }
    const [proj] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.id, target.projectId),
          or(and(eq(projects.workspaceId, ws.id), eq(projects.visibility, 'shared')), eq(projects.ownerId, user.id))
        )
      )
      .limit(1);
    if (!proj) {
      res.status(403).json({ error: 'Bu planı değiştirme yetkiniz yok.' });
      return;
    }

    await db
      .update(projectPlans)
      .set({ kind: 'alternative', status: 'standby' })
      .where(eq(projectPlans.projectId, target.projectId));

    const [promoted] = await db
      .update(projectPlans)
      .set({ kind: 'primary', status: 'active' })
      .where(eq(projectPlans.id, id))
      .returning();

    await touchProjectActivity(user.id, ws.id, target.projectId);
    const updatedPlans = await db.select().from(projectPlans).where(eq(projectPlans.projectId, target.projectId));
    res.json({ promoted, plans: updatedPlans });
  } catch (error) {
    console.error('POST /api/plans/:id/promote error:', error);
    res.status(500).json({ error: 'Plan geçişi yapılamadı.' });
  }
});

app.patch('/api/plans/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz plan kimliği.' });
    return;
  }
  const parsed = planPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz plan güncellemesi.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [target] = await db.select().from(projectPlans).where(eq(projectPlans.id, id)).limit(1);
    if (!target) {
      res.status(404).json({ error: 'Plan bulunamadı.' });
      return;
    }
    const [proj] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.id, target.projectId),
          or(and(eq(projects.workspaceId, ws.id), eq(projects.visibility, 'shared')), eq(projects.ownerId, user.id))
        )
      )
      .limit(1);
    if (!proj) {
      res.status(403).json({ error: 'Bu planı düzenleme yetkiniz yok.' });
      return;
    }
    const [updated] = await db
      .update(projectPlans)
      .set(parsed.data)
      .where(eq(projectPlans.id, id))
      .returning();
    await touchProjectActivity(user.id, ws.id, updated.projectId);
    res.json({ plan: updated });
  } catch (error) {
    console.error('PATCH /api/plans error:', error);
    res.status(500).json({ error: 'Plan güncellenemedi.' });
  }
});

app.delete('/api/plans/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz plan kimliği.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [target] = await db.select().from(projectPlans).where(eq(projectPlans.id, id)).limit(1);
    if (!target) {
      res.status(404).json({ error: 'Plan bulunamadı.' });
      return;
    }
    const [proj] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.id, target.projectId),
          or(and(eq(projects.workspaceId, ws.id), eq(projects.visibility, 'shared')), eq(projects.ownerId, user.id))
        )
      )
      .limit(1);
    if (!proj) {
      res.status(403).json({ error: 'Bu planı silme yetkiniz yok.' });
      return;
    }
    await db.delete(projectPlans).where(eq(projectPlans.id, id));
    res.json({ ok: true, id });
  } catch (error) {
    console.error('DELETE /api/plans error:', error);
    res.status(500).json({ error: 'Plan silinemedi.' });
  }
});

// STAGES
app.post('/api/stages', requireAuth, async (req: AuthRequest, res) => {
  const parsed = stageCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz aşama verisi.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const ownedProj = await db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.id, parsed.data.projectId),
          or(and(eq(projects.workspaceId, ws.id), eq(projects.visibility, 'shared')), eq(projects.ownerId, user.id))
        )
      )
      .limit(1);
    if (!ownedProj.length) {
      res.status(404).json({ error: 'Proje bulunamadı.' });
      return;
    }
    const { checklist, ...stageData } = parsed.data;
    const [stage] = await db
      .insert(projectStages)
      .values({ ...stageData, checklistJson: JSON.stringify(checklist ?? []), ownerId: user.id })
      .returning();
    await touchProjectActivity(user.id, ws.id, parsed.data.projectId);
    res.status(201).json({ stage: { ...stage, checklist: checklist ?? [] } });
  } catch (error) {
    console.error('POST /api/stages error:', error);
    res.status(500).json({ error: 'Aşama oluşturulamadı.' });
  }
});

const stageReorderSchema = z.object({
  projectId: z.number().int().positive(),
  orderedStageIds: z.array(z.number().int().positive()).min(1).max(200),
});

app.post('/api/stages/reorder', requireAuth, async (req: AuthRequest, res) => {
  const parsed = stageReorderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz aşama sıralaması.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [proj] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.id, parsed.data.projectId),
          or(and(eq(projects.workspaceId, ws.id), eq(projects.visibility, 'shared')), eq(projects.ownerId, user.id))
        )
      )
      .limit(1);
    if (!proj) {
      res.status(404).json({ error: 'Proje bulunamadı.' });
      return;
    }
    const now = new Date();
    for (let idx = 0; idx < parsed.data.orderedStageIds.length; idx += 1) {
      const stageId = parsed.data.orderedStageIds[idx];
      await db
        .update(projectStages)
        .set({ phaseOrder: idx + 1, updatedAt: now })
        .where(and(eq(projectStages.id, stageId), eq(projectStages.projectId, parsed.data.projectId)));
    }
    await touchProjectActivity(user.id, ws.id, parsed.data.projectId);
    res.json({ ok: true });
  } catch (error) {
    console.error('POST /api/stages/reorder error:', error);
    res.status(500).json({ error: 'Aşama sırası güncellenemedi.' });
  }
});

app.patch('/api/stages/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz aşama kimliği.' });
    return;
  }
  const parsed = stagePatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz aşama güncellemesi.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [existing] = await db.select().from(projectStages).where(eq(projectStages.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Aşama bulunamadı.' });
      return;
    }
    const [proj] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.id, existing.projectId),
          or(and(eq(projects.workspaceId, ws.id), eq(projects.visibility, 'shared')), eq(projects.ownerId, user.id))
        )
      )
      .limit(1);
    if (!proj) {
      res.status(403).json({ error: 'Bu aşamayı düzenleme yetkiniz yok.' });
      return;
    }
    const { checklist, ...stagePatch } = parsed.data;
    const updatePayload: Record<string, unknown> = { ...stagePatch, updatedAt: new Date() };
    if (checklist !== undefined) {
      updatePayload.checklistJson = JSON.stringify(checklist);
    }
    const [updated] = await db
      .update(projectStages)
      .set(updatePayload)
      .where(eq(projectStages.id, id))
      .returning();
    await touchProjectActivity(user.id, ws.id, updated.projectId);
    let parsedChecklist: StageChecklistItem[] = [];
    try {
      parsedChecklist = JSON.parse(updated.checklistJson || '[]') as StageChecklistItem[];
    } catch {
      parsedChecklist = [];
    }
    res.json({ stage: { ...updated, checklist: parsedChecklist } });
  } catch (error) {
    console.error('PATCH /api/stages error:', error);
    res.status(500).json({ error: 'Aşama güncellenemedi.' });
  }
});

app.delete('/api/stages/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz aşama kimliği.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [existing] = await db.select().from(projectStages).where(eq(projectStages.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Aşama bulunamadı.' });
      return;
    }
    const [proj] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.id, existing.projectId),
          or(and(eq(projects.workspaceId, ws.id), eq(projects.visibility, 'shared')), eq(projects.ownerId, user.id))
        )
      )
      .limit(1);
    if (!proj) {
      res.status(403).json({ error: 'Bu aşamayı silme yetkiniz yok.' });
      return;
    }
    await db.delete(projectStages).where(eq(projectStages.id, id));
    res.json({ ok: true, id });
  } catch (error) {
    console.error('DELETE /api/stages error:', error);
    res.status(500).json({ error: 'Aşama silinemedi.' });
  }
});

// NOTES (strict personal privacy + shared workspace access)
app.post('/api/notes', requireAuth, async (req: AuthRequest, res) => {
  const parsed = noteCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz not verisi.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const visibility = parsed.data.visibility ?? (parsed.data.scope === 'personal' ? 'personal' : 'shared');
    const [note] = await db
      .insert(notes)
      .values({ ...parsed.data, visibility, ownerId: user.id, workspaceId: ws.id })
      .returning();
    if (note.projectId) {
      await touchProjectActivity(user.id, ws.id, note.projectId);
    }
    res.status(201).json({
      note: {
        ...note,
        createdAt: note.createdAt.toISOString(),
        updatedAt: note.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('POST /api/notes error:', error);
    res.status(500).json({ error: 'Not kaydedilemedi.' });
  }
});

app.patch('/api/notes/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz not kimliği.' });
    return;
  }
  const parsed = notePatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz not güncellemesi.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [updated] = await db
      .update(notes)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(
        and(
          eq(notes.id, id),
          or(and(eq(notes.workspaceId, ws.id), eq(notes.visibility, 'shared')), eq(notes.ownerId, user.id))
        )
      )
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Not bulunamadı.' });
      return;
    }
    res.json({
      note: {
        ...updated,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('PATCH /api/notes error:', error);
    res.status(500).json({ error: 'Not güncellenemedi.' });
  }
});

app.delete('/api/notes/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz not kimliği.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [deleted] = await db
      .delete(notes)
      .where(
        and(
          eq(notes.id, id),
          or(and(eq(notes.workspaceId, ws.id), eq(notes.visibility, 'shared')), eq(notes.ownerId, user.id))
        )
      )
      .returning();
    if (!deleted) {
      res.status(404).json({ error: 'Not bulunamadı.' });
      return;
    }
    res.json({ ok: true, id });
  } catch (error) {
    console.error('DELETE /api/notes error:', error);
    res.status(500).json({ error: 'Not silinemedi.' });
  }
});

// REMINDERS
app.post('/api/reminders', requireAuth, async (req: AuthRequest, res) => {
  const parsed = reminderCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz hatırlatıcı verisi.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [reminder] = await db
      .insert(reminders)
      .values({ ...parsed.data, ownerId: user.id, workspaceId: ws.id })
      .returning();
    res.status(201).json({ reminder });
  } catch (error) {
    console.error('POST /api/reminders error:', error);
    res.status(500).json({ error: 'Hatırlatıcı oluşturulamadı.' });
  }
});

app.patch('/api/reminders/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz hatırlatıcı kimliği.' });
    return;
  }
  const parsed = reminderPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz güncelleme verisi.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [updated] = await db
      .update(reminders)
      .set(parsed.data)
      .where(
        and(
          eq(reminders.id, id),
          or(and(eq(reminders.workspaceId, ws.id), eq(reminders.visibility, 'shared')), eq(reminders.ownerId, user.id))
        )
      )
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Hatırlatıcı bulunamadı.' });
      return;
    }
    res.json({ reminder: updated });
  } catch (error) {
    console.error('PATCH /api/reminders error:', error);
    res.status(500).json({ error: 'Hatırlatıcı güncellenemedi.' });
  }
});

app.delete('/api/reminders/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz hatırlatıcı kimliği.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [deleted] = await db
      .delete(reminders)
      .where(
        and(
          eq(reminders.id, id),
          or(and(eq(reminders.workspaceId, ws.id), eq(reminders.visibility, 'shared')), eq(reminders.ownerId, user.id))
        )
      )
      .returning();
    if (!deleted) {
      res.status(404).json({ error: 'Hatırlatıcı bulunamadı.' });
      return;
    }
    res.json({ ok: true, id });
  } catch (error) {
    console.error('DELETE /api/reminders error:', error);
    res.status(500).json({ error: 'Hatırlatıcı silinemedi.' });
  }
});

// DIAGRAMS
app.post('/api/diagrams', requireAuth, async (req: AuthRequest, res) => {
  const parsed = diagramCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz diyagram verisi.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [created] = await db
      .insert(diagrams)
      .values({
        ownerId: user.id,
        workspaceId: ws.id,
        visibility: parsed.data.visibility,
        projectId: parsed.data.projectId,
        title: parsed.data.title,
        description: parsed.data.description,
        elementsJson: JSON.stringify(parsed.data.elements),
        appStateJson: JSON.stringify(parsed.data.viewState),
      })
      .returning();
    res.status(201).json({
      diagram: {
        id: created.id,
        projectId: created.projectId,
        visibility: created.visibility,
        ownerId: created.ownerId,
        title: created.title,
        description: created.description,
        elements: parsed.data.elements,
        viewState: parsed.data.viewState,
        updatedAt: created.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('POST /api/diagrams error:', error);
    res.status(500).json({ error: 'Diyagram oluşturulamadı.' });
  }
});

app.patch('/api/diagrams/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz diyagram kimliği.' });
    return;
  }
  const parsed = diagramPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz diyagram güncellemesi.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const d = parsed.data;
    const [updated] = await db
      .update(diagrams)
      .set({
        ...(d.title !== undefined ? { title: d.title } : {}),
        ...(d.description !== undefined ? { description: d.description } : {}),
        ...(d.projectId !== undefined ? { projectId: d.projectId } : {}),
        ...(d.visibility !== undefined ? { visibility: d.visibility } : {}),
        ...(d.elements !== undefined ? { elementsJson: JSON.stringify(d.elements) } : {}),
        ...(d.viewState !== undefined ? { appStateJson: JSON.stringify(d.viewState) } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(diagrams.id, id),
          or(and(eq(diagrams.workspaceId, ws.id), eq(diagrams.visibility, 'shared')), eq(diagrams.ownerId, user.id))
        )
      )
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Diyagram bulunamadı.' });
      return;
    }
    res.json({ ok: true, id: updated.id, updatedAt: updated.updatedAt.toISOString() });
  } catch (error) {
    console.error('PATCH /api/diagrams error:', error);
    res.status(500).json({ error: 'Diyagram kaydedilemedi.' });
  }
});

app.delete('/api/diagrams/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz diyagram kimliği.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [deleted] = await db
      .delete(diagrams)
      .where(
        and(
          eq(diagrams.id, id),
          or(and(eq(diagrams.workspaceId, ws.id), eq(diagrams.visibility, 'shared')), eq(diagrams.ownerId, user.id))
        )
      )
      .returning();
    if (!deleted) {
      res.status(404).json({ error: 'Diyagram bulunamadı.' });
      return;
    }
    res.json({ ok: true, id });
  } catch (error) {
    console.error('DELETE /api/diagrams error:', error);
    res.status(500).json({ error: 'Diyagram silinemedi.' });
  }
});

app.post('/api/diagrams/generate', requireAuth, async (req: AuthRequest, res) => {
  const parsed = diagramGenerateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Diyagram açıklaması geçersiz.' });
    return;
  }
  if (!process.env['GEMINI_API_KEY']) {
    res.status(503).json({ error: 'Gemini sunucu anahtarı henüz yapılandırılmamış.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const prompt = `Aşağıdaki Türkçe fikir veya mimari açıklama için sade bir akış diyagramı JSON'u üret.
SADECE şu JSON formatında yanıt ver:
{"title":"Kısa Başlık","nodes":[{"id":"n1","label":"Adım","kind":"step|decision|outcome|plan_b|risk"}],"edges":[{"from":"n1","to":"n2","label":"isteğe bağlı"}]}
En fazla 7 düğüm ve 9 ok olsun. Plan B veya alternatif yol mutlaka eklensin.

Açıklama: ${parsed.data.prompt}`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      store: false,
    });

    const parsedJson = parseAssistantEnvelope(interaction.output_text ?? '');
    let nodes: unknown = [];
    let edges: unknown = [];
    try {
      const rawObj = JSON.parse((interaction.output_text ?? '').replace(/```json|```/gi, '').trim());
      nodes = rawObj.nodes ?? [];
      edges = rawObj.edges ?? [];
    } catch {
      // Uses deterministic Plan B fallback inside buildAutoDiagramElements
    }

    const elements = buildAutoDiagramElements(nodes, edges);
    const viewState = { offsetX: 40, offsetY: 40, zoom: 1, gridSnap: true, handDrawn: false };
    const title = parsed.data.title || parsedJson.reply.slice(0, 60) || 'Yapay Zeka Diyagramı';

    const [created] = await db
      .insert(diagrams)
      .values({
        ownerId: user.id,
        workspaceId: ws.id,
        visibility: parsed.data.visibility,
        projectId: parsed.data.projectId,
        title,
        description: parsed.data.prompt.slice(0, 300),
        elementsJson: JSON.stringify(elements),
        appStateJson: JSON.stringify(viewState),
      })
      .returning();

    res.status(201).json({
      diagram: {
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
    });
  } catch (error) {
    console.error('POST /api/diagrams/generate error:', error);
    res.status(502).json({ error: 'Diyagram otomatik oluşturulamadı.' });
  }
});

// PROVIDERS & MODELS
app.post('/api/providers', requireAuth, async (req: AuthRequest, res) => {
  const parsed = providerCreateSchema.safeParse(req.body);
  if (!parsed.success || !isSafeHttpUrl(parsed.data.baseUrl)) {
    res.status(400).json({ error: 'Geçerli bir sağlayıcı adı ve HTTP/HTTPS adresi girin.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const [provider] = await db
      .insert(assistantProviders)
      .values({ ...parsed.data, ownerId: user.id, isBuiltIn: false })
      .returning();
    res.status(201).json({ provider });
  } catch (error) {
    console.error('POST /api/providers error:', error);
    res.status(500).json({ error: 'Sağlayıcı kaydedilemedi.' });
  }
});

app.delete('/api/providers/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz sağlayıcı kimliği.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const [deleted] = await db
      .delete(assistantProviders)
      .where(
        and(
          eq(assistantProviders.id, id),
          eq(assistantProviders.ownerId, user.id),
          eq(assistantProviders.isBuiltIn, false)
        )
      )
      .returning();
    if (!deleted) {
      res.status(404).json({ error: 'Silinebilir sağlayıcı bulunamadı.' });
      return;
    }
    res.json({ ok: true, id });
  } catch (error) {
    console.error('DELETE /api/providers error:', error);
    res.status(500).json({ error: 'Sağlayıcı silinemedi.' });
  }
});

app.post('/api/models', requireAuth, async (req: AuthRequest, res) => {
  const parsed = modelCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz model bilgileri.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ownedProvider = await db
      .select({ id: assistantProviders.id })
      .from(assistantProviders)
      .where(and(eq(assistantProviders.id, parsed.data.providerId), eq(assistantProviders.ownerId, user.id)))
      .limit(1);
    if (!ownedProvider.length) {
      res.status(404).json({ error: 'Sağlayıcı bulunamadı.' });
      return;
    }
    if (parsed.data.isDefault) {
      await db
        .update(assistantModels)
        .set({ isDefault: false })
        .where(eq(assistantModels.ownerId, user.id));
    }
    const [model] = await db
      .insert(assistantModels)
      .values({ ...parsed.data, ownerId: user.id })
      .returning();
    res.status(201).json({ model });
  } catch (error) {
    console.error('POST /api/models error:', error);
    res.status(500).json({ error: 'Model kaydedilemedi.' });
  }
});

app.delete('/api/models/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz model kimliği.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const [deleted] = await db
      .delete(assistantModels)
      .where(and(eq(assistantModels.id, id), eq(assistantModels.ownerId, user.id)))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: 'Model bulunamadı.' });
      return;
    }
    res.json({ ok: true, id });
  } catch (error) {
    console.error('DELETE /api/models error:', error);
    res.status(500).json({ error: 'Model silinemedi.' });
  }
});

// SETTINGS
app.patch('/api/settings', requireAuth, async (req: AuthRequest, res) => {
  const parsed = settingsPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz ayar verisi.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    await ensureWorkspaceSeeded(user.id);
    const [updated] = await db
      .update(userSettings)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(userSettings.ownerId, user.id))
      .returning();
    res.json({ settings: updated });
  } catch (error) {
    console.error('PATCH /api/settings error:', error);
    res.status(500).json({ error: 'Ayarlar güncellenemedi.' });
  }
});

// LAYERED MEMORY
app.post('/api/memories', requireAuth, async (req: AuthRequest, res) => {
  const parsed = memoryCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz hafıza kaydı.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const [memory] = await db
      .insert(assistantMemories)
      .values({ ...parsed.data, ownerId: user.id })
      .returning();
    res.status(201).json({
      memory: {
        ...memory,
        createdAt: memory.createdAt.toISOString(),
        updatedAt: memory.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('POST /api/memories error:', error);
    res.status(500).json({ error: 'Hafıza kaydı eklenemedi.' });
  }
});

app.patch('/api/memories/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz hafıza kimliği.' });
    return;
  }
  const parsed = memoryPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz güncelleme verisi.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const [updated] = await db
      .update(assistantMemories)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(assistantMemories.id, id), eq(assistantMemories.ownerId, user.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Hafıza kaydı bulunamadı.' });
      return;
    }
    res.json({
      memory: {
        ...updated,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('PATCH /api/memories error:', error);
    res.status(500).json({ error: 'Hafıza kaydı güncellenemedi.' });
  }
});

app.delete('/api/memories/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Geçersiz hafıza kimliği.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const [deleted] = await db
      .delete(assistantMemories)
      .where(and(eq(assistantMemories.id, id), eq(assistantMemories.ownerId, user.id)))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: 'Hafıza kaydı bulunamadı.' });
      return;
    }
    res.json({ ok: true, id });
  } catch (error) {
    console.error('DELETE /api/memories error:', error);
    res.status(500).json({ error: 'Hafıza kaydı silinemedi.' });
  }
});

// ASSISTANT CHAT (Gemini Interactions API + Layered Memory + Structured Actions)
app.post('/api/assistant/chat', requireAuth, async (req: AuthRequest, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Lütfen geçerli bir mesaj yazın.' });
    return;
  }
  if (!process.env['GEMINI_API_KEY']) {
    res.status(503).json({
      error: 'Gemini sunucu anahtarı henüz yapılandırılmamış. Lütfen Settings > Secrets panelini kontrol edin.',
    });
    return;
  }

  try {
    const user = await resolveOwner(req);
    const ws = await ensureWorkspaceSeeded(user.id);
    const snapshot = await loadWorkspaceSnapshot(user.id);

    const modelToUse = resolveSafeModel(parsed.data.modelId ?? snapshot.settings.activeModelId);
    const shouldAutoApply = parsed.data.autoApplyActions ?? Boolean(snapshot.settings.autoApplyActions);

    const { contextText, usedMemoryIds } = buildLayeredMemoryContext({
      settings: snapshot.settings,
      projects: snapshot.projects,
      memories: snapshot.memories,
      activeProjectId: parsed.data.projectId,
    });

    const recentMessages = await db
      .select()
      .from(assistantMessages)
      .where(or(eq(assistantMessages.workspaceId, ws.id), eq(assistantMessages.ownerId, user.id)))
      .orderBy(desc(assistantMessages.createdAt))
      .limit(8);

    const historyText = recentMessages
      .reverse()
      .map((m) => `${m.role === 'user' ? 'Geliştirici' : 'Asistan'}: ${m.content}`)
      .join('\n');

    const [savedUserMsg] = await db
      .insert(assistantMessages)
      .values({
        ownerId: user.id,
        workspaceId: ws.id,
        projectId: parsed.data.projectId,
        role: 'user',
        content: parsed.data.message,
        inputMode: parsed.data.inputMode,
        modelUsed: modelToUse,
        memoryRefsJson: JSON.stringify(usedMemoryIds),
        actionsJson: '[]',
      })
      .returning();

    const systemInstruction = `${snapshot.settings.assistantPersona}

Aşağıda çalışma alanının katmanlı hafızası ve aktif projeleri yer alıyor.
ZORUNLU YANIT FORMATI: Geçerli bir JSON nesnesi döndür (Markdown kod bloğu kullanma):
{
  "reply": "Kullanıcıya özlü, net, eyleme dönük Türkçe yanıt",
  "memoryCandidate": null veya {"layer":"working|decisions|developer|archive","title":"Kısa başlık","content":"Özet"},
  "actions": [
    // Sadece kullanıcı yeni bir proje, plan, aşama, not, hatırlatıcı veya diyagram oluşturmanı/önermeni istediğinde en fazla 4 adet aksiyon öner:
    // Tip 1: {"type":"create_project","label":"...","summary":"...","payload":{"title":"...","goal":"...","summary":"...","status":"idea|planning|active","visibility":"shared|personal","primaryPlanName":"...","altPlanName":"..."}}
    // Tip 2: {"type":"create_plan","label":"...","summary":"...","payload":{"projectId":1,"name":"...","kind":"alternative|primary","rationale":"...","tradeoffs":"..."}}
    // Tip 3: {"type":"create_stage","label":"...","summary":"...","payload":{"projectId":1,"title":"...","description":"...","assignee":"dev1|dev2|both","startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD","nextStep":"..."}}
    // Tip 4: {"type":"create_note","label":"...","summary":"...","payload":{"projectId":null,"scope":"personal|shared|project","visibility":"personal|shared","title":"...","content":"..."}}
    // Tip 5: {"type":"create_reminder","label":"...","summary":"...","payload":{"projectId":null,"assignee":"dev1|dev2|both","visibility":"personal|shared","title":"...","dueDate":"YYYY-MM-DD"}}
    // Tip 6: {"type":"create_diagram","label":"...","summary":"...","payload":{"projectId":null,"visibility":"shared|personal","title":"...","description":"...","nodes":[{"id":"n1","label":"Adım","kind":"step|decision|outcome|plan_b|risk"}],"edges":[{"from":"n1","to":"n2","label":"Evet"}]}}
  ]
}

${contextText}`;

    const promptInput = historyText
      ? `Önceki sohbet özeti:\n${historyText}\n\nYeni geliştirici mesajı:\n${parsed.data.message}`
      : parsed.data.message;

    const interaction = await ai.interactions.create({
      model: modelToUse,
      input: promptInput,
      system_instruction: systemInstruction,
      store: false,
    });

    const envelope = parseAssistantEnvelope(interaction.output_text ?? '');
    let finalActions: AssistantActionProposal[] = envelope.actions;
    const executedEntities: Array<{ entityType: string; entity: unknown; actionId: string }> = [];

    if (shouldAutoApply && finalActions.length > 0) {
      const updatedActions: AssistantActionProposal[] = [];
      for (const act of finalActions) {
        try {
          const result = await executeValidatedAction({
            action: act,
            userId: user.id,
            workspaceId: ws.id,
            myDevSlot: ws.myDevSlot,
            fallbackProjectId: parsed.data.projectId,
          });
          updatedActions.push(result.action);
          executedEntities.push({ entityType: result.entityType, entity: result.entity, actionId: act.id });
        } catch (execErr) {
          console.error('Auto-apply action skipped:', execErr);
          updatedActions.push(act);
        }
      }
      finalActions = updatedActions;
    }

    const [savedReply] = await db
      .insert(assistantMessages)
      .values({
        ownerId: user.id,
        workspaceId: ws.id,
        projectId: parsed.data.projectId,
        role: 'assistant',
        content: envelope.reply,
        inputMode: 'text',
        modelUsed: modelToUse,
        memoryRefsJson: JSON.stringify(usedMemoryIds),
        actionsJson: JSON.stringify(finalActions),
      })
      .returning();

    let createdMemory = null;
    if (envelope.memoryCandidate && snapshot.settings.autoSaveMemory) {
      const [mem] = await db
        .insert(assistantMemories)
        .values({
          ownerId: user.id,
          workspaceId: ws.id,
          projectId: parsed.data.projectId,
          layer: envelope.memoryCandidate.layer,
          title: envelope.memoryCandidate.title,
          content: envelope.memoryCandidate.content,
          pinned: false,
        })
        .returning();
      createdMemory = {
        ...mem,
        createdAt: mem.createdAt.toISOString(),
        updatedAt: mem.updatedAt.toISOString(),
      };
    }

    res.json({
      userMessage: {
        ...savedUserMsg,
        memoryRefs: usedMemoryIds,
        actions: [],
        createdAt: savedUserMsg.createdAt.toISOString(),
      },
      assistantMessage: {
        ...savedReply,
        memoryRefs: usedMemoryIds,
        actions: finalActions,
        createdAt: savedReply.createdAt.toISOString(),
      },
      createdMemory,
      executedEntities,
      modelUsed: modelToUse,
    });
  } catch (error) {
    console.error('POST /api/assistant/chat error:', error);
    res.status(502).json({
      error: 'Asistan yanıt verirken bir hata oluştu. Lütfen Gemini yapılandırmasını kontrol edip tekrar deneyin.',
    });
  }
});

app.post('/api/assistant/actions/apply', requireAuth, async (req: AuthRequest, res) => {
  const parsed = actionUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz aksiyon isteği.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [msg] = await db
      .select()
      .from(assistantMessages)
      .where(
        and(
          eq(assistantMessages.id, parsed.data.messageId),
          or(eq(assistantMessages.workspaceId, ws.id), eq(assistantMessages.ownerId, user.id))
        )
      )
      .limit(1);

    if (!msg) {
      res.status(404).json({ error: 'Mesaj bulunamadı.' });
      return;
    }

    let actions: AssistantActionProposal[] = [];
    try {
      actions = JSON.parse(msg.actionsJson) as AssistantActionProposal[];
    } catch {
      actions = [];
    }

    const target = actions.find((a) => a.id === parsed.data.actionId);
    if (!target || target.status !== 'pending') {
      res.status(400).json({ error: 'Aksiyon bulunamadı veya zaten işlenmiş.' });
      return;
    }

    const result = await executeValidatedAction({
      action: target,
      userId: user.id,
      workspaceId: ws.id,
      myDevSlot: ws.myDevSlot,
      fallbackProjectId: msg.projectId,
    });

    const nextActions = actions.map((a) => (a.id === target.id ? result.action : a));
    await db
      .update(assistantMessages)
      .set({ actionsJson: JSON.stringify(nextActions) })
      .where(eq(assistantMessages.id, msg.id));

    res.json({
      action: result.action,
      entityType: result.entityType,
      entity: result.entity,
      actions: nextActions,
    });
  } catch (error) {
    console.error('POST /api/assistant/actions/apply error:', error);
    res.status(400).json({ error: error instanceof Error ? error.message : 'Aksiyon uygulanamadı.' });
  }
});

app.post('/api/assistant/actions/dismiss', requireAuth, async (req: AuthRequest, res) => {
  const parsed = actionUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz aksiyon isteği.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [msg] = await db
      .select()
      .from(assistantMessages)
      .where(
        and(
          eq(assistantMessages.id, parsed.data.messageId),
          or(eq(assistantMessages.workspaceId, ws.id), eq(assistantMessages.ownerId, user.id))
        )
      )
      .limit(1);

    if (!msg) {
      res.status(404).json({ error: 'Mesaj bulunamadı.' });
      return;
    }

    let actions: AssistantActionProposal[] = [];
    try {
      actions = JSON.parse(msg.actionsJson) as AssistantActionProposal[];
    } catch {
      actions = [];
    }

    const nextActions = actions.map((a) =>
      a.id === parsed.data.actionId ? { ...a, status: 'dismissed' as const } : a
    );
    await db
      .update(assistantMessages)
      .set({ actionsJson: JSON.stringify(nextActions) })
      .where(eq(assistantMessages.id, msg.id));

    res.json({ ok: true, actions: nextActions });
  } catch (error) {
    console.error('POST /api/assistant/actions/dismiss error:', error);
    res.status(500).json({ error: 'Aksiyon güncellenemedi.' });
  }
});

// AUDIO TRANSCRIPTION (v1beta gemini-3.5-transcribe)
const activityCreateSchema = z.object({
  projectId: z.number().int().positive().nullable().optional().default(null),
  entityType: z.enum(['project', 'stage', 'plan', 'note', 'diagram', 'reminder', 'desk']),
  entityTitle: z.string().trim().min(1).max(180),
  action: z.enum(['created', 'updated', 'deleted', 'promoted', 'rescued', 'reordered', 'triaged']),
  actorName: z.string().trim().min(1).max(80).optional().default('Geliştirici'),
  detail: z.string().max(320).optional().default(''),
});

app.get('/api/activities', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const rows = await db
      .select()
      .from(activityLogs)
      .where(or(eq(activityLogs.workspaceId, ws.id), eq(activityLogs.ownerId, user.id)))
      .orderBy(desc(activityLogs.createdAt))
      .limit(80);
    res.json({
      activities: rows.map((r) => ({
        id: r.id,
        projectId: r.projectId,
        entityType: r.entityType,
        entityTitle: r.entityTitle,
        action: r.action,
        actorName: r.actorName,
        detail: r.detail,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('GET /api/activities error:', error);
    res.status(500).json({ error: 'Aktivite geçmişi yüklenemedi.' });
  }
});

app.post('/api/activities', requireAuth, async (req: AuthRequest, res) => {
  const parsed = activityCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz aktivite kaydı.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const entry = await recordActivity({
      ownerId: user.id,
      workspaceId: ws.id,
      ...parsed.data,
    });
    res.status(201).json({ activity: entry });
  } catch (error) {
    console.error('POST /api/activities error:', error);
    res.status(500).json({ error: 'Aktivite kaydedilemedi.' });
  }
});

const rescueProjectSchema = z.object({
  projectId: z.number().int().positive(),
});

app.post('/api/assistant/rescue-project', requireAuth, async (req: AuthRequest, res) => {
  const parsed = rescueProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz proje kimliği.' });
    return;
  }
  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const [proj] = await db
      .select()
      .from(projects)
      .where(
        and(
          eq(projects.id, parsed.data.projectId),
          or(and(eq(projects.workspaceId, ws.id), eq(projects.visibility, 'shared')), eq(projects.ownerId, user.id))
        )
      )
      .limit(1);
    if (!proj) {
      res.status(404).json({ error: 'Proje bulunamadı.' });
      return;
    }

    const existingStages = await db
      .select()
      .from(projectStages)
      .where(eq(projectStages.projectId, proj.id));
    const existingPlans = await db
      .select()
      .from(projectPlans)
      .where(eq(projectPlans.projectId, proj.id));

    const todayIso = new Date().toISOString().slice(0, 10);
    const fallbackDraft = buildRescuePlanDraft(
      {
        id: proj.id,
        title: proj.title,
        summary: proj.summary,
        goal: proj.goal,
        status: proj.status as 'idea' | 'planning' | 'active' | 'paused' | 'review' | 'done',
        priority: proj.priority as 'low' | 'medium' | 'high',
        leadDev: proj.leadDev as 'dev1' | 'dev2' | 'both',
        category: proj.category,
        targetDate: proj.targetDate,
        stalledReason: proj.stalledReason,
        nextCheckpoint: proj.nextCheckpoint,
        lastActivityAt: proj.lastActivityAt.toISOString(),
        plans: [],
        stages: [],
      },
      todayIso
    );

    let draft: RescuePlanDraft = fallbackDraft;
    if (process.env['GEMINI_API_KEY']) {
      try {
        const prompt = `Aşağıdaki yarım kalmış yazılım projesi için uygulanabilir bir "Plan B" kurtarma taslağı üret.
SADECE şu JSON nesnesini döndür:
{"planName":"Plan B — ...","rationale":"...","tradeoffs":"...","nextCheckpoint":"...","stages":[{"title":"...","description":"...","assignee":"dev1|dev2|both","startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD","acceptanceCriteria":"..."}]}
Tam 3 kısa aşama üret. Başlangıç tarihi: ${todayIso}.

Proje: ${proj.title}
Özet: ${proj.summary}
Hedef: ${proj.goal}
Duraklama Nedeni: ${proj.stalledReason}
Mevcut Planlar: ${existingPlans.map((p) => p.name).join(', ') || 'yok'}
Mevcut Aşamalar: ${existingStages.map((s) => `${s.title} (${s.status})`).join(', ') || 'yok'}`;

        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: prompt,
          store: false,
        });
        const raw = extractJsonObject(interaction.output_text ?? '');
        if (raw && typeof raw.planName === 'string' && Array.isArray(raw.stages) && raw.stages.length > 0) {
          draft = {
            planName: raw.planName.slice(0, 160),
            rationale: typeof raw.rationale === 'string' ? raw.rationale.slice(0, 800) : fallbackDraft.rationale,
            tradeoffs: typeof raw.tradeoffs === 'string' ? raw.tradeoffs.slice(0, 800) : fallbackDraft.tradeoffs,
            nextCheckpoint:
              typeof raw.nextCheckpoint === 'string' ? raw.nextCheckpoint.slice(0, 400) : fallbackDraft.nextCheckpoint,
            stages: raw.stages.slice(0, 4).map((st, idx) => {
              const obj = st as Record<string, unknown>;
              const fb = fallbackDraft.stages[Math.min(idx, fallbackDraft.stages.length - 1)];
              const assignee =
                obj.assignee === 'dev1' || obj.assignee === 'dev2' || obj.assignee === 'both'
                  ? obj.assignee
                  : fb.assignee;
              return {
                title: typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim().slice(0, 160) : fb.title,
                description: typeof obj.description === 'string' ? obj.description.slice(0, 800) : fb.description,
                assignee,
                startDate:
                  typeof obj.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.startDate)
                    ? obj.startDate
                    : fb.startDate,
                endDate:
                  typeof obj.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.endDate)
                    ? obj.endDate
                    : fb.endDate,
                acceptanceCriteria:
                  typeof obj.acceptanceCriteria === 'string'
                    ? obj.acceptanceCriteria.slice(0, 500)
                    : fb.acceptanceCriteria,
              };
            }),
          };
        }
      } catch (aiErr) {
        console.warn('AI rescue fallback triggered:', aiErr);
      }
    }

    res.json({ draft, usedAi: Boolean(process.env['GEMINI_API_KEY']) });
  } catch (error) {
    console.error('POST /api/assistant/rescue-project error:', error);
    res.status(500).json({ error: 'Kurtarma planı üretilemedi.' });
  }
});

app.post('/api/assistant/transcribe', requireAuth, async (req: AuthRequest, res) => {
  const parsed = transcribeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz ses verisi.' });
    return;
  }
  if (!process.env['GEMINI_API_KEY']) {
    res.status(503).json({ error: 'Gemini ses çözümleme anahtarı henüz yapılandırılmamış.' });
    return;
  }
  try {
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: parsed.data.audioBase64,
          mime_type: parsed.data.mimeType,
        },
        {
          type: 'text',
          text: 'Bu ses kaydını Türkçe olarak temiz ve doğru bir şekilde yazıya dök.',
        },
      ],
      store: false,
    });

    res.json({ transcript: interaction.output_text?.trim() ?? '' });
  } catch (error) {
    console.error('POST /api/assistant/transcribe error:', error);
    res.status(502).json({ error: 'Ses kaydı yazıya dökülemedi.' });
  }
});

// TEXT TO SPEECH (v1beta gemini-3.8-flash-lite-tts)
app.post('/api/assistant/tts', requireAuth, async (req: AuthRequest, res) => {
  const parsed = ttsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Seslendirilecek metin geçersiz.' });
    return;
  }
  if (!process.env['GEMINI_API_KEY']) {
    res.status(503).json({ error: 'Gemini seslendirme anahtarı henüz yapılandırılmamış.' });
    return;
  }
  const safeVoice = ALLOWED_VOICES.has(parsed.data.voice) ? parsed.data.voice : 'Kore';
  try {
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: parsed.data.text,
          annotations: [
            {
              type: 'speech_metadata',
              style: 'Net, sakin ve yardımsever Türkçe yazılım asistanı',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: 'tr-TR',
            voice: safeVoice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'Ses çıktısı oluşturulamadı.' });
      return;
    }

    res.json({ audioBase64: audio.data, mimeType: 'audio/wav' });
  } catch (error) {
    console.error('POST /api/assistant/tts error:', error);
    res.status(502).json({ error: 'Metin seslendirilemedi.' });
  }
});

async function startServer() {
  const isProd = process.env['NODE_ENV'] === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // Prevent Vite 8's @vite/client from opening a dead WebSocket to port 24678 in proxy previews
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export function updateStyle(id, content) {
  let el = document.querySelector(\`style[data-vite-dev-id="\${id}"]\`);
  if (!el) {
    el = document.createElement('style');
    el.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(el);
  }
  el.textContent = content;
}
export function removeStyle(id) {
  const el = document.querySelector(\`style[data-vite-dev-id="\${id}"]\`);
  if (el) el.remove();
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const port = Number(process.env['PORT'] || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Meridyen server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
