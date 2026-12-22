import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, ChevronDown, ChevronUp } from 'lucide-react';
import { STAGE_STATUS_LABELS, type ProjectRecord, type StageStatus } from '../types';
import { computeProjectProgress } from '../utils/projectMetrics';

interface ProjectsPerformanceChartProps {
  projects: ProjectRecord[];
  selectedProjectId?: number | null;
  onSelectProject?: (projectId: number) => void;
  title?: string;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
}

type ChartMode = 'completion' | 'stages';

const STATUS_ORDER: StageStatus[] = ['done', 'in_progress', 'todo', 'blocked'];

const LIGHT_STATUS_COLORS: Record<StageStatus, string> = {
  done: '#3d8058',
  in_progress: '#2f6fd6',
  todo: '#c48a3e',
  blocked: '#c4493b',
};

const DARK_STATUS_COLORS: Record<StageStatus, string> = {
  done: '#5cb37d',
  in_progress: '#6fa0f7',
  todo: '#e5b067',
  blocked: '#e47b6e',
};

function useIsDarkMode(): boolean {
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const sync = () => setIsDark(root.classList.contains('dark'));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return isDark;
}

function truncateLabel(text: string, maxLen = 22): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 1).trimEnd()}…`;
}

interface ProjectChartDatum {
  id: number;
  name: string;
  shortName: string;
  progress: number;
  done: number;
  in_progress: number;
  todo: number;
  blocked: number;
  total: number;
}

interface TooltipPayloadItem {
  payload?: ProjectChartDatum;
  name?: string;
  value?: number;
  color?: string;
}

const ProjectBarTooltip: React.FC<{
  active?: boolean;
  payload?: TooltipPayloadItem[];
  mode: ChartMode;
  colors: Record<StageStatus, string>;
}> = ({ active, payload, mode, colors }) => {
  const datum = payload?.[0]?.payload;
  if (!active || !datum) return null;

  return (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 shadow-lg text-xs max-w-[240px]">
      <div className="font-semibold text-[var(--ink)] leading-snug mb-1.5">
        {datum.name}
      </div>
      {mode === 'completion' ? (
        <div className="space-y-1 text-[var(--ink-2)] tabular-nums">
          <div className="flex items-center justify-between gap-4">
            <span className="text-[var(--muted)]">Tamamlanma</span>
            <span className="font-mono font-semibold text-[var(--ink)]">%{datum.progress}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-[var(--muted)]">Aşama</span>
            <span className="font-mono">{datum.done}/{datum.total}</span>
          </div>
        </div>
      ) : (
        <div className="space-y-1 text-[var(--ink-2)] tabular-nums">
          {STATUS_ORDER.map((status) => (
            <div key={status} className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5 text-[var(--muted)]">
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: colors[status] }}
                  aria-hidden="true"
                />
                {STAGE_STATUS_LABELS[status]}
              </span>
              <span className="font-mono font-medium text-[var(--ink)]">{datum[status]}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

interface DonutDatum {
  key: StageStatus;
  name: string;
  value: number;
  pct: number;
  color: string;
}

const StageDonutTooltip: React.FC<{
  active?: boolean;
  payload?: Array<{ payload?: DonutDatum }>;
}> = ({ active, payload }) => {
  const item = payload?.[0]?.payload;
  if (!active || !item) return null;
  return (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2 shadow-lg text-xs tabular-nums">
      <div className="flex items-center gap-1.5 font-semibold text-[var(--ink)]">
        <span
          className="h-2 w-2 rounded-full shrink-0"
          style={{ backgroundColor: item.color }}
          aria-hidden="true"
        />
        <span>{item.name}</span>
      </div>
      <div className="mt-0.5 text-[var(--muted)] font-mono">
        {item.value} aşama · %{item.pct}
      </div>
    </div>
  );
};

export const ProjectsPerformanceChart: React.FC<ProjectsPerformanceChartProps> = ({
  projects,
  selectedProjectId = null,
  onSelectProject,
  title = 'Proje Performansı & Aşama Durumları',
  collapsible = false,
  defaultCollapsed = false,
}) => {
  const isDark = useIsDarkMode();
  const [mode, setMode] = useState<ChartMode>('completion');
  const [collapsed, setCollapsed] = useState(defaultCollapsed);

  const colors = isDark ? DARK_STATUS_COLORS : LIGHT_STATUS_COLORS;
  const gridColor = isDark ? '#30364f' : '#e6dbc7';
  const tickColor = isDark ? '#a7adc3' : '#5b6075';
  const barTrackColor = isDark ? '#252b43' : '#f2ebde';
  const barPrimaryColor = isDark ? '#f0ad84' : '#9a5438';
  const barSelectedColor = isDark ? '#eef0f7' : '#232840';

  const { barData, stageCounts, totalStages, overallPct } = useMemo(() => {
    const counts: Record<StageStatus, number> = {
      done: 0,
      in_progress: 0,
      todo: 0,
      blocked: 0,
    };

    const items: ProjectChartDatum[] = projects.map((project) => {
      const pCounts: Record<StageStatus, number> = {
        done: 0,
        in_progress: 0,
        todo: 0,
        blocked: 0,
      };
      for (const stage of project.stages) {
        pCounts[stage.status] = (pCounts[stage.status] ?? 0) + 1;
        counts[stage.status] = (counts[stage.status] ?? 0) + 1;
      }
      const total = project.stages.length;
      return {
        id: project.id,
        name: project.title,
        shortName: truncateLabel(project.title, 20),
        progress: computeProjectProgress(project),
        done: pCounts.done,
        in_progress: pCounts.in_progress,
        todo: pCounts.todo,
        blocked: pCounts.blocked,
        total,
      };
    });

    const totalAll = STATUS_ORDER.reduce((sum, key) => sum + counts[key], 0);
    const pct = totalAll > 0 ? Math.round((counts.done / totalAll) * 100) : 0;

    return {
      barData: items.sort((a, b) => b.progress - a.progress || b.total - a.total),
      stageCounts: counts,
      totalStages: totalAll,
      overallPct: pct,
    };
  }, [projects]);

  const donutData: DonutDatum[] = useMemo(() => {
    return STATUS_ORDER.map((status) => {
      const value = stageCounts[status];
      return {
        key: status,
        name: STAGE_STATUS_LABELS[status],
        value,
        pct: totalStages > 0 ? Math.round((value / totalStages) * 100) : 0,
        color: colors[status],
      };
    }).filter((item) => item.value > 0);
  }, [stageCounts, totalStages, colors]);

  const chartHeight = Math.max(220, Math.min(400, barData.length * 46 + 44));

  return (
    <section className="pro-card overflow-hidden" aria-label={title}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[var(--line)] px-4 sm:px-6 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
            <h2 className="font-head font-semibold text-base sm:text-[17px] text-[var(--ink)] truncate">
              {title}
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-[var(--muted)] tabular-nums">
            {projects.length} proje
            <span aria-hidden="true"> · </span>
            {stageCounts.done}/{totalStages} aşama tamamlandı
            <span aria-hidden="true"> · </span>
            %{overallPct} genel ilerleme
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
          {!collapsed && (
            <div className="pro-segment" role="tablist" aria-label="Grafik görünüm modu">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'completion'}
                onClick={() => setMode('completion')}
              >
                Tamamlanma (%)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'stages'}
                onClick={() => setMode('stages')}
              >
                Aşama Dağılımı
              </button>
            </div>
          )}

          {collapsible && (
            <button
              type="button"
              onClick={() => setCollapsed((prev) => !prev)}
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'Performans grafiğini göster' : 'Performans grafiğini gizle'}
              className="pro-icon-btn w-9 h-9 border border-[var(--line)] bg-[var(--bg)]"
            >
              {collapsed ? (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <>
          {projects.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-[var(--muted)]">
              Grafik oluşturmak için görüntülenen proje bulunamadı.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--line)]">
              {/* Left: Horizontal Bar / Stacked Stage Breakdown Chart */}
              <div className="lg:col-span-8 px-4 sm:px-6 py-5 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-xs font-medium text-[var(--muted)]">
                    {mode === 'completion'
                      ? 'Proje bazlı tamamlanma oranı (%)'
                      : 'Proje bazlı aşama sayıları'}
                  </span>
                  {onSelectProject && (
                    <span className="hidden sm:inline text-[11.5px] text-[var(--muted)]">
                      Detay için çubuğa tıklayın
                    </span>
                  )}
                </div>

                <div style={{ width: '100%', height: chartHeight }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={barData}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                      barCategoryGap="26%"
                    >
                      <CartesianGrid
                        stroke={gridColor}
                        strokeDasharray="3 3"
                        horizontal={false}
                      />
                      <XAxis
                        type="number"
                        domain={mode === 'completion' ? [0, 100] : [0, 'auto']}
                        allowDecimals={false}
                        tick={{ fill: tickColor, fontSize: 11 }}
                        axisLine={{ stroke: gridColor }}
                        tickLine={false}
                        tickFormatter={mode === 'completion' ? (v) => `%${v}` : undefined}
                      />
                      <YAxis
                        type="category"
                        dataKey="shortName"
                        width={126}
                        tick={{ fill: tickColor, fontSize: 11.5 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: barTrackColor, opacity: 0.6 }}
                        content={<ProjectBarTooltip mode={mode} colors={colors} />}
                      />

                      {mode === 'completion' ? (
                        <Bar
                          dataKey="progress"
                          radius={[0, 8, 8, 0]}
                          background={{ fill: barTrackColor, radius: 8 }}
                          maxBarSize={26}
                          onClick={(entry) => {
                            const id = (entry as unknown as { payload?: ProjectChartDatum; id?: number })?.payload?.id
                              ?? (entry as unknown as { id?: number })?.id;
                            if (id && onSelectProject) onSelectProject(id);
                          }}
                          style={{ cursor: onSelectProject ? 'pointer' : 'default' }}
                        >
                          {barData.map((item) => (
                            <Cell
                              key={item.id}
                              fill={
                                item.id === selectedProjectId
                                  ? barSelectedColor
                                  : item.progress === 100
                                    ? colors.done
                                    : barPrimaryColor
                              }
                            />
                          ))}
                        </Bar>
                      ) : (
                        STATUS_ORDER.map((status, idx) => (
                          <Bar
                            key={status}
                            dataKey={status}
                            stackId="stages"
                            fill={colors[status]}
                            maxBarSize={26}
                            radius={
                              idx === STATUS_ORDER.length - 1 ? [0, 6, 6, 0] : [0, 0, 0, 0]
                            }
                            onClick={(entry) => {
                              const id = (entry as unknown as { payload?: ProjectChartDatum; id?: number })?.payload?.id
                                ?? (entry as unknown as { id?: number })?.id;
                              if (id && onSelectProject) onSelectProject(id);
                            }}
                            style={{ cursor: onSelectProject ? 'pointer' : 'default' }}
                          />
                        ))
                      )}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Right: Donut Overview & Tabular Status Breakdown */}
              <div className="lg:col-span-4 px-4 sm:px-6 py-5 flex flex-col justify-between gap-4 min-w-0">
                <div className="text-xs font-medium text-[var(--muted)]">
                  Genel aşama dağılımı
                </div>

                {totalStages === 0 ? (
                  <div className="flex-1 flex items-center justify-center py-8 text-xs text-[var(--muted)] text-center">
                    Henüz tanımlı aşama bulunmuyor.
                  </div>
                ) : (
                  <div className="relative h-[180px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={donutData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={56}
                          outerRadius={78}
                          paddingAngle={2}
                          stroke="none"
                        >
                          {donutData.map((entry) => (
                            <Cell key={entry.key} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip content={<StageDonutTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="font-head text-2xl font-bold text-[var(--ink)] tabular-nums leading-none">
                        %{overallPct}
                      </span>
                      <span className="mt-1 text-[11px] text-[var(--muted)] tabular-nums">
                        {totalStages} aşama
                      </span>
                    </div>
                  </div>
                )}

                <div className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
                  {STATUS_ORDER.map((status) => {
                    const count = stageCounts[status];
                    const pct = totalStages > 0 ? Math.round((count / totalStages) * 100) : 0;
                    return (
                      <div
                        key={status}
                        className="flex items-center justify-between gap-3 py-2 text-xs"
                      >
                        <span className="inline-flex items-center gap-2 text-[var(--ink-2)] min-w-0">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: colors[status] }}
                            aria-hidden="true"
                          />
                          <span className="truncate">{STAGE_STATUS_LABELS[status]}</span>
                        </span>
                        <span className="font-mono text-[var(--ink)] tabular-nums shrink-0">
                          {count}{' '}
                          <span className="text-[var(--muted)]">(%{pct})</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
