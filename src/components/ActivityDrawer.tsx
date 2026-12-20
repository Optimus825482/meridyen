import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  Clock,
  FileText,
  FolderKanban,
  GitBranch,
  History,
  PenTool,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { ActivityEntry, ProjectRecord, ReminderRecord } from '../types';
import { formatRelativeTurkishTime, sortActivitiesDesc } from '../utils/deskHelpers';
import { formatTurkishShortDate } from '../utils/projectMetrics';

interface ActivityDrawerProps {
  open: boolean;
  activities: ActivityEntry[];
  reminders: ReminderRecord[];
  projects: ProjectRecord[];
  unreadCount: number;
  onClose: () => void;
  onMarkAllRead: () => void;
  onToggleReminder: (id: number, completed: boolean) => void;
  onOpenProject: (projectId: number) => void;
}

const ACTION_LABELS: Record<ActivityEntry['action'], string> = {
  created: 'eklendi',
  updated: 'güncellendi',
  deleted: 'silindi',
  promoted: 'ana plan yapıldı',
  rescued: 'kurtarıldı (Plan B)',
  reordered: 'sıralandı',
  triaged: 'masadan taşındı',
};

const TODAY_ISO = '2026-12-19T23:59:59Z';

export const ActivityDrawer: React.FC<ActivityDrawerProps> = ({
  open,
  activities,
  reminders,
  projects,
  unreadCount,
  onClose,
  onMarkAllRead,
  onToggleReminder,
  onOpenProject,
}) => {
  const [tab, setTab] = useState<'history' | 'reminders'>('history');
  const [filter, setFilter] = useState<'all' | 'project' | 'stage' | 'desk'>('all');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const sortedActivities = useMemo(() => {
    const base = sortActivitiesDesc(activities);
    if (filter === 'all') return base;
    if (filter === 'project') return base.filter((a) => a.entityType === 'project' || a.entityType === 'plan');
    if (filter === 'stage') return base.filter((a) => a.entityType === 'stage');
    return base.filter((a) => a.entityType === 'note' || a.entityType === 'diagram' || a.entityType === 'desk');
  }, [activities, filter]);

  const openReminders = useMemo(
    () => reminders.filter((r) => !r.completed).sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [reminders]
  );

  const projectTitle = (id: number | null) =>
    id ? (projects.find((p) => p.id === id)?.title ?? null) : null;

  const entityIcon = (entry: ActivityEntry) => {
    if (entry.action === 'deleted') return <Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-300" />;
    if (entry.action === 'rescued') return <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />;
    switch (entry.entityType) {
      case 'project':
        return <FolderKanban className="h-3.5 w-3.5 text-[var(--accent)]" />;
      case 'plan':
        return <GitBranch className="h-3.5 w-3.5 text-[var(--wood-dark)]" />;
      case 'stage':
        return <History className="h-3.5 w-3.5 text-[var(--ink-2)]" />;
      case 'diagram':
        return <PenTool className="h-3.5 w-3.5 text-[var(--accent)]" />;
      case 'note':
      case 'desk':
        return <FileText className="h-3.5 w-3.5 text-[var(--wood-dark)]" />;
      default:
        return <Bell className="h-3.5 w-3.5 text-[var(--muted)]" />;
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/35 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Bildirimler ve değişiklik geçmişi"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-[var(--line)] bg-[var(--bg)] shadow-2xl meridyen-panel-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-4 bg-[var(--surface)]">
          <div>
            <div className="pro-eyebrow">
              <span className="pro-eyebrow-num">MASA /</span>
              <span>HAREKETLER</span>
            </div>
            <h2 className="text-base font-semibold text-[var(--ink)] mt-0.5">
              Bildirim &amp; Değişiklik Geçmişi
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Bildirim panelini kapat"
            className="pro-icon-btn"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-5 py-3 bg-[var(--surface)]/70">
          <div className="pro-segment" role="tablist" aria-label="Bildirim sekmeleri">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'history'}
              onClick={() => setTab('history')}
            >
              Hareketler ({activities.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'reminders'}
              onClick={() => setTab('reminders')}
            >
              Hatırlatıcı ({openReminders.length})
            </button>
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
            >
              <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Okundu</span>
            </button>
          )}
        </div>

        {tab === 'history' && (
          <div className="flex items-center gap-1.5 border-b border-[var(--line)] px-5 py-2.5 overflow-x-auto">
            {[
              { key: 'all' as const, label: 'Tümü' },
              { key: 'project' as const, label: 'Projeler & Plan' },
              { key: 'stage' as const, label: 'Aşamalar' },
              { key: 'desk' as const, label: 'Masa & Çizim' },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setFilter(item.key)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  filter === item.key
                    ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--bg)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {tab === 'history' ? (
            sortedActivities.length === 0 ? (
              <div className="pro-card p-6 text-center text-sm text-[var(--muted)]">
                Bu filtrede kayıtlı hareket henüz yok.
              </div>
            ) : (
              sortedActivities.map((entry) => {
                const pName = projectTitle(entry.projectId);
                return (
                  <div
                    key={entry.id}
                    className="pro-card p-3.5 space-y-1.5 hover:border-[var(--wood-dark)]/60 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)]">
                          {entityIcon(entry)}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--ink)] truncate">
                            {entry.entityTitle}
                          </div>
                          <div className="text-[11px] text-[var(--muted)]">
                            {entry.actorName} · {ACTION_LABELS[entry.action]}
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-[var(--muted)] tabular-nums shrink-0">
                        {formatRelativeTurkishTime(entry.createdAt, TODAY_ISO)}
                      </span>
                    </div>
                    {entry.detail && (
                      <p className="text-xs text-[var(--ink-2)] leading-relaxed pl-8">
                        {entry.detail}
                      </p>
                    )}
                    {pName && entry.projectId && (
                      <div className="pl-8">
                        <button
                          type="button"
                          onClick={() => {
                            onOpenProject(entry.projectId!);
                            onClose();
                          }}
                          className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                        >
                          {pName} projesini aç →
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )
          ) : openReminders.length === 0 ? (
            <div className="pro-card p-6 text-center text-sm text-[var(--muted)]">
              Açık hatırlatıcı kalmadı — masa tertemiz.
            </div>
          ) : (
            openReminders.map((rem) => {
              const pName = projectTitle(rem.projectId);
              return (
                <div key={rem.id} className="pro-card p-3.5 flex items-start gap-3">
                  <button
                    type="button"
                    aria-label={`${rem.title} hatırlatıcısını tamamla`}
                    onClick={() => onToggleReminder(rem.id, true)}
                    className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-[var(--line)] bg-[var(--surface)] text-transparent hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[var(--ink)] leading-snug">
                      {rem.title}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--muted)] tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {formatTurkishShortDate(rem.dueDate)}
                      </span>
                      {pName && <span>· {pName}</span>}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
};
