import { GoogleGenAI } from '@google/genai';
import type { MemoryEntry, ProjectRecord, WorkspaceSettings } from '../types.ts';
import { ALLOWED_ASSISTANT_VOICES } from '../utils/assistantProfileHelpers.ts';

export const ALLOWED_FREE_MODELS = new Set([
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
]);

export const ALLOWED_VOICES = new Set<string>(ALLOWED_ASSISTANT_VOICES);

export const ai = new GoogleGenAI({
  apiKey: process.env['GEMINI_API_KEY'],
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export const audioAi = new GoogleGenAI({
  apiKey: process.env['GEMINI_API_KEY'],
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export function resolveSafeModel(requested?: string): string {
  if (requested && ALLOWED_FREE_MODELS.has(requested)) {
    return requested;
  }
  return 'gemini-helium';
}

export function buildLayeredMemoryContext(params: {
  settings: WorkspaceSettings;
  projects: ProjectRecord[];
  memories: MemoryEntry[];
  activeProjectId?: number | null;
}): { contextText: string; usedMemoryIds: number[] } {
  const { settings, projects, memories, activeProjectId } = params;

  const relevantMemories = memories
    .filter((m) => !activeProjectId || m.projectId === null || m.projectId === activeProjectId || m.pinned)
    .slice(0, 16);

  const usedMemoryIds = relevantMemories.map((m) => m.id);

  const layers: Record<MemoryEntry['layer'], string[]> = {
    working: [],
    decisions: [],
    developer: [],
    archive: [],
  };

  for (const m of relevantMemories) {
    layers[m.layer].push(`- [Hafıza #${m.id}] ${m.title}: ${m.content}`);
  }

  const projectSummaries = projects.slice(0, 8).map((p) => {
    const totalStages = p.stages.length;
    const doneStages = p.stages.filter((s) => s.status === 'done').length;
    const blockedStages = p.stages.filter((s) => s.status === 'blocked').length;
    const plansText = p.plans.map((pl) => `${pl.name} (${pl.kind === 'primary' ? 'Ana' : 'Plan B'}, ${pl.status})`).join('; ');
    return `- [Proje #${p.id}] ${p.title} | Durum: ${p.status} | İlerleme: ${doneStages}/${totalStages} aşama${blockedStages > 0 ? ` (${blockedStages} blokajda)` : ''} | Hedef: ${p.goal || 'belirtilmedi'} | Planlar: ${plansText || 'yok'}${p.stalledReason ? ` | Duraklama nedeni: ${p.stalledReason}` : ''}`;
  });

  const sections = [
    `Geliştiriciler: ${settings.dev1Name} (${settings.dev1Role}) ve ${settings.dev2Name} (${settings.dev2Role}).`,
    '',
    '### Katman 1: Çalışma Bağlamı',
    layers.working.length ? layers.working.join('\n') : '(Kayıtlı anlık bağlam yok)',
    '',
    '### Katman 2: Proje Kararları',
    layers.decisions.length ? layers.decisions.join('\n') : '(Kayıtlı karar yok)',
    '',
    '### Katman 3: Geliştirici Hafızası',
    layers.developer.length ? layers.developer.join('\n') : '(Kayıtlı ekip tercihi yok)',
    '',
    '### Katman 4: Uzun Vadeli Özet',
    layers.archive.length ? layers.archive.join('\n') : '(Arşiv özeti yok)',
    '',
    '### Güncel Projeler',
    projectSummaries.length ? projectSummaries.join('\n') : '(Proje yok)',
  ];

  return {
    contextText: sections.join('\n'),
    usedMemoryIds,
  };
}
