import type { DevKey, PersonalAssistantProfile, WorkspaceSettings } from '../types';

export const ALLOWED_ASSISTANT_VOICES = [
  'Kore',
  'Puck',
  'Charon',
  'Fenrir',
  'Zephyr',
  'Aoede',
  'Orus',
  'Leda',
  'Callirrhoe',
  'Autonoe',
  'Enceladus',
  'Iapetus',
  'Umbriel',
  'Algieba',
  'Despina',
  'Erinome',
  'Algenib',
  'Rasalgethi',
  'Laomedeia',
  'Achernar',
  'Alnilam',
  'Schedar',
  'Gacrux',
  'Pulcherrima',
  'Achird',
  'Zubenelgenubi',
  'Vindemiatrix',
  'Sadachbia',
  'Sadaltager',
  'Sulafat',
] as const;
export type AssistantVoiceName = (typeof ALLOWED_ASSISTANT_VOICES)[number];

export const ASSISTANT_PROFILE_LIMITS = {
  maxName: 60,
  maxRole: 120,
  maxSoul: 3000,
  maxVoice: 40,
} as const;

export const DEFAULT_DEV1_ASSISTANT: PersonalAssistantProfile = {
  name: 'Atlas',
  role: 'Sistem & Strateji Ortağı',
  soul: 'Analitik, sakin, doğrudan ve çözüm odaklı bir karaktere sahipsin. Mimari riskleri, teknik borçları ve ölçeklenebilirlik etkilerini açıkça ortaya koyar; net, özlü ve eyleme dönük Türkçe ile konuşursun.',
  voice: 'Charon',
};

export const DEFAULT_DEV2_ASSISTANT: PersonalAssistantProfile = {
  name: 'Nova',
  role: 'Ürün & Deneyim Ortağı',
  soul: 'Yaratıcı, kullanıcı odaklı, enerjik ve yapıcı bir karaktere sahipsin. Ürün akışlarını, arayüz sadeliğini, hızla test edilebilecek fikirleri ve ekip içi uyumu öne çıkarır; sıcak ve akıcı Türkçe ile konuşursun.',
  voice: 'Kore',
};

export const VOICE_STYLE_LABELS: Record<AssistantVoiceName, string> = {
  Kore: 'Kore · Dengeli & Net',
  Puck: 'Puck · Enerjik & Dinamik',
  Charon: 'Charon · Derin & Bilgilendirici',
  Fenrir: 'Fenrir · Güçlü & Heyecanlı',
  Zephyr: 'Zephyr · Parlak & Akıcı',
  Aoede: 'Aoede · Ferah & Doğal',
  Orus: 'Orus · Kararlı & Otoriter',
  Leda: 'Leda · Genç & Canlı',
  Callirrhoe: 'Callirrhoe · Rahat & Akışkan',
  Autonoe: 'Autonoe · Aydınlık & Pozitif',
  Enceladus: 'Enceladus · Yumuşak & Nefesli',
  Iapetus: 'Iapetus · Berrak & Anlaşılır',
  Umbriel: 'Umbriel · Sakin & Rahat',
  Algieba: 'Algieba · Pürüzsüz & Şık',
  Despina: 'Despina · Kadifemsi & Akıcı',
  Erinome: 'Erinome · Durgun & Net',
  Algenib: 'Algenib · Tok & Karakterli',
  Rasalgethi: 'Rasalgethi · Anlatıcı & Bilgilendirici',
  Laomedeia: 'Laomedeia · Neşeli & Hareketli',
  Achernar: 'Achernar · Narin & Yumuşak',
  Alnilam: 'Alnilam · Sağlam & Güvenilir',
  Schedar: 'Schedar · Ölçülü & Dengeli',
  Gacrux: 'Gacrux · Olgun & Deneyimli',
  Pulcherrima: 'Pulcherrima · İddialı & Doğrudan',
  Achird: 'Achird · Samimi & Dostane',
  Zubenelgenubi: 'Zubenelgenubi · Gündelik & Doğal',
  Vindemiatrix: 'Vindemiatrix · Nazik & Dingin',
  Sadachbia: 'Sadachbia · Canlı & Renkli',
  Sadaltager: 'Sadaltager · Bilgili & Uzman',
  Sulafat: 'Sulafat · Sıcak & Kucaklayıcı',
};

export function normalizeAssistantVoice(raw: unknown, fallback: AssistantVoiceName): AssistantVoiceName {
  if (typeof raw === 'string' && (ALLOWED_ASSISTANT_VOICES as readonly string[]).includes(raw)) {
    return raw as AssistantVoiceName;
  }
  return fallback;
}

export function normalizeAssistantProfile(
  raw: Partial<PersonalAssistantProfile> | undefined | null,
  devSlot: DevKey
): PersonalAssistantProfile {
  const base = devSlot === 'dev2' ? DEFAULT_DEV2_ASSISTANT : DEFAULT_DEV1_ASSISTANT;
  const name = typeof raw?.name === 'string' && raw.name.trim()
    ? raw.name.trim().slice(0, ASSISTANT_PROFILE_LIMITS.maxName)
    : base.name;
  const role = typeof raw?.role === 'string' && raw.role.trim()
    ? raw.role.trim().slice(0, ASSISTANT_PROFILE_LIMITS.maxRole)
    : base.role;
  const soul = typeof raw?.soul === 'string' && raw.soul.trim()
    ? raw.soul.trim().slice(0, ASSISTANT_PROFILE_LIMITS.maxSoul)
    : base.soul;
  const voice = normalizeAssistantVoice(raw?.voice, base.voice as AssistantVoiceName);
  return { name, role, soul, voice };
}

export function getAssistantProfile(
  settings: WorkspaceSettings,
  devSlot: DevKey
): PersonalAssistantProfile {
  return normalizeAssistantProfile(
    devSlot === 'dev2' ? settings.dev2Assistant : settings.dev1Assistant,
    devSlot
  );
}

export function buildAssistantIdentityPrompt(
  assistant: PersonalAssistantProfile,
  ownerName: string
): string {
  return [
    `Adın: ${assistant.name} (${ownerName}'in kişisel dijital asistanı)`,
    assistant.role ? `Uzmanlık / Rolün: ${assistant.role}` : '',
    assistant.soul ? `Karakter & Davranış Biçimi (Soul):\n${assistant.soul}` : '',
    `Her yanıtında bu isme, role ve karakter özelliklerine sadık kal; kendini farklı bir adla tanıtma.`,
  ]
    .filter(Boolean)
    .join('\n');
}
