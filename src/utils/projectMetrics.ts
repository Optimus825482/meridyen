import type { MemoryEntry, MemoryLayer, ProjectRecord, ProjectStatus } from '../types.ts';

export interface StalledInsight {
  projectId: number;
  title: string;
  daysInactive: number;
  reason: string;
  severity: 'warning' | 'critical';
}

export interface TimelineBarLayout {
  leftPct: number;
  widthPct: number;
  isClippedStart: boolean;
  isClippedEnd: boolean;
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  const from = new Date(fromIso).getTime();
  const to = new Date(toIso).getTime();
  if (Number.isNaN(from) || Number.isNaN(to)) return 0;
  return Math.round((to - from) / (1000 * 60 * 60 * 24));
}

export function computeProjectProgress(project: ProjectRecord): number {
  if (!project.stages.length) {
    return project.status === 'done' ? 100 : 0;
  }
  let weighted = 0;
  for (const stage of project.stages) {
    if (stage.status === 'done') weighted += 1;
    else if (stage.status === 'in_progress') weighted += 0.5;
    else if (stage.status === 'blocked') weighted += 0.2;
  }
  return Math.round((weighted / project.stages.length) * 100);
}

export function countProjectsByStatus(projects: ProjectRecord[]): Record<ProjectStatus, number> {
  const counts: Record<ProjectStatus, number> = {
    idea: 0,
    planning: 0,
    active: 0,
    paused: 0,
    review: 0,
    done: 0,
  };
  for (const p of projects) {
    counts[p.status] = (counts[p.status] ?? 0) + 1;
  }
  return counts;
}

export function detectStalledProjects(
  projects: ProjectRecord[],
  referenceDateIso: string,
  thresholdDays = 7
): StalledInsight[] {
  const results: StalledInsight[] = [];

  for (const p of projects) {
    if (p.status === 'done') continue;
    const daysInactive = Math.max(0, daysBetweenIso(p.lastActivityAt, referenceDateIso));
    const hasBlocked = p.stages.some((s) => s.status === 'blocked');
    const missingGoal = !p.goal.trim();
    const isPaused = p.status === 'paused';

    if (daysInactive >= thresholdDays || hasBlocked || isPaused || (p.status === 'idea' && missingGoal)) {
      let reason = p.stalledReason.trim();
      if (!reason) {
        if (hasBlocked) reason = 'Blokajda kalan aşama var.';
        else if (missingGoal) reason = 'Somut hedef henüz tanımlanmadı.';
        else if (isPaused) reason = 'Proje beklemeye alındı.';
        else reason = `${daysInactive} gündür hareket kaydedilmedi.`;
      }
      results.push({
        projectId: p.id,
        title: p.title,
        daysInactive,
        reason,
        severity: hasBlocked || daysInactive >= 12 ? 'critical' : 'warning',
      });
    }
  }

  return results.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return b.daysInactive - a.daysInactive;
  });
}

export function computeTimelineBar(
  startDate: string,
  endDate: string,
  windowStart: string,
  windowEnd: string
): TimelineBarLayout {
  const totalDays = Math.max(1, daysBetweenIso(windowStart, windowEnd));
  const rawStart = daysBetweenIso(windowStart, startDate);
  const rawEnd = Math.max(rawStart + 1, daysBetweenIso(windowStart, endDate) + 1);

  const clampedStart = Math.max(0, Math.min(totalDays, rawStart));
  const clampedEnd = Math.max(clampedStart, Math.min(totalDays, rawEnd));

  return {
    leftPct: Number(((clampedStart / totalDays) * 100).toFixed(2)),
    widthPct: Number(Math.max(0, ((clampedEnd - clampedStart) / totalDays) * 100).toFixed(2)),
    isClippedStart: rawStart < 0,
    isClippedEnd: rawEnd > totalDays,
  };
}

export function groupMemoriesByLayer(
  memories: MemoryEntry[]
): Record<MemoryLayer, MemoryEntry[]> {
  const grouped: Record<MemoryLayer, MemoryEntry[]> = {
    working: [],
    decisions: [],
    developer: [],
    archive: [],
  };
  for (const mem of memories) {
    grouped[mem.layer].push(mem);
  }
  return grouped;
}

export function formatTurkishShortDate(isoDate: string): string {
  if (!isoDate) return '—';
  const parsed = new Date(isoDate.length === 10 ? `${isoDate}T12:00:00Z` : isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric',
    month: 'short',
  }).format(parsed);
}

export function addDaysIso(baseDate: string, days: number): string {
  const d = new Date(baseDate.length === 10 ? `${baseDate}T12:00:00Z` : baseDate);
  if (Number.isNaN(d.getTime())) return baseDate;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function shiftIsoDateRange(
  startDate: string,
  endDate: string,
  deltaDays: number
): { startDate: string; endDate: string } {
  const step = Math.round(deltaDays);
  if (step === 0) return { startDate, endDate };
  return {
    startDate: addDaysIso(startDate, step),
    endDate: addDaysIso(endDate, step),
  };
}

export function resizeIsoDateRange(
  startDate: string,
  endDate: string,
  edge: 'start' | 'end',
  deltaDays: number
): { startDate: string; endDate: string } {
  const step = Math.round(deltaDays);
  if (step === 0) return { startDate, endDate };
  if (edge === 'start') {
    const nextStart = addDaysIso(startDate, step);
    if (daysBetweenIso(nextStart, endDate) < 0) {
      return { startDate: endDate, endDate };
    }
    return { startDate: nextStart, endDate };
  }
  const nextEnd = addDaysIso(endDate, step);
  if (daysBetweenIso(startDate, nextEnd) < 0) {
    return { startDate, endDate: startDate };
  }
  return { startDate, endDate: nextEnd };
}

export function sortStagesByOrder<T extends { id: number; phaseOrder: number }>(stages: T[]): T[] {
  return [...stages].sort((a, b) => {
    if (a.phaseOrder !== b.phaseOrder) return a.phaseOrder - b.phaseOrder;
    return a.id - b.id;
  });
}

export function reorderStagesList<T extends { id: number; phaseOrder: number }>(
  stages: T[],
  draggedStageId: number,
  targetStageId: number
): T[] {
  if (draggedStageId === targetStageId) return stages;
  const ordered = sortStagesByOrder(stages);
  const fromIdx = ordered.findIndex((s) => s.id === draggedStageId);
  const toIdx = ordered.findIndex((s) => s.id === targetStageId);
  if (fromIdx === -1 || toIdx === -1) return stages;
  const next = [...ordered];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next.map((stage, idx) => ({
    ...stage,
    phaseOrder: idx + 1,
  }));
}

export function snapDateFromTimelineX(
  xPx: number,
  trackWidthPx: number,
  windowStartIso: string,
  zoomDays: number
): string {
  const safeWidth = Math.max(1, trackWidthPx);
  const ratio = Math.max(0, Math.min(1, xPx / safeWidth));
  const dayOffset = Math.round(ratio * Math.max(1, zoomDays));
  return addDaysIso(windowStartIso, dayOffset);
}

export function repositionStageDatesPreservingDuration(
  origStart: string,
  origEnd: string,
  newStartIso: string
): { startDate: string; endDate: string } {
  const durationDays = Math.max(0, daysBetweenIso(origStart, origEnd));
  return {
    startDate: newStartIso,
    endDate: addDaysIso(newStartIso, durationDays),
  };
}

