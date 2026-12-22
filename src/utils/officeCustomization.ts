import {
  computeOfficeLightingPreset,
  OFFICE_CAMERA_PRESETS,
  type OfficeHotspotId,
  type OfficeLightingPreset,
} from './officeSceneData.ts';

export type LightingMoodPreset =
  | 'auto'
  | 'daylight'
  | 'golden_hour'
  | 'cozy_night'
  | 'focus_cool';

export type DeskWoodFinish = 'oak' | 'walnut' | 'birch' | 'slate';

export interface CustomCameraPreset {
  id: string;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

export interface OfficeAccessoriesConfig {
  deskLamps: boolean;
  coffeeMugs: boolean;
  blueprintRoll: boolean;
  studioPlants: boolean;
  bookshelfVinyl: boolean;
  studioCat: boolean;
  pendantLamp: boolean;
  wallClock: boolean;
  dualMonitors: boolean;
  deskSpeaker: boolean;
}

export interface OfficeCustomizationConfig {
  lightingMood: LightingMoodPreset;
  exposure: number; // 0.70 - 1.30 multiplier
  lampIntensity: number; // 0.0 - 2.0 multiplier
  sunbeamsEnabled: boolean;
  defaultCameraPreset: OfficeHotspotId;
  fovOffset: number; // -10 to +14 degrees
  autoOrbitSpeed: number; // 0 to 1.5
  customCameras: CustomCameraPreset[];
  deskFinish: DeskWoodFinish;
  accessories: OfficeAccessoriesConfig;
}

export const OFFICE_CUSTOMIZATION_STORAGE_KEY = 'tezgah_3d_office_custom_v1';

export const DEFAULT_OFFICE_CUSTOMIZATION: OfficeCustomizationConfig = {
  lightingMood: 'auto',
  exposure: 1.0,
  lampIntensity: 1.0,
  sunbeamsEnabled: true,
  defaultCameraPreset: 'overview',
  fovOffset: 0,
  autoOrbitSpeed: 0,
  customCameras: [],
  deskFinish: 'oak',
  accessories: {
    deskLamps: true,
    coffeeMugs: true,
    blueprintRoll: true,
    studioPlants: true,
    bookshelfVinyl: true,
    studioCat: true,
    pendantLamp: true,
    wallClock: true,
    dualMonitors: false,
    deskSpeaker: true,
  },
};

export interface LightingMoodMeta {
  id: LightingMoodPreset;
  label: string;
  subtitle: string;
  swatch: [string, string];
}

export const LIGHTING_MOOD_OPTIONS: LightingMoodMeta[] = [
  {
    id: 'auto',
    label: 'Tema ile Uyumlu',
    subtitle: 'Açık/koyu tema rengine göre otomatik ayarlanır',
    swatch: ['#ede2ce', '#262c44'],
  },
  {
    id: 'daylight',
    label: 'Stüdyo Gündüz',
    subtitle: 'Ferah doğal pencere ışığı ve sıcak meşe dengesi',
    swatch: ['#ede2ce', '#cde2f7'],
  },
  {
    id: 'golden_hour',
    label: 'Altın Saat',
    subtitle: 'Gün batımı kehribar yansımaları ve uzun gölgeler',
    swatch: ['#e7cdb4', '#e09153'],
  },
  {
    id: 'cozy_night',
    label: 'Gece Çalışması',
    subtitle: 'Lacivert akşam camı ve sıcak masa lambaları',
    swatch: ['#161a2b', '#ffb978'],
  },
  {
    id: 'focus_cool',
    label: 'Kuzey Işığı',
    subtitle: 'Yumuşak nötr stüdyo ışığı, sıfır parlama',
    swatch: ['#e4e9ee', '#9eb8d4'],
  },
];

export interface DeskFinishMeta {
  id: DeskWoodFinish;
  label: string;
  swatch: string;
  sharedColor: number;
  dev1Color: number;
  dev2Color: number;
  roughness: number;
  metalness: number;
}

export const DESK_FINISH_OPTIONS: DeskFinishMeta[] = [
  {
    id: 'oak',
    label: 'Sıcak Meşe',
    swatch: '#dca771',
    sharedColor: 0xdca771,
    dev1Color: 0xb9855a,
    dev2Color: 0xdcb488,
    roughness: 0.58,
    metalness: 0.04,
  },
  {
    id: 'walnut',
    label: 'Koyu Ceviz',
    swatch: '#7b5236',
    sharedColor: 0x7b5236,
    dev1Color: 0x65412a,
    dev2Color: 0x895c3e,
    roughness: 0.52,
    metalness: 0.06,
  },
  {
    id: 'birch',
    label: 'Açık Huş',
    swatch: '#ebd6b7',
    sharedColor: 0xebd6b7,
    dev1Color: 0xdec5a1,
    dev2Color: 0xf0dec2,
    roughness: 0.64,
    metalness: 0.02,
  },
  {
    id: 'slate',
    label: 'Mat Arduvaz',
    swatch: '#464d61',
    sharedColor: 0x464d61,
    dev1Color: 0x3b4154,
    dev2Color: 0x525a70,
    roughness: 0.42,
    metalness: 0.18,
  },
];

export function getDeskFinishMeta(finish: DeskWoodFinish): DeskFinishMeta {
  return DESK_FINISH_OPTIONS.find((f) => f.id === finish) ?? DESK_FINISH_OPTIONS[0];
}

export interface ResolvedOfficeLighting extends OfficeLightingPreset {
  isDarkVisual: boolean;
  toneMappingExposure: number;
  pendantEmissiveIntensity: number;
  sunbeamOpacity: number;
}

export function resolveOfficeLighting(
  theme: 'light' | 'dark',
  config: Pick<OfficeCustomizationConfig, 'lightingMood' | 'exposure' | 'lampIntensity'>
): ResolvedOfficeLighting {
  const exposureMult = clampNumber(config.exposure, 0.7, 1.3, 1.0);
  const lampMult = clampNumber(config.lampIntensity, 0, 2.0, 1.0);

  let base: OfficeLightingPreset;
  let isDarkVisual = theme === 'dark';
  let baseExposure = isDarkVisual ? 1.04 : 0.92;
  let basePendant = isDarkVisual ? 1.85 : 0.7;
  let baseSunbeamOpacity = isDarkVisual ? 0.55 : 0.72;

  switch (config.lightingMood) {
    case 'daylight':
      base = computeOfficeLightingPreset('light');
      isDarkVisual = false;
      baseExposure = 0.96;
      basePendant = 0.65;
      baseSunbeamOpacity = 0.74;
      break;
    case 'golden_hour':
      base = {
        background: 0xe6cdb6,
        fog: 0xe6cdb6,
        wallColor: 0xe0c5ab,
        baseboardColor: 0x9f7b58,
        hemiSky: 0xffd2a4,
        hemiGround: 0x875f44,
        hemiIntensity: 0.74,
        keyColor: 0xffb870,
        keyIntensity: 1.52,
        fillColor: 0xd9a7b8,
        fillIntensity: 0.4,
        rimColor: 0xff9f5a,
        rimIntensity: 0.48,
        lampIntensity: 2.15,
        lampColor: 0xffb36b,
        windowGlowColor: 0xf7b980,
      };
      isDarkVisual = false;
      baseExposure = 0.98;
      basePendant = 1.25;
      baseSunbeamOpacity = 0.88;
      break;
    case 'cozy_night':
      base = computeOfficeLightingPreset('dark');
      isDarkVisual = true;
      baseExposure = 1.05;
      basePendant = 1.95;
      baseSunbeamOpacity = 0.52;
      break;
    case 'focus_cool':
      base = {
        background: 0xe2e8ef,
        fog: 0xe2e8ef,
        wallColor: 0xdfe5ec,
        baseboardColor: 0x8f99a8,
        hemiSky: 0xdbe9f7,
        hemiGround: 0x8c929c,
        hemiIntensity: 0.86,
        keyColor: 0xf4f8ff,
        keyIntensity: 1.18,
        fillColor: 0xb7d0ea,
        fillIntensity: 0.48,
        rimColor: 0xd5e3f5,
        rimIntensity: 0.34,
        lampIntensity: 0.65,
        lampColor: 0xfff0d6,
        windowGlowColor: 0xd8e8f8,
      };
      isDarkVisual = false;
      baseExposure = 0.94;
      basePendant = 0.55;
      baseSunbeamOpacity = 0.42;
      break;
    case 'auto':
    default:
      base = computeOfficeLightingPreset(theme);
      isDarkVisual = theme === 'dark';
      baseExposure = isDarkVisual ? 1.04 : 0.92;
      basePendant = isDarkVisual ? 1.85 : 0.7;
      baseSunbeamOpacity = isDarkVisual ? 0.55 : 0.72;
      break;
  }

  return {
    ...base,
    lampIntensity: Number((base.lampIntensity * lampMult).toFixed(3)),
    isDarkVisual,
    toneMappingExposure: Number((baseExposure * exposureMult).toFixed(3)),
    pendantEmissiveIntensity: Number((basePendant * lampMult).toFixed(3)),
    sunbeamOpacity: baseSunbeamOpacity,
  };
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function isTuple3(val: unknown): val is [number, number, number] {
  return (
    Array.isArray(val) &&
    val.length === 3 &&
    val.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

const VALID_MOODS = new Set<LightingMoodPreset>([
  'auto',
  'daylight',
  'golden_hour',
  'cozy_night',
  'focus_cool',
]);

const VALID_FINISHES = new Set<DeskWoodFinish>(['oak', 'walnut', 'birch', 'slate']);

const VALID_PRESET_IDS = new Set<OfficeHotspotId>(
  Object.keys(OFFICE_CAMERA_PRESETS) as OfficeHotspotId[]
);

export function normalizeOfficeCustomization(raw: unknown): OfficeCustomizationConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_OFFICE_CUSTOMIZATION,
      accessories: { ...DEFAULT_OFFICE_CUSTOMIZATION.accessories },
      customCameras: [],
    };
  }

  const obj = raw as Record<string, unknown>;
  const accRaw = (obj.accessories && typeof obj.accessories === 'object'
    ? obj.accessories
    : {}) as Record<string, unknown>;

  const boolField = (k: keyof OfficeAccessoriesConfig): boolean =>
    typeof accRaw[k] === 'boolean'
      ? (accRaw[k] as boolean)
      : DEFAULT_OFFICE_CUSTOMIZATION.accessories[k];

  const customCameras: CustomCameraPreset[] = Array.isArray(obj.customCameras)
    ? obj.customCameras
        .filter((item): item is CustomCameraPreset => {
          if (!item || typeof item !== 'object') return false;
          const c = item as Record<string, unknown>;
          return (
            typeof c.id === 'string' &&
            c.id.length > 0 &&
            typeof c.label === 'string' &&
            c.label.trim().length > 0 &&
            isTuple3(c.position) &&
            isTuple3(c.target)
          );
        })
        .slice(0, 4)
        .map((c) => ({
          id: c.id,
          label: c.label.trim().slice(0, 32),
          position: [
            Number(c.position[0].toFixed(2)),
            Number(c.position[1].toFixed(2)),
            Number(c.position[2].toFixed(2)),
          ],
          target: [
            Number(c.target[0].toFixed(2)),
            Number(c.target[1].toFixed(2)),
            Number(c.target[2].toFixed(2)),
          ],
        }))
    : [];

  return {
    lightingMood: VALID_MOODS.has(obj.lightingMood as LightingMoodPreset)
      ? (obj.lightingMood as LightingMoodPreset)
      : DEFAULT_OFFICE_CUSTOMIZATION.lightingMood,
    exposure: clampNumber(obj.exposure, 0.7, 1.3, DEFAULT_OFFICE_CUSTOMIZATION.exposure),
    lampIntensity: clampNumber(
      obj.lampIntensity,
      0,
      2.0,
      DEFAULT_OFFICE_CUSTOMIZATION.lampIntensity
    ),
    sunbeamsEnabled:
      typeof obj.sunbeamsEnabled === 'boolean'
        ? obj.sunbeamsEnabled
        : DEFAULT_OFFICE_CUSTOMIZATION.sunbeamsEnabled,
    defaultCameraPreset: VALID_PRESET_IDS.has(obj.defaultCameraPreset as OfficeHotspotId)
      ? (obj.defaultCameraPreset as OfficeHotspotId)
      : DEFAULT_OFFICE_CUSTOMIZATION.defaultCameraPreset,
    fovOffset: clampNumber(obj.fovOffset, -10, 14, DEFAULT_OFFICE_CUSTOMIZATION.fovOffset),
    autoOrbitSpeed: clampNumber(
      obj.autoOrbitSpeed,
      0,
      1.5,
      DEFAULT_OFFICE_CUSTOMIZATION.autoOrbitSpeed
    ),
    customCameras,
    deskFinish: VALID_FINISHES.has(obj.deskFinish as DeskWoodFinish)
      ? (obj.deskFinish as DeskWoodFinish)
      : DEFAULT_OFFICE_CUSTOMIZATION.deskFinish,
    accessories: {
      deskLamps: boolField('deskLamps'),
      coffeeMugs: boolField('coffeeMugs'),
      blueprintRoll: boolField('blueprintRoll'),
      studioPlants: boolField('studioPlants'),
      bookshelfVinyl: boolField('bookshelfVinyl'),
      studioCat: boolField('studioCat'),
      pendantLamp: boolField('pendantLamp'),
      wallClock: boolField('wallClock'),
      dualMonitors: boolField('dualMonitors'),
      deskSpeaker: boolField('deskSpeaker'),
    },
  };
}

export function loadOfficeCustomization(): OfficeCustomizationConfig {
  if (typeof window === 'undefined') {
    return normalizeOfficeCustomization(null);
  }
  try {
    const saved = window.localStorage.getItem(OFFICE_CUSTOMIZATION_STORAGE_KEY);
    if (!saved) return normalizeOfficeCustomization(null);
    return normalizeOfficeCustomization(JSON.parse(saved));
  } catch {
    return normalizeOfficeCustomization(null);
  }
}

export function saveOfficeCustomization(config: OfficeCustomizationConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OFFICE_CUSTOMIZATION_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore quota errors
  }
}

export function countActiveAccessories(accessories: OfficeAccessoriesConfig): {
  active: number;
  total: number;
} {
  const values = Object.values(accessories);
  return {
    active: values.filter(Boolean).length,
    total: values.length,
  };
}
