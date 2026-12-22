import type { CameraPreset, OfficeHotspotId } from './officeSceneData.ts';

export type RenderPowerMode = 'eco' | 'smooth';

export interface OfficeRenderProfile {
  mode: RenderPowerMode;
  maxPixelRatio: number;
  antialias: boolean;
  powerPreference: 'low-power' | 'high-performance';
  shadowEnabled: boolean;
  shadowMapSize: 512 | 1024;
  softShadows: boolean;
  useRoomEnvironment: boolean;
  enableAtmosphere: boolean;
  activeFpsCap: 30 | 60;
  idleSleepMs: number;
  pauseOnIdle: boolean;
}

export interface OfficeRenderProfileInput {
  isMobile: boolean;
  isSoftwareGl: boolean;
  devicePixelRatio: number;
  reducedMotion: boolean;
  powerMode: RenderPowerMode;
}

export function computeOfficeRenderProfile(
  input: OfficeRenderProfileInput
): OfficeRenderProfile {
  const { isMobile, isSoftwareGl, devicePixelRatio, reducedMotion, powerMode } = input;
  const dpr = Math.max(1, Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1);
  const effectiveEco = powerMode === 'eco' || reducedMotion;

  if (isSoftwareGl) {
    return {
      mode: effectiveEco ? 'eco' : 'smooth',
      maxPixelRatio: 1,
      antialias: false,
      powerPreference: 'low-power',
      shadowEnabled: false,
      shadowMapSize: 512,
      softShadows: false,
      useRoomEnvironment: false,
      enableAtmosphere: !isMobile,
      activeFpsCap: 30,
      idleSleepMs: 2200,
      pauseOnIdle: false,
    };
  }

  if (isMobile) {
    return {
      mode: effectiveEco ? 'eco' : 'smooth',
      maxPixelRatio: Math.min(dpr, effectiveEco ? 1.25 : 1.5),
      antialias: !effectiveEco,
      powerPreference: 'low-power',
      shadowEnabled: true,
      shadowMapSize: 512,
      softShadows: false,
      useRoomEnvironment: false,
      enableAtmosphere: false,
      activeFpsCap: effectiveEco ? 30 : 60,
      idleSleepMs: 2000,
      pauseOnIdle: effectiveEco,
    };
  }

  return {
    mode: effectiveEco ? 'eco' : 'smooth',
    maxPixelRatio: Math.min(dpr, effectiveEco ? 1.5 : 2),
    antialias: true,
    powerPreference: effectiveEco ? 'low-power' : 'high-performance',
    shadowEnabled: true,
    shadowMapSize: effectiveEco ? 512 : 1024,
    softShadows: !effectiveEco,
    useRoomEnvironment: true,
    enableAtmosphere: !reducedMotion,
    activeFpsCap: effectiveEco ? 30 : 60,
    idleSleepMs: 2600,
    pauseOnIdle: effectiveEco,
  };
}

export interface ResponsiveCameraPose {
  fov: number;
  position: [number, number, number];
  target: [number, number, number];
}

export function computeResponsiveCameraPose(
  preset: CameraPreset,
  aspect: number,
  presetId: OfficeHotspotId
): ResponsiveCameraPose {
  const safeAspect = Math.max(0.35, Number.isFinite(aspect) ? aspect : 1.6);

  if (safeAspect < 0.85) {
    // Portrait phone framing: elevated 3/4 view so desks & wall boards fill the vertical viewport
    const pullFactor = presetId === 'overview' ? 1.24 : 1.22;
    const dx = preset.position[0] - preset.target[0];
    const dy = preset.position[1] - preset.target[1];
    const dz = preset.position[2] - preset.target[2];
    return {
      fov: 50,
      position: [
        preset.target[0] + dx * pullFactor,
        preset.target[1] + dy * (presetId === 'overview' ? 1.46 : 1.14),
        preset.target[2] + dz * pullFactor,
      ],
      target: [preset.target[0], preset.target[1] + (presetId === 'overview' ? 0.2 : 0), preset.target[2]],
    };
  }

  if (safeAspect < 1.15) {
    // Square / compact tablet framing
    const pullFactor = presetId === 'overview' ? 1.14 : 1.08;
    const dx = preset.position[0] - preset.target[0];
    const dy = preset.position[1] - preset.target[1];
    const dz = preset.position[2] - preset.target[2];
    return {
      fov: 46,
      position: [
        preset.target[0] + dx * pullFactor,
        preset.target[1] + dy * 1.06,
        preset.target[2] + dz * pullFactor,
      ],
      target: [...preset.target],
    };
  }

  return {
    fov: 42,
    position: [...preset.position],
    target: [...preset.target],
  };
}
