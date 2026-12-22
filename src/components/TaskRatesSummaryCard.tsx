import React, { useMemo } from 'react';
import { CheckCircle2, Clock3 } from 'lucide-react';
import { STAGE_STATUS_LABELS, type ProjectRecord, type StageStatus } from '../types';

interface TaskRatesSummaryCardProps {
  projects: ProjectRecord[];
  title?: string;
  subtitle?: string;
}

const STATUS_META: Array<{
  key: StageStatus;
  barClass: string;
  dotClass: string;
  textClass: string;
}> = [
  {
    key: 'done',
    barClass: 'bg-[#3d8058] dark:bg-[#5cb37d]',
    dotClass: 'bg-[#3d8058] dark:bg-[#5cb37d]',
    textClass: 'text-[#2c6342] dark:text-[#7bc798]',
  },
  {
    key: 'in_progress',
    barClass: 'bg-[#2f6fd6] dark:bg-[#6fa0f7]',
    dotClass: 'bg-[#2f6fd6] dark:bg-[#6fa0f7]',
    textClass: 'text-[#2459b0] dark:text-[#8eb5f9]',
  },
  {
    key: 'todo',
    barClass: 'bg-[#c48a3e] dark:bg-[#e5b067]',
    dotClass: 'bg-[#c48a3e] dark:bg-[#e5b067]',
    textClass: 'text-[#8c5f21] dark:text-[#ecc083]',
  },
  {
    key: 'blocked',
    barClass: 'bg-[#c4493b] dark:bg-[#e47b6e]',
    dotClass: 'bg-[#c4493b] dark:bg-[#e47b6e]',
    textClass: 'text-[#9e3529] dark:text-[#eb958a]',
  },
];

const RING_RADIUS = 26;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export const TaskRatesSummaryCard: React.FC<TaskRatesSummaryCardProps> = ({
  projects,
  title = 'Görev Tamamlanma & İlerleme Özeti',
  subtitle,
}) => {
  const stats = useMemo(() => {
    const counts: Record<StageStatus, number> = {
      done: 0,
      in_progress: 0,
      todo: 0,
      blocked: 0,
    };

    for (const project of projects) {
      for (const stage of project.stages) {
        counts[stage.status] = (counts[stage.status] ?? 0) + 1;
      }
    }

    const total = counts.done + counts.in_progress + counts.todo + counts.blocked;
    const pct = (value: number) => (total === 0 ? 0 : Math.round((value / total) * 100));
    const exactWidth = (value: number) => (total === 0 ? 0 : (value / total) * 100);

    return {
      counts,
      total,
      donePct: pct(counts.done),
      inProgressPct: pct(counts.in_progress),
      todoPct: pct(counts.todo),
      blockedPct: pct(counts.blocked),
      percentages: {
        done: pct(counts.done),
        in_progress: pct(counts.in_progress),
        todo: pct(counts.todo),
        blocked: pct(counts.blocked),
      } as Record<StageStatus, number>,
      widths: {
        done: exactWidth(counts.done),
        in_progress: exactWidth(counts.in_progress),
        todo: exactWidth(counts.todo),
        blocked: exactWidth(counts.blocked),
      } as Record<StageStatus, number>,
    };
  }, [projects]);

  const doneArc = stats.total > 0 ? (stats.counts.done / stats.total) * RING_CIRCUMFERENCE : 0;
  const inProgressArc =
    stats.total > 0 ? (stats.counts.in_progress / stats.total) * RING_CIRCUMFERENCE : 0;

  const cellBorderClasses = [
    'border-r border-b sm:border-b-0 border-[var(--line)]',
    'border-b sm:border-b-0 sm:border-r border-[var(--line)]',
    'border-r border-[var(--line)]',
    '',
  ];

  const resolvedSubtitle =
    subtitle ?? `${projects.length} proje · ${stats.total} toplam görev aşaması`;

  return (
    <section aria-label={title} className="pro-card overflow-hidden">
      <div className="p-5 sm:p-6 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4 min-w-0">
          <div className="relative h-16 w-16 shrink-0" aria-hidden="true">
            <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
              <circle
                cx="32"
                cy="32"
                r={RING_RADIUS}
                fill="none"
                strokeWidth="6"
                className="stroke-[var(--surface-2)]"
              />
              {doneArc > 0 && (
                <circle
                  cx="32"
                  cy="32"
                  r={RING_RADIUS}
                  fill="none"
                  strokeWidth="6"
                  strokeDasharray={`${doneArc} ${RING_CIRCUMFERENCE}`}
                  strokeDashoffset={0}
                  strokeLinecap="butt"
                  className="stroke-[#3d8058] dark:stroke-[#5cb37d] transition-all duration-500 ease-out"
                />
              )}
              {inProgressArc > 0 && (
                <circle
                  cx="32"
                  cy="32"
                  r={RING_RADIUS}
                  fill="none"
                  strokeWidth="6"
                  strokeDasharray={`${inProgressArc} ${RING_CIRCUMFERENCE}`}
                  strokeDashoffset={-doneArc}
                  strokeLinecap="butt"
                  className="stroke-[#2f6fd6] dark:stroke-[#6fa0f7] transition-all duration-500 ease-out"
                />
              )}
            </svg>
            <span className="absolute inset-0 flex items-center justify-center font-head text-sm font-bold text-[var(--ink)] tabular-nums">
              %{stats.donePct}
            </span>
          </div>

          <div className="min-w-0">
            <h2 className="font-head text-base sm:text-lg font-semibold tracking-tight text-[var(--ink)] leading-snug">
              {title}
            </h2>
            <p className="mt-0.5 text-xs sm:text-[13px] text-[var(--muted)] tabular-nums">
              {resolvedSubtitle}
            </p>
          </div>
        </div>

        {stats.total > 0 && (
          <div className="grid grid-cols-2 lg:flex lg:items-center gap-4 lg:gap-7 pt-4 border-t border-[var(--line)] lg:pt-0 lg:border-t-0">
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="h-4 w-4 mt-1 shrink-0 text-[#3d8058] dark:text-[#5cb37d]"
                aria-hidden="true"
              />
              <div>
                <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">
                  Tamamlanan
                </div>
                <div className="mt-0.5 flex items-baseline gap-2 tabular-nums">
                  <span className="font-head text-2xl sm:text-[26px] font-bold leading-none text-[#2c6342] dark:text-[#7bc798]">
                    %{stats.donePct}
                  </span>
                  <span className="text-xs text-[var(--muted)]">
                    {stats.counts.done}/{stats.total}
                  </span>
                </div>
              </div>
            </div>

            <div className="lg:pl-7 lg:border-l lg:border-[var(--line)] flex items-start gap-2.5">
              <Clock3
                className="h-4 w-4 mt-1 shrink-0 text-[#2f6fd6] dark:text-[#6fa0f7]"
                aria-hidden="true"
              />
              <div>
                <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">
                  Devam Eden
                </div>
                <div className="mt-0.5 flex items-baseline gap-2 tabular-nums">
                  <span className="font-head text-2xl sm:text-[26px] font-bold leading-none text-[#2459b0] dark:text-[#8eb5f9]">
                    %{stats.inProgressPct}
                  </span>
                  <span className="text-xs text-[var(--muted)]">
                    {stats.counts.in_progress}/{stats.total}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {stats.total === 0 ? (
        <div className="border-t border-[var(--line)] px-5 py-4 sm:px-6 text-sm text-[var(--muted)]">
          Henüz görüntülenecek görev aşaması yok. Proje oluşturup aşama eklediğinizde oranlar burada otomatik hesaplanır.
        </div>
      ) : (
        <>
          <div className="px-5 sm:px-6 pb-5">
            <div
              className="h-2.5 w-full rounded-full overflow-hidden bg-[var(--surface-2)] flex"
              role="img"
              aria-label={`Tamamlanan %${stats.donePct}, Devam eden %${stats.inProgressPct}, Yapılacak %${stats.todoPct}, Engelli %${stats.blockedPct}`}
            >
              {STATUS_META.map((item) => {
                const width = stats.widths[item.key];
                if (width <= 0) return null;
                return (
                  <div
                    key={item.key}
                    className={`${item.barClass} h-full transition-all duration-500 ease-out`}
                    style={{ width: `${width}%` }}
                    title={`${STAGE_STATUS_LABELS[item.key]}: ${stats.counts[item.key]} görev (%${stats.percentages[item.key]})`}
                  />
                );
              })}
            </div>
          </div>

          <div className="border-t border-[var(--line)] grid grid-cols-2 sm:grid-cols-4">
            {STATUS_META.map((item, idx) => (
              <div
                key={item.key}
                className={`px-4 py-3.5 sm:px-5 sm:py-4 ${cellBorderClasses[idx]}`}
              >
                <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${item.dotClass}`}
                    aria-hidden="true"
                  />
                  <span className="truncate">{STAGE_STATUS_LABELS[item.key]}</span>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-2 tabular-nums">
                  <span className={`font-head text-lg font-semibold leading-none ${item.textClass}`}>
                    {stats.counts[item.key]}
                  </span>
                  <span className="font-mono text-xs text-[var(--muted)]">
                    %{stats.percentages[item.key]}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
};
