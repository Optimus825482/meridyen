export type UsageFeatureKey =
  | 'call_vision'
  | 'call_ask'
  | 'call_note'
  | 'shared_assistant'
  | 'personal_assistant'
  | 'web_search'
  | 'deep_research'
  | 'research_artifact'
  | 'meeting_extract'
  | 'diagram'
  | 'rescue'
  | 'audio';

export type UsageDevSlot = 'dev1' | 'dev2' | 'shared';
export type UsageRangeKey = 'today' | '7d' | '30d' | 'all';

export interface UsageLogRecord {
  id: number | string;
  devSlot: UsageDevSlot;
  feature: UsageFeatureKey;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  imageCount: number;
  estimatedCostUsdMicros: number;
  createdAt: string;
}

export interface UsageBucket {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  imageCount: number;
  estimatedCostUsd: number;
}

export interface UsageFeatureBreakdown extends UsageBucket {
  feature: UsageFeatureKey;
  label: string;
}

export interface UsageDailyPoint {
  date: string;
  label: string;
  requests: number;
  estimatedCostUsd: number;
}

export interface UsageSummaryPayload {
  range: UsageRangeKey;
  source: 'database' | 'preview';
  usdToTryRate: number;
  totals: UsageBucket;
  byDev: {
    dev1: UsageBucket;
    dev2: UsageBucket;
    shared: UsageBucket;
  };
  byFeature: UsageFeatureBreakdown[];
  daily: UsageDailyPoint[];
  recent: Array<{
    id: number | string;
    devSlot: UsageDevSlot;
    feature: UsageFeatureKey;
    featureLabel: string;
    modelId: string;
    inputTokens: number;
    outputTokens: number;
    imageCount: number;
    estimatedCostUsd: number;
    createdAt: string;
  }>;
}

export const DEFAULT_USD_TO_TRY_RATE = 38.5;

export const USAGE_FEATURE_LABELS: Record<UsageFeatureKey, string> = {
  call_vision: 'Canlı Ekran İzleme (Vision)',
  call_ask: 'Toplantı Dijital Asistan Soru',
  call_note: 'Toplantı Dijital Asistan Notu',
  shared_assistant: 'Dijital Asistan · Ortak Proje Hafızası',
  personal_assistant: 'Dijital Asistan · Kişisel Katman',
  web_search: 'Dijital Asistan · Web Arama',
  deep_research: 'Dijital Asistan · Derin Araştırma',
  research_artifact: 'Araştırmadan Plan / Diyagram',
  meeting_extract: 'Toplantı Analizi & Çıkarım',
  diagram: 'Diyagram Üretimi',
  rescue: 'Plan B Kurtarma',
  audio: 'Ses Dökümü & Seslendirme',
};

interface ModelRatePerMillion {
  inputUsd: number;
  outputUsd: number;
}

// Reference standard Gemini API rates ($ per 1M tokens) for transparent cost estimation.
const MODEL_RATES: Record<string, ModelRatePerMillion> = {
  'gemini-helium': { inputUsd: 0.30, outputUsd: 2.50 },
  'gemini-4-hydrogen': { inputUsd: 1.25, outputUsd: 10.00 },
  'gemini-3.5-flash-lite': { inputUsd: 0.10, outputUsd: 0.40 },
  'gemini-3.5-transcribe': { inputUsd: 0.30, outputUsd: 1.00 },
  'gemini-3.8-flash-lite-tts': { inputUsd: 0.15, outputUsd: 0.60 },
};

const DEFAULT_RATE: ModelRatePerMillion = { inputUsd: 0.30, outputUsd: 2.50 };

export function getModelRate(modelId: string): ModelRatePerMillion {
  const normalized = (modelId || '').trim().toLowerCase();
  if (MODEL_RATES[normalized]) return MODEL_RATES[normalized];
  if (normalized.includes('lite')) return MODEL_RATES['gemini-3.5-flash-lite'];
  if (normalized.includes('pro') || normalized.includes('hydrogen')) {
    return MODEL_RATES['gemini-4-hydrogen'];
  }
  if (normalized.includes('tts')) return MODEL_RATES['gemini-3.8-flash-lite-tts'];
  if (normalized.includes('transcribe')) return MODEL_RATES['gemini-3.5-transcribe'];
  return DEFAULT_RATE;
}

export function estimateCostUsdMicros(
  modelId: string,
  inputTokens: number,
  outputTokens: number
): number {
  const safeIn = Math.max(0, Math.round(Number.isFinite(inputTokens) ? inputTokens : 0));
  const safeOut = Math.max(0, Math.round(Number.isFinite(outputTokens) ? outputTokens : 0));
  const rate = getModelRate(modelId);
  // cost in USD = (safeIn / 1e6) * inputUsd + (safeOut / 1e6) * outputUsd
  // cost in micro-USD (1 USD = 1_000_000 micros) = safeIn * inputUsd + safeOut * outputUsd
  const micros = safeIn * rate.inputUsd + safeOut * rate.outputUsd;
  return Math.max(0, Math.round(micros));
}

function readPositiveNumber(obj: Record<string, unknown> | undefined, keys: string[]): number | null {
  if (!obj) return null;
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      return Math.round(val);
    }
  }
  return null;
}

export function extractInteractionUsage(
  interaction: unknown,
  fallback: {
    inputText?: string;
    outputText?: string;
    imageCount?: number;
    audioBase64Length?: number;
  }
): { inputTokens: number; outputTokens: number; imageCount: number } {
  const imageCount = Math.max(0, Math.round(fallback.imageCount ?? 0));
  const obj =
    interaction && typeof interaction === 'object'
      ? (interaction as Record<string, unknown>)
      : undefined;

  const usageObj =
    (obj?.usage && typeof obj.usage === 'object' ? (obj.usage as Record<string, unknown>) : undefined) ??
    (obj?.usageMetadata && typeof obj.usageMetadata === 'object'
      ? (obj.usageMetadata as Record<string, unknown>)
      : undefined) ??
    (obj?.usage_metadata && typeof obj.usage_metadata === 'object'
      ? (obj.usage_metadata as Record<string, unknown>)
      : undefined);

  const reportedInput = readPositiveNumber(usageObj, [
    'total_input_tokens',
    'input_tokens',
    'prompt_token_count',
    'promptTokenCount',
    'inputTokens',
  ]);

  const reportedOutput = readPositiveNumber(usageObj, [
    'total_output_tokens',
    'output_tokens',
    'candidates_token_count',
    'candidatesTokenCount',
    'outputTokens',
  ]);

  const fallbackAudioTokens = fallback.audioBase64Length
    ? Math.max(32, Math.round((fallback.audioBase64Length * 0.75) / 600))
    : 0;
  const fallbackInput =
    Math.ceil((fallback.inputText?.length ?? 0) / 3.8) + imageCount * 258 + fallbackAudioTokens;
  const fallbackOutput = Math.ceil((fallback.outputText?.length ?? 0) / 3.8);

  return {
    inputTokens: reportedInput !== null && reportedInput > 0 ? reportedInput : Math.max(1, fallbackInput),
    outputTokens: reportedOutput !== null && reportedOutput > 0 ? reportedOutput : Math.max(0, fallbackOutput),
    imageCount,
  };
}

function createEmptyBucket(): UsageBucket {
  return {
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    imageCount: 0,
    estimatedCostUsd: 0,
  };
}

function addToBucket(bucket: UsageBucket, rec: UsageLogRecord) {
  bucket.requests += 1;
  bucket.inputTokens += rec.inputTokens;
  bucket.outputTokens += rec.outputTokens;
  bucket.totalTokens += rec.inputTokens + rec.outputTokens;
  bucket.imageCount += rec.imageCount;
  bucket.estimatedCostUsd = Number(
    (bucket.estimatedCostUsd + rec.estimatedCostUsdMicros / 1_000_000).toFixed(6)
  );
}

export function getRangeStartDate(range: UsageRangeKey, now: Date = new Date()): Date | null {
  if (range === 'all') return null;
  if (range === 'today') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return start;
  }
  const days = range === '7d' ? 7 : 30;
  return new Date(now.getTime() - days * 86_400_000);
}

export function aggregateUsageSummary(
  records: UsageLogRecord[],
  range: UsageRangeKey,
  source: 'database' | 'preview',
  now: Date = new Date()
): UsageSummaryPayload {
  const start = getRangeStartDate(range, now);
  const filtered = start
    ? records.filter((r) => {
        const ts = Date.parse(r.createdAt);
        return Number.isFinite(ts) && ts >= start.getTime();
      })
    : [...records];

  const totals = createEmptyBucket();
  const byDev = {
    dev1: createEmptyBucket(),
    dev2: createEmptyBucket(),
    shared: createEmptyBucket(),
  };

  const featureMap = new Map<UsageFeatureKey, UsageFeatureBreakdown>();

  const daysCount = range === 'today' ? 1 : range === '7d' ? 7 : 14;
  const dailyMap = new Map<string, UsageDailyPoint>();
  for (let i = daysCount - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86_400_000);
    const iso = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' });
    dailyMap.set(iso, { date: iso, label, requests: 0, estimatedCostUsd: 0 });
  }

  for (const rec of filtered) {
    addToBucket(totals, rec);
    const slot: UsageDevSlot =
      rec.devSlot === 'dev2' ? 'dev2' : rec.devSlot === 'shared' ? 'shared' : 'dev1';
    addToBucket(byDev[slot], rec);

    const featKey: UsageFeatureKey =
      rec.feature in USAGE_FEATURE_LABELS ? rec.feature : 'shared_assistant';
    let featBucket = featureMap.get(featKey);
    if (!featBucket) {
      featBucket = {
        feature: featKey,
        label: USAGE_FEATURE_LABELS[featKey],
        ...createEmptyBucket(),
      };
      featureMap.set(featKey, featBucket);
    }
    addToBucket(featBucket, rec);

    const dayIso = rec.createdAt.slice(0, 10);
    const dayPoint = dailyMap.get(dayIso);
    if (dayPoint) {
      dayPoint.requests += 1;
      dayPoint.estimatedCostUsd = Number(
        (dayPoint.estimatedCostUsd + rec.estimatedCostUsdMicros / 1_000_000).toFixed(6)
      );
    }
  }

  const byFeature = Array.from(featureMap.values()).sort(
    (a, b) => b.estimatedCostUsd - a.estimatedCostUsd || b.requests - a.requests
  );

  const sortedRecent = [...filtered]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 20)
    .map((r) => ({
      id: r.id,
      devSlot: r.devSlot,
      feature: r.feature,
      featureLabel: USAGE_FEATURE_LABELS[r.feature] ?? r.feature,
      modelId: r.modelId,
      inputTokens: r.inputTokens,
      outputTokens: r.outputTokens,
      imageCount: r.imageCount,
      estimatedCostUsd: Number((r.estimatedCostUsdMicros / 1_000_000).toFixed(6)),
      createdAt: r.createdAt,
    }));

  return {
    range,
    source,
    usdToTryRate: DEFAULT_USD_TO_TRY_RATE,
    totals,
    byDev,
    byFeature,
    daily: Array.from(dailyMap.values()),
    recent: sortedRecent,
  };
}

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '$0.00';
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

export function formatTry(usdAmount: number, rate: number = DEFAULT_USD_TO_TRY_RATE): string {
  const tl = Math.max(0, usdAmount * rate);
  if (tl <= 0) return '₺0,00';
  if (tl < 1) return `₺${tl.toFixed(2).replace('.', ',')}`;
  return `₺${tl.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatCompactTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}K`;
  return String(Math.round(tokens));
}
