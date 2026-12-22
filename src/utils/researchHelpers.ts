import type { WebSourceCitation } from '../types.ts';

export function sanitizeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254'
    ) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export function extractHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

export function extractFullInteractionText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const obj = interaction as Record<string, unknown>;
  const steps = Array.isArray(obj.steps) ? obj.steps : [];
  const chunks: string[] = [];

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const s = step as Record<string, unknown>;
    if (s.type === 'model_output' && Array.isArray(s.content)) {
      for (const item of s.content) {
        if (
          item &&
          typeof item === 'object' &&
          (item as Record<string, unknown>).type === 'text' &&
          typeof (item as Record<string, unknown>).text === 'string'
        ) {
          chunks.push((item as Record<string, unknown>).text as string);
        }
      }
    }
  }

  const combined = chunks.join('').trim();
  if (combined) return combined;
  return typeof obj.output_text === 'string' ? obj.output_text.trim() : '';
}

export function extractGroundingSourcesFromInteraction(interaction: unknown): {
  sources: WebSourceCitation[];
  queries: string[];
} {
  const sourceMap = new Map<string, WebSourceCitation>();
  const querySet = new Set<string>();

  const pushSource = (urlRaw: unknown, titleRaw?: unknown, snippetRaw?: unknown) => {
    const url = sanitizeExternalUrl(urlRaw);
    if (!url) return;
    if (sourceMap.has(url)) return;
    const domain = extractHostname(url);
    const title =
      typeof titleRaw === 'string' && titleRaw.trim()
        ? titleRaw.trim().slice(0, 140)
        : domain;
    const snippet =
      typeof snippetRaw === 'string' && snippetRaw.trim()
        ? snippetRaw.trim().slice(0, 240)
        : undefined;
    sourceMap.set(url, { title, url, domain, snippet });
  };

  if (!interaction || typeof interaction !== 'object') {
    return { sources: [], queries: [] };
  }

  const obj = interaction as Record<string, unknown>;
  const steps = Array.isArray(obj.steps) ? obj.steps : [];

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const s = step as Record<string, unknown>;

    if (s.type === 'google_search_call' && s.arguments && typeof s.arguments === 'object') {
      const args = s.arguments as Record<string, unknown>;
      if (Array.isArray(args.queries)) {
        for (const q of args.queries) {
          if (typeof q === 'string' && q.trim()) querySet.add(q.trim().slice(0, 180));
        }
      }
      if (typeof args.query === 'string' && args.query.trim()) {
        querySet.add(args.query.trim().slice(0, 180));
      }
    }

    if (s.type === 'google_search_result' && Array.isArray(s.result)) {
      for (const item of s.result) {
        if (!item || typeof item !== 'object') continue;
        const r = item as Record<string, unknown>;
        pushSource(r.url ?? r.uri, r.title, r.rendered_content ?? r.snippet);
      }
    }

    if (s.type === 'model_output' && Array.isArray(s.content)) {
      for (const contentItem of s.content) {
        if (!contentItem || typeof contentItem !== 'object') continue;
        const c = contentItem as Record<string, unknown>;
        const annotations = Array.isArray(c.annotations) ? c.annotations : [];
        for (const ann of annotations) {
          if (!ann || typeof ann !== 'object') continue;
          const a = ann as Record<string, unknown>;
          if (a.type === 'url_citation' || a.url || a.uri) {
            pushSource(a.url ?? a.uri, a.title);
          }
        }
      }
    }
  }

  return {
    sources: Array.from(sourceMap.values()).slice(0, 16),
    queries: Array.from(querySet).slice(0, 10),
  };
}

export function mergeUniqueSources(lists: WebSourceCitation[][], limit = 18): WebSourceCitation[] {
  const seen = new Map<string, WebSourceCitation>();
  for (const list of lists) {
    for (const item of list) {
      const safe = sanitizeExternalUrl(item.url);
      if (!safe || seen.has(safe)) continue;
      seen.set(safe, {
        title: item.title || extractHostname(safe),
        url: safe,
        domain: extractHostname(safe),
        snippet: item.snippet,
      });
      if (seen.size >= limit) return Array.from(seen.values());
    }
  }
  return Array.from(seen.values());
}

export function formatSourcesMarkdownSection(sources: WebSourceCitation[]): string {
  if (!sources.length) return '';
  const lines = sources.map((s, idx) => `${idx + 1}. ${s.title} (${s.domain}) — ${s.url}`);
  return `\n\nKaynaklar:\n${lines.join('\n')}`;
}
