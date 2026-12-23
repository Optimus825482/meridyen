import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { and, desc, eq, gte, or } from 'drizzle-orm';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { requireAuth, verifyAnyBearerToken, type AuthRequest } from './src/middleware/auth.ts';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  clearFailedLogins,
  hashPassword,
  isLoginRateLimited,
  isValidAvatarDataUrl,
  parseCookieHeader,
  recordFailedLogin,
  SESSION_COOKIE_NAME,
  signSessionToken,
  validateNewPassword,
  verifyPassword,
  verifySessionToken,
} from './src/lib/localAuth.ts';
import { db, pool } from './src/db/index.ts';
import {
  activityLogs,
  aiUsageLogs,
  assistantMemories,
  assistantMessages,
  assistantModels,
  assistantProviders,
  diagrams,
  notes,
  personalAssistantMessages,
  projectPlans,
  projects,
  projectStages,
  reminders,
  users,
  userSettings,
  workspaces,
} from './src/db/schema.ts';
import {
  clearWorkspaceDemoData,
  ensureDbSchemaReady,
  ensureLocalAccountsBootstrapped,
  ensureWorkspaceSeeded,
  findUserById,
  findUserByUsername,
  getOrCreateUser,
  getOrCreateUserWorkspace,
  loadWorkspaceSnapshot,
  recordActivity,
  resetSchemaReadyCache,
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
import {
  buildSharedMemoryLayerContext,
  parsePersonalAssistantEnvelope,
} from './src/utils/personalModuleHelpers.ts';
import { ALLOWED_ASSISTANT_VOICES } from './src/utils/assistantProfileHelpers.ts';
import { buildRescuePlanDraft } from './src/utils/deskHelpers.ts';
import { normalizeMeetingExtraction } from './src/utils/meetingHelpers.ts';
import {
  buildMultimodalInteractionInput,
  MAX_ASSISTANT_ATTACHMENTS,
  MAX_TEXT_ATTACHMENT_CHARS,
} from './src/utils/attachmentHelpers.ts';
import {
  classifyWmoWeatherCode,
  createFallbackWeatherSnapshot,
  STUDIO_CITY_BY_DEV,
  type StudioCityMeta,
  type StudioCityWeather,
  type StudioWeatherSnapshot,
} from './src/utils/officeWeather.ts';
import {
  aggregateUsageSummary,
  estimateCostUsdMicros,
  extractInteractionUsage,
  getRangeStartDate,
  type UsageDevSlot,
  type UsageFeatureKey,
  type UsageLogRecord,
  type UsageRangeKey,
} from './src/utils/usageCostHelpers.ts';
import {
  extractFullInteractionText,
  extractGroundingSourcesFromInteraction,
  formatSourcesMarkdownSection,
  mergeUniqueSources,
} from './src/utils/researchHelpers.ts';
import { studioLiveHub } from './src/lib/studioLiveHub.ts';
import { callRoomHub } from './src/lib/callRoomHub.ts';
import type {
  AssistantActionProposal,
  CallAiNoteItem,
  CallChatMessage,
  DevKey,
  PersonalAssistantAction,
  PersonalResearchMode,
  RescuePlanDraft,
  ResearchAngleSummary,
  StageChecklistItem,
  WebSourceCitation,
} from './src/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '12mb' }));

function isHttpsRequest(req: express.Request): boolean {
  const fwdProto = req.headers['x-forwarded-proto'];
  if (typeof fwdProto === 'string' && fwdProto.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  return req.secure || req.protocol === 'https';
}

function isSameOriginMutation(req: express.Request): boolean {
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host || '';
  try {
    return new URL(origin).host === host.split(',')[0].trim();
  } catch {
    return false;
  }
}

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
  if (req.user?.userId) {
    const found = await findUserById(req.user.userId);
    if (found) return found;
  }
  const uid = req.user!.uid;
  const email = req.user!.email ?? '';
  const displayName = typeof req.user!.name === 'string' ? req.user!.name : '';
  return getOrCreateUser(uid, email, displayName);
}

// In-memory ring buffer strictly for unauthenticated preview sessions (never mixed with Cloud SQL workspaces)
const previewUsageBuffer: UsageLogRecord[] = [];
let previewUsageSeq = 1;

async function recordAiUsage(params: {
  workspaceId: number | null;
  ownerId: number | null;
  devSlot: UsageDevSlot;
  feature: UsageFeatureKey;
  modelId: string;
  interaction: unknown;
  inputText?: string;
  outputText?: string;
  imageCount?: number;
  audioBase64Length?: number;
}): Promise<void> {
  try {
    const usage = extractInteractionUsage(params.interaction, {
      inputText: params.inputText,
      outputText: params.outputText,
      imageCount: params.imageCount,
      audioBase64Length: params.audioBase64Length,
    });
    const estimatedCostUsdMicros = estimateCostUsdMicros(
      params.modelId,
      usage.inputTokens,
      usage.outputTokens
    );

    if (params.workspaceId !== null) {
      await db.insert(aiUsageLogs).values({
        workspaceId: params.workspaceId,
        ownerId: params.ownerId,
        devSlot: params.devSlot,
        feature: params.feature,
        modelId: params.modelId,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        imageCount: usage.imageCount,
        estimatedCostUsdMicros,
      });
    } else {
      previewUsageBuffer.unshift({
        id: `preview_${previewUsageSeq++}`,
        devSlot: params.devSlot,
        feature: params.feature,
        modelId: params.modelId,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        imageCount: usage.imageCount,
        estimatedCostUsdMicros,
        createdAt: new Date().toISOString(),
      });
      if (previewUsageBuffer.length > 500) {
        previewUsageBuffer.length = 500;
      }
    }
  } catch (err) {
    console.warn('AI usage metering skipped:', err);
  }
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

const audioDataUrlSchema = z
  .string()
  .max(8_000_000)
  .refine(
    (val) =>
      val === '' ||
      /^data:audio\/(webm|mp3|mpeg|wav|ogg|mp4|x-m4a|aac)(;codecs=[a-zA-Z0-9.,_-]+)?;base64,[A-Za-z0-9+/=]+$/.test(
        val
      ),
    { message: 'Geçersiz ses kaydı biçimi.' }
  );

const noteCreateSchema = z.object({
  projectId: z.number().int().positive().nullable().optional().default(null),
  stageId: z.number().int().positive().nullable().optional().default(null),
  authorDev: z.enum(['dev1', 'dev2']).default('dev1'),
  scope: z.enum(['personal', 'project', 'shared']).default('project'),
  visibility: z.enum(['shared', 'personal']).optional(),
  title: z.string().trim().min(1).max(180),
  content: z.string().max(12000).default(''),
  audioDataUrl: audioDataUrlSchema.optional().default(''),
  audioDurationSec: z.number().int().min(0).max(600).optional().default(0),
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
  personalAssistantEnabled: z.boolean().optional(),
  theme: z.enum(['light', 'dark']).optional(),
});

const assistantAttachmentSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(160),
  mimeType: z.string().trim().min(1).max(120),
  kind: z.enum(['image', 'pdf', 'text']),
  sizeBytes: z.number().int().min(0).max(8 * 1024 * 1024),
  dataBase64: z.string().max(9_200_000).optional(),
  textContent: z.string().max(MAX_TEXT_ATTACHMENT_CHARS + 500).optional(),
});

const chatSchema = z.object({
  message: z.string().trim().min(1).max(6000),
  projectId: z.number().int().positive().nullable().optional().default(null),
  inputMode: z.enum(['text', 'voice']).optional().default('text'),
  modelId: z.string().max(120).optional(),
  autoApplyActions: z.boolean().optional(),
  attachments: z.array(assistantAttachmentSchema).max(MAX_ASSISTANT_ATTACHMENTS).optional().default([]),
  workspaceContext: z
    .object({
      ownerName: z.string().max(120).optional(),
      partnerName: z.string().max(120).optional(),
      persona: z.string().max(3000).optional(),
      summaryText: z.string().max(12000).optional(),
      historyText: z.string().max(8000).optional(),
    })
    .optional(),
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
  source: z.enum(['shared', 'personal']).optional().default('shared'),
  assistantEnabled: z.boolean().optional().default(true),
});

const ttsSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  voice: z.string().optional().default('Kore'),
  source: z.enum(['shared', 'personal']).optional().default('shared'),
  assistantEnabled: z.boolean().optional().default(true),
});

const studioPresenceSchema = z.object({
  devKey: z.enum(['dev1', 'dev2']).optional(),
  status: z.enum(['available', 'focus', 'meeting', 'break']).optional(),
  statusText: z.string().max(80).optional(),
  activeZone: z.string().max(40).optional(),
});

const studioFocusSchema = z.object({
  devKey: z.enum(['dev1', 'dev2']).optional(),
  action: z.enum(['start', 'pause', 'reset', 'switch', 'complete']),
  mode: z.enum(['focus_25', 'deep_50', 'short_break', 'long_break']).optional(),
});

const meetingExtractSchema = z.object({
  title: z.string().max(160).optional().default(''),
  transcript: z.string().trim().min(10).max(20000),
  projectId: z.number().int().positive().nullable().optional().default(null),
  projectTitle: z.string().max(160).optional().default(''),
  dev1Name: z.string().max(60).optional().default('Erkan Erdem'),
  dev2Name: z.string().max(60).optional().default('Yiğit Avcı'),
});

// Workspace health endpoint (no secrets; optional ?deep=1 checks DB connectivity & schema code)
app.get('/api/health', async (req, res) => {
  if (req.query['deep'] !== '1') {
    res.json({ ok: true, service: 'meridyen-api' });
    return;
  }
  const hasSqlHost = Boolean(process.env['SQL_HOST']);
  const hasSqlDb = Boolean(process.env['SQL_DB_NAME']);
  const hasAdminEnv = Boolean(process.env['SQL_ADMIN_USER'] && process.env['SQL_ADMIN_PASSWORD']);
  try {
    await pool.query('SELECT 1');
    const tblCheck = await pool.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('users', 'workspaces', 'workspace_members', 'projects')`
    );
    const tables = new Set((tblCheck.rows as Array<{ table_name: string }>).map((r) => r.table_name));
    const colCheck = await pool.query(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name IN ('username', 'password_hash', 'avatar_data_url')`
    );
    const wsCheck = await pool.query(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'workspaces' AND column_name = 'demo_data_cleared'`
    );
    res.json({
      ok: true,
      service: 'meridyen-api',
      dbOk: true,
      hasSqlHost,
      hasSqlDb,
      hasAdminEnv,
      hasUsersTable: tables.has('users'),
      hasWorkspacesTable: tables.has('workspaces'),
      hasMembersTable: tables.has('workspace_members'),
      hasProjectsTable: tables.has('projects'),
      userAuthCols: colCheck.rowCount ?? 0,
      wsDemoClearedCol: (wsCheck.rowCount ?? 0) > 0,
    });
  } catch (err) {
    const e = err as { code?: string; name?: string };
    res.status(503).json({
      ok: false,
      service: 'meridyen-api',
      dbOk: false,
      hasSqlHost,
      hasSqlDb,
      hasAdminEnv,
      dbCode: e?.code || e?.name || 'DB_ERROR',
    });
  }
});

// App version endpoint for automatic cache invalidation & update notices
app.get('/api/version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  const isProd = process.env['NODE_ENV'] === 'production';
  const versionFilePath = path.resolve(__dirname, 'dist', 'version.json');
  if (isProd && fs.existsSync(versionFilePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(versionFilePath, 'utf-8')) as {
        version?: string;
        buildId?: string;
        builtAt?: string;
      };
      if (parsed.version && parsed.buildId) {
        res.json({
          version: parsed.version,
          buildId: parsed.buildId,
          builtAt: parsed.builtAt || '',
          mode: 'prod',
        });
        return;
      }
    } catch {
      // Fallback below
    }
  }

  let pkgVersion = '1.1.0';
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8')) as {
      version?: string;
    };
    if (pkg.version) pkgVersion = pkg.version;
  } catch {
    // Keep fallback version
  }
  res.json({
    version: pkgVersion,
    buildId: `${pkgVersion}-dev`,
    builtAt: '',
    mode: isProd ? 'prod' : 'dev',
  });
});

// LOCAL USERNAME/PASSWORD AUTHENTICATION (erkan & yigit)
const loginSchema = z.object({
  username: z.string().trim().min(1).max(40),
  password: z.string().min(1).max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(6).max(128),
});

const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(1).max(60).optional(),
  avatarDataUrl: z
    .string()
    .max(450_000)
    .refine((val) => isValidAvatarDataUrl(val), {
      message: 'Geçersiz profil fotoğrafı biçimi. PNG, JPG veya WebP yükleyin.',
    })
    .optional(),
});

app.post('/api/auth/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Kullanıcı adı ve şifre gereklidir.' });
    return;
  }

  const normalizedUsername = parsed.data.username.trim().toLowerCase();
  const rateKey = `${req.ip || 'ip'}:${normalizedUsername}`;
  if (isLoginRateLimited(rateKey)) {
    res.status(429).json({
      error: 'Çok fazla başarısız giriş denemesi. Lütfen birkaç dakika sonra tekrar deneyin.',
    });
    return;
  }

  const isTransientOrSchemaDbError = (err: unknown): 'transient' | 'schema' | false => {
    const raw = err instanceof Error ? `${err.message} ${String((err as { code?: string }).code || '')} ${err.cause instanceof Error ? err.cause.message : ''} ${String((err.cause as { code?: string } | undefined)?.code || '')}` : String(err);
    if (/42703|42P01|does not exist/i.test(raw)) return 'schema';
    if (/ECONNRESET|ETIMEDOUT|ECONNREFUSED|Connection terminated|57P01|08003|08006|53300/i.test(raw)) return 'transient';
    return false;
  };

  const runLoginAttempt = async () => {
    let user = await findUserByUsername(normalizedUsername);
    if (!user) {
      await ensureLocalAccountsBootstrapped();
      user = await findUserByUsername(normalizedUsername);
    }
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash ?? '')) {
      recordFailedLogin(rateKey);
      res.status(401).json({ error: 'Kullanıcı adı veya şifre hatalı.' });
      return;
    }

    clearFailedLogins(rateKey);
    const ws = await getOrCreateUserWorkspace(user.id);
    const devSlot: DevKey = ws.myDevSlot === 'dev2' ? 'dev2' : 'dev1';
    const displayName = user.displayName || (devSlot === 'dev2' ? 'Yiğit Avcı' : 'Erkan Erdem');

    const token = signSessionToken({
      userId: user.id,
      uid: user.uid,
      username: user.username || normalizedUsername,
      email: user.email,
      name: displayName,
      devSlot,
    });

    res.setHeader('Set-Cookie', buildSessionCookieHeader(token, isHttpsRequest(req)));
    res.json({
      token,
      user: {
        id: user.id,
        uid: user.uid,
        username: user.username || normalizedUsername,
        email: user.email,
        displayName,
        devSlot,
        avatarUrl: user.avatarDataUrl || undefined,
      },
    });
  };

  try {
    await runLoginAttempt();
  } catch (firstErr) {
    const kind = isTransientOrSchemaDbError(firstErr);
    if (kind && !res.headersSent) {
      try {
        if (kind === 'schema') {
          resetSchemaReadyCache();
          const ready = await ensureDbSchemaReady();
          if (!ready) {
            res.status(500).json({
              error:
                'Yayınlanan veritabanı şeması güncel değil (users/workspaces sütunları eksik ve çalışma zamanı kullanıcısının ALTER/CREATE yetkisi yok).',
            });
            return;
          }
          await ensureLocalAccountsBootstrapped();
        } else {
          await new Promise((r) => setTimeout(r, 600));
        }
        await runLoginAttempt();
        return;
      } catch (retryErr) {
        console.error('POST /api/auth/login retry error:', retryErr);
        const e = retryErr as { code?: string };
        if (!res.headersSent) {
          res.status(kind === 'transient' ? 503 : 500).json({
            error:
              kind === 'transient'
                ? 'Veritabanı bağlantısı başlatılıyor. Lütfen birkaç saniye sonra tekrar deneyin.'
                : `Giriş sırasında veritabanı hatası oluştu${e?.code ? ` (${e.code})` : ''}.`,
          });
        }
        return;
      }
    }
    console.error('POST /api/auth/login error:', firstErr);
    const e = firstErr as { code?: string; cause?: { code?: string } };
    const errCode = e?.code || e?.cause?.code || '';
    if (!res.headersSent) {
      res.status(500).json({
        error: `Giriş sırasında sunucu hatası oluştu${errCode ? ` (${errCode})` : ''}.`,
      });
    }
  }
});

app.get('/api/auth/me', async (req, res) => {
  try {
    let rawToken = '';
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      rawToken = authHeader.slice('Bearer '.length).trim();
    } else {
      const cookies = parseCookieHeader(req.headers.cookie);
      rawToken = cookies[SESSION_COOKIE_NAME] || '';
    }

    if (!rawToken) {
      res.json({ user: null, token: null });
      return;
    }

    const decoded = verifySessionToken(rawToken);
    if (!decoded) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isHttpsRequest(req)));
      res.json({ user: null, token: null });
      return;
    }

    await ensureLocalAccountsBootstrapped();
    const user = await findUserById(decoded.userId);
    if (!user) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isHttpsRequest(req)));
      res.json({ user: null, token: null });
      return;
    }

    const ws = await getOrCreateUserWorkspace(user.id);
    const devSlot: DevKey = ws.myDevSlot === 'dev2' ? 'dev2' : 'dev1';
    const displayName = user.displayName || (devSlot === 'dev2' ? 'Yiğit Avcı' : 'Erkan Erdem');
    const freshToken = signSessionToken({
      userId: user.id,
      uid: user.uid,
      username: user.username || decoded.username,
      email: user.email,
      name: displayName,
      devSlot,
    });

    res.json({
      token: freshToken,
      user: {
        id: user.id,
        uid: user.uid,
        username: user.username || decoded.username,
        email: user.email,
        displayName,
        devSlot,
        avatarUrl: user.avatarDataUrl || undefined,
      },
    });
  } catch (error) {
    console.error('GET /api/auth/me error:', error);
    res.json({ user: null, token: null });
  }
});

app.post('/api/auth/logout', (req, res) => {
  if (!isSameOriginMutation(req)) {
    res.status(403).json({ error: 'Geçersiz istek kaynağı.' });
    return;
  }
  res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isHttpsRequest(req)));
  res.json({ ok: true });
});

app.post('/api/auth/change-password', requireAuth, async (req: AuthRequest, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Mevcut şifre ve en az 6 karakterlik yeni şifre gereklidir.' });
    return;
  }

  const check = validateNewPassword(parsed.data.newPassword);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }

  try {
    const user = await resolveOwner(req);
    if (!verifyPassword(parsed.data.currentPassword, user.passwordHash ?? '')) {
      res.status(400).json({ error: 'Mevcut şifreniz hatalı.' });
      return;
    }

    await db
      .update(users)
      .set({
        passwordHash: hashPassword(parsed.data.newPassword),
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    res.json({ ok: true, message: 'Şifreniz başarıyla güncellendi.' });
  } catch (error) {
    console.error('POST /api/auth/change-password error:', error);
    res.status(500).json({ error: 'Şifre güncellenemedi.' });
  }
});

app.post('/api/auth/profile', requireAuth, async (req: AuthRequest, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Geçersiz profil bilgisi.',
    });
    return;
  }

  try {
    const user = await resolveOwner(req);
    const ws = await getOrCreateUserWorkspace(user.id);
    const devSlot: DevKey = ws.myDevSlot === 'dev2' ? 'dev2' : 'dev1';

    const updateSet: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (parsed.data.displayName !== undefined) {
      updateSet.displayName = parsed.data.displayName;
    }
    if (parsed.data.avatarDataUrl !== undefined) {
      updateSet.avatarDataUrl = parsed.data.avatarDataUrl;
    }

    const [updatedUser] = await db
      .update(users)
      .set(updateSet)
      .where(eq(users.id, user.id))
      .returning();

    // Sync display name into both workspace members' settings so boards/headers stay in sync
    if (parsed.data.displayName !== undefined) {
      const memberIds = ws.members.map((m) => m.userId);
      const namePatch =
        devSlot === 'dev2'
          ? { dev2Name: parsed.data.displayName, updatedAt: new Date() }
          : { dev1Name: parsed.data.displayName, updatedAt: new Date() };
      for (const mId of memberIds) {
        await db.update(userSettings).set(namePatch).where(eq(userSettings.ownerId, mId));
      }
    }

    res.json({
      user: {
        id: updatedUser.id,
        uid: updatedUser.uid,
        username: updatedUser.username || req.user!.username,
        email: updatedUser.email,
        displayName: updatedUser.displayName || (devSlot === 'dev2' ? 'Yiğit Avcı' : 'Erkan Erdem'),
        devSlot,
        avatarUrl: updatedUser.avatarDataUrl || undefined,
      },
    });
  } catch (error) {
    console.error('POST /api/auth/profile error:', error);
    res.status(500).json({ error: 'Profil bilgileri güncellenemedi.' });
  }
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

app.post('/api/workspace/clear-demo-data', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveOwner(req);
    const result = await clearWorkspaceDemoData(user.id);
    if (result.alreadyCleared) {
      res.status(409).json({
        error: 'Demo verileri zaten temizlendi.',
        workspace: result.snapshot,
      });
      return;
    }
    res.json({ workspace: result.snapshot });
  } catch (error) {
    console.error('POST /api/workspace/clear-demo-data error:', error);
    res.status(500).json({ error: 'Demo verileri temizlenemedi.' });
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
    const isPersonalNote = parsed.data.scope === 'personal' || parsed.data.visibility === 'personal';
    const visibility = isPersonalNote ? 'personal' : 'shared';
    const authorDev = isPersonalNote ? ws.myDevSlot : parsed.data.authorDev;
    const [note] = await db
      .insert(notes)
      .values({ ...parsed.data, authorDev, visibility, ownerId: user.id, workspaceId: ws.id })
      .returning();
    if (note.projectId) {
      await touchProjectActivity(user.id, ws.id, note.projectId);
    }
    res.status(201).json({
      note: {
        ...note,
        audioDataUrl: note.audioDataUrl || undefined,
        audioDurationSec: note.audioDurationSec || undefined,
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
        audioDataUrl: updated.audioDataUrl || undefined,
        audioDurationSec: updated.audioDurationSec || undefined,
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
    const isFb = Boolean(req.user?.isFirebase);
    const user = isFb ? null : await resolveOwner(req);
    const ws = isFb ? null : await getOrCreateUserWorkspace(user!.id);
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

    await recordAiUsage({
      workspaceId: ws ? ws.id : null,
      ownerId: user ? user.id : null,
      devSlot: isFb ? (req.user?.devSlot === 'dev2' ? 'dev2' : 'dev1') : (ws!.myDevSlot === 'dev2' ? 'dev2' : 'dev1'),
      feature: 'diagram',
      modelId: 'gemini-helium',
      interaction,
      inputText: prompt,
      outputText: interaction.output_text ?? '',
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

    if (isFb) {
      res.status(201).json({
        diagram: {
          id: Date.now(),
          projectId: parsed.data.projectId,
          visibility: parsed.data.visibility,
          ownerId: req.user!.userId,
          title,
          description: parsed.data.prompt.slice(0, 300),
          elements,
          viewState,
          updatedAt: new Date().toISOString(),
        },
        persistToClient: true,
      });
      return;
    }

    const [created] = await db
      .insert(diagrams)
      .values({
        ownerId: user!.id,
        workspaceId: ws!.id,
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
    const ws = await ensureWorkspaceSeeded(user.id);
    const [updated] = await db
      .update(userSettings)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(userSettings.ownerId, user.id))
      .returning();

    // Sync shared team labels across all workspace members
    const sharedTeamPatch: Partial<typeof userSettings.$inferInsert> = {};
    if (parsed.data.dev1Name !== undefined) sharedTeamPatch.dev1Name = parsed.data.dev1Name;
    if (parsed.data.dev1Role !== undefined) sharedTeamPatch.dev1Role = parsed.data.dev1Role;
    if (parsed.data.dev2Name !== undefined) sharedTeamPatch.dev2Name = parsed.data.dev2Name;
    if (parsed.data.dev2Role !== undefined) sharedTeamPatch.dev2Role = parsed.data.dev2Role;
    if (Object.keys(sharedTeamPatch).length > 0) {
      sharedTeamPatch.updatedAt = new Date();
      for (const member of ws.members) {
        if (member.userId !== user.id) {
          await db.update(userSettings).set(sharedTeamPatch).where(eq(userSettings.ownerId, member.userId));
        }
      }
    }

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
    if (req.user?.isFirebase) {
      const ctx = parsed.data.workspaceContext;
      const modelToUse = resolveSafeModel(parsed.data.modelId ?? 'gemini-helium');
      const ownerDisplayName = ctx?.ownerName || req.user.name || 'Geliştirici';
      const partnerDisplayName = ctx?.partnerName || 'Ekip Arkadaşı';
      const personaText =
        ctx?.persona ||
        'İki yazılım geliştiriciye fikir aşamasından canlıya almaya kadar eşlik eden Türkçe proje asistanısın.';
      const systemInstruction = `Sen ${ownerDisplayName}'in kişisel dijital asistanısın. Şu an paylaşılan projeler bağlamında **Ortak Proje Hafızası** katmanı üzerinden çalışıyorsun (${partnerDisplayName} ile ortak projelerde buluşursunuz).
${personaText}

ZORUNLU YANIT FORMATI: Geçerli bir JSON nesnesi döndür (Markdown kod bloğu kullanma):
{
  "reply": "Kullanıcıya özlü, net, eyleme dönük Türkçe yanıt",
  "memoryCandidate": null veya {"layer":"working|decisions|developer|archive","title":"Kısa başlık","content":"Özet"},
  "actions": []
}

${ctx?.summaryText ?? ''}`;
      const promptInput = ctx?.historyText
        ? `Önceki sohbet özeti:\n${ctx.historyText}\n\nYeni geliştirici mesajı:\n${parsed.data.message}`
        : parsed.data.message;
      const multimodal = buildMultimodalInteractionInput(promptInput, parsed.data.attachments);
      const interaction = await ai.interactions.create({
        model: modelToUse,
        input: multimodal.input,
        system_instruction: systemInstruction,
        store: false,
      });
      await recordAiUsage({
        workspaceId: null,
        ownerId: null,
        devSlot: req.user.devSlot === 'dev2' ? 'dev2' : 'dev1',
        feature: 'shared_assistant',
        modelId: modelToUse,
        interaction,
        inputText: `${systemInstruction}\n${promptInput}`,
        outputText: interaction.output_text ?? '',
        imageCount: multimodal.imageCount,
      });
      const envelope = parseAssistantEnvelope(interaction.output_text ?? '');
      const nowIso = new Date().toISOString();
      const baseId = Date.now() * 1000;
      res.json({
        userMessage: {
          id: baseId + 1,
          projectId: parsed.data.projectId,
          role: 'user',
          content: parsed.data.message,
          inputMode: parsed.data.inputMode,
          modelUsed: modelToUse,
          memoryRefs: [],
          actions: [],
          createdAt: nowIso,
        },
        assistantMessage: {
          id: baseId + 2,
          projectId: parsed.data.projectId,
          role: 'assistant',
          content: envelope.reply,
          inputMode: 'text',
          modelUsed: modelToUse,
          memoryRefs: [],
          actions: envelope.actions,
          createdAt: new Date(Date.now() + 2).toISOString(),
        },
        createdMemory: envelope.memoryCandidate
          ? {
              id: baseId + 3,
              projectId: parsed.data.projectId,
              layer: envelope.memoryCandidate.layer,
              title: envelope.memoryCandidate.title,
              content: envelope.memoryCandidate.content,
              pinned: false,
              createdAt: nowIso,
              updatedAt: nowIso,
            }
          : null,
        executedEntities: [],
        modelUsed: modelToUse,
      });
      return;
    }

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

    const activeDevSlot = ws.myDevSlot === 'dev2' ? 'dev2' : 'dev1';
    const ownerDisplayName = activeDevSlot === 'dev2' ? snapshot.settings.dev2Name : snapshot.settings.dev1Name;
    const partnerDisplayName = activeDevSlot === 'dev2' ? snapshot.settings.dev1Name : snapshot.settings.dev2Name;

    const systemInstruction = `Sen ${ownerDisplayName}'in kişisel dijital asistanısın. Şu an paylaşılan projeler bağlamında **Ortak Proje Hafızası** katmanı üzerinden çalışıyorsun (Ortak bir asistan yok; ${partnerDisplayName}'in kendi dijital asistanı var ve ikiniz yalnızca paylaşılan projelerin ortak hafızasında buluşursunuz).
${snapshot.settings.assistantPersona}

Aşağıda paylaşılan projelerin ortak katmanlı hafızası ve aktif projeleri yer alıyor.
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

    const multimodal = buildMultimodalInteractionInput(promptInput, parsed.data.attachments);

    const interaction = await ai.interactions.create({
      model: modelToUse,
      input: multimodal.input,
      system_instruction: systemInstruction,
      store: false,
    });

    await recordAiUsage({
      workspaceId: ws.id,
      ownerId: user.id,
      devSlot: activeDevSlot,
      feature: 'shared_assistant',
      modelId: modelToUse,
      interaction,
      inputText: `${systemInstruction}\n${promptInput}${multimodal.estimatedExtraChars > 0 ? ' '.repeat(Math.min(4000, multimodal.estimatedExtraChars)) : ''}`,
      outputText: interaction.output_text ?? '',
      imageCount: multimodal.imageCount,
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

const personalChatSchema = z.object({
  devKey: z.enum(['dev1', 'dev2']),
  personName: z.string().trim().min(1).max(80),
  personRole: z.string().max(120).optional().default(''),
  partnerName: z.string().max(80).optional().default(''),
  message: z.string().trim().min(1).max(3000),
  modelId: z.string().max(80).optional(),
  researchMode: z.enum(['chat', 'web_search', 'deep_research']).optional().default('chat'),
  assistantEnabled: z.boolean().optional().default(true),
  assistantProfile: z
    .object({
      name: z.string().trim().min(1).max(60),
      role: z.string().max(120).optional().default(''),
      soul: z.string().max(3000).optional().default(''),
      voice: z.enum(ALLOWED_ASSISTANT_VOICES).optional().default('Kore'),
    })
    .optional(),
  attachments: z.array(assistantAttachmentSchema).max(MAX_ASSISTANT_ATTACHMENTS).optional().default([]),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(2000),
      })
    )
    .max(10)
    .optional()
    .default([]),
  sharedMemory: z
    .object({
      sharedProjects: z
        .array(
          z.object({
            title: z.string().max(160),
            status: z.string().max(32),
            goal: z.string().max(300).optional().default(''),
            activePlan: z.string().max(160).optional().default(''),
            altPlan: z.string().max(160).optional().default(''),
            nextCheckpoint: z.string().max(240).optional().default(''),
            openStages: z.array(z.string().max(160)).max(8).optional().default([]),
          })
        )
        .max(14)
        .optional()
        .default([]),
      sharedNotes: z
        .array(
          z.object({
            title: z.string().max(160),
            content: z.string().max(600),
            scope: z.string().max(32).optional().default('shared'),
          })
        )
        .max(16)
        .optional()
        .default([]),
      sharedDiagrams: z
        .array(
          z.object({
            title: z.string().max(160),
            description: z.string().max(300).optional().default(''),
            nodeLabels: z.array(z.string().max(120)).max(14).optional().default([]),
          })
        )
        .max(12)
        .optional()
        .default([]),
      sharedMemories: z
        .array(
          z.object({
            layer: z.string().max(32),
            title: z.string().max(160),
            content: z.string().max(420),
          })
        )
        .max(14)
        .optional()
        .default([]),
    })
    .optional(),
  context: z
    .object({
      personalNotes: z
        .array(z.object({ title: z.string().max(160), content: z.string().max(800) }))
        .max(15)
        .optional()
        .default([]),
      personalReminders: z
        .array(
          z.object({
            title: z.string().max(180),
            dueDate: z.string().max(32),
            completed: z.boolean(),
          })
        )
        .max(15)
        .optional()
        .default([]),
      assignedStages: z
        .array(
          z.object({
            projectTitle: z.string().max(160),
            stageTitle: z.string().max(160),
            status: z.string().max(32),
            endDate: z.string().max(32),
          })
        )
        .max(15)
        .optional()
        .default([]),
      sharedDeskCount: z.number().int().min(0).max(500).optional().default(0),
    })
    .optional(),
});

// PERSONAL MODULE LLM DIGITAL ASSISTANT
// Strictly owner-isolated Layer 2 + Shared Layer 1 (Projects, Shared Notes & Diagrams)
app.post('/api/assistant/personal-chat', async (req: AuthRequest, res) => {
  const parsed = personalChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Lütfen geçerli bir kişisel asistan mesajı yazın.' });
    return;
  }

  let authedUser: Awaited<ReturnType<typeof getOrCreateUser>> | null = null;
  let authedSnapshot: Awaited<ReturnType<typeof loadWorkspaceSnapshot>> | null = null;

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    const decoded = await verifyAnyBearerToken(token);
    if (!decoded) {
      res.status(401).json({ error: 'Oturum doğrulanamadı. Lütfen yeniden giriş yapın.' });
      return;
    }
    req.user = decoded;
    if (!decoded.isFirebase) {
      try {
        authedUser = await resolveOwner(req);
        authedSnapshot = await loadWorkspaceSnapshot(authedUser.id);
        const mySlot = authedSnapshot.workspaceInfo?.myDevSlot ?? 'dev1';
        if (mySlot !== parsed.data.devKey) {
          res.status(403).json({
            error: 'Gizlilik kuralı: Başka bir ortağın kişisel dijital asistanına erişemezsiniz.',
          });
          return;
        }
        if (authedSnapshot.settings.personalAssistantEnabled === false) {
          res.status(409).json({
            error: 'Kişisel dijital asistanınız şu an pasif (kapalı). Yanıt almak için aktif hale getirin.',
          });
          return;
        }
      } catch (authErr) {
        console.error('Personal chat auth verification failed:', authErr);
        res.status(401).json({ error: 'Oturum doğrulanamadı. Lütfen yeniden giriş yapın.' });
        return;
      }
    } else if (parsed.data.assistantEnabled === false) {
      res.status(409).json({
        error: 'Kişisel dijital asistanınız şu an pasif (kapalı). Yanıt almak için aktif hale getirin.',
      });
      return;
    }
  } else if (parsed.data.assistantEnabled === false) {
    res.status(409).json({
      error: 'Kişisel dijital asistanınız şu an pasif (kapalı). Yanıt almak için aktif hale getirin.',
    });
    return;
  }

  if (!process.env['GEMINI_API_KEY']) {
    res.status(503).json({
      error: 'Gemini sunucu anahtarı henüz yapılandırılmamış. Lütfen ortam değişkenlerini kontrol edin.',
    });
    return;
  }

  try {
    const { personName, personRole, partnerName, message, history, context } = parsed.data;
    const modelToUse = resolveSafeModel(parsed.data.modelId);

    // Layer 1 Shared Memory: authoritative DB workspace when signed in, or preview payload
    const layer1 = authedSnapshot
      ? buildSharedMemoryLayerContext(
          authedSnapshot.projects,
          authedSnapshot.notes,
          authedSnapshot.diagrams,
          authedSnapshot.memories
        )
      : {
          sharedProjects: parsed.data.sharedMemory?.sharedProjects ?? [],
          sharedNotes: parsed.data.sharedMemory?.sharedNotes ?? [],
          sharedDiagrams: parsed.data.sharedMemory?.sharedDiagrams ?? [],
          sharedMemories: parsed.data.sharedMemory?.sharedMemories ?? [],
        };

    const sharedProjectLines = layer1.sharedProjects.length
      ? layer1.sharedProjects
          .map(
            (p) =>
              `- ${p.title} [${p.status}] | Hedef: ${p.goal || '—'} | Ana Plan: ${p.activePlan || '—'}${p.altPlan ? ` | Plan B: ${p.altPlan}` : ''}${p.openStages.length ? ` | Açık Aşamalar: ${p.openStages.join(', ')}` : ''}`
          )
          .join('\n')
      : '- Henüz ortak proje yok.';

    const sharedNoteLines = layer1.sharedNotes.length
      ? layer1.sharedNotes.map((n) => `- [${n.scope}] ${n.title}: ${n.content}`).join('\n')
      : '- Henüz ortak not veya toplantı belgesi yok.';

    const sharedDiagramLines = layer1.sharedDiagrams.length
      ? layer1.sharedDiagrams
          .map(
            (d) =>
              `- ${d.title}${d.description ? ` (${d.description})` : ''}${d.nodeLabels.length ? ` | Düğümler: ${d.nodeLabels.join(' -> ')}` : ''}`
          )
          .join('\n')
      : '- Henüz ortak diyagram yok.';

    const sharedMemoryLines = layer1.sharedMemories.length
      ? layer1.sharedMemories.map((m) => `- [${m.layer}] ${m.title}: ${m.content}`).join('\n')
      : '- Ortak hafıza kararı kaydı yok.';

    // Layer 2 Private Context (strictly belongs ONLY to this user)
    const notesLines =
      context?.personalNotes.length
        ? context.personalNotes.map((n) => `- ${n.title}: ${n.content}`).join('\n')
        : '- Henüz kişisel not yok.';
    const remLines =
      context?.personalReminders.length
        ? context.personalReminders
            .map((r) => `- [${r.completed ? 'Tamam' : 'Açık'}] ${r.title} (Tarih: ${r.dueDate})`)
            .join('\n')
        : '- Açık kişisel hatırlatma yok.';
    const stageLines =
      context?.assignedStages.length
        ? context.assignedStages
            .map((s) => `- ${s.projectTitle} / ${s.stageTitle} (${s.status}, hedef: ${s.endDate})`)
            .join('\n')
        : '- Atanmış aktif aşama yok.';

    const assistantProfile = parsed.data.assistantProfile;
    const assistantDisplayName = assistantProfile?.name?.trim() || `${personName} Dijital Asistanı`;
    const soulBlock = assistantProfile
      ? [
          `KİMLİK VE KARAKTER (SOUL):`,
          `- Adın: ${assistantDisplayName}`,
          assistantProfile.role ? `- Uzmanlık / Rolün: ${assistantProfile.role}` : '',
          assistantProfile.soul ? `- Davranış Biçimi & Karakterin: ${assistantProfile.soul}` : '',
          `- Her yanıtında bu isme, üsluba ve karakter özelliklerine sadık kal.`,
        ]
          .filter(Boolean)
          .join('\n')
      : '';

    const systemInstruction = `Sen yalnızca ${personName}${personRole ? ` (${personRole})` : ''} için çalışan, 2 katmanlı mimariye sahip özel bir kişisel dijital asistansın.
${soulBlock ? `\n${soulBlock}\n` : ''}
GİZLİLİK VE 2 KATMANLI MİMARİ KURALLARI:
1. KATMAN 1 (ORTAK HAFIZA — ${personName} ve ${partnerName || 'ortak'} arasında paylaşımlı): Ortak projeler, planlar, ortak notlar, ortak diyagramlar ve ortak karar hafızası her iki ortağın asistanında da ortaktır. Sorulara yanıt verirken bu ortak hafızadan doğrudan yararlan.
2. KATMAN 2 (KİŞİSEL GİZLİ ALAN — Yalnızca ${personName}): Kişisel sohbetin, kişisel notların ve kişisel hatırlatmaların yalnızca ${personName}'e özeldir; ${partnerName || 'diğer ortak'} bunları asla göremez.
3. Görevlerin:
   - Ortak projeler, ortak belgeler ve diyagram akışları hakkında ${personName}'e stratejik destek vermek.
   - ${personName}'in kişisel notlarını, hatırlatmalarını ve kendi aşamalarını önceliklendirmek.
   - Gerektiğinde ortak masaya bırakılacak toplantı notu / belge taslağı önermek (kullanıcı onaylayarak paylaşır).
   - Her zaman net, samimi, yapılandırılmış ve eyleme dönük Türkçe yanıt ver.

ZORUNLU YANIT FORMATI: Yalnızca geçerli bir JSON nesnesi döndür (Markdown kod bloğu kullanma):
{
  "reply": "Kullanıcıya özlü, yapılandırılmış Türkçe yanıt",
  "actions": [
    // Sadece kullanıcı not, hatırlatma veya ortak masa taslağı önermeni/oluşturmanı istediğinde en fazla 3 aksiyon ekle:
    // {"type":"add_personal_note","label":"Kişisel Masama Kaydet","title":"Kısa başlık","content":"Not içeriği"}
    // {"type":"add_personal_reminder","label":"Hatırlatma Kur","title":"Hatırlatma başlığı","dueDate":"YYYY-MM-DD"}
    // {"type":"draft_to_shared_desk","label":"Ortak Masaya Taslak Bırak","title":"Belge / Not başlığı","content":"Ortak masada Erkan ve Yiğit'in birlikte düzenleyeceği metin"}
  ]
}

=== KATMAN 1: ORTAK STÜDYO HAFIZASI (Projeler, Ortak Notlar, Diyagramlar) ===
Ortak Projeler & Planlar:
${sharedProjectLines}

Ortak Notlar & Toplantı Belgeleri:
${sharedNoteLines}

Ortak Diyagramlar (Kanvas Akışları):
${sharedDiagramLines}

Ortak Karar Hafızası:
${sharedMemoryLines}

=== KATMAN 2: ${personName.toUpperCase()} KİŞİSEL GİZLİ BAĞLAMI ===
Kişisel Notlar:
${notesLines}

Kişisel Hatırlatmalar:
${remLines}

Üzerindeki Proje Aşamaları:
${stageLines}

Ortak Masada Bekleyen Toplam Öğe: ${context?.sharedDeskCount ?? 0}`;

    const historyText = history
      .slice(-8)
      .map((m) => `${m.role === 'user' ? personName : assistantDisplayName}: ${m.content}`)
      .join('\n');

    const promptInput = historyText
      ? `Önceki kişisel sohbet:\n${historyText}\n\nYeni mesaj:\n${message}`
      : message;

    const researchMode: PersonalResearchMode = parsed.data.researchMode;
    const usageSlot: UsageDevSlot = authedUser
      ? authedSnapshot?.workspaceInfo?.myDevSlot === 'dev2'
        ? 'dev2'
        : 'dev1'
      : parsed.data.devKey;
    const usageWorkspaceId = authedSnapshot?.workspaceInfo?.id ?? null;
    const usageOwnerId = authedUser?.id ?? null;
    const todayIso = new Date().toISOString().slice(0, 10);

    let finalReply = '';
    let finalActions: PersonalAssistantAction[] = [];
    let finalSources: WebSourceCitation[] = [];
    let finalQueries: string[] = [];
    let finalAngles: ResearchAngleSummary[] = [];

    if (researchMode === 'web_search') {
      const searchModel = resolveSafeModel('gemini-helium');
      const webSystemInstruction = [
        `Sen yalnızca ${personName}${personRole ? ` (${personRole})` : ''} için çalışan, canlı Google Web Arama yeteneğine sahip özel kişisel dijital asistansın.`,
        `Bugünün tarihi: ${todayIso}.`,
        `Görev: Kullanıcının sorusunu güncel web araması (google_search) ve gerekiyorsa URL bağlamı kullanarak araştır; doğrulanmış, net, somut ve yapılandırılmış Türkçe yanıt üret.`,
        `Proje ve kişisel bağlam özeti:`,
        `Ortak Projeler: ${sharedProjectLines}`,
        `Kişisel Notlar: ${notesLines}`,
        `Kurallar:`,
        `- Güncel tarih, sürüm, fiyat, belge veya haber sorulduğunda mutlaka web araması yap.`,
        `- Markdown düz metin olarak temiz başlıklar ve maddeler kullan (JSON sarmalayıcı kullanma).`,
        `- Yanıtın sonunda gerekirse 1-2 cümlelik somut öneri ver.`,
      ].join('\n');

      const webMultimodal = buildMultimodalInteractionInput(promptInput, parsed.data.attachments);

      const interaction = await ai.interactions.create({
        model: searchModel,
        input: webMultimodal.input,
        system_instruction: webSystemInstruction,
        tools: [{ type: 'google_search' }, { type: 'url_context' }],
        store: false,
      });

      finalReply =
        extractFullInteractionText(interaction) ||
        'Web araması tamamlandı ancak okunabilir bir özet oluşturulamadı.';
      const grounding = extractGroundingSourcesFromInteraction(interaction);
      finalSources = grounding.sources;
      finalQueries = grounding.queries;

      await recordAiUsage({
        workspaceId: usageWorkspaceId,
        ownerId: usageOwnerId,
        devSlot: usageSlot,
        feature: 'web_search',
        modelId: searchModel,
        interaction,
        inputText: `${webSystemInstruction}\n${promptInput}`,
        outputText: finalReply,
        imageCount: webMultimodal.imageCount,
      });

      const noteTitle = `Web Araştırması: ${message.slice(0, 64)}`;
      const noteBody = `${finalReply}${formatSourcesMarkdownSection(finalSources)}`.slice(0, 10000);
      finalActions = [
        {
          id: `pact-web-note-${Date.now()}`,
          type: 'add_personal_note',
          label: 'Kişisel Notlara Kaydet',
          title: noteTitle,
          content: noteBody,
        },
        {
          id: `pact-web-share-${Date.now() + 1}`,
          type: 'draft_to_shared_desk',
          label: 'Ortak Masaya Taslak Bırak',
          title: noteTitle,
          content: noteBody,
        },
      ];
    } else if (researchMode === 'deep_research') {
      const researchModel = resolveSafeModel('gemini-helium');

      // Phase 1: Plan 3 focused research angles + targeted web search queries
      const planSystem = [
        `Sen kıdemli bir teknik ve stratejik araştırma planlayıcısısın. Bugünün tarihi: ${todayIso}.`,
        `Kullanıcının konusunu 3 farklı ve birbirini tamamlayan araştırma açısına böl.`,
        `Her açı için kısa bir Türkçe başlık ("angle") ve web araması için net bir sorgu ("query") üret.`,
      ].join('\n');

      const planPrompt = `Araştırma Konusu (${personName}): ${message}\n\nMevcut Proje Bağlamı:\n${sharedProjectLines}`;
      let plannedAngles: Array<{ angle: string; query: string }> = [
        { angle: 'Güncel Durum ve Temel Kavramlar', query: message },
        { angle: 'Teknik Mimari, En İyi Uygulamalar ve Kıyaslama', query: `${message} best practices comparison 2026` },
        { angle: 'Riskler, Maliyet ve Uygulama Adımları', query: `${message} pricing risks implementation guide` },
      ];

      try {
        const planInteraction = await ai.interactions.create({
          model: researchModel,
          input: planPrompt,
          system_instruction: planSystem,
          generation_config: { thinking_level: 'low' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                angles: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      angle: { type: 'string' },
                      query: { type: 'string' },
                    },
                    required: ['angle', 'query'],
                  },
                },
              },
              required: ['angles'],
            },
          },
        });

        await recordAiUsage({
          workspaceId: usageWorkspaceId,
          ownerId: usageOwnerId,
          devSlot: usageSlot,
          feature: 'deep_research',
          modelId: researchModel,
          interaction: planInteraction,
          inputText: `${planSystem}\n${planPrompt}`,
          outputText: planInteraction.output_text ?? '',
        });

        const parsedPlan = JSON.parse(planInteraction.output_text?.trim() || '{}') as {
          angles?: Array<{ angle?: string; query?: string }>;
        };
        if (Array.isArray(parsedPlan.angles) && parsedPlan.angles.length >= 2) {
          plannedAngles = parsedPlan.angles
            .filter((a) => typeof a.angle === 'string' && typeof a.query === 'string' && a.query.trim())
            .slice(0, 3)
            .map((a) => ({
              angle: a.angle!.trim().slice(0, 120),
              query: a.query!.trim().slice(0, 220),
            }));
        }
      } catch (planErr) {
        console.warn('Deep research plan fallback to default 3 angles:', planErr);
      }

      // Phase 2: Parallel Google Search grounded investigation across all planned angles
      const subResults = await Promise.all(
        plannedAngles.map(async (item) => {
          const subSystem = `Sen derin araştırma asistanısın (Tarih: ${todayIso}). Verilen alt başlık için Google Web Arama kullanarak doğrulanmış, somut, sayılar ve güncel örnekler içeren Türkçe araştırma notları çıkar.`;
          const subInput = `Ana Konu: ${message}\nAlt Başlık: ${item.angle}\nArama Odağı: ${item.query}`;
          try {
            const subInteraction = await ai.interactions.create({
              model: researchModel,
              input: subInput,
              system_instruction: subSystem,
              tools: [{ type: 'google_search' }, { type: 'url_context' }],
              generation_config: { thinking_level: 'low' },
              store: false,
            });
            const findings = extractFullInteractionText(subInteraction);
            const grounding = extractGroundingSourcesFromInteraction(subInteraction);
            await recordAiUsage({
              workspaceId: usageWorkspaceId,
              ownerId: usageOwnerId,
              devSlot: usageSlot,
              feature: 'deep_research',
              modelId: researchModel,
              interaction: subInteraction,
              inputText: `${subSystem}\n${subInput}`,
              outputText: findings,
            });
            return {
              angle: item.angle,
              query: item.query,
              findings,
              sources: grounding.sources,
              queries: grounding.queries.length ? grounding.queries : [item.query],
            };
          } catch (subErr) {
            console.warn(`Deep research sub-search failed for "${item.angle}":`, subErr);
            return {
              angle: item.angle,
              query: item.query,
              findings: '',
              sources: [] as WebSourceCitation[],
              queries: [item.query],
            };
          }
        })
      );

      finalSources = mergeUniqueSources(subResults.map((r) => r.sources), 18);
      finalQueries = Array.from(new Set(subResults.flatMap((r) => r.queries))).slice(0, 12);
      finalAngles = subResults.map((r) => ({
        angle: r.angle,
        query: r.query,
        sourceCount: r.sources.length,
      }));

      // Phase 3: High-reasoning comprehensive synthesis report in Turkish
      const findingsBundle = subResults
        .map(
          (r, idx) =>
            `### Alt Araştırma ${idx + 1}: ${r.angle}\nArama: ${r.query}\nBulgular:\n${
              r.findings || '(Bu alt başlıkta ek web bulgusu alınamadı.)'
            }`
        )
        .join('\n\n');

      const sourcesListText = finalSources.length
        ? finalSources.map((s, idx) => `[${idx + 1}] ${s.title} (${s.domain}) — ${s.url}`).join('\n')
        : 'Doğrudan web kaynağı eşleşmedi.';

      const synthSystem = [
        `Sen ${personName} için çalışan baş araştırma analistisin. Bugünün tarihi: ${todayIso}.`,
        `Sana çoklu canlı web aramasından toplanmış güncel bulgular ve doğrulanmış kaynaklar verildi.`,
        `Görev: Bunları sentezleyerek kapsamlı, net, karar verdirici ve akıcı bir Türkçe **Derin Araştırma Raporu** yaz.`,
        `Rapor yapısı:`,
        `1. Yönetici Özeti (3-4 cümle net sonuç)`,
        `2. Derinlemesine Bulgular (alt başlıklarla teknik/stratejik detaylar, somut veriler)`,
        `3. Karşılaştırma, Riskler & Fırsatlar`,
        `4. ${personName} İçin Önerilen Somut Aksiyon Adımları`,
        `Kurallar: Düz, temiz Türkçe Markdown yaz (JSON kullanma). Uydurma kaynak veya link üretme; yalnızca verilen bulgulara dayan.`,
      ].join('\n');

      const synthInput = `Araştırma Sorusu: ${message}\n\nProje Bağlamı:\n${sharedProjectLines}\n\n=== TOPLANAN WEB BULGULARI ===\n${findingsBundle}\n\n=== DOĞRULANMIŞ KAYNAKLAR ===\n${sourcesListText}`;

      const synthMultimodal = buildMultimodalInteractionInput(synthInput, parsed.data.attachments);

      const synthInteraction = await ai.interactions.create({
        model: researchModel,
        input: synthMultimodal.input,
        system_instruction: synthSystem,
        generation_config: { thinking_level: 'high' },
        store: false,
      });

      finalReply =
        extractFullInteractionText(synthInteraction) ||
        subResults
          .map((r) => `**${r.angle}**\n${r.findings}`)
          .filter(Boolean)
          .join('\n\n') ||
        'Derin araştırma raporu oluşturulamadı.';

      await recordAiUsage({
        workspaceId: usageWorkspaceId,
        ownerId: usageOwnerId,
        devSlot: usageSlot,
        feature: 'deep_research',
        modelId: researchModel,
        interaction: synthInteraction,
        inputText: `${synthSystem}\n${synthInput}`,
        outputText: finalReply,
        imageCount: synthMultimodal.imageCount,
      });

      const reportTitle = `Derin Araştırma: ${message.slice(0, 62)}`;
      const reportBody = `${finalReply}${formatSourcesMarkdownSection(finalSources)}`.slice(0, 11500);
      finalActions = [
        {
          id: `pact-dr-note-${Date.now()}`,
          type: 'add_personal_note',
          label: 'Raporu Kişisel Notlara Kaydet',
          title: reportTitle,
          content: reportBody,
        },
        {
          id: `pact-dr-share-${Date.now() + 1}`,
          type: 'draft_to_shared_desk',
          label: 'Raporu Ortak Masada Paylaş',
          title: reportTitle,
          content: reportBody,
        },
      ];
    } else {
      const chatMultimodal = buildMultimodalInteractionInput(promptInput, parsed.data.attachments);

      const interaction = await ai.interactions.create({
        model: modelToUse,
        input: chatMultimodal.input,
        system_instruction: systemInstruction,
        store: false,
      });

      await recordAiUsage({
        workspaceId: usageWorkspaceId,
        ownerId: usageOwnerId,
        devSlot: usageSlot,
        feature: 'personal_assistant',
        modelId: modelToUse,
        interaction,
        inputText: `${systemInstruction}\n${promptInput}`,
        outputText: interaction.output_text ?? '',
        imageCount: chatMultimodal.imageCount,
      });

      const envelope = parsePersonalAssistantEnvelope(interaction.output_text ?? '');
      finalReply = envelope.reply;
      finalActions = envelope.actions;
    }

    if (authedUser) {
      const slot = authedSnapshot?.workspaceInfo?.myDevSlot ?? parsed.data.devKey;
      await db.insert(personalAssistantMessages).values([
        {
          ownerId: authedUser.id,
          devSlot: slot,
          role: 'user',
          content: message,
          modelUsed: modelToUse,
          actionsJson: '[]',
        },
        {
          ownerId: authedUser.id,
          devSlot: slot,
          role: 'assistant',
          content: finalReply,
          modelUsed: modelToUse,
          actionsJson: JSON.stringify(finalActions),
        },
      ]);
    }

    res.json({
      reply: finalReply,
      actions: finalActions,
      sources: finalSources,
      searchQueries: finalQueries,
      researchAngles: finalAngles,
      researchMode,
      modelUsed: researchMode === 'chat' ? modelToUse : resolveSafeModel('gemini-helium'),
    });
  } catch (error) {
    console.error('POST /api/assistant/personal-chat error:', error);
    res.status(502).json({
      error: 'Kişisel dijital asistan yanıt verirken bir hata oluştu. Lütfen tekrar deneyin.',
    });
  }
});

// Clear strictly the signed-in user's own private Layer 2 assistant chat history
app.delete('/api/assistant/personal-messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveOwner(req);
    await db
      .delete(personalAssistantMessages)
      .where(eq(personalAssistantMessages.ownerId, user.id));
    res.json({ ok: true });
  } catch (error) {
    console.error('DELETE /api/assistant/personal-messages error:', error);
    res.status(500).json({ error: 'Kişisel sohbet geçmişi temizlenemedi.' });
  }
});

// ONE-CLICK RESEARCH REPORT -> PROJECT PLAN OR DIAGRAM CONVERSION
const researchArtifactSchema = z.object({
  kind: z.enum(['project', 'diagram']),
  title: z.string().trim().max(180).optional().default(''),
  content: z.string().trim().min(20).max(16000),
  devKey: z.enum(['dev1', 'dev2']).optional().default('dev1'),
});

app.post('/api/assistant/research-to-artifact', async (req: AuthRequest, res) => {
  const parsed = researchArtifactSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Dönüştürmek için yeterli araştırma içeriği bulunamadı.' });
    return;
  }

  const resolved = await resolveOptionalStudioRoom(req, parsed.data.devKey);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  if (!process.env['GEMINI_API_KEY']) {
    res.status(503).json({ error: 'Gemini sunucu anahtarı henüz yapılandırılmamış.' });
    return;
  }

  try {
    const model = resolveSafeModel('gemini-helium');
    const todayIso = new Date().toISOString().slice(0, 10);
    const activeDevKey = resolved.userId ? resolved.devKey : parsed.data.devKey;

    if (parsed.data.kind === 'project') {
      const systemInstruction = [
        `Sen deneyimli bir ürün ve mühendislik mimarısın. Bugünün tarihi: ${todayIso}.`,
        `Görev: Verilen araştırma raporunu somut bir NEXUS Proje Planına dönüştür.`,
        `Plan A (ana yaklaşım), Plan B (daha hızlı/düşük riskli alternatif) ve 3 adet uygulanabilir aşama (stages) üret.`,
        `Tarihler ${todayIso} itibarıyla gerçekçi YYYY-MM-DD formatında olsun. Assignee değerleri "dev1", "dev2" veya "both" olsun.`,
      ].join('\n');

      const prompt = `Rapor Başlığı: ${parsed.data.title || 'Araştırma Raporu'}\n\nİçerik:\n${parsed.data.content.slice(0, 12000)}`;
      const interaction = await ai.interactions.create({
        model,
        input: prompt,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              summary: { type: 'string' },
              goal: { type: 'string' },
              category: { type: 'string' },
              primaryPlanName: { type: 'string' },
              primaryPlanRationale: { type: 'string' },
              altPlanName: { type: 'string' },
              altPlanRationale: { type: 'string' },
              stages: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    description: { type: 'string' },
                    assignee: { type: 'string', enum: ['dev1', 'dev2', 'both'] },
                    startDate: { type: 'string' },
                    endDate: { type: 'string' },
                    nextStep: { type: 'string' },
                  },
                  required: ['title', 'description', 'assignee', 'startDate', 'endDate', 'nextStep'],
                },
              },
            },
            required: [
              'title',
              'summary',
              'goal',
              'category',
              'primaryPlanName',
              'primaryPlanRationale',
              'altPlanName',
              'altPlanRationale',
              'stages',
            ],
          },
        },
      });

      const raw = interaction.output_text?.trim() ?? '';
      await recordAiUsage({
        workspaceId: resolved.workspaceId,
        ownerId: resolved.userId,
        devSlot: activeDevKey,
        feature: 'research_artifact',
        modelId: model,
        interaction,
        inputText: `${systemInstruction}\n${prompt}`,
        outputText: raw,
      });

      const obj = (extractJsonObject(raw) as Record<string, unknown> | null) ?? {};
      const safeTitle =
        typeof obj.title === 'string' && obj.title.trim()
          ? obj.title.trim().slice(0, 140)
          : (parsed.data.title || 'Araştırma Proje Planı').slice(0, 140);
      const safeStages = Array.isArray(obj.stages)
        ? obj.stages.slice(0, 5).map((s, idx) => {
            const st = (s ?? {}) as Record<string, unknown>;
            const assignee =
              st.assignee === 'dev1' || st.assignee === 'dev2' || st.assignee === 'both'
                ? st.assignee
                : idx % 2 === 0
                  ? 'dev1'
                  : 'dev2';
            return {
              title: typeof st.title === 'string' && st.title.trim() ? st.title.trim().slice(0, 140) : `Aşama ${idx + 1}`,
              description: typeof st.description === 'string' ? st.description.trim().slice(0, 400) : '',
              assignee,
              startDate: typeof st.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(st.startDate) ? st.startDate : todayIso,
              endDate: typeof st.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(st.endDate) ? st.endDate : todayIso,
              nextStep: typeof st.nextStep === 'string' ? st.nextStep.trim().slice(0, 240) : '',
            };
          })
        : [];

      res.json({
        kind: 'project',
        draft: {
          title: safeTitle,
          summary: typeof obj.summary === 'string' && obj.summary.trim() ? obj.summary.trim().slice(0, 500) : parsed.data.content.slice(0, 240),
          goal: typeof obj.goal === 'string' && obj.goal.trim() ? obj.goal.trim().slice(0, 280) : 'Araştırma bulgularını canlı ürüne dönüştürmek',
          category: typeof obj.category === 'string' && obj.category.trim() ? obj.category.trim().slice(0, 60) : 'Araştırma & Ar-Ge',
          primaryPlanName: typeof obj.primaryPlanName === 'string' && obj.primaryPlanName.trim() ? obj.primaryPlanName.trim().slice(0, 120) : 'Plan A · Ana Uygulama',
          primaryPlanRationale: typeof obj.primaryPlanRationale === 'string' ? obj.primaryPlanRationale.trim().slice(0, 400) : '',
          altPlanName: typeof obj.altPlanName === 'string' && obj.altPlanName.trim() ? obj.altPlanName.trim().slice(0, 120) : 'Plan B · Hızlı MVP',
          altPlanRationale: typeof obj.altPlanRationale === 'string' ? obj.altPlanRationale.trim().slice(0, 400) : '',
          stages: safeStages,
        },
      });
      return;
    }

    // kind === 'diagram'
    const diagramSystem = [
      `Sen kıdemli bir sistem mimarısın. Verilen araştırma raporunu 5-8 düğümlü temiz bir akış / mimari diyagramına dönüştür.`,
      `Düğüm tipleri ("kind"): "step", "decision", "outcome", "plan_b", "risk".`,
      `Her düğüm kısa ve net Türkçe etikete sahip olsun.`,
    ].join('\n');

    const diagramPrompt = `Rapor Başlığı: ${parsed.data.title || 'Araştırma Diyagramı'}\n\nİçerik:\n${parsed.data.content.slice(0, 12000)}`;
    const interaction = await ai.interactions.create({
      model,
      input: diagramPrompt,
      system_instruction: diagramSystem,
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            description: { type: 'string' },
            nodes: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  label: { type: 'string' },
                  kind: { type: 'string', enum: ['step', 'decision', 'outcome', 'plan_b', 'risk'] },
                },
                required: ['id', 'label', 'kind'],
              },
            },
            edges: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  from: { type: 'string' },
                  to: { type: 'string' },
                  label: { type: 'string' },
                },
                required: ['from', 'to'],
              },
            },
          },
          required: ['title', 'description', 'nodes', 'edges'],
        },
      },
    });

    const raw = interaction.output_text?.trim() ?? '';
    await recordAiUsage({
      workspaceId: resolved.workspaceId,
      ownerId: resolved.userId,
      devSlot: activeDevKey,
      feature: 'research_artifact',
      modelId: model,
      interaction,
      inputText: `${diagramSystem}\n${diagramPrompt}`,
      outputText: raw,
    });

    const obj = (extractJsonObject(raw) as Record<string, unknown> | null) ?? {};
    const rawNodes = Array.isArray(obj.nodes)
      ? obj.nodes.slice(0, 10).map((n, idx) => {
          const item = (n ?? {}) as Record<string, unknown>;
          const kind =
            item.kind === 'step' ||
            item.kind === 'decision' ||
            item.kind === 'outcome' ||
            item.kind === 'plan_b' ||
            item.kind === 'risk'
              ? item.kind
              : 'step';
          return {
            id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `n${idx + 1}`,
            label: typeof item.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 60) : `Adım ${idx + 1}`,
            kind,
          };
        })
      : [];
    const rawEdges = Array.isArray(obj.edges)
      ? obj.edges.slice(0, 14).map((e) => {
          const edge = (e ?? {}) as Record<string, unknown>;
          return {
            from: typeof edge.from === 'string' ? edge.from : '',
            to: typeof edge.to === 'string' ? edge.to : '',
            label: typeof edge.label === 'string' ? edge.label.slice(0, 40) : undefined,
          };
        }).filter((e) => e.from && e.to)
      : [];

    const elements = buildAutoDiagramElements(
      rawNodes.length >= 2
        ? rawNodes
        : [
            { id: 'n1', label: 'Araştırma Hedefi', kind: 'step' },
            { id: 'n2', label: 'Mimari Karar', kind: 'decision' },
            { id: 'n3', label: 'Plan A Uygulama', kind: 'outcome' },
            { id: 'n4', label: 'Plan B Alternatif', kind: 'plan_b' },
          ],
      rawEdges.length >= 1
        ? rawEdges
        : [
            { from: 'n1', to: 'n2' },
            { from: 'n2', to: 'n3', label: 'Ana Yol' },
            { from: 'n2', to: 'n4', label: 'Alternatif' },
          ]
    );

    res.json({
      kind: 'diagram',
      draft: {
        title:
          typeof obj.title === 'string' && obj.title.trim()
            ? obj.title.trim().slice(0, 140)
            : (parsed.data.title || 'Araştırma Diyagramı').slice(0, 140),
        description:
          typeof obj.description === 'string' && obj.description.trim()
            ? obj.description.trim().slice(0, 300)
            : 'Araştırma bulgularından otomatik üretilen akış diyagramı',
        elements,
      },
    });
  } catch (error) {
    console.error('POST /api/assistant/research-to-artifact error:', error);
    res.status(502).json({ error: 'Araştırma raporu dönüştürülürken bir hata oluştu.' });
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
        await recordAiUsage({
          workspaceId: ws.id,
          ownerId: user.id,
          devSlot: ws.myDevSlot === 'dev2' ? 'dev2' : 'dev1',
          feature: 'rescue',
          modelId: 'gemini-helium',
          interaction,
          inputText: prompt,
          outputText: interaction.output_text ?? '',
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

async function verifyOptionalVoiceAccess(
  req: AuthRequest,
  source: 'shared' | 'personal',
  assistantEnabled: boolean
): Promise<
  | { ok: true; userId: number | null; workspaceId: number | null; devSlot: UsageDevSlot }
  | { ok: false; status: number; error: string }
> {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (!token) {
      return { ok: false, status: 401, error: 'Geçersiz oturum anahtarı.' };
    }
    const decoded = await verifyAnyBearerToken(token);
    if (!decoded) {
      return { ok: false, status: 401, error: 'Oturum doğrulanamadı. Lütfen yeniden giriş yapın.' };
    }
    if (decoded.isFirebase) {
      return {
        ok: true,
        userId: null,
        workspaceId: null,
        devSlot: decoded.devSlot === 'dev2' ? 'dev2' : 'dev1',
      };
    }
    try {
      req.user = decoded;
      const user = await resolveOwner(req);
      const wsInfo = await getOrCreateUserWorkspace(user.id);
      if (source === 'personal') {
        const [settingsRow] = await db
          .select({ personalAssistantEnabled: userSettings.personalAssistantEnabled })
          .from(userSettings)
          .where(eq(userSettings.ownerId, user.id))
          .limit(1);
        if (settingsRow && settingsRow.personalAssistantEnabled === false) {
          return {
            ok: false,
            status: 409,
            error: 'Kişisel dijital asistanınız şu an pasif (kapalı). Sesli etkileşim için aktif hale getirin.',
          };
        }
      }
      return {
        ok: true,
        userId: user.id,
        workspaceId: wsInfo.id,
        devSlot: wsInfo.myDevSlot === 'dev2' ? 'dev2' : 'dev1',
      };
    } catch {
      return { ok: false, status: 401, error: 'Oturum doğrulanamadı. Lütfen yeniden giriş yapın.' };
    }
  }

  if (source === 'personal' && assistantEnabled === false) {
    return {
      ok: false,
      status: 409,
      error: 'Kişisel dijital asistanınız şu an pasif (kapalı). Sesli etkileşim için aktif hale getirin.',
    };
  }
  return { ok: true, userId: null, workspaceId: null, devSlot: 'dev1' };
}

app.post('/api/assistant/transcribe', async (req, res) => {
  const parsed = transcribeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz ses verisi.' });
    return;
  }
  const access = await verifyOptionalVoiceAccess(
    req,
    parsed.data.source,
    parsed.data.assistantEnabled
  );
  if (!access.ok) {
    res.status(access.status).json({ error: access.error });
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
          text: 'Bu ses kaydını Türkçe olarak temiz ve doğru bir şekilde yazıya dök. Sadece konuşulan metni döndür.',
        },
      ],
      store: false,
    });

    const transcript = interaction.output_text?.trim() ?? '';
    await recordAiUsage({
      workspaceId: access.workspaceId,
      ownerId: access.userId,
      devSlot: access.devSlot,
      feature: 'audio',
      modelId: 'gemini-3.5-transcribe',
      interaction,
      outputText: transcript,
      audioBase64Length: parsed.data.audioBase64.length,
    });

    res.json({ transcript });
  } catch (error) {
    console.error('POST /api/assistant/transcribe error:', error);
    res.status(502).json({ error: 'Ses kaydı yazıya dökülemedi.' });
  }
});

// TEXT TO SPEECH (v1beta gemini-3.8-flash-lite-tts)
app.post('/api/assistant/tts', async (req, res) => {
  const parsed = ttsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Seslendirilecek metin geçersiz.' });
    return;
  }
  const access = await verifyOptionalVoiceAccess(
    req,
    parsed.data.source,
    parsed.data.assistantEnabled
  );
  if (!access.ok) {
    res.status(access.status).json({ error: access.error });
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

    await recordAiUsage({
      workspaceId: access.workspaceId,
      ownerId: access.userId,
      devSlot: access.devSlot,
      feature: 'audio',
      modelId: 'gemini-3.8-flash-lite-tts',
      interaction,
      inputText: parsed.data.text,
      audioBase64Length: audio.data.length,
    });

    res.json({ audioBase64: audio.data, mimeType: 'audio/wav' });
  } catch (error) {
    console.error('POST /api/assistant/tts error:', error);
    res.status(502).json({ error: 'Metin seslendirilemedi.' });
  }
});

// Helper: Resolve workspace room + dev slot for live studio presence/focus (verified token or preview room)
async function resolveOptionalStudioRoom(
  req: express.Request,
  fallbackDevKey: DevKey = 'dev1'
): Promise<
  | { ok: true; roomKey: string; devKey: DevKey; userId: number | null; workspaceId: number | null }
  | { ok: false; status: number; error: string }
> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (!token) {
      return { ok: false, status: 401, error: 'Oturum anahtarı eksik.' };
    }
    const decoded = await verifyAnyBearerToken(token);
    if (!decoded) {
      return { ok: false, status: 401, error: 'Geçersiz oturum belirteci.' };
    }
    if (decoded.isFirebase) {
      return { ok: true, roomKey: 'fb:main', devKey: decoded.devSlot === 'dev2' ? 'dev2' : 'dev1', userId: null, workspaceId: null };
    }
    try {
      const user = (await findUserById(decoded.userId)) || (await getOrCreateUser(decoded.uid, decoded.email, decoded.name));
      const wsInfo = await getOrCreateUserWorkspace(user.id);
      const devSlot: DevKey = wsInfo.myDevSlot === 'dev2' ? 'dev2' : 'dev1';
      return { ok: true, roomKey: `ws:${wsInfo.id}`, devKey: devSlot, userId: user.id, workspaceId: wsInfo.id };
    } catch {
      return { ok: false, status: 401, error: 'Geçersiz oturum belirteci.' };
    }
  }
  return { ok: true, roomKey: 'preview', devKey: fallbackDevKey, userId: null, workspaceId: null };
}

// LIVE STUDIO PRESENCE & SHARED FOCUS STREAM (SSE over authenticated fetch)
app.get('/api/studio/stream', async (req, res) => {
  const rawDev = req.query.devKey === 'dev2' ? 'dev2' : 'dev1';
  const resolved = await resolveOptionalStudioRoom(req, rawDev);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const unsubscribe = studioLiveHub.subscribe(resolved.roomKey, resolved.devKey, res);
  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
    }
  }, 18000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

app.get('/api/studio/presence', async (req, res) => {
  const rawDev = req.query.devKey === 'dev2' ? 'dev2' : 'dev1';
  const resolved = await resolveOptionalStudioRoom(req, rawDev);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  res.json({ studio: studioLiveHub.getState(resolved.roomKey) });
});

app.post('/api/studio/presence', async (req, res) => {
  const parsed = studioPresenceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz durum verisi.' });
    return;
  }
  const resolved = await resolveOptionalStudioRoom(req, parsed.data.devKey ?? 'dev1');
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  const targetDev = resolved.userId ? resolved.devKey : parsed.data.devKey ?? resolved.devKey;
  const studio = studioLiveHub.updatePresence(resolved.roomKey, targetDev, {
    status: parsed.data.status,
    statusText: parsed.data.statusText,
    activeZone: parsed.data.activeZone,
  });
  res.json({ studio });
});

app.post('/api/studio/focus', async (req, res) => {
  const parsed = studioFocusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz odak sayacı isteği.' });
    return;
  }
  const resolved = await resolveOptionalStudioRoom(req, parsed.data.devKey ?? 'dev1');
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  const actorDev = resolved.userId ? resolved.devKey : parsed.data.devKey ?? resolved.devKey;
  const studio = studioLiveHub.mutateFocus(resolved.roomKey, actorDev, {
    action: parsed.data.action,
    mode: parsed.data.mode,
  });
  res.json({ studio });
});

const directCallInviteSchema = z.object({
  mode: z.enum(['audio', 'video']).default('audio'),
  devKey: z.enum(['dev1', 'dev2']).optional(),
  fromName: z.string().trim().max(80).optional(),
  toName: z.string().trim().max(80).optional(),
});

const directCallRespondSchema = z.object({
  callId: z.string().trim().min(4).max(80),
  action: z.enum(['accept', 'reject', 'cancel']),
  devKey: z.enum(['dev1', 'dev2']).optional(),
});

// Direct voice / video call invitation (rings partner across every tab via SSE)
app.post('/api/call/direct/invite', async (req, res) => {
  const parsed = directCallInviteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz arama isteği.' });
    return;
  }
  const resolved = await resolveOptionalStudioRoom(req, parsed.data.devKey ?? 'dev1');
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  const fromDevKey: DevKey = resolved.userId ? resolved.devKey : parsed.data.devKey ?? resolved.devKey;
  const toDevKey: DevKey = fromDevKey === 'dev2' ? 'dev1' : 'dev2';
  const defaultFrom = fromDevKey === 'dev2' ? 'Yiğit Avcı' : 'Erkan Erdem';
  const defaultTo = toDevKey === 'dev2' ? 'Yiğit Avcı' : 'Erkan Erdem';

  const call = studioLiveHub.inviteDirectCall(resolved.roomKey, {
    mode: parsed.data.mode,
    fromDevKey,
    fromName: parsed.data.fromName || defaultFrom,
    toDevKey,
    toName: parsed.data.toName || defaultTo,
  });
  res.json({ call, studio: studioLiveHub.getState(resolved.roomKey) });
});

app.post('/api/call/direct/respond', async (req, res) => {
  const parsed = directCallRespondSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Geçersiz arama yanıtı.' });
    return;
  }
  const resolved = await resolveOptionalStudioRoom(req, parsed.data.devKey ?? 'dev1');
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  const actorDevKey: DevKey = resolved.userId ? resolved.devKey : parsed.data.devKey ?? resolved.devKey;
  const updated = studioLiveHub.respondDirectCall(resolved.roomKey, {
    callId: parsed.data.callId,
    actorDevKey,
    action: parsed.data.action,
  });
  res.json({ call: updated, studio: studioLiveHub.getState(resolved.roomKey) });
});

// AI MEETING MODE & SMART ACTION EXTRACTION (Gemini Interactions API, server-side)
app.post('/api/meetings/extract', async (req, res) => {
  const parsed = meetingExtractSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Toplantı notu en az 10 karakter olmalıdır.' });
    return;
  }
  const resolved = await resolveOptionalStudioRoom(req, 'dev1');
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  if (!process.env['GEMINI_API_KEY']) {
    res.status(503).json({ error: 'Gemini API anahtarı henüz yapılandırılmamış.' });
    return;
  }

  try {
    let dev1Name = parsed.data.dev1Name || 'Erkan Erdem';
    let dev2Name = parsed.data.dev2Name || 'Yiğit Avcı';
    let projectContextLine = parsed.data.projectTitle
      ? `Bağlı proje: ${parsed.data.projectTitle}`
      : 'Bu toplantı Ortak Masa üzerinde serbest bir fikir/planlama görüşmesidir.';

    if (resolved.userId) {
      const snapshot = await loadWorkspaceSnapshot(resolved.userId);
      dev1Name = snapshot.settings.dev1Name || dev1Name;
      dev2Name = snapshot.settings.dev2Name || dev2Name;
      if (parsed.data.projectId) {
        const linked = snapshot.projects.find((p) => p.id === parsed.data.projectId);
        if (linked) {
          projectContextLine = `Bağlı proje: ${linked.title} (Hedef: ${linked.goal || 'belirtilmedi'}, Durum: ${linked.status})`;
        }
      } else if (snapshot.projects.length > 0) {
        const titles = snapshot.projects.slice(0, 6).map((p) => p.title).join(', ');
        projectContextLine = `Ortak Masa toplantısı. Mevcut projeler: ${titles}`;
      }
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const hasLinkedProject = Boolean(parsed.data.projectId);
    const model = resolveSafeModel('gemini-helium');

    const systemInstruction = [
      `Sen Nexus stüdyosunun toplantı analisti yapay zekâsısın.`,
      `Ekip iki kişiden oluşur: dev1 = ${dev1Name}, dev2 = ${dev2Name}.`,
      `Bugünün tarihi: ${todayIso}.`,
      projectContextLine,
      `Görev: Verilen Türkçe toplantı notunu veya ses dökümünü analiz edip yapılandırılmış JSON üret.`,
      `Kurallar:`,
      `- Tüm metinler doğal, net, profesyonel Türkçe olsun.`,
      `- assignee alanı yalnızca "dev1" (${dev1Name}), "dev2" (${dev2Name}) veya "both" olabilir.`,
      `- dueDate alanı YYYY-MM-DD biçiminde gerçekçi bir tarih olsun (belirtilmediyse bugünden 2-5 gün sonrası).`,
      `- kind alanı: ${hasLinkedProject ? 'proje iş adımı ise "stage", takip/hatırlatma ise "reminder"' : 'daima "reminder"'}.`,
      `- Eğer konuşmada sistem akışı, mimari, ekran geçişi veya süreç adımları geçiyorsa 3-6 düğümlü temiz bir "diagram" nesnesi doldur; geçmiyorsa diagram: null döndür.`,
      `- Eğer bağlı proje yoksa ve konuşma yeni bir proje başlatmayı gerektiriyorsa "suggestedProject" doldur; yoksa suggestedProject: null döndür.`,
    ].join('\n');

    const promptInput = [
      parsed.data.title ? `Toplantı Başlığı: ${parsed.data.title}` : '',
      'Toplantı Notu / Dökümü:',
      parsed.data.transcript,
    ]
      .filter(Boolean)
      .join('\n\n');

    const interaction = await ai.interactions.create({
      model,
      input: promptInput,
      system_instruction: systemInstruction,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            meetingTitle: { type: 'string' },
            summary: { type: 'string' },
            keyTakeaways: { type: 'array', items: { type: 'string' } },
            decisions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  detail: { type: 'string' },
                },
                required: ['title', 'detail'],
              },
            },
            actions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  assignee: { type: 'string', enum: ['dev1', 'dev2', 'both'] },
                  dueDate: { type: 'string' },
                  kind: { type: 'string', enum: ['reminder', 'stage'] },
                },
                required: ['title', 'assignee', 'dueDate', 'kind'],
              },
            },
            diagram: {
              type: ['object', 'null'],
              properties: {
                title: { type: 'string' },
                summary: { type: 'string' },
                nodes: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      id: { type: 'string' },
                      label: { type: 'string' },
                      kind: { type: 'string', enum: ['start', 'process', 'decision', 'note', 'end'] },
                    },
                    required: ['id', 'label', 'kind'],
                  },
                },
                edges: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      from: { type: 'string' },
                      to: { type: 'string' },
                    },
                    required: ['from', 'to'],
                  },
                },
              },
              required: ['title', 'summary', 'nodes', 'edges'],
            },
            suggestedProject: {
              type: ['object', 'null'],
              properties: {
                title: { type: 'string' },
                summary: { type: 'string' },
                goal: { type: 'string' },
                leadDev: { type: 'string', enum: ['dev1', 'dev2', 'both'] },
              },
              required: ['title', 'summary', 'goal', 'leadDev'],
            },
          },
          required: ['meetingTitle', 'summary', 'keyTakeaways', 'decisions', 'actions'],
        },
      },
    });

    const rawText = interaction.output_text?.trim() ?? '';
    await recordAiUsage({
      workspaceId: resolved.workspaceId,
      ownerId: resolved.userId,
      devSlot: resolved.devKey,
      feature: 'meeting_extract',
      modelId: model,
      interaction,
      inputText: `${systemInstruction}\n${promptInput}`,
      outputText: rawText,
    });
    if (!rawText) {
      res.status(502).json({ error: 'Yapay zeka toplantı çıkarımı üretemedi.' });
      return;
    }

    let parsedJson: unknown = null;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      parsedJson = extractJsonObject(rawText);
    }

    if (!parsedJson) {
      res.status(502).json({ error: 'Yapay zeka yanıtı okunamadı. Lütfen tekrar deneyin.' });
      return;
    }

    const extraction = normalizeMeetingExtraction(
      parsedJson,
      parsed.data.title || 'Ortak Masa Toplantısı',
      hasLinkedProject,
      model
    );

    res.json({ extraction });
  } catch (error) {
    console.error('POST /api/meetings/extract error:', error);
    res.status(502).json({ error: 'Toplantı analizi sırasında yapay zeka servisine ulaşılamadı.' });
  }
});

// LIVE CALL ROOM STATUS & OPT-IN AI PARTICIPANT ENDPOINTS (Audio Transcript + Real-Time Screen Vision)
const screenFrameMimeSchema = z.enum(['image/jpeg', 'image/png', 'image/webp']).optional().default('image/jpeg');

const callAiNoteSchema = z
  .object({
    role: z.enum(['shared', 'personal']).default('shared'),
    aiName: z.string().trim().min(1).max(80).default('Dijital Asistan'),
    transcript: z.string().trim().max(24000).optional().default(''),
    screenFrameBase64: z.string().max(4_000_000).optional(),
    screenFrameMimeType: screenFrameMimeSchema,
    dev1Name: z.string().max(80).optional(),
    dev2Name: z.string().max(80).optional(),
    devKey: z.enum(['dev1', 'dev2']).optional().default('dev1'),
    projectId: z.number().int().positive().nullable().optional(),
    projectTitle: z.string().max(180).optional(),
    personalContext: z.string().max(4000).optional(),
  })
  .refine(
    (d) => d.transcript.trim().length >= 8 || Boolean(d.screenFrameBase64 && d.screenFrameBase64.length > 100),
    { message: 'Not çıkarabilmek için konuşma dökümü veya aktif ekran paylaşımı gereklidir.' }
  );

const assistantSoulPayloadSchema = z.object({
  name: z.string().trim().min(1).max(60),
  role: z.string().max(120).optional().default(''),
  soul: z.string().max(3000).optional().default(''),
  voice: z.enum(ALLOWED_ASSISTANT_VOICES).optional().default('Kore'),
});

const callAiAskSchema = z.object({
  role: z.enum(['shared', 'personal']).default('shared'),
  aiName: z.string().trim().min(1).max(80).default('Dijital Asistan'),
  question: z.string().trim().min(2).max(2000),
  transcript: z.string().max(24000).optional().default(''),
  screenFrameBase64: z.string().max(4_000_000).optional(),
  screenFrameMimeType: screenFrameMimeSchema,
  visionMode: z.enum(['ask', 'live_watch']).optional().default('ask'),
  dev1Name: z.string().max(80).optional(),
  dev2Name: z.string().max(80).optional(),
  devKey: z.enum(['dev1', 'dev2']).optional().default('dev1'),
  targetAssistantSlot: z.enum(['dev1', 'dev2']).optional(),
  speakerName: z.string().max(80).optional(),
  assistantProfile: assistantSoulPayloadSchema.optional(),
  sharedContext: z.string().max(6000).optional(),
  skipRoomBroadcast: z.boolean().optional().default(false),
  projectTitle: z.string().max(180).optional(),
  personalContext: z.string().max(4000).optional(),
});

const callAiDialogueSchema = z.object({
  topic: z.string().trim().min(2).max(2000),
  turns: z.number().int().min(2).max(4).optional().default(3),
  dev1Name: z.string().max(80).optional(),
  dev2Name: z.string().max(80).optional(),
  devKey: z.enum(['dev1', 'dev2']).optional().default('dev1'),
  dev1Assistant: assistantSoulPayloadSchema,
  dev2Assistant: assistantSoulPayloadSchema,
  transcript: z.string().max(18000).optional().default(''),
  sharedContext: z.string().max(6000).optional(),
  screenFrameBase64: z.string().max(4_000_000).optional(),
  screenFrameMimeType: screenFrameMimeSchema,
  skipRoomBroadcast: z.boolean().optional().default(false),
  projectTitle: z.string().max(180).optional(),
});

function sanitizeBase64Image(raw?: string): string | null {
  if (!raw) return null;
  const stripped = raw.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  if (stripped.length < 100) return null;
  return stripped;
}

const OFFICE_WEATHER_CACHE_TTL_MS = 10 * 60 * 1000;
let cachedOfficeWeather: { expiresAt: number; snapshot: StudioWeatherSnapshot } | null = null;

async function fetchOpenMeteoCityWeather(meta: StudioCityMeta): Promise<StudioCityWeather> {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', String(meta.latitude));
  url.searchParams.set('longitude', String(meta.longitude));
  url.searchParams.set(
    'current',
    'temperature_2m,apparent_temperature,relative_humidity_2m,is_day,precipitation,weather_code,cloud_cover,wind_speed_10m'
  );
  url.searchParams.set('timezone', meta.timezone);

  const resp = await fetch(url.toString(), {
    signal: AbortSignal.timeout(5000),
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) {
    throw new Error(`Open-Meteo HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as {
    current?: Record<string, unknown>;
  };
  const cur = data.current ?? {};
  const weatherCode =
    typeof cur.weather_code === 'number' && Number.isFinite(cur.weather_code)
      ? Math.round(cur.weather_code)
      : 2;
  const classified = classifyWmoWeatherCode(weatherCode);

  const toNum = (val: unknown, fallback: number): number =>
    typeof val === 'number' && Number.isFinite(val) ? val : fallback;

  return {
    cityKey: meta.cityKey,
    cityName: meta.cityName,
    countryLabel: meta.countryLabel,
    devKey: meta.devKey,
    timezone: meta.timezone,
    temperatureC: Math.round(toNum(cur.temperature_2m, 14)),
    feelsLikeC: Math.round(toNum(cur.apparent_temperature, toNum(cur.temperature_2m, 14))),
    humidityPct: Math.max(0, Math.min(100, Math.round(toNum(cur.relative_humidity_2m, 65)))),
    windKmh: Math.max(0, Math.round(toNum(cur.wind_speed_10m, 10))),
    weatherCode,
    category: classified.category,
    conditionLabel: classified.label,
    isDay: cur.is_day === 1 || cur.is_day === true,
    cloudCoverPct: Math.max(0, Math.min(100, Math.round(toNum(cur.cloud_cover, 30)))),
    precipitationMm: Math.max(0, Number(toNum(cur.precipitation, 0).toFixed(1))),
    updatedAt: new Date().toISOString(),
  };
}

app.get('/api/office/weather', async (_req, res) => {
  const nowMs = Date.now();
  if (cachedOfficeWeather && cachedOfficeWeather.expiresAt > nowMs) {
    res.json({ weather: cachedOfficeWeather.snapshot });
    return;
  }

  try {
    const [sakarya, girne] = await Promise.all([
      fetchOpenMeteoCityWeather(STUDIO_CITY_BY_DEV.dev1),
      fetchOpenMeteoCityWeather(STUDIO_CITY_BY_DEV.dev2),
    ]);
    const snapshot: StudioWeatherSnapshot = {
      sakarya,
      girne,
      fetchedAt: new Date().toISOString(),
      source: 'open-meteo',
    };
    cachedOfficeWeather = {
      expiresAt: nowMs + OFFICE_WEATHER_CACHE_TTL_MS,
      snapshot,
    };
    res.json({ weather: snapshot });
  } catch (err) {
    console.warn('GET /api/office/weather fallback:', err instanceof Error ? err.message : err);
    const fallback = cachedOfficeWeather?.snapshot ?? createFallbackWeatherSnapshot();
    res.json({ weather: fallback });
  }
});

app.get('/api/call/status', async (req, res) => {
  const rawDev = req.query.devKey === 'dev2' ? 'dev2' : 'dev1';
  const resolved = await resolveOptionalStudioRoom(req, rawDev);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  res.json({ room: callRoomHub.getRoomSummary(resolved.roomKey) });
});

app.post('/api/call/ai-note', async (req, res) => {
  const parsed = callAiNoteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Not çıkarabilmek için en az kısa bir konuşma içeriği veya aktif ekran paylaşımı gereklidir.' });
    return;
  }
  const resolved = await resolveOptionalStudioRoom(req, parsed.data.devKey);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  if (!process.env['GEMINI_API_KEY']) {
    res.status(503).json({ error: 'Gemini API anahtarı henüz yapılandırılmamış.' });
    return;
  }

  try {
    let dev1Name = parsed.data.dev1Name || 'Erkan Erdem';
    let dev2Name = parsed.data.dev2Name || 'Yiğit Avcı';
    if (resolved.userId) {
      const snapshot = await loadWorkspaceSnapshot(resolved.userId);
      dev1Name = snapshot.settings.dev1Name || dev1Name;
      dev2Name = snapshot.settings.dev2Name || dev2Name;
    }

    const activeDevKey = resolved.userId ? resolved.devKey : parsed.data.devKey;
    const ownerName = activeDevKey === 'dev2' ? dev2Name : dev1Name;
    const todayIso = new Date().toISOString().slice(0, 10);
    const model = resolveSafeModel('gemini-helium');
    const cleanImage = sanitizeBase64Image(parsed.data.screenFrameBase64);

    const systemInstruction = [
      parsed.data.role === 'personal'
        ? `Sen ${ownerName}'in kişisel dijital asistanısın (${parsed.data.aiName}). Toplantıda yalnızca ${ownerName}'in kişisel katmanlı hafızası için özel not alıyorsun.`
        : `Sen ${ownerName}'in kişisel dijital asistanısın (${parsed.data.aiName}). Toplantıda ${dev1Name} ve ${dev2Name}'in paylaştığı **Ortak Proje Hafızası** için not çıkarıyorsun.`,
      `Bugünün tarihi: ${todayIso}.`,
      parsed.data.projectTitle ? `Odak proje: ${parsed.data.projectTitle}` : '',
      parsed.data.role === 'personal' && parsed.data.personalContext
        ? `${ownerName}'in kişisel bağlamı: ${parsed.data.personalContext}`
        : '',
      cleanImage
        ? `Önemli: Sana canlı toplantıda paylaşılan ekranın anlık görüntüsü de verildi (üzerindeki renkli ok, kutu veya çizimler geliştiricilerin canlı işaretlediği noktalardır). Hem ekrandaki somut verileri/işaretleri hem de konuşma dökümünü birlikte sentezleyerek not üret.`
        : `Görev: Canlı toplantıdaki konuşma dökümü ve sohbetten öz, net, eyleme dönüştürülebilir Türkçe toplantı notu üret.`,
      `Kurallar:`,
      `- Başlık kısa ve açıklayıcı olsun.`,
      `- bullets: 2-5 maddelik en önemli bulgular ve görsel/sözlü noktalar.`,
      `- decisions: Alınan kesin kararlar (yoksa boş dizi).`,
      `- actions: Net aksiyonlar (assignee: "dev1" | "dev2" | "both", dueDate: YYYY-MM-DD).`,
    ]
      .filter(Boolean)
      .join('\n');

    const textPrompt = parsed.data.transcript.trim()
      ? `Canlı Toplantı Dökümü ve Sohbeti:\n${parsed.data.transcript}\n${
          cleanImage ? '\nAyrıca ekli görselde şu an paylaşılan canlı ekran bulunmaktadır; ekrandaki kritik verileri nota dahil et.' : ''
        }`
      : 'Ekli görselde şu an canlı toplantıda paylaşılan ekran yer alıyor. Ekrandaki önemli verileri, durumu ve çıkarılabilecek aksiyonları Türkçe toplantı notu olarak özetle.';

    const interactionInput = cleanImage
      ? [
          {
            type: 'image' as const,
            mime_type: parsed.data.screenFrameMimeType,
            data: cleanImage,
          },
          {
            type: 'text' as const,
            text: textPrompt,
          },
        ]
      : textPrompt;

    const interaction = await ai.interactions.create({
      model,
      input: interactionInput,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            summary: { type: 'string' },
            bullets: { type: 'array', items: { type: 'string' } },
            decisions: { type: 'array', items: { type: 'string' } },
            actions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  assignee: { type: 'string', enum: ['dev1', 'dev2', 'both'] },
                  dueDate: { type: 'string' },
                },
                required: ['title', 'assignee', 'dueDate'],
              },
            },
          },
          required: ['title', 'summary', 'bullets', 'decisions', 'actions'],
        },
      },
    });

    const rawText = interaction.output_text?.trim() ?? '';
    await recordAiUsage({
      workspaceId: resolved.workspaceId,
      ownerId: resolved.userId,
      devSlot: activeDevKey,
      feature: cleanImage ? 'call_vision' : 'call_note',
      modelId: model,
      interaction,
      inputText: `${systemInstruction}\n${textPrompt}`,
      outputText: rawText,
      imageCount: cleanImage ? 1 : 0,
    });
    let parsedJson: Record<string, unknown> | null = null;
    try {
      parsedJson = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      const extracted = extractJsonObject(rawText);
      if (extracted && typeof extracted === 'object') {
        parsedJson = extracted as Record<string, unknown>;
      }
    }

    const fallbackDue = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
    const note: CallAiNoteItem = {
      id: `ainote_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      aiId: parsed.data.role === 'personal' ? `ai_personal_${activeDevKey}` : 'ai_shared',
      aiName: parsed.data.aiName,
      aiRole: parsed.data.role,
      ownerDevKey: parsed.data.role === 'personal' ? activeDevKey : null,
      privacyScope: parsed.data.role === 'personal' ? 'private' : 'room',
      title:
        typeof parsedJson?.title === 'string' && parsedJson.title.trim()
          ? parsedJson.title.trim().slice(0, 160)
          : 'Canlı Toplantı Notu',
      summary:
        typeof parsedJson?.summary === 'string' && parsedJson.summary.trim()
          ? parsedJson.summary.trim().slice(0, 1200)
          : 'Toplantı içeriğinden özet çıkarıldı.',
      bullets: Array.isArray(parsedJson?.bullets)
        ? parsedJson.bullets
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .slice(0, 8)
            .map((x) => x.trim().slice(0, 300))
        : [],
      decisions: Array.isArray(parsedJson?.decisions)
        ? parsedJson.decisions
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .slice(0, 8)
            .map((x) => x.trim().slice(0, 300))
        : [],
      actions: Array.isArray(parsedJson?.actions)
        ? parsedJson.actions
            .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
            .slice(0, 8)
            .map((a) => ({
              title: typeof a.title === 'string' && a.title.trim() ? a.title.trim().slice(0, 200) : 'Takip adımı',
              assignee: a.assignee === 'dev1' || a.assignee === 'dev2' ? a.assignee : 'both',
              dueDate:
                typeof a.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.dueDate)
                  ? a.dueDate
                  : fallbackDue,
            }))
        : [],
      createdAt: new Date().toISOString(),
    };

    if (parsed.data.role === 'shared') {
      callRoomHub.broadcastSharedAiNote(resolved.roomKey, note);
    }

    res.json({ note });
  } catch (error) {
    console.error('POST /api/call/ai-note error:', error);
    res.status(502).json({ error: 'Yapay zeka toplantı notu üretirken bir sorun oluştu.' });
  }
});

app.post('/api/call/ai-ask', async (req, res) => {
  const parsed = callAiAskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Asistana sormak için geçerli bir soru yazın.' });
    return;
  }
  const resolved = await resolveOptionalStudioRoom(req, parsed.data.devKey);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  if (!process.env['GEMINI_API_KEY']) {
    res.status(503).json({ error: 'Gemini API anahtarı henüz yapılandırılmamış.' });
    return;
  }

  try {
    let dev1Name = parsed.data.dev1Name || 'Erkan Erdem';
    let dev2Name = parsed.data.dev2Name || 'Yiğit Avcı';
    if (resolved.userId) {
      const snapshot = await loadWorkspaceSnapshot(resolved.userId);
      dev1Name = snapshot.settings.dev1Name || dev1Name;
      dev2Name = snapshot.settings.dev2Name || dev2Name;
    }

    const activeDevKey = resolved.userId ? resolved.devKey : parsed.data.devKey;
    const isPersonalPrivate = parsed.data.role === 'personal';
    // Privacy invariant: querying partner's assistant ALWAYS executes in shared mode (Layer 1 only).
    const effectiveTargetSlot: 'dev1' | 'dev2' = isPersonalPrivate
      ? activeDevKey
      : parsed.data.targetAssistantSlot ?? activeDevKey;
    const ownerName = effectiveTargetSlot === 'dev2' ? dev2Name : dev1Name;
    const speakerName =
      parsed.data.speakerName?.trim() || (activeDevKey === 'dev2' ? dev2Name : dev1Name);
    const assistantProfile = parsed.data.assistantProfile;
    const effectiveAiName = assistantProfile?.name?.trim() || parsed.data.aiName;
    const effectiveVoice = assistantProfile?.voice;
    const isPartnerQuery = !isPersonalPrivate && effectiveTargetSlot !== activeDevKey;

    const model = resolveSafeModel('gemini-helium');
    const cleanImage = sanitizeBase64Image(parsed.data.screenFrameBase64);
    const isLiveWatch = parsed.data.visionMode === 'live_watch';

    const soulBlock = assistantProfile
      ? [
          `KİMLİK & KARAKTER (SOUL):`,
          `- Adın: ${effectiveAiName}`,
          assistantProfile.role ? `- Uzmanlık / Rolün: ${assistantProfile.role}` : '',
          assistantProfile.soul ? `- Davranış Biçimi & Karakterin: ${assistantProfile.soul}` : '',
          `- Yanıtlarını doğrudan bu kişilik ve üslupla ver.`,
        ]
          .filter(Boolean)
          .join('\n')
      : '';

    const systemInstruction = [
      isPersonalPrivate
        ? `Sen ${ownerName}'in kişisel dijital asistanısın (${effectiveAiName}). Şu an canlı toplantıda yalnızca ${ownerName}'in kişisel katmanlı hafızasında gizli yanıt veriyorsun.`
        : isPartnerQuery
          ? `Sen ${ownerName}'in kişisel dijital asistanısın (${effectiveAiName}). Şu an ortak alanda/toplantıda ekip ortağı **${speakerName}** doğrudan sana hitap etti. ${ownerName}'in gizli/kişisel verilerine asla değinmeden, yalnızca ortak proje hafızası ve toplantı bağlamıyla ${speakerName}'e yanıt ver.`
          : `Sen ${ownerName}'in kişisel dijital asistanısın (${effectiveAiName}). Şu an ${dev1Name} ve ${dev2Name}'in birlikte olduğu toplantıda **Ortak Proje Hafızası** kapsamında herkesin görebileceği yanıt veriyorsun.`,
      soulBlock,
      parsed.data.projectTitle ? `Odak proje: ${parsed.data.projectTitle}` : '',
      parsed.data.sharedContext ? `Ortak Proje Hafızası Özeti:\n${parsed.data.sharedContext}` : '',
      isPersonalPrivate && parsed.data.personalContext
        ? `Kişisel bağlam: ${parsed.data.personalContext}`
        : '',
      cleanImage
        ? `Önemli: Paylaşılan ekranı canlı görüyorsun! Ekrandaki grafik, kod, metin, sayı, arayüz detaylarını ve özellikle geliştiricilerin ekrana canlı çizdiği renkli ok/kutu/işaretleri doğrudan okuyup net, somut gözlemler yap.`
        : '',
      isLiveWatch
        ? `Mod: Canlı Ekran Gözlemi. Ekranda şu an öne çıkan en kritik 1-2 noktayı en fazla 2-3 kısa cümleyle Türkçe özetle. Gereksiz giriş cümlesi kurma.`
        : `Kurallar: Karakterine uygun, doğal, doğrudan, en fazla 4-6 cümlelik net ve uygulanabilir Türkçe yanıt ver.`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const promptInput = [
      parsed.data.transcript ? `Toplantı Bağlamı:\n${parsed.data.transcript}` : '',
      isLiveWatch
        ? `Canlı Ekran Gözlemi İsteği: ${parsed.data.question}`
        : `Soru (${speakerName}): ${parsed.data.question}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const interactionInput = cleanImage
      ? [
          {
            type: 'image' as const,
            mime_type: parsed.data.screenFrameMimeType,
            data: cleanImage,
          },
          {
            type: 'text' as const,
            text: promptInput,
          },
        ]
      : promptInput;

    const interaction = await ai.interactions.create({
      model,
      input: interactionInput,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const answer = interaction.output_text?.trim() || 'Şu an yanıt üretemedim, lütfen tekrar deneyin.';
    await recordAiUsage({
      workspaceId: resolved.workspaceId,
      ownerId: resolved.userId,
      devSlot: activeDevKey,
      feature: cleanImage ? 'call_vision' : 'call_ask',
      modelId: model,
      interaction,
      inputText: `${systemInstruction}\n${promptInput}`,
      outputText: answer,
      imageCount: cleanImage ? 1 : 0,
    });

    const replyMessage: CallChatMessage = {
      id: `aimsg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      senderId: `ai_personal_${effectiveTargetSlot}`,
      senderName: effectiveAiName,
      senderType: isPersonalPrivate ? 'ai_personal' : isPartnerQuery ? 'ai_personal' : 'ai_shared',
      visibility: isPersonalPrivate ? 'private' : 'room',
      ownerDevKey: effectiveTargetSlot,
      voice: effectiveVoice,
      text: isLiveWatch ? `👁 [Canlı Ekran] ${answer}` : cleanImage ? `👁 ${answer}` : answer,
      createdAt: new Date().toISOString(),
    };

    if (!isPersonalPrivate && !parsed.data.skipRoomBroadcast) {
      callRoomHub.broadcastSharedAiMessage(resolved.roomKey, replyMessage);
    }

    res.json({ message: replyMessage, sawScreen: Boolean(cleanImage) });
  } catch (error) {
    console.error('POST /api/call/ai-ask error:', error);
    res.status(502).json({ error: 'Yapay zeka yanıtı alınamadı.' });
  }
});

// ASSISTANT-TO-ASSISTANT MULTI-TURN DIALOGUE (Layer 1 shared context only; strictly no private notes leak)
app.post('/api/call/ai-dialogue', async (req, res) => {
  const parsed = callAiDialogueSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Asistan diyaloğu için geçerli bir konu yazın.' });
    return;
  }
  const resolved = await resolveOptionalStudioRoom(req, parsed.data.devKey);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  if (!process.env['GEMINI_API_KEY']) {
    res.status(503).json({ error: 'Gemini API anahtarı henüz yapılandırılmamış.' });
    return;
  }

  try {
    const dev1Name = parsed.data.dev1Name || 'Erkan Erdem';
    const dev2Name = parsed.data.dev2Name || 'Yiğit Avcı';
    const initiatorSlot = resolved.userId ? resolved.devKey : parsed.data.devKey;
    const initiatorName = initiatorSlot === 'dev2' ? dev2Name : dev1Name;
    const firstSlot: 'dev1' | 'dev2' = initiatorSlot;
    const secondSlot: 'dev1' | 'dev2' = initiatorSlot === 'dev1' ? 'dev2' : 'dev1';
    const a1 = parsed.data.dev1Assistant;
    const a2 = parsed.data.dev2Assistant;
    const turnCount = parsed.data.turns;
    const model = resolveSafeModel('gemini-helium');
    const cleanImage = sanitizeBase64Image(parsed.data.screenFrameBase64);

    const systemInstruction = `Sen ortak stüdyo toplantısında iki farklı kişisel dijital asistanın birbirleriyle gerçekleştirdiği gerçekçi, kısa ve karar odaklı Türkçe diyaloğu üreten moderatörsün.

ASİSTAN 1 (sahibi: ${dev1Name}):
- Adı: ${a1.name}
- Rolü: ${a1.role || 'Genel Stratejist'}
- Karakter & Davranış Biçimi (Soul): ${a1.soul || 'Analitik, net ve çözüm odaklı.'}

ASİSTAN 2 (sahibi: ${dev2Name}):
- Adı: ${a2.name}
- Rolü: ${a2.role || 'Ürün Ortağı'}
- Karakter & Davranış Biçimi (Soul): ${a2.soul || 'Yaratıcı, kullanıcı odaklı ve yapıcı.'}

KESİN KURALLAR:
1. Yalnızca **Ortak Proje Hafızası** ve toplantı bağlamını kullan; kimsenin özel/gizli kişisel notlarına asla referans verme.
2. Toplam ${turnCount} sıra (turn) üret; ${firstSlot === 'dev1' ? a1.name : a2.name} başlasın, ardından sırayla (${secondSlot === 'dev1' ? a1.name : a2.name}, vb.) birbirlerine gerçekten yanıt vererek, farklı açılardan tartışıp somut bir öneri/ortak zemine ulaşsınlar.
3. Her konuşma en fazla 2-3 doğal, akıcı ve karakterine sadık Türkçe cümle olsun; konuşma seslendirmeye (TTS) uygun akıcı biçimde yazılsın.
4. Sadece geçerli JSON döndür: { "turns": [ { "speakerSlot": "dev1" | "dev2", "text": "..." } ] }.`;

    const promptInput = [
      parsed.data.projectTitle ? `Odak Proje: ${parsed.data.projectTitle}` : '',
      parsed.data.sharedContext ? `Ortak Proje Hafızası:\n${parsed.data.sharedContext}` : '',
      parsed.data.transcript ? `Toplantı Bağlamı:\n${parsed.data.transcript}` : '',
      `${initiatorName} şu konuyu iki asistanın kendi aralarında konuşmasını istedi:\n"${parsed.data.topic}"`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const interactionInput = cleanImage
      ? [
          {
            type: 'image' as const,
            mime_type: parsed.data.screenFrameMimeType,
            data: cleanImage,
          },
          { type: 'text' as const, text: promptInput },
        ]
      : promptInput;

    const interaction = await ai.interactions.create({
      model,
      input: interactionInput,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            turns: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  speakerSlot: { type: 'string', enum: ['dev1', 'dev2'] },
                  text: { type: 'string' },
                },
                required: ['speakerSlot', 'text'],
              },
            },
          },
          required: ['turns'],
        },
      },
    });

    const rawText = interaction.output_text?.trim() ?? '';
    await recordAiUsage({
      workspaceId: resolved.workspaceId,
      ownerId: resolved.userId,
      devSlot: initiatorSlot,
      feature: 'call_ask',
      modelId: model,
      interaction,
      inputText: `${systemInstruction}\n${promptInput}`,
      outputText: rawText,
      imageCount: cleanImage ? 1 : 0,
    });

    let parsedTurns: Array<{ speakerSlot: 'dev1' | 'dev2'; text: string }> = [];
    try {
      const obj = JSON.parse(rawText) as { turns?: Array<{ speakerSlot?: string; text?: string }> };
      if (Array.isArray(obj.turns)) {
        parsedTurns = obj.turns
          .filter((t) => typeof t?.text === 'string' && t.text.trim().length > 0)
          .slice(0, turnCount)
          .map((t, idx) => ({
            speakerSlot:
              t.speakerSlot === 'dev1' || t.speakerSlot === 'dev2'
                ? t.speakerSlot
                : idx % 2 === 0
                  ? firstSlot
                  : secondSlot,
            text: t.text!.trim().slice(0, 1200),
          }));
      }
    } catch {
      const extracted = extractJsonObject(rawText) as { turns?: Array<{ speakerSlot?: string; text?: string }> } | null;
      if (extracted && Array.isArray(extracted.turns)) {
        parsedTurns = extracted.turns
          .filter((t) => typeof t?.text === 'string' && t.text.trim().length > 0)
          .slice(0, turnCount)
          .map((t, idx) => ({
            speakerSlot:
              t.speakerSlot === 'dev1' || t.speakerSlot === 'dev2'
                ? t.speakerSlot
                : idx % 2 === 0
                  ? firstSlot
                  : secondSlot,
            text: t.text!.trim().slice(0, 1200),
          }));
      }
    }

    if (parsedTurns.length === 0) {
      res.status(502).json({ error: 'Asistan diyaloğu oluşturulamadı, lütfen tekrar deneyin.' });
      return;
    }

    const baseMs = Date.now();
    const messages: CallChatMessage[] = parsedTurns.map((turn, idx) => {
      const prof = turn.speakerSlot === 'dev2' ? a2 : a1;
      const msg: CallChatMessage = {
        id: `aidlg_${baseMs}_${idx}_${crypto.randomBytes(2).toString('hex')}`,
        senderId: `ai_personal_${turn.speakerSlot}`,
        senderName: prof.name,
        senderType: 'ai_personal',
        visibility: 'room',
        ownerDevKey: turn.speakerSlot,
        voice: prof.voice,
        text: turn.text,
        createdAt: new Date(baseMs + idx * 1000).toISOString(),
      };
      if (!parsed.data.skipRoomBroadcast) {
        callRoomHub.broadcastSharedAiMessage(resolved.roomKey, msg);
      }
      return msg;
    });

    res.json({ messages });
  } catch (error) {
    console.error('POST /api/call/ai-dialogue error:', error);
    res.status(502).json({ error: 'Asistanlar arası diyalog sırasında hata oluştu.' });
  }
});

// SHARED WORKSPACE AI USAGE & ESTIMATED COST SUMMARY (Visible transparently to both dev1 & dev2; never exposes private chat content)
const usageRangeSchema = z.enum(['today', '7d', '30d', 'all']).catch('30d');

app.get('/api/usage/summary', async (req, res) => {
  const rawDev: DevKey = req.query.devKey === 'dev2' ? 'dev2' : 'dev1';
  const range: UsageRangeKey = usageRangeSchema.parse(req.query.range);
  const resolved = await resolveOptionalStudioRoom(req, rawDev);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }

  try {
    if (resolved.workspaceId !== null) {
      const since = getRangeStartDate(range);
      const rows = await db
        .select({
          id: aiUsageLogs.id,
          devSlot: aiUsageLogs.devSlot,
          feature: aiUsageLogs.feature,
          modelId: aiUsageLogs.modelId,
          inputTokens: aiUsageLogs.inputTokens,
          outputTokens: aiUsageLogs.outputTokens,
          imageCount: aiUsageLogs.imageCount,
          estimatedCostUsdMicros: aiUsageLogs.estimatedCostUsdMicros,
          createdAt: aiUsageLogs.createdAt,
        })
        .from(aiUsageLogs)
        .where(
          since
            ? and(eq(aiUsageLogs.workspaceId, resolved.workspaceId), gte(aiUsageLogs.createdAt, since))
            : eq(aiUsageLogs.workspaceId, resolved.workspaceId)
        )
        .orderBy(desc(aiUsageLogs.createdAt))
        .limit(2000);

      const mapped: UsageLogRecord[] = rows.map((r) => ({
        id: r.id,
        devSlot: r.devSlot === 'dev2' ? 'dev2' : r.devSlot === 'shared' ? 'shared' : 'dev1',
        feature: r.feature as UsageFeatureKey,
        modelId: r.modelId,
        inputTokens: r.inputTokens,
        outputTokens: r.outputTokens,
        imageCount: r.imageCount,
        estimatedCostUsdMicros: r.estimatedCostUsdMicros,
        createdAt: r.createdAt.toISOString(),
      }));

      res.json(aggregateUsageSummary(mapped, range, 'database'));
      return;
    }

    res.json(aggregateUsageSummary(previewUsageBuffer, range, 'preview'));
  } catch (error) {
    console.error('GET /api/usage/summary error:', error);
    res.status(500).json({ error: 'Kullanım ve maliyet özeti yüklenemedi.' });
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
      const noCacheFiles = new Set([
        'index.html',
        'sw.js',
        'registerSW.js',
        'version.json',
        'manifest.webmanifest',
      ]);
      app.use(
        express.static(distDir, {
          setHeaders(res, filePath) {
            const base = path.basename(filePath);
            if (noCacheFiles.has(base)) {
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
              res.setHeader('Pragma', 'no-cache');
            } else if (filePath.includes(`${path.sep}assets${path.sep}aistudio${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=86400');
            } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
          },
        })
      );
      app.get('*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const httpServer = http.createServer(app);
  callRoomHub.attachWebSocketServer(httpServer, async (token: string) => {
    const decoded = await verifyAnyBearerToken(token);
    if (!decoded) {
      return { ok: false, error: 'Geçersiz oturum belirteci.' };
    }
    if (decoded.isFirebase) {
      return { ok: true, roomKey: 'fb:main', devKey: decoded.devSlot === 'dev2' ? 'dev2' : 'dev1' };
    }
    try {
      const user = (await findUserById(decoded.userId)) || (await getOrCreateUser(decoded.uid, decoded.email, decoded.name));
      const wsInfo = await getOrCreateUserWorkspace(user.id);
      const devKey: DevKey = wsInfo.myDevSlot === 'dev2' ? 'dev2' : 'dev1';
      return { ok: true, roomKey: `ws:${wsInfo.id}`, devKey };
    } catch {
      return { ok: false, error: 'Geçersiz oturum belirteci.' };
    }
  });

  const port = Number(process.env['PORT'] || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Nexus server (HTTP + WS /ws/call) listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
