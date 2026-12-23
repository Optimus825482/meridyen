export type WakeTarget = 'ai_shared' | 'ai_partner' | 'ai_dialogue';

export interface WakeCallMatch {
  target: WakeTarget;
  query: string;
}

function normalizeTr(raw: string): string {
  return raw
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[.,!?;:"'()\[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildNamePattern(name: string): RegExp | null {
  const norm = normalizeTr(name);
  if (!norm || norm.length < 2) return null;
  const escaped = norm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Match standalone word or common Turkish vocative/dative suffixes (e.g. "Atlas'a", "Nova ya")
  return new RegExp(`(?:^|\\s)${escaped}(?:[aeyiuo]?(?:ya|ye|a|e|i|u|la|le))?(?=\\s|$)`, 'i');
}

export function detectAssistantWakeCall(
  transcript: string,
  myAssistantName: string,
  partnerAssistantName: string
): WakeCallMatch | null {
  const cleaned = transcript.trim();
  if (cleaned.length < 3) return null;
  const normText = normalizeTr(cleaned);
  if (!normText) return null;

  const myPattern = buildNamePattern(myAssistantName);
  const partnerPattern = buildNamePattern(partnerAssistantName);
  const hitMine = Boolean(myPattern && myPattern.test(normText));
  const hitPartner = Boolean(partnerPattern && partnerPattern.test(normText));

  if (hitMine && hitPartner) {
    return { target: 'ai_dialogue', query: cleaned };
  }
  if (hitPartner) {
    return { target: 'ai_partner', query: cleaned };
  }
  if (hitMine) {
    return { target: 'ai_shared', query: cleaned };
  }
  // Fallback when addressed explicitly as "hey asistan"
  if (/(?:^|\s)(?:hey|selam|merhaba)\s+asistan(?:\s|$)/.test(normText)) {
    return { target: 'ai_shared', query: cleaned };
  }
  return null;
}
