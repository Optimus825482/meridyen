import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Coins,
  Eye,
  Lock,
  RefreshCw,
  Sliders,
  Sparkles,
  Users,
} from 'lucide-react';
import { getFreshIdToken } from '../lib/firebase';
import {
  formatCompactTokens,
  formatTry,
  formatUsd,
  type UsageRangeKey,
  type UsageSummaryPayload,
} from '../utils/usageCostHelpers';
import type { DevKey, WorkspaceSettings } from '../types';

interface UsageCostPanelProps {
  settings: WorkspaceSettings;
  currentDevSlot: DevKey;
  isAuthenticated: boolean;
}

const RANGE_OPTIONS: Array<{ key: UsageRangeKey; label: string }> = [
  { key: 'today', label: 'Bugün' },
  { key: '7d', label: 'Son 7 Gün' },
  { key: '30d', label: 'Bu Ay (30 Gün)' },
  { key: 'all', label: 'Tümü' },
];

const BUDGET_STORAGE_KEY = 'nexus_monthly_budget_usd';

async function fetchUsageSummaryApi(
  range: UsageRangeKey,
  devKey: DevKey
): Promise<UsageSummaryPayload> {
  const headers: Record<string, string> = {};
  const token = await getFreshIdToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(
    `/api/usage/summary?range=${encodeURIComponent(range)}&devKey=${encodeURIComponent(devKey)}`,
    { headers, credentials: 'include' }
  );
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || 'Kullanım özeti alınamadı.');
  }
  return res.json() as Promise<UsageSummaryPayload>;
}

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('tr-TR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 16);
  }
}

export const UsageCostPanel: React.FC<UsageCostPanelProps> = ({
  settings,
  currentDevSlot,
  isAuthenticated,
}) => {
  const [range, setRange] = useState<UsageRangeKey>('30d');
  const [data, setData] = useState<UsageSummaryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [budgetUsd, setBudgetUsd] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem(BUDGET_STORAGE_KEY);
      const parsed = raw ? Number(raw) : 10;
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 10;
    } catch {
      return 10;
    }
  });
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState(String(budgetUsd));

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const payload = await fetchUsageSummaryApi(range, currentDevSlot);
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kullanım verileri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [range, currentDevSlot]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveBudget = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(budgetDraft.replace(',', '.'));
    if (Number.isFinite(val) && val >= 1 && val <= 10000) {
      setBudgetUsd(val);
      try {
        window.localStorage.setItem(BUDGET_STORAGE_KEY, String(val));
      } catch {
        // ignore storage quota errors
      }
      setEditingBudget(false);
    }
  };

  const totals = data?.totals ?? {
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    imageCount: 0,
    estimatedCostUsd: 0,
  };
  const dev1 = data?.byDev.dev1 ?? {
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    imageCount: 0,
    estimatedCostUsd: 0,
  };
  const dev2 = data?.byDev.dev2 ?? {
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    imageCount: 0,
    estimatedCostUsd: 0,
  };
  const tryRate = data?.usdToTryRate ?? 38.5;

  const combinedDevCost = dev1.estimatedCostUsd + dev2.estimatedCostUsd;
  const dev1SharePct =
    combinedDevCost > 0
      ? Math.round((dev1.estimatedCostUsd / combinedDevCost) * 100)
      : dev1.requests + dev2.requests > 0
      ? Math.round((dev1.requests / (dev1.requests + dev2.requests)) * 100)
      : 50;
  const dev2SharePct =
    combinedDevCost > 0 || dev1.requests + dev2.requests > 0 ? 100 - dev1SharePct : 50;

  const halfSplitUsd = totals.estimatedCostUsd / 2;
  const budgetPct = Math.min(100, Math.round((totals.estimatedCostUsd / Math.max(1, budgetUsd)) * 100));
  const maxDailyCost = Math.max(
    0.0001,
    ...(data?.daily ?? []).map((d) => d.estimatedCostUsd)
  );
  const maxFeatureCost = Math.max(
    0.0001,
    ...(data?.byFeature ?? []).map((f) => f.estimatedCostUsd)
  );

  const devNameFor = (slot: string) => {
    if (slot === 'dev1') return settings.dev1Name;
    if (slot === 'dev2') return settings.dev2Name;
    return 'Ortak Oda';
  };

  return (
    <div className="space-y-6">
      {/* Top Toolbar: Range selector + Refresh + Transparency notice */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-[var(--ink)]">
            Ortak Yapay Zeka Kullanımı &amp; Maliyet Takibi
          </h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            {settings.dev1Name} ve {settings.dev2Name} için tüm Gemini istekleri, ekran Vision analizleri ve tahmini maliyetler tek tabloda şeffaf olarak izlenir.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Zaman aralığı"
            className="inline-flex rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-0.5"
          >
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                role="tab"
                aria-selected={range === opt.key}
                onClick={() => setRange(opt.key)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  range === opt.key
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Yenile</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-300/60 bg-red-50/70 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span>Toplam Tahmini Maliyet</span>
            <Coins className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight text-[var(--ink)] tabular-nums">
            {formatUsd(totals.estimatedCostUsd)}
          </div>
          <div className="mt-1 text-xs text-[var(--muted)] tabular-nums">
            Yaklaşık {formatTry(totals.estimatedCostUsd, tryRate)} · {data?.source === 'database' ? 'Bulut Kaydı' : 'Canlı Oturum'}
          </div>
        </div>

        <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span>Toplam AI İsteği</span>
            <Activity className="h-4 w-4 text-[var(--ink-2)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight text-[var(--ink)] tabular-nums">
            {totals.requests.toLocaleString('tr-TR')}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-xs text-[var(--muted)] tabular-nums">
            <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{totals.imageCount} canlı ekran karesi analiz edildi</span>
          </div>
        </div>

        <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span>Toplam Token</span>
            <Sparkles className="h-4 w-4 text-[var(--ink-2)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight text-[var(--ink)] tabular-nums">
            {formatCompactTokens(totals.totalTokens)}
          </div>
          <div className="mt-1 text-xs text-[var(--muted)] tabular-nums">
            Girdi: {formatCompactTokens(totals.inputTokens)} · Çıktı: {formatCompactTokens(totals.outputTokens)}
          </div>
        </div>

        <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span>Kişi Başı Eşit Pay (%50)</span>
            <Users className="h-4 w-4 text-[var(--ink-2)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight text-[var(--ink)] tabular-nums">
            {formatUsd(halfSplitUsd)}
          </div>
          <div className="mt-1 text-xs text-[var(--muted)] tabular-nums">
            Yaklaşık {formatTry(halfSplitUsd, tryRate)} / geliştirici
          </div>
        </div>
      </div>

      {/* Monthly Soft Budget Progress Bar */}
      <section className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            <span className="text-sm font-semibold text-[var(--ink)]">Aylık Bütçe Hedefi</span>
            <span className="text-xs text-[var(--muted)] tabular-nums">
              ({formatUsd(totals.estimatedCostUsd)} / {formatUsd(budgetUsd)} · %{budgetPct})
            </span>
          </div>

          {!editingBudget ? (
            <button
              type="button"
              onClick={() => {
                setBudgetDraft(String(budgetUsd));
                setEditingBudget(true);
              }}
              className="text-xs font-medium text-[var(--accent)] hover:underline"
            >
              Hedefi Düzenle
            </button>
          ) : (
            <form onSubmit={handleSaveBudget} className="flex items-center gap-2">
              <label htmlFor="budget-usd-input" className="sr-only">Aylık bütçe hedefi USD</label>
              <input
                id="budget-usd-input"
                type="number"
                min={1}
                max={10000}
                step="1"
                value={budgetDraft}
                onChange={(e) => setBudgetDraft(e.target.value)}
                className="w-24 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1 text-xs text-[var(--ink)] tabular-nums"
              />
              <span className="text-xs text-[var(--muted)]">USD</span>
              <button
                type="submit"
                className="rounded-lg bg-[var(--ink)] px-2.5 py-1 text-xs font-medium text-[var(--bg)] hover:opacity-90"
              >
                Kaydet
              </button>
              <button
                type="button"
                onClick={() => setEditingBudget(false)}
                className="text-xs text-[var(--muted)] hover:text-[var(--ink)]"
              >
                İptal
              </button>
            </form>
          )}
        </div>

        <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-2)]">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              budgetPct >= 85 ? 'bg-amber-600' : 'bg-[var(--accent)]'
            }`}
            style={{ width: `${Math.max(totals.estimatedCostUsd > 0 ? 2 : 0, budgetPct)}%` }}
          />
        </div>
      </section>

      {/* Erkan vs Yigit Transparent Side-by-Side Comparison */}
      <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--ink)]">
              {settings.dev1Name} ve {settings.dev2Name} — Kişi Bazlı Kullanım Dağılımı
            </h3>
            <p className="text-xs text-[var(--muted)] mt-0.5">
              Her iki geliştirici de birbirinin toplam kullanım maliyetini şeffaf biçimde görebilir.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--muted)]">
            <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Kişisel sohbet metinleri gizli kalır</span>
          </span>
        </div>

        {/* Proportional split bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-medium tabular-nums">
            <span className="text-[var(--ink)]">
              {settings.dev1Name} {currentDevSlot === 'dev1' ? '(Sen)' : ''} · %{dev1SharePct}
            </span>
            <span className="text-[var(--ink)]">
              %{dev2SharePct} · {settings.dev2Name} {currentDevSlot === 'dev2' ? '(Sen)' : ''}
            </span>
          </div>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--surface-2)]">
            <div
              className="h-full bg-[var(--accent)] transition-all duration-300"
              style={{ width: `${dev1SharePct}%` }}
            />
            <div
              className="h-full bg-slate-700 dark:bg-slate-400 transition-all duration-300"
              style={{ width: `${dev2SharePct}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Dev 1 Card */}
          <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/60 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--accent)] shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--ink)] truncate">
                    {settings.dev1Name}
                    {currentDevSlot === 'dev1' && (
                      <span className="ml-1.5 text-[11px] font-medium text-[var(--accent)]">· Sen</span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--muted)] truncate">{settings.dev1Role}</div>
                </div>
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <div className="text-base font-semibold text-[var(--ink)]">
                  {formatUsd(dev1.estimatedCostUsd)}
                </div>
                <div className="text-[11px] text-[var(--muted)]">
                  ~{formatTry(dev1.estimatedCostUsd, tryRate)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 border-t border-[var(--line)] pt-3 text-xs tabular-nums">
              <div>
                <div className="text-[11px] text-[var(--muted)]">İstek</div>
                <div className="font-semibold text-[var(--ink)]">{dev1.requests}</div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--muted)]">Token</div>
                <div className="font-semibold text-[var(--ink)]">{formatCompactTokens(dev1.totalTokens)}</div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--muted)]">Ekran Vision</div>
                <div className="font-semibold text-[var(--ink)]">{dev1.imageCount} kare</div>
              </div>
            </div>
          </div>

          {/* Dev 2 Card */}
          <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/60 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-700 dark:bg-slate-400 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--ink)] truncate">
                    {settings.dev2Name}
                    {currentDevSlot === 'dev2' && (
                      <span className="ml-1.5 text-[11px] font-medium text-[var(--accent)]">· Sen</span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--muted)] truncate">{settings.dev2Role}</div>
                </div>
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <div className="text-base font-semibold text-[var(--ink)]">
                  {formatUsd(dev2.estimatedCostUsd)}
                </div>
                <div className="text-[11px] text-[var(--muted)]">
                  ~{formatTry(dev2.estimatedCostUsd, tryRate)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 border-t border-[var(--line)] pt-3 text-xs tabular-nums">
              <div>
                <div className="text-[11px] text-[var(--muted)]">İstek</div>
                <div className="font-semibold text-[var(--ink)]">{dev2.requests}</div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--muted)]">Token</div>
                <div className="font-semibold text-[var(--ink)]">{formatCompactTokens(dev2.totalTokens)}</div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--muted)]">Ekran Vision</div>
                <div className="font-semibold text-[var(--ink)]">{dev2.imageCount} kare</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Breakdown + Daily Spend Trend */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--ink)]">Özellik Bazlı Maliyet</h3>
            <span className="text-xs text-[var(--muted)] tabular-nums">
              {data?.byFeature.length ?? 0} aktif modül
            </span>
          </div>

          {!data || data.byFeature.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--line)] px-4 py-8 text-center text-xs text-[var(--muted)]">
              Seçili aralıkta henüz kayıtlı yapay zeka kullanımı yok. Toplantı odasında canlı ekran analizi, not çıkarma veya asistan sohbeti yaptığınızda maliyetler burada otomatik görünür.
            </div>
          ) : (
            <div className="space-y-3.5">
              {data.byFeature.map((feat) => {
                const widthPct = Math.max(4, Math.round((feat.estimatedCostUsd / maxFeatureCost) * 100));
                return (
                  <div key={feat.feature} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[var(--ink)] truncate">{feat.label}</span>
                      <span className="font-mono text-[var(--ink-2)] shrink-0 tabular-nums">
                        {formatUsd(feat.estimatedCostUsd)} · {feat.requests} istek
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-2)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent)]"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[var(--muted)] tabular-nums">
                      <span>{formatCompactTokens(feat.totalTokens)} token</span>
                      {feat.imageCount > 0 && <span>{feat.imageCount} ekran karesi</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--ink)]">Günlük Harcama Grafiği</h3>
            <span className="text-xs text-[var(--muted)] tabular-nums">
              Son {data?.daily.length ?? 0} gün
            </span>
          </div>

          <div className="flex h-44 items-end gap-1.5 pt-4">
            {(data?.daily ?? []).map((pt) => {
              const barPct =
                pt.estimatedCostUsd > 0
                  ? Math.max(8, Math.round((pt.estimatedCostUsd / maxDailyCost) * 100))
                  : 3;
              return (
                <div
                  key={pt.date}
                  title={`${pt.label}: ${formatUsd(pt.estimatedCostUsd)} (${pt.requests} istek)`}
                  className="flex-1 flex flex-col items-center justify-end gap-1.5 h-full min-w-0"
                >
                  <div className="w-full flex-1 flex items-end">
                    <div
                      className={`w-full rounded-t-md transition-all ${
                        pt.requests > 0
                          ? 'bg-[var(--accent)] hover:opacity-85'
                          : 'bg-[var(--surface-2)]'
                      }`}
                      style={{ height: `${barPct}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-[var(--muted)] truncate max-w-full tabular-nums">
                    {pt.date.slice(8, 10)}
                  </span>
                </div>
              );
            })}
          </div>

          <p className="text-[11px] text-[var(--muted)] leading-relaxed border-t border-[var(--line)] pt-3">
            {isAuthenticated
              ? 'Veriler ortak Cloud SQL çalışma alanınızdan anlık okunur; hem Erkan hem Yiğit aynı güncel toplamı görür.'
              : 'Önizleme modunda bu oturumda yapılan yapay zeka çağrıları anlık izlenir; Google ile giriş yaptığınızda tüm geçmiş ortak veritabanında saklanır.'}
          </p>
        </section>
      </div>

      {/* Recent Activity Log Table */}
      <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] overflow-hidden">
        <div className="border-b border-[var(--line)] px-6 py-4 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[var(--ink)]">Son Yapay Zeka İşlemleri</h3>
          <span className="text-xs text-[var(--muted)] tabular-nums">
            Son {data?.recent.length ?? 0} kayıt
          </span>
        </div>

        {!data || data.recent.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-[var(--muted)]">
            Henüz işlem kaydı bulunmuyor.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] bg-[var(--surface-2)]/60 text-[11px] font-medium text-[var(--muted)]">
                  <th className="py-2.5 pl-6 pr-3 whitespace-nowrap">Zaman</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Geliştirici</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Özellik</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Model</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Token (G / Ç)</th>
                  <th className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">Tahmini Maliyet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)] tabular-nums">
                {data.recent.map((row) => (
                  <tr key={row.id} className="hover:bg-[var(--surface-2)]/40">
                    <td className="py-2.5 pl-6 pr-3 text-[var(--muted)] whitespace-nowrap">
                      {formatShortTime(row.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-[var(--ink)] whitespace-nowrap">
                      {devNameFor(row.devSlot)}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--ink-2)] whitespace-nowrap">
                      {row.featureLabel}
                      {row.imageCount > 0 ? ` · ${row.imageCount} görsel` : ''}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-[var(--muted)] whitespace-nowrap">
                      {row.modelId}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[var(--muted)] whitespace-nowrap">
                      {formatCompactTokens(row.inputTokens)} / {formatCompactTokens(row.outputTokens)}
                    </td>
                    <td className="py-2.5 pl-3 pr-6 text-right font-semibold text-[var(--ink)] whitespace-nowrap">
                      {formatUsd(row.estimatedCostUsd)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="text-[11px] text-[var(--muted)] leading-relaxed">
        Not: Maliyetler, Gemini API’den dönen token miktarları ve güncel referans birim fiyatlarına göre anlık tahmini olarak hesaplanır. Resmi fatura tutarı ve kur farkları için Google Cloud Billing ekranı esas alınır.
      </p>
    </div>
  );
};
