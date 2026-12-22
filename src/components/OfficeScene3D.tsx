import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BatteryCharging,
  ChevronDown,
  ChevronUp,
  Footprints,
  LayoutGrid,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from 'lucide-react';
import type {
  DevKey,
  DiagramRecord,
  NoteRecord,
  ProjectRecord,
  ReminderRecord,
  StudioLiveState,
  WorkspaceSettings,
} from '../types';
import {
  computeFocusRemainingSec,
  FOCUS_MODE_PRESETS,
  formatPresenceDeskBadge,
  formatTimerClock,
  PRESENCE_STATUS_META,
} from '../utils/meetingHelpers';
import type { AmbientSoundscapeId } from '../utils/studioAmbientAudio';
import {
  computeOfficeHotspotStats,
  OFFICE_CAMERA_PRESETS,
  shortDeskLabel,
  type InteractiveOfficeZone,
  type OfficeHotspotId,
} from '../utils/officeSceneData';
import {
  DEFAULT_OFFICE_CUSTOMIZATION,
  getDeskFinishMeta,
  loadOfficeCustomization,
  resolveOfficeLighting,
  saveOfficeCustomization,
  type CustomCameraPreset,
  type OfficeCustomizationConfig,
} from '../utils/officeCustomization';
import {
  computeOfficeRenderProfile,
  computeResponsiveCameraPose,
  type RenderPowerMode,
} from '../utils/officePerformance';
import {
  isTextInputElement,
  stepWalkthroughPosition,
  type WalkthroughKeys,
} from '../utils/officeWalkthrough';
import {
  createFallbackWeatherSnapshot,
  getZonedClockParts,
  resolveActiveStudioEnvironment,
  STUDIO_CITY_BY_DEV,
  type DayPhase,
  type StudioWeatherSnapshot,
} from '../utils/officeWeather';
import { OfficeCustomizationModal } from './office/OfficeCustomizationModal';
import { NexusMark } from './NexusLogo';
import {
  createDustMoteTexture,
  createMonitorTexture,
  createNameplateTexture,
  createRugTexture,
  createSoftShadowTexture,
  createSunbeamTexture,
  createWindowSkyTexture,
  createWoodFloorTexture,
  createWoodGrainBumpTexture,
  drawDeskPomodoroCanvas,
  drawDiagramBlueprintCanvas,
  drawFloatingProjectCardCanvas,
  drawProjectsBoardCanvas,
  drawTimelineBoardCanvas,
  drawTodoBoardCanvas,
  drawWallClockFaceCanvas,
  drawWallWeatherBoardCanvas,
} from './office/officeTextures';
import {
  buildBookshelfCredenza,
  buildCelebrationConfetti,
  buildFocusBeacon,
  buildPaperPlane,
  buildPendantLamp,
  buildPersonalDesk,
  buildSharedDesk,
  buildStudioCat,
  buildStudioPlant,
  buildWallBoard,
  buildWallClock,
  buildWallWeatherDisplay,
  buildWindowWeatherRig,
  syncSharedDeskStickies,
} from './office/officeModels';

interface OfficeScene3DProps {
  projects: ProjectRecord[];
  notes: NoteRecord[];
  diagrams: DiagramRecord[];
  reminders: ReminderRecord[];
  settings: WorkspaceSettings;
  currentDevSlot?: DevKey;
  unreadDeskNoteCount?: number;
  activeZone: InteractiveOfficeZone | null;
  studioLive?: StudioLiveState;
  activeAmbientSound?: AmbientSoundscapeId | null;
  celebrationSeq?: number;
  onSelectZone: (zone: InteractiveOfficeZone) => void;
  onSwitchToClassic: () => void;
  onOpenMeetingMode?: () => void;
  isMobile?: boolean;
}

const POWER_MODE_KEY = 'tezgah_3d_power_mode_v1';

const _pointer = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();
const _planeStart = new THREE.Vector3();
const _planeEnd = new THREE.Vector3();
const _planeNext = new THREE.Vector3();
const _confettiDummy = new THREE.Object3D();
const _walkPos = { x: 0, y: 1.68, z: 4.35 };
const _walkLook = { x: 0, y: 1.48, z: 0.4 };

const ZONE_ANCHORS: Record<InteractiveOfficeZone, [number, number, number]> = {
  shared_desk: [0, 2.05, 0.4],
  dev1_desk: [-4.65, 2.2, 0.35],
  dev2_desk: [4.65, 2.2, 0.35],
  projects_board: [-4.15, 4.35, -4.55],
  timeline_board: [0, 4.35, -4.55],
  todo_board: [4.15, 4.35, -4.55],
};

const TOUR_SEQUENCE: OfficeHotspotId[] = [
  'overview',
  'shared_desk',
  'dev1_desk',
  'projects_board',
  'timeline_board',
  'todo_board',
  'dev2_desk',
];

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const OfficeScene3D: React.FC<OfficeScene3DProps> = ({
  projects,
  notes,
  diagrams,
  reminders,
  settings,
  currentDevSlot = 'dev1',
  unreadDeskNoteCount = 0,
  activeZone,
  studioLive,
  activeAmbientSound = null,
  celebrationSeq = 0,
  onSelectZone,
  onSwitchToClassic,
  onOpenMeetingMode,
  isMobile = false,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [studioWeather, setStudioWeather] = useState<StudioWeatherSnapshot>(() =>
    createFallbackWeatherSnapshot()
  );
  const [clockMinuteTick, setClockMinuteTick] = useState<number>(() => Math.floor(Date.now() / 60000));
  const [customization, setCustomization] = useState<OfficeCustomizationConfig>(() =>
    loadOfficeCustomization()
  );
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [hoveredZone, setHoveredZone] = useState<InteractiveOfficeZone | null>(null);
  const [hoveredSticky, setHoveredSticky] = useState<{ title: string; snippet: string } | null>(
    null
  );
  const [activePreset, setActivePreset] = useState<OfficeHotspotId>(
    () => loadOfficeCustomization().defaultCameraPreset
  );
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [tourActive, setTourActive] = useState(false);
  const [walkMode, setWalkMode] = useState(false);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [powerMode, setPowerMode] = useState<RenderPowerMode>(() => {
    try {
      const saved = localStorage.getItem(POWER_MODE_KEY);
      if (saved === 'eco' || saved === 'smooth') return saved;
    } catch {
      // ignore storage errors
    }
    if (typeof window !== 'undefined') {
      const narrow = window.matchMedia('(max-width: 1023px)').matches;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (narrow || reduced) return 'eco';
    }
    return isMobile ? 'eco' : 'smooth';
  });

  const onSelectZoneRef = useRef(onSelectZone);
  onSelectZoneRef.current = onSelectZone;

  const hoveredZoneRef = useRef<InteractiveOfficeZone | null>(null);
  hoveredZoneRef.current = hoveredZone;

  const hoveredStickyTitleRef = useRef<string | null>(null);

  const activeZoneRef = useRef<InteractiveOfficeZone | null>(activeZone);
  activeZoneRef.current = activeZone;

  const currentDevSlotRef = useRef<DevKey>(currentDevSlot);
  currentDevSlotRef.current = currentDevSlot;

  const studioWeatherRef = useRef<StudioWeatherSnapshot>(studioWeather);
  studioWeatherRef.current = studioWeather;

  const powerModeRef = useRef<RenderPowerMode>(powerMode);
  powerModeRef.current = powerMode;

  const tourActiveRef = useRef<boolean>(tourActive);
  tourActiveRef.current = tourActive;

  const walkModeRef = useRef<boolean>(walkMode);
  walkModeRef.current = walkMode;

  const customizeOpenRef = useRef<boolean>(customizeOpen);
  customizeOpenRef.current = customizeOpen;

  const studioLiveRef = useRef<StudioLiveState | undefined>(studioLive);
  studioLiveRef.current = studioLive;

  const walkKeysRef = useRef<WalkthroughKeys>({
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
  });

  const activePresetRef = useRef<OfficeHotspotId>(activePreset);
  activePresetRef.current = activePreset;

  const customizationRef = useRef<OfficeCustomizationConfig>(customization);
  customizationRef.current = customization;

  // Fetch live Sakarya (TR) & Girne (KKTC) weather and refresh every 10 minutes
  useEffect(() => {
    let cancelled = false;
    const fetchWeather = async () => {
      try {
        const resp = await fetch('/api/office/weather');
        if (!resp.ok) return;
        const data = (await resp.json()) as { weather?: StudioWeatherSnapshot };
        if (!cancelled && data.weather?.sakarya && data.weather?.girne) {
          setStudioWeather(data.weather);
        }
      } catch {
        // Keep cached/fallback snapshot silently
      }
    };
    void fetchWeather();
    const weatherTimer = window.setInterval(() => void fetchWeather(), 10 * 60 * 1000);
    const minuteTimer = window.setInterval(() => {
      setClockMinuteTick(Math.floor(Date.now() / 60000));
    }, 30 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(weatherTimer);
      window.clearInterval(minuteTimer);
    };
  }, []);

  const stats = useMemo(
    () =>
      computeOfficeHotspotStats(
        projects,
        notes,
        diagrams,
        reminders,
        settings.dev1Name,
        settings.dev2Name
      ),
    [projects, notes, diagrams, reminders, settings.dev1Name, settings.dev2Name]
  );

  // Refs to live-update scene textures/lighting/stickies/accessories without rebuilding renderer
  const sceneHandlesRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    renderer: THREE.WebGLRenderer;
    isSoftwareGl: boolean;
    maxAniso: number;
    wallMat: THREE.MeshStandardMaterial;
    baseboardMat: THREE.MeshStandardMaterial;
    floorMat: THREE.MeshStandardMaterial;
    rugMat: THREE.MeshStandardMaterial;
    windowSkyMat: THREE.MeshBasicMaterial;
    sunbeamMat: THREE.MeshBasicMaterial;
    sunbeamGroup: THREE.Group;
    dustPoints: THREE.Points;
    rainLines: THREE.LineSegments;
    snowPoints: THREE.Points;
    cloudsGroup: THREE.Group;
    cloudMat: THREE.MeshBasicMaterial;
    pendantGroup: THREE.Group;
    pendantBulbMat: THREE.MeshStandardMaterial;
    wallClockGroup: THREE.Group;
    wallClockHourMat: THREE.MeshBasicMaterial;
    wallClockMinuteMat: THREE.MeshBasicMaterial;
    wallClockCanvas: HTMLCanvasElement;
    wallClockTex: THREE.CanvasTexture;
    weatherDisplayGroup: THREE.Group;
    weatherBoardCanvas: HTMLCanvasElement;
    weatherBoardTex: THREE.CanvasTexture;
    plantLeft: THREE.Group;
    plantRight: THREE.Group;
    credenzaGroup: THREE.Group;
    studioCatGroup: THREE.Group;
    sharedTabletopMat: THREE.MeshStandardMaterial;
    dev1TabletopMat: THREE.MeshStandardMaterial;
    dev2TabletopMat: THREE.MeshStandardMaterial;
    sharedLampGroup: THREE.Group;
    dev1LampGroup: THREE.Group;
    dev2LampGroup: THREE.Group;
    sharedCoffeeGroup: THREE.Group;
    dev1MugMesh: THREE.Mesh;
    dev2MugMesh: THREE.Mesh;
    sharedBlueprintGroup: THREE.Group;
    sharedSpeakerGroup: THREE.Group;
    pomodoroBezelMat: THREE.MeshStandardMaterial;
    pomodoroScreenMat: THREE.MeshStandardMaterial;
    dev1PlantGroup: THREE.Group;
    dev2PlantGroup: THREE.Group;
    dev1SecondaryMonitor: THREE.Group;
    dev2SecondaryMonitor: THREE.Group;
    sharedNameplateMat: THREE.MeshBasicMaterial;
    dev1NameplateMat: THREE.MeshBasicMaterial;
    dev2NameplateMat: THREE.MeshBasicMaterial;
    hemi: THREE.HemisphereLight;
    keyLight: THREE.DirectionalLight;
    fillLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    sharedLamp: THREE.PointLight;
    dev1Lamp: THREE.PointLight;
    dev2Lamp: THREE.PointLight;
    projectsCanvas: HTMLCanvasElement;
    projectsTex: THREE.CanvasTexture;
    timelineCanvas: HTMLCanvasElement;
    timelineTex: THREE.CanvasTexture;
    todoCanvas: HTMLCanvasElement;
    todoTex: THREE.CanvasTexture;
    blueprintCanvas: HTMLCanvasElement;
    blueprintTex: THREE.CanvasTexture;
    pomodoroCanvas: HTMLCanvasElement;
    pomodoroTex: THREE.CanvasTexture;
    projectCardCanvas: HTMLCanvasElement;
    projectCardTex: THREE.CanvasTexture;
    sharedStickyGroup: THREE.Group;
    flyToPreset: (presetId: OfficeHotspotId) => void;
    flyToCustomPose: (pos: [number, number, number], target: [number, number, number]) => void;
    captureCameraPose: () => { position: [number, number, number]; target: [number, number, number] };
    launchPaperPlane: (toZone: InteractiveOfficeZone) => void;
    triggerConfetti: () => void;
    setWalkthroughMode: (enabled: boolean) => void;
    wakeRenderer: () => void;
    applyPowerMode: (mode: RenderPowerMode) => void;
    disposeTextures: (list: THREE.Texture[]) => void;
  } | null>(null);

  const handleCustomizationChange = (next: OfficeCustomizationConfig) => {
    setCustomization(next);
    saveOfficeCustomization(next);
  };

  const handleResetCustomization = () => {
    const reset: OfficeCustomizationConfig = {
      ...DEFAULT_OFFICE_CUSTOMIZATION,
      accessories: { ...DEFAULT_OFFICE_CUSTOMIZATION.accessories },
      customCameras: [],
    };
    setCustomization(reset);
    saveOfficeCustomization(reset);
    flyTo('overview');
  };

  const handleCaptureCurrentCamera = (label: string) => {
    const pose = sceneHandlesRef.current?.captureCameraPose();
    if (!pose) return;
    const nextCam: CustomCameraPreset = {
      id: `cam-${Date.now()}`,
      label,
      position: pose.position,
      target: pose.target,
    };
    handleCustomizationChange({
      ...customization,
      customCameras: [...customization.customCameras, nextCam].slice(0, 4),
    });
  };

  const togglePowerMode = () => {
    const next: RenderPowerMode = powerMode === 'eco' ? 'smooth' : 'eco';
    setPowerMode(next);
    try {
      localStorage.setItem(POWER_MODE_KEY, next);
    } catch {
      // ignore storage errors
    }
    sceneHandlesRef.current?.applyPowerMode(next);
  };

  const flyTo = (presetId: OfficeHotspotId) => {
    setActivePreset(presetId);
    sceneHandlesRef.current?.flyToPreset(presetId);
  };

  const toggleWalkMode = (force?: boolean) => {
    const next = typeof force === 'boolean' ? force : !walkModeRef.current;
    if (next === walkModeRef.current) return;
    if (next) setTourActive(false);
    walkModeRef.current = next;
    setWalkMode(next);
    if (!next) {
      walkKeysRef.current = {
        forward: false,
        backward: false,
        left: false,
        right: false,
        sprint: false,
      };
    }
    sceneHandlesRef.current?.setWalkthroughMode(next);
  };

  // Studio Auto-Tour timer
  useEffect(() => {
    if (!tourActive) return;
    let idx = Math.max(0, TOUR_SEQUENCE.indexOf(activePreset));
    const timer = window.setInterval(() => {
      idx = (idx + 1) % TOUR_SEQUENCE.length;
      const next = TOUR_SEQUENCE[idx];
      flyTo(next);
    }, 3600);
    return () => window.clearInterval(timer);
  }, [tourActive]);

  // Sync camera preset & launch paper-plane arc when activeZone changes
  useEffect(() => {
    if (activeZone) {
      setTourActive(false);
      if (walkModeRef.current) toggleWalkMode(false);
      flyTo(activeZone);
      sceneHandlesRef.current?.launchPaperPlane(activeZone);
    } else if (!tourActive && !customizeOpen && !walkModeRef.current) {
      flyTo(customizationRef.current.defaultCameraPreset);
    }
  }, [activeZone]);

  // Keyboard shortcuts: 'H' dock toggle + WASD/Arrow walkthrough + ESC exit
  useEffect(() => {
    const mapWalkKey = (code: string, key: string): keyof WalkthroughKeys | null => {
      const k = key.toLowerCase();
      if (code === 'KeyW' || code === 'ArrowUp' || k === 'w') return 'forward';
      if (code === 'KeyS' || code === 'ArrowDown' || k === 's') return 'backward';
      if (code === 'KeyA' || code === 'ArrowLeft' || k === 'a') return 'left';
      if (code === 'KeyD' || code === 'ArrowRight' || k === 'd') return 'right';
      if (code === 'ShiftLeft' || code === 'ShiftRight') return 'sprint';
      return null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTextInputElement(e.target) || customizeOpenRef.current) return;
      if (e.key === 'Escape' && walkModeRef.current) {
        e.preventDefault();
        toggleWalkMode(false);
        return;
      }
      if (walkModeRef.current) {
        const mapped = mapWalkKey(e.code, e.key);
        if (mapped) {
          if (e.code.startsWith('Arrow') || ['w', 'a', 's', 'd'].includes(e.key.toLowerCase())) {
            e.preventDefault();
            e.stopPropagation();
          }
          walkKeysRef.current[mapped] = true;
          sceneHandlesRef.current?.wakeRenderer();
          return;
        }
      }
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'h') {
        setDockCollapsed((prev) => !prev);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const mapped = mapWalkKey(e.code, e.key);
      if (mapped) {
        walkKeysRef.current[mapped] = false;
      }
    };

    const clearWalkKeys = () => {
      walkKeysRef.current = {
        forward: false,
        backward: false,
        left: false,
        right: false,
        sprint: false,
      };
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearWalkKeys);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearWalkKeys);
    };
  }, []);

  // Main Three.js initialization (runs once)
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const isNarrowViewport =
      typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches;
    const reducedMotion =
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let activeProfile = computeOfficeRenderProfile({
      isMobile: isMobile || isNarrowViewport,
      isSoftwareGl,
      devicePixelRatio: window.devicePixelRatio || 1,
      reducedMotion,
      powerMode: powerModeRef.current,
    });

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: activeProfile.antialias,
        preserveDrawingBuffer: isSoftwareGl,
        powerPreference: activeProfile.powerPreference,
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const initialCustom = customizationRef.current;
    const initialEnv = resolveActiveStudioEnvironment(
      currentDevSlotRef.current,
      studioWeatherRef.current,
      new Date()
    );
    const effectiveInitCustom: OfficeCustomizationConfig =
      initialCustom.lightingMood === 'auto'
        ? {
            ...initialCustom,
            lightingMood:
              initialEnv.dayPhase === 'night'
                ? 'cozy_night'
                : initialEnv.dayPhase === 'dawn' || initialEnv.dayPhase === 'dusk'
                  ? 'golden_hour'
                  : 'daylight',
          }
        : initialCustom;
    const initialMood = resolveOfficeLighting(settings.theme, effectiveInitCustom);

    const width = Math.max(container.clientWidth, 300);
    const height = Math.max(container.clientHeight, 340);
    renderer.setSize(width, height);
    renderer.setPixelRatio(activeProfile.maxPixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = initialMood.toneMappingExposure;
    renderer.shadowMap.enabled = activeProfile.shadowEnabled;
    renderer.shadowMap.type = activeProfile.softShadows
      ? THREE.PCFSoftShadowMap
      : THREE.BasicShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const maxTexSize = renderer.capabilities.maxTextureSize || 2048;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(initialMood.background);
    scene.fog = new THREE.Fog(initialMood.fog, 16, 38);

    let envTarget: THREE.WebGLRenderTarget | null = null;
    if (activeProfile.useRoomEnvironment) {
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envTarget.texture;
      pmremGenerator.dispose();
    }

    const startPresetId = initialCustom.defaultCameraPreset;
    const initialPose = computeResponsiveCameraPose(
      OFFICE_CAMERA_PRESETS[startPresetId],
      width / height,
      startPresetId
    );
    const camera = new THREE.PerspectiveCamera(
      Math.max(24, Math.min(72, initialPose.fov + initialCustom.fovOffset)),
      width / height,
      0.2,
      80
    );
    camera.position.set(...initialPose.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initialPose.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.autoRotate = !isSoftwareGl && initialCustom.autoOrbitSpeed > 0;
    controls.autoRotateSpeed = initialCustom.autoOrbitSpeed;
    controls.minDistance = 2.2;
    controls.maxDistance = 24;
    controls.minPolarAngle = 0.35;
    controls.maxPolarAngle = Math.PI / 2 - 0.14;
    controls.minAzimuthAngle = -Math.PI * 0.42;
    controls.maxAzimuthAngle = Math.PI * 0.42;
    controls.update();

    let transitionActive = false;
    _targetPos.set(...initialPose.position);
    _targetLook.set(...initialPose.target);

    // Lighting rig (balanced warm/cool contrast)
    const hemi = new THREE.HemisphereLight(
      initialMood.hemiSky,
      initialMood.hemiGround,
      activeProfile.useRoomEnvironment ? initialMood.hemiIntensity : initialMood.hemiIntensity * 1.18
    );
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(initialMood.keyColor, initialMood.keyIntensity);
    keyLight.position.set(8.5, 11.5, 7.5);
    keyLight.castShadow = activeProfile.shadowEnabled;
    keyLight.shadow.mapSize.set(activeProfile.shadowMapSize, activeProfile.shadowMapSize);
    keyLight.shadow.camera.left = -9;
    keyLight.shadow.camera.right = 9;
    keyLight.shadow.camera.top = 9;
    keyLight.shadow.camera.bottom = -9;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 28;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.025;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(initialMood.fillColor, initialMood.fillIntensity);
    fillLight.position.set(-8, 6, 5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(initialMood.rimColor, initialMood.rimIntensity);
    rimLight.position.set(0, 7, -9);
    scene.add(rimLight);

    // Architectural shell
    const isDark = settings.theme === 'dark';
    const floorTex = createWoodFloorTexture(isDark, maxAniso);
    const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.72, metalness: 0.04 });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(15.6, 0.24, 10.6), floorMat);
    floor.position.set(0, -0.12, 0.1);
    floor.receiveShadow = true;
    scene.add(floor);

    const rugTex = createRugTexture(isDark, maxAniso);
    const rugMat = new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.92, metalness: 0 });
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 4.4), rugMat);
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0, 0.018, 0.35);
    rug.receiveShadow = true;
    scene.add(rug);

    const wallMat = new THREE.MeshStandardMaterial({ color: initialMood.wallColor, roughness: 0.88, metalness: 0 });
    const baseboardMat = new THREE.MeshStandardMaterial({ color: initialMood.baseboardColor, roughness: 0.68 });

    // Back wall
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(15.6, 5.2, 0.3), wallMat);
    backWall.position.set(0, 2.6, -5.05);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const backBaseboard = new THREE.Mesh(new THREE.BoxGeometry(15.4, 0.26, 0.08), baseboardMat);
    backBaseboard.position.set(0, 0.13, -4.88);
    scene.add(backBaseboard);

    // Left cutaway wall
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.3, 5.2, 10.4), wallMat);
    leftWall.position.set(-7.65, 2.6, 0.0);
    leftWall.receiveShadow = true;
    scene.add(leftWall);

    const leftBaseboard = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 10.2), baseboardMat);
    leftBaseboard.position.set(-7.48, 0.13, 0.0);
    scene.add(leftBaseboard);

    // Right cutaway wall with recessed studio window frame
    const rightWallBottom = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.35, 10.4), wallMat);
    rightWallBottom.position.set(7.65, 0.675, 0);
    scene.add(rightWallBottom);
    const rightWallTop = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.9, 10.4), wallMat);
    rightWallTop.position.set(7.65, 4.75, 0);
    scene.add(rightWallTop);
    const rightWallBack = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.0, 2.4), wallMat);
    rightWallBack.position.set(7.65, 2.85, -4.0);
    scene.add(rightWallBack);
    const rightWallFront = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.0, 2.6), wallMat);
    rightWallFront.position.set(7.65, 2.85, 3.9);
    scene.add(rightWallFront);

    const windowSkyTex = createWindowSkyTexture(
      initialEnv.dayPhase,
      initialEnv.activeWeather.category,
      maxAniso
    );
    const windowSkyMat = new THREE.MeshBasicMaterial({ map: windowSkyTex, fog: false });
    const windowPane = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 2.95), windowSkyMat);
    windowPane.rotation.y = -Math.PI / 2;
    windowPane.position.set(7.66, 2.85, -0.1);
    scene.add(windowPane);

    // Window mullions
    const mullionMat = new THREE.MeshStandardMaterial({ color: 0x2a2f45, roughness: 0.4, metalness: 0.5 });
    const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.0, 0.08), mullionMat);
    mullionV.position.set(7.58, 2.85, -0.1);
    scene.add(mullionV);
    const mullionH = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 5.45), mullionMat);
    mullionH.position.set(7.58, 2.85, -0.1);
    scene.add(mullionH);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.1, 5.65), baseboardMat);
    sill.position.set(7.46, 1.38, -0.1);
    scene.add(sill);

    // Soft studio shadows, PBR wood grain bump & live desk canvas textures
    const shadowTex = createSoftShadowTexture();
    const woodBumpTex = createWoodGrainBumpTexture();
    const sharedPlateTex = createNameplateTexture('ORTAK MASA', '#e4a672', isDark, maxAniso);
    const dev1PlateTex = createNameplateTexture(shortDeskLabel(settings.dev1Name), '#9a5438', isDark, maxAniso);
    const dev2PlateTex = createNameplateTexture(shortDeskLabel(settings.dev2Name), '#5f8d68', isDark, maxAniso);

    const configureCrispCanvasTex = (canvasEl: HTMLCanvasElement): THREE.CanvasTexture => {
      const tex = new THREE.CanvasTexture(canvasEl);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAniso;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      tex.needsUpdate = true;
      return tex;
    };

    const blueprintCanvas = document.createElement('canvas');
    blueprintCanvas.width = 1024;
    blueprintCanvas.height = 704;
    drawDiagramBlueprintCanvas(blueprintCanvas, diagrams[0] ?? null, isDark);
    const blueprintTex = configureCrispCanvasTex(blueprintCanvas);

    const pomodoroCanvas = document.createElement('canvas');
    pomodoroCanvas.width = 640;
    pomodoroCanvas.height = 320;
    const initFocus = studioLiveRef.current?.focus;
    const initRem = initFocus ? computeFocusRemainingSec(initFocus, Date.now()) : 25 * 60;
    const initModeLabel = initFocus ? FOCUS_MODE_PRESETS[initFocus.mode].label : 'Odak 25 dk';
    drawDeskPomodoroCanvas(
      pomodoroCanvas,
      formatTimerClock(initRem),
      initModeLabel,
      Boolean(initFocus?.running),
      isDark
    );
    const pomodoroTex = configureCrispCanvasTex(pomodoroCanvas);

    const projectCardCanvas = document.createElement('canvas');
    projectCardCanvas.width = 960;
    projectCardCanvas.height = 380;
    const initActiveProject = projects.find((p) => p.status === 'active') ?? projects[0] ?? null;
    drawFloatingProjectCardCanvas(projectCardCanvas, initActiveProject, isDark);
    const projectCardTex = configureCrispCanvasTex(projectCardCanvas);

    // Central shared desk ("Ortak Masa")
    const sharedDesk = buildSharedDesk(
      shadowTex,
      sharedPlateTex,
      woodBumpTex,
      blueprintTex,
      pomodoroTex,
      projectCardTex
    );
    sharedDesk.group.position.set(0, 0, 0.4);
    scene.add(sharedDesk.group);
    syncSharedDeskStickies(
      sharedDesk.stickyGroup,
      notes.filter((n) => n.projectId === null && n.scope !== 'personal'),
      maxAniso
    );

    // Personal desks (Erkan left, Yiğit right)
    const codeTex = createMonitorTexture('code', isDark, maxAniso);
    const designTex = createMonitorTexture('design', isDark, maxAniso);

    const dev1Desk = buildPersonalDesk({
      zoneId: 'dev1_desk',
      woodColor: 0xb9855a,
      shirtColor: 0x3b4d7a,
      accentColor: 0x9a5438,
      monitorTexture: codeTex,
      nameplateTexture: dev1PlateTex,
      shadowTex,
      woodBumpTex,
      facingAngle: 0.34,
    });
    dev1Desk.group.position.set(-4.65, 0, 0.35);
    scene.add(dev1Desk.group);

    const dev2Desk = buildPersonalDesk({
      zoneId: 'dev2_desk',
      woodColor: 0xdcb488,
      shirtColor: 0x5f8d68,
      accentColor: 0xc27b56,
      monitorTexture: designTex,
      nameplateTexture: dev2PlateTex,
      shadowTex,
      woodBumpTex,
      facingAngle: -0.34,
    });
    dev2Desk.group.position.set(4.65, 0, 0.35);
    scene.add(dev2Desk.group);

    // Wall boards (Projects Left, Timeline Center, To-Do Right — 3x HiDPI supersampled)
    const boardScale = isNarrowViewport ? 2 : 3;
    const projBoardW = Math.min(maxTexSize, 640 * boardScale);
    const projBoardH = Math.min(maxTexSize, 460 * boardScale);
    const timeBoardW = Math.min(maxTexSize, 2048);
    const timeBoardH = Math.min(maxTexSize, Math.round((2048 * 460) / 760));

    const projectsCanvas = document.createElement('canvas');
    projectsCanvas.width = projBoardW;
    projectsCanvas.height = projBoardH;
    drawProjectsBoardCanvas(projectsCanvas, projects, isDark);
    const projectsTex = configureCrispCanvasTex(projectsCanvas);

    const projectsBoard = buildWallBoard({
      zoneId: 'projects_board',
      width: 3.55,
      height: 2.55,
      frameColor: 0x8f5d3e,
      texture: projectsTex,
    });
    projectsBoard.group.position.set(-4.15, 2.75, -4.82);
    scene.add(projectsBoard.group);

    const timelineCanvas = document.createElement('canvas');
    timelineCanvas.width = timeBoardW;
    timelineCanvas.height = timeBoardH;
    drawTimelineBoardCanvas(timelineCanvas, projects, isDark);
    const timelineTex = configureCrispCanvasTex(timelineCanvas);

    const timelineBoard = buildWallBoard({
      zoneId: 'timeline_board',
      width: 4.1,
      height: 2.55,
      frameColor: 0x232840,
      texture: timelineTex,
    });
    timelineBoard.group.position.set(0, 2.75, -4.82);
    scene.add(timelineBoard.group);

    const todoCanvas = document.createElement('canvas');
    todoCanvas.width = projBoardW;
    todoCanvas.height = projBoardH;
    drawTodoBoardCanvas(todoCanvas, projects, reminders, isDark);
    const todoTex = configureCrispCanvasTex(todoCanvas);

    const todoBoard = buildWallBoard({
      zoneId: 'todo_board',
      width: 3.55,
      height: 2.55,
      frameColor: 0x9a5438,
      texture: todoTex,
    });
    todoBoard.group.position.set(4.15, 2.75, -4.82);
    scene.add(todoBoard.group);

    // Real-time zoned wall clock (Istanbul for Erkan, Nicosia/Lefkosa for Yigit)
    const wallClockCanvas = document.createElement('canvas');
    wallClockCanvas.width = Math.min(maxTexSize, 1024);
    wallClockCanvas.height = Math.min(maxTexSize, 1024);
    drawWallClockFaceCanvas(
      wallClockCanvas,
      initialEnv.cityMeta.clockCityLabel,
      initialEnv.clock.formattedHHMM,
      initialEnv.isNight
    );
    const wallClockTex = configureCrispCanvasTex(wallClockCanvas);
    const wallClock = buildWallClock(wallClockTex);
    wallClock.hourHandMat.color.setHex(initialEnv.isNight ? 0xf8fafc : 0x141b30);
    wallClock.minuteHandMat.color.setHex(initialEnv.isNight ? 0xe2e8f0 : 0x24304f);
    wallClock.group.rotation.y = Math.PI / 2;
    wallClock.group.position.set(-7.44, 3.15, -2.55);
    wallClock.hourHand.rotation.z = initialEnv.clock.hourAngleRad;
    wallClock.minuteHand.rotation.z = initialEnv.clock.minuteAngleRad;
    wallClock.secondHand.rotation.z = initialEnv.clock.secondAngleRad;
    scene.add(wallClock.group);

    // Dual-city digital wall weather display (Sakarya, TR & Girne, KKTC)
    const weatherBoardCanvas = document.createElement('canvas');
    weatherBoardCanvas.width = Math.min(maxTexSize, 2048);
    weatherBoardCanvas.height = Math.min(maxTexSize, 932);
    drawWallWeatherBoardCanvas(
      weatherBoardCanvas,
      studioWeatherRef.current,
      currentDevSlotRef.current,
      new Date()
    );
    const weatherBoardTex = configureCrispCanvasTex(weatherBoardCanvas);
    const weatherDisplay = buildWallWeatherDisplay(weatherBoardTex);
    weatherDisplay.group.rotation.y = Math.PI / 2;
    weatherDisplay.group.position.set(-7.44, 3.15, 1.15);
    scene.add(weatherDisplay.group);

    // Decorative studio plants
    const plantLeft = buildStudioPlant(1.08);
    plantLeft.position.set(-6.55, 0, -3.95);
    scene.add(plantLeft);
    const plantRight = buildStudioPlant(0.95);
    plantRight.position.set(6.5, 0, -3.95);
    scene.add(plantRight);

    // Left-wall oak bookshelf credenza with spinning vinyl turntable
    const credenza = buildBookshelfCredenza();
    credenza.group.position.set(-6.95, 0, -1.55);
    scene.add(credenza.group);

    // Overhead brass pendant lamp framed cleanly above the boards
    const pendant = buildPendantLamp();
    pendant.group.position.set(0, 6.25, 1.9);
    pendant.bulbMat.emissiveIntensity = initialMood.pendantEmissiveIntensity;
    scene.add(pendant.group);

    // Sleeping ginger studio cat curled on the sunny rug corner
    const studioCat = buildStudioCat();
    studioCat.group.position.set(2.95, 0, 1.75);
    studioCat.group.rotation.y = -0.85;
    scene.add(studioCat.group);

    // Diagonal sunbeam / moonbeam light shafts entering from right studio window
    const sunbeamTex = createSunbeamTexture(initialEnv.dayPhase);
    const sunbeamMat = new THREE.MeshBasicMaterial({
      map: sunbeamTex,
      transparent: true,
      opacity: initialMood.sunbeamOpacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const sunbeamGroup = new THREE.Group();
    for (let i = 0; i < 2; i++) {
      const shaft = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 5.4), sunbeamMat);
      shaft.position.set(5.65, 2.35, -1.25 + i * 2.3);
      shaft.rotation.y = -Math.PI / 2;
      shaft.rotation.x = 0.52;
      sunbeamGroup.add(shaft);
    }
    sunbeamGroup.visible = activeProfile.enableAtmosphere;
    scene.add(sunbeamGroup);

    // Floating brass focus beacon diamond & origami paper-plane spark
    const focusBeacon = buildFocusBeacon();
    focusBeacon.position.set(0, 2.6, 0.4);
    scene.add(focusBeacon);

    const paperPlane = buildPaperPlane();
    scene.add(paperPlane);
    let planeFlightT = 1.5; // >= 1 means idle

    // Drifting sunlight dust motes (skipped on mobile battery-saver to cut overdraw)
    const dustCount = 26;
    const dustPositions = new Float32Array(dustCount * 3);
    const dustSeeds = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) {
      dustPositions[i * 3] = (Math.random() - 0.5) * 11;
      dustPositions[i * 3 + 1] = 1.0 + Math.random() * 3.6;
      dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 7;
      dustSeeds[i] = Math.random() * Math.PI * 2;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    const dustTex = createDustMoteTexture();
    const dustPoints = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        map: dustTex,
        size: 0.16,
        transparent: true,
        opacity: isDark ? 0.25 : 0.55,
        depthWrite: false,
      })
    );
    dustPoints.visible = activeProfile.enableAtmosphere;
    scene.add(dustPoints);

    // Window dynamic weather (rain streaks synced to Rain audio, sunlit clouds otherwise)
    const weatherRig = buildWindowWeatherRig();
    scene.add(weatherRig.group);

    // Pre-allocated zero-GC 3D celebration confetti burst
    const confettiRig = buildCelebrationConfetti(36);
    scene.add(confettiRig.mesh);
    let confettiAge = 99;
    const CONFETTI_DURATION = 2.2;

    // Hover map
    const hoverRings: Record<InteractiveOfficeZone, THREE.Mesh> = {
      shared_desk: sharedDesk.hoverRing,
      dev1_desk: dev1Desk.hoverRing,
      dev2_desk: dev2Desk.hoverRing,
      projects_board: projectsBoard.borderGlow,
      timeline_board: timelineBoard.borderGlow,
      todo_board: todoBoard.borderGlow,
    };

    const interactiveRoots = [
      sharedDesk.group,
      dev1Desk.group,
      dev2Desk.group,
      projectsBoard.group,
      timelineBoard.group,
      todoBoard.group,
    ];
    _raycaster.layers.set(1);

    let lastHoverCheck = 0;
    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 45) return;
      lastHoverCheck = now;
      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObjects(interactiveRoots, true);
      const firstHit = hits[0]?.object;
      const hitZone = (firstHit?.userData?.zoneId as InteractiveOfficeZone | undefined) ?? null;
      const stickyTitle = (firstHit?.userData?.stickyTitle as string | undefined) ?? null;
      const stickySnippet = (firstHit?.userData?.stickySnippet as string | undefined) ?? '';

      if (hitZone !== hoveredZoneRef.current) {
        hoveredZoneRef.current = hitZone;
        setHoveredZone(hitZone);
      }
      if (stickyTitle !== hoveredStickyTitleRef.current) {
        hoveredStickyTitleRef.current = stickyTitle;
        setHoveredSticky(stickyTitle ? { title: stickyTitle, snippet: stickySnippet } : null);
      }
      if (hitZone) {
        setTooltipPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
        renderer.domElement.style.cursor = 'pointer';
      } else {
        renderer.domElement.style.cursor = 'grab';
      }
    };

    let downX = 0;
    let downY = 0;
    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 6) return; // Ignore orbit drags
      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObjects(interactiveRoots, true);
      const hitZone = hits[0]?.object?.userData?.zoneId as InteractiveOfficeZone | undefined;
      if (hitZone) {
        onSelectZoneRef.current(hitZone);
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };

    // Battery-aware loop control (visibility pause, intersection pause, idle sleep, FPS cap)
    let frameId = 0;
    let disposed = false;
    let loopRunning = false;
    let pageVisible = typeof document !== 'undefined' ? !document.hidden : true;
    let canvasInView = true;
    const startMs = performance.now();
    let prevMs = startMs;
    let lastRenderMs = 0;
    let lastActivityMs = startMs;

    const wakeRenderer = () => {
      if (disposed) return;
      lastActivityMs = performance.now();
      if (!loopRunning && pageVisible && canvasInView) {
        prevMs = performance.now();
        loopRunning = true;
        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = requestAnimationFrame(tick);
        }
      }
    };

    const onControlStart = () => {
      transitionActive = false;
      wakeRenderer();
    };
    const onControlChange = () => {
      wakeRenderer();
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', onControlChange);

    const onPointerDownWake = (e: PointerEvent) => {
      onPointerDown(e);
      wakeRenderer();
    };

    const onPointerMoveWake = (e: PointerEvent) => {
      onPointerMove(e);
      if (e.pointerType !== 'touch') wakeRenderer();
    };

    const onWheelWake = () => wakeRenderer();

    renderer.domElement.addEventListener('pointermove', onPointerMoveWake);
    renderer.domElement.addEventListener('pointerdown', onPointerDownWake);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheelWake, { passive: true });
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const onVisibilityChange = () => {
      pageVisible = !document.hidden;
      if (pageVisible) {
        wakeRenderer();
      } else {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        loopRunning = false;
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        canvasInView = Boolean(entries[0]?.isIntersecting);
        if (canvasInView) {
          wakeRenderer();
        } else {
          cancelAnimationFrame(frameId);
          clearTimeout(frameId);
          loopRunning = false;
        }
      },
      { threshold: 0.05 }
    );
    intersectionObserver.observe(container);

    const onResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 300);
      const h = Math.max(container.clientHeight, 340);
      const nextAspect = w / h;
      const nextPose = computeResponsiveCameraPose(
        OFFICE_CAMERA_PRESETS[activePresetRef.current],
        nextAspect,
        activePresetRef.current
      );
      camera.fov = Math.max(24, Math.min(72, nextPose.fov + customizationRef.current.fovOffset));
      camera.aspect = nextAspect;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (!transitionActive) {
        _targetPos.set(...nextPose.position);
        _targetLook.set(...nextPose.target);
        camera.position.set(...nextPose.position);
        controls.target.set(...nextPose.target);
        controls.update();
      }
      renderer.render(scene, camera);
      wakeRenderer();
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);

    const flyToPreset = (presetId: OfficeHotspotId) => {
      const p = OFFICE_CAMERA_PRESETS[presetId];
      const pose = computeResponsiveCameraPose(p, camera.aspect, presetId);
      const targetFov = Math.max(24, Math.min(72, pose.fov + customizationRef.current.fovOffset));
      if (Math.abs(camera.fov - targetFov) > 0.2) {
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
      }
      _targetPos.set(...pose.position);
      _targetLook.set(...pose.target);
      transitionActive = true;
      wakeRenderer();
    };

    const flyToCustomPose = (
      pos: [number, number, number],
      target: [number, number, number]
    ) => {
      _targetPos.set(...pos);
      _targetLook.set(...target);
      transitionActive = true;
      wakeRenderer();
    };

    const captureCameraPose = (): {
      position: [number, number, number];
      target: [number, number, number];
    } => ({
      position: [
        Number(camera.position.x.toFixed(2)),
        Number(camera.position.y.toFixed(2)),
        Number(camera.position.z.toFixed(2)),
      ],
      target: [
        Number(controls.target.x.toFixed(2)),
        Number(controls.target.y.toFixed(2)),
        Number(controls.target.z.toFixed(2)),
      ],
    });

    const launchPaperPlane = (toZone: InteractiveOfficeZone) => {
      const targetAnchor = ZONE_ANCHORS[toZone];
      if (toZone === 'shared_desk') {
        _planeStart.set(-4.3, 1.5, 0.35);
      } else {
        _planeStart.set(0, 1.45, 0.4);
      }
      _planeEnd.set(targetAnchor[0], targetAnchor[1] - 0.45, targetAnchor[2] + 0.35);
      planeFlightT = 0;
      paperPlane.visible = true;
      wakeRenderer();
    };

    const triggerConfetti = () => {
      confettiAge = 0;
      for (let i = 0; i < confettiRig.count; i++) {
        const angle = (i / confettiRig.count) * Math.PI * 2 + Math.random() * 0.4;
        const speed = 1.2 + Math.random() * 2.1;
        confettiRig.positions[i * 3] = (Math.random() - 0.5) * 0.6;
        confettiRig.positions[i * 3 + 1] = 1.28 + Math.random() * 0.35;
        confettiRig.positions[i * 3 + 2] = 0.35 + (Math.random() - 0.5) * 0.45;
        confettiRig.velocities[i * 3] = Math.cos(angle) * speed;
        confettiRig.velocities[i * 3 + 1] = 2.6 + Math.random() * 2.1;
        confettiRig.velocities[i * 3 + 2] = Math.sin(angle) * speed;
        confettiRig.rotations[i * 3] = Math.random() * Math.PI;
        confettiRig.rotations[i * 3 + 1] = Math.random() * Math.PI;
        confettiRig.rotations[i * 3 + 2] = Math.random() * Math.PI;
        confettiRig.rotSpeeds[i * 3] = (Math.random() - 0.5) * 9;
        confettiRig.rotSpeeds[i * 3 + 1] = (Math.random() - 0.5) * 9;
        confettiRig.rotSpeeds[i * 3 + 2] = (Math.random() - 0.5) * 9;
      }
      confettiRig.mesh.visible = true;
      wakeRenderer();
    };

    const setWalkthroughMode = (enabled: boolean) => {
      if (enabled) {
        controls.minDistance = 0.45;
        controls.maxDistance = 4.2;
        controls.minPolarAngle = 0.72;
        controls.maxPolarAngle = Math.PI * 0.62;
        controls.minAzimuthAngle = -Infinity;
        controls.maxAzimuthAngle = Infinity;
        controls.autoRotate = false;
        _targetPos.set(0, 1.68, 4.35);
        _targetLook.set(0, 1.48, 0.4);
        transitionActive = true;
        wakeRenderer();
      } else {
        controls.minDistance = 4.0;
        controls.maxDistance = 24;
        controls.minPolarAngle = 0.35;
        controls.maxPolarAngle = Math.PI / 2 - 0.14;
        controls.minAzimuthAngle = -Math.PI * 0.42;
        controls.maxAzimuthAngle = Math.PI * 0.42;
        controls.autoRotate = !isSoftwareGl && customizationRef.current.autoOrbitSpeed > 0;
        flyToPreset('overview');
      }
    };

    const applyPowerMode = (mode: RenderPowerMode) => {
      const isNarrow = window.matchMedia('(max-width: 1023px)').matches;
      const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      activeProfile = computeOfficeRenderProfile({
        isMobile: isMobile || isNarrow,
        isSoftwareGl,
        devicePixelRatio: window.devicePixelRatio || 1,
        reducedMotion: prefersReduced,
        powerMode: mode,
      });
      renderer.setPixelRatio(activeProfile.maxPixelRatio);
      const showAtmo = activeProfile.enableAtmosphere && customizationRef.current.sunbeamsEnabled;
      sunbeamGroup.visible = showAtmo;
      dustPoints.visible = showAtmo;
      wakeRenderer();
    };

    sceneHandlesRef.current = {
      scene,
      camera,
      controls,
      renderer,
      isSoftwareGl,
      maxAniso,
      wallMat,
      baseboardMat,
      floorMat,
      rugMat,
      windowSkyMat,
      sunbeamMat,
      sunbeamGroup,
      dustPoints,
      rainLines: weatherRig.rainLines,
      snowPoints: weatherRig.snowPoints,
      cloudsGroup: weatherRig.cloudsGroup,
      cloudMat: weatherRig.cloudMat,
      pendantGroup: pendant.group,
      pendantBulbMat: pendant.bulbMat,
      wallClockGroup: wallClock.group,
      wallClockHourMat: wallClock.hourHandMat,
      wallClockMinuteMat: wallClock.minuteHandMat,
      wallClockCanvas,
      wallClockTex,
      weatherDisplayGroup: weatherDisplay.group,
      weatherBoardCanvas,
      weatherBoardTex,
      plantLeft,
      plantRight,
      credenzaGroup: credenza.group,
      studioCatGroup: studioCat.group,
      sharedTabletopMat: sharedDesk.tabletopMat,
      dev1TabletopMat: dev1Desk.tabletopMat,
      dev2TabletopMat: dev2Desk.tabletopMat,
      sharedLampGroup: sharedDesk.lampGroup,
      dev1LampGroup: dev1Desk.lampGroup,
      dev2LampGroup: dev2Desk.lampGroup,
      sharedCoffeeGroup: sharedDesk.coffeeGroup,
      dev1MugMesh: dev1Desk.mugMesh,
      dev2MugMesh: dev2Desk.mugMesh,
      sharedBlueprintGroup: sharedDesk.blueprintGroup,
      sharedSpeakerGroup: sharedDesk.speakerGroup,
      pomodoroBezelMat: sharedDesk.pomodoroBezelMat,
      pomodoroScreenMat: sharedDesk.pomodoroScreenMat,
      dev1PlantGroup: dev1Desk.plantGroup,
      dev2PlantGroup: dev2Desk.plantGroup,
      dev1SecondaryMonitor: dev1Desk.secondaryMonitorGroup,
      dev2SecondaryMonitor: dev2Desk.secondaryMonitorGroup,
      sharedNameplateMat: sharedDesk.nameplateMat,
      dev1NameplateMat: dev1Desk.nameplateMat,
      dev2NameplateMat: dev2Desk.nameplateMat,
      hemi,
      keyLight,
      fillLight,
      rimLight,
      sharedLamp: sharedDesk.lampLight,
      dev1Lamp: dev1Desk.lampLight,
      dev2Lamp: dev2Desk.lampLight,
      projectsCanvas,
      projectsTex,
      timelineCanvas,
      timelineTex,
      todoCanvas,
      todoTex,
      blueprintCanvas,
      blueprintTex,
      pomodoroCanvas,
      pomodoroTex,
      projectCardCanvas,
      projectCardTex,
      sharedStickyGroup: sharedDesk.stickyGroup,
      flyToPreset,
      flyToCustomPose,
      captureCameraPose,
      launchPaperPlane,
      triggerConfetti,
      setWalkthroughMode,
      wakeRenderer,
      applyPowerMode,
      disposeTextures: (list) => list.forEach((t) => t.dispose()),
    };

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl.fenceSync) {
        frameId = window.setTimeout(cb, 85);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 85);
        }
      };
      frameId = window.setTimeout(poll, 6);
    }

    function tick() {
      if (disposed || !pageVisible || !canvasInView) {
        loopRunning = false;
        return;
      }

      const nowMs = performance.now();

      // Throttle frame rate in Eco mode (30 FPS active cap) to reduce mobile GPU heat & battery draw
      const minFrameMs = 1000 / activeProfile.activeFpsCap;
      if (!isSoftwareGl && nowMs - lastRenderMs < minFrameMs - 1) {
        frameId = requestAnimationFrame(tick);
        return;
      }
      lastRenderMs = nowMs;

      const dt = Math.min((nowMs - prevMs) * 0.001, 0.08);
      prevMs = nowMs;
      const t = (nowMs - startMs) * 0.001;

      if (transitionActive) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetPos.x, 4.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetPos.y, 4.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetPos.z, 4.5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLook.x, 4.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLook.y, 4.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLook.z, 4.5, dt);
        if (
          camera.position.distanceTo(_targetPos) < 0.06 &&
          controls.target.distanceTo(_targetLook) < 0.06
        ) {
          transitionActive = false;
        }
      }

      // Keyboard WASD eye-level studio walkthrough (slide collision around desks & walls)
      const wk = walkKeysRef.current;
      const walkingNow =
        walkModeRef.current && (wk.forward || wk.backward || wk.left || wk.right);
      if (walkingNow) {
        transitionActive = false;
        _walkPos.x = camera.position.x;
        _walkPos.y = 1.68;
        _walkPos.z = camera.position.z;
        _walkLook.x = controls.target.x;
        _walkLook.y = controls.target.y;
        _walkLook.z = controls.target.z;
        const step = stepWalkthroughPosition(_walkPos, _walkLook, wk, dt);
        camera.position.set(step.nextPos.x, step.nextPos.y, step.nextPos.z);
        controls.target.set(step.nextTarget.x, step.nextTarget.y, step.nextTarget.z);
        lastActivityMs = nowMs;
      }

      controls.update();

      // Living avatar status reactions (meeting turns toward center desk, focus speeds typing, break reclines)
      const dev1St = studioLiveRef.current?.presence.dev1.status ?? 'available';
      const dev2St = studioLiveRef.current?.presence.dev2.status ?? 'available';

      const dev1TargetRotY =
        dev1St === 'meeting' ? -0.45 + Math.sin(t * 1.1) * 0.08 : Math.sin(t * 0.65) * 0.1;
      const dev1TargetRotX = dev1St === 'focus' ? 0.08 : dev1St === 'break' ? -0.14 : 0;
      const dev1TypeFreq = dev1St === 'focus' ? 13.5 : dev1St === 'available' ? 9.5 : 0;
      dev1Desk.avatarGroup.position.y = 0.55 + Math.sin(t * (dev1St === 'focus' ? 2.6 : 2.0)) * 0.018;
      dev1Desk.avatarGroup.rotation.y = THREE.MathUtils.damp(
        dev1Desk.avatarGroup.rotation.y,
        dev1TargetRotY,
        6,
        dt
      );
      dev1Desk.avatarGroup.rotation.x = THREE.MathUtils.damp(
        dev1Desk.avatarGroup.rotation.x,
        dev1TargetRotX,
        6,
        dt
      );
      dev1Desk.leftHand.position.y =
        0.87 + (dev1TypeFreq > 0 ? Math.abs(Math.sin(t * dev1TypeFreq)) * 0.026 : 0);
      dev1Desk.rightHand.position.y =
        0.87 + (dev1TypeFreq > 0 ? Math.abs(Math.sin(t * dev1TypeFreq + 1.4)) * 0.026 : 0);

      const dev2TargetRotY =
        dev2St === 'meeting' ? 0.45 + Math.sin(t * 1.0 + 0.9) * 0.08 : Math.sin(t * 0.72 + 1.1) * 0.1;
      const dev2TargetRotX = dev2St === 'focus' ? 0.08 : dev2St === 'break' ? -0.14 : 0;
      const dev2TypeFreq = dev2St === 'focus' ? 12.8 : dev2St === 'available' ? 8.2 : 0;
      dev2Desk.avatarGroup.position.y = 0.55 + Math.sin(t * (dev2St === 'focus' ? 2.5 : 1.9) + 1.4) * 0.018;
      dev2Desk.avatarGroup.rotation.y = THREE.MathUtils.damp(
        dev2Desk.avatarGroup.rotation.y,
        dev2TargetRotY,
        6,
        dt
      );
      dev2Desk.avatarGroup.rotation.x = THREE.MathUtils.damp(
        dev2Desk.avatarGroup.rotation.x,
        dev2TargetRotX,
        6,
        dt
      );
      dev2Desk.leftHand.position.y =
        0.87 + (dev2TypeFreq > 0 ? Math.abs(Math.sin(t * dev2TypeFreq + 0.5)) * 0.024 : 0);
      dev2Desk.rightHand.position.y =
        0.87 + (dev2TypeFreq > 0 ? Math.abs(Math.sin(t * dev2TypeFreq + 2.1)) * 0.024 : 0);

      // Vinyl turntable spin, pendant lamp gentle pendulum, studio cat stretch/breathing/tail wag
      credenza.vinylPlatter.rotation.y = t * 1.65;
      pendant.group.rotation.z = Math.sin(t * 0.75) * 0.022;
      studioCat.body.scale.y = 0.72 + Math.sin(t * 1.8) * 0.048;
      studioCat.body.scale.x = 1.25 + Math.sin(t * 0.9) * 0.04;
      studioCat.tail.rotation.y = Math.sin(t * 2.6) * 0.34;
      studioCat.group.rotation.y = -0.85 + Math.sin(t * 0.45) * 0.06;

      // Floating active project summary card gentle bob above Ortak Masa
      sharedDesk.projectCardGroup.position.y = 1.56 + Math.sin(t * 1.65) * 0.032;
      sharedDesk.projectCardGroup.rotation.y = Math.sin(t * 0.6) * 0.03;

      // Dynamic window weather (live rain, falling snow, drifting clouds synced to Sakarya/Girne)
      if (weatherRig.rainLines.visible) {
        const rPos = weatherRig.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = weatherRig.rainPositions;
        for (let i = 0; i < weatherRig.rainCount; i++) {
          const dy = weatherRig.rainSpeeds[i] * dt;
          arr[i * 6 + 1] -= dy;
          arr[i * 6 + 4] -= dy;
          arr[i * 6 + 2] += dy * 0.14;
          arr[i * 6 + 5] += dy * 0.14;
          if (arr[i * 6 + 1] < 1.46) {
            const resetY = 4.24 + (i % 5) * 0.05;
            const resetZ = -2.55 + ((i * 0.6180339) % 1) * 4.85;
            const streakLen = 0.24 + (i % 4) * 0.03;
            arr[i * 6 + 1] = resetY;
            arr[i * 6 + 2] = resetZ;
            arr[i * 6 + 4] = resetY - streakLen;
            arr[i * 6 + 5] = resetZ + 0.06;
          }
        }
        rPos.needsUpdate = true;
      }
      if (weatherRig.snowPoints.visible) {
        const sPos = weatherRig.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
        const sArr = weatherRig.snowPositions;
        for (let i = 0; i < weatherRig.snowCount; i++) {
          sArr[i * 3 + 1] -= weatherRig.snowSpeeds[i] * dt;
          sArr[i * 3 + 2] += Math.sin(t * 1.4 + i) * 0.16 * dt;
          if (sArr[i * 3 + 1] < 1.44) {
            sArr[i * 3 + 1] = 4.22 + (i % 5) * 0.04;
            sArr[i * 3 + 2] = -2.55 + ((i * 0.6180339) % 1) * 4.85;
          }
        }
        sPos.needsUpdate = true;
      }
      if (weatherRig.cloudsGroup.visible) {
        for (const c of weatherRig.clouds) {
          c.mesh.position.z += c.speed * dt;
          if (c.mesh.position.z > 2.2) c.mesh.position.z = -2.3;
          c.mesh.position.y = c.baseY + Math.sin(t * 0.7 + c.baseY) * 0.04;
        }
      }

      // 3D celebration confetti burst (zero-GC InstancedMesh physics)
      if (confettiAge < CONFETTI_DURATION) {
        confettiAge += dt;
        const fade = confettiAge > CONFETTI_DURATION - 0.45
          ? Math.max(0.01, (CONFETTI_DURATION - confettiAge) / 0.45)
          : 1;
        for (let i = 0; i < confettiRig.count; i++) {
          confettiRig.velocities[i * 3 + 1] -= 4.2 * dt;
          confettiRig.positions[i * 3] += confettiRig.velocities[i * 3] * dt;
          confettiRig.positions[i * 3 + 1] = Math.max(
            0.05,
            confettiRig.positions[i * 3 + 1] + confettiRig.velocities[i * 3 + 1] * dt
          );
          confettiRig.positions[i * 3 + 2] += confettiRig.velocities[i * 3 + 2] * dt;
          confettiRig.rotations[i * 3] += confettiRig.rotSpeeds[i * 3] * dt;
          confettiRig.rotations[i * 3 + 1] += confettiRig.rotSpeeds[i * 3 + 1] * dt;
          confettiRig.rotations[i * 3 + 2] += confettiRig.rotSpeeds[i * 3 + 2] * dt;
          _confettiDummy.position.set(
            confettiRig.positions[i * 3],
            confettiRig.positions[i * 3 + 1],
            confettiRig.positions[i * 3 + 2]
          );
          _confettiDummy.rotation.set(
            confettiRig.rotations[i * 3],
            confettiRig.rotations[i * 3 + 1],
            confettiRig.rotations[i * 3 + 2]
          );
          _confettiDummy.scale.setScalar(fade);
          _confettiDummy.updateMatrix();
          confettiRig.mesh.setMatrixAt(i, _confettiDummy.matrix);
        }
        confettiRig.mesh.instanceMatrix.needsUpdate = true;
        if (confettiAge >= CONFETTI_DURATION) {
          confettiRig.mesh.visible = false;
        }
      }

      const foliageL = plantLeft.userData.foliage as THREE.Object3D | undefined;
      const foliageR = plantRight.userData.foliage as THREE.Object3D | undefined;
      if (foliageL) foliageL.rotation.z = Math.sin(t * 1.1) * 0.028;
      if (foliageR) foliageR.rotation.z = Math.sin(t * 1.0 + 1.8) * 0.028;

      // Coffee mug steam wisps
      for (const s of sharedDesk.steamParticles) {
        const phase = (t * 0.6 + (s.userData.phase as number)) % 2.4;
        const progress = phase / 2.4;
        s.position.y = 1.06 + progress * 0.52;
        s.position.x = -0.25 + Math.sin(t * 2.2 + phase * 3) * 0.035;
        s.scale.setScalar(0.7 + progress * 1.25);
        (s.material as THREE.MeshBasicMaterial).opacity = Math.sin(progress * Math.PI) * 0.25;
      }

      // Dust motes drift (only when atmosphere is enabled)
      if (dustPoints.visible) {
        const posAttr = dustGeo.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < dustCount; i++) {
          const seed = dustSeeds[i];
          posAttr.setY(i, posAttr.getY(i) + Math.sin(t * 0.6 + seed) * 0.0012);
          posAttr.setX(i, posAttr.getX(i) + Math.cos(t * 0.35 + seed) * 0.0008);
        }
        posAttr.needsUpdate = true;
      }

      // Real-time wall clock hands synced to Istanbul (Erkan) or Lefkosa/Nicosia (Yigit)
      const activeClockTz = STUDIO_CITY_BY_DEV[currentDevSlotRef.current].timezone;
      const clockParts = getZonedClockParts(new Date(), activeClockTz);
      wallClock.hourHand.rotation.z = clockParts.hourAngleRad;
      wallClock.minuteHand.rotation.z = clockParts.minuteAngleRad;
      wallClock.secondHand.rotation.z = clockParts.secondAngleRad;

      // Origami paper-plane parabolic glide when clicking zones
      if (planeFlightT < 1) {
        planeFlightT = Math.min(1, planeFlightT + dt * 1.15);
        const u = planeFlightT;
        const arcY = Math.sin(u * Math.PI) * 1.65;
        paperPlane.position.lerpVectors(_planeStart, _planeEnd, u);
        paperPlane.position.y += arcY;
        const nextU = Math.min(1, u + 0.04);
        _planeNext.lerpVectors(_planeStart, _planeEnd, nextU);
        _planeNext.y += Math.sin(nextU * Math.PI) * 1.65;
        paperPlane.lookAt(_planeNext);
        if (planeFlightT >= 1) {
          paperPlane.visible = false;
        }
      }

      // Hover & active glow damping + floating 3D focus beacon
      const activeZ = activeZoneRef.current;
      const hoveredZ = hoveredZoneRef.current;
      const focusedZ = hoveredZ ?? activeZ;
      (Object.keys(hoverRings) as InteractiveOfficeZone[]).forEach((zKey) => {
        const mesh = hoverRings[zKey];
        const targetOp = zKey === activeZ ? 0.65 : zKey === hoveredZ ? 0.42 : 0;
        const mat = mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = THREE.MathUtils.damp(mat.opacity, targetOp, 10, dt);
      });

      const beaconMat = focusBeacon.material as THREE.MeshStandardMaterial;
      if (focusedZ) {
        const anchor = ZONE_ANCHORS[focusedZ];
        focusBeacon.position.x = THREE.MathUtils.damp(focusBeacon.position.x, anchor[0], 9, dt);
        focusBeacon.position.y = THREE.MathUtils.damp(
          focusBeacon.position.y,
          anchor[1] + Math.sin(t * 3.2) * 0.12,
          9,
          dt
        );
        focusBeacon.position.z = THREE.MathUtils.damp(focusBeacon.position.z, anchor[2], 9, dt);
        focusBeacon.rotation.y = t * 1.8;
        beaconMat.opacity = THREE.MathUtils.damp(beaconMat.opacity, 0.92, 10, dt);
      } else {
        beaconMat.opacity = THREE.MathUtils.damp(beaconMat.opacity, 0, 10, dt);
      }

      // Gentle hover micro-lift on Ortak Masa sticky notes
      const stickyTargetY = hoveredZ === 'shared_desk' ? 0.945 : 0.895;
      sharedDesk.stickyGroup.position.y = THREE.MathUtils.damp(
        sharedDesk.stickyGroup.position.y,
        stickyTargetY,
        10,
        dt
      );

      renderer.render(scene, camera);

      // In Eco Battery Mode: automatically sleep at 0 FPS after idleSleepMs when no motion is active
      const isBusy =
        transitionActive ||
        planeFlightT < 1 ||
        confettiAge < CONFETTI_DURATION ||
        walkingNow ||
        weatherRig.rainLines.visible ||
        weatherRig.snowPoints.visible ||
        tourActiveRef.current ||
        (!isSoftwareGl && customizationRef.current.autoOrbitSpeed > 0) ||
        Boolean(hoveredZ);
      if (
        !isSoftwareGl &&
        activeProfile.pauseOnIdle &&
        !isBusy &&
        nowMs - lastActivityMs > activeProfile.idleSleepMs
      ) {
        loopRunning = false;
        return;
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    loopRunning = true;
    if (isSoftwareGl) {
      renderer.render(scene, camera);
      afterDraw(tick);
    } else {
      renderer.compile(scene, camera);
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      loopRunning = false;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', onPointerMoveWake);
      renderer.domElement.removeEventListener('pointerdown', onPointerDownWake);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheelWake);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      envTarget?.dispose();
      floorTex.dispose();
      rugTex.dispose();
      windowSkyTex.dispose();
      sunbeamTex.dispose();
      woodBumpTex.dispose();
      blueprintTex.dispose();
      pomodoroTex.dispose();
      projectCardTex.dispose();
      sharedPlateTex.dispose();
      dev1PlateTex.dispose();
      dev2PlateTex.dispose();
      codeTex.dispose();
      designTex.dispose();
      projectsTex.dispose();
      timelineTex.dispose();
      todoTex.dispose();
      wallClockTex.dispose();
      weatherBoardTex.dispose();
      shadowTex.dispose();
      dustTex.dispose();
      dustGeo.dispose();
      weatherRig.rainLines.geometry.dispose();
      (weatherRig.rainLines.material as THREE.Material).dispose();
      weatherRig.snowPoints.geometry.dispose();
      (weatherRig.snowPoints.material as THREE.Material).dispose();
      confettiRig.mesh.geometry.dispose();
      (confettiRig.mesh.material as THREE.Material).dispose();
      renderer.dispose();
      sceneHandlesRef.current = null;
    };
  }, []);

  // Reactive live updates for Theme, Customization, Weather, Timezone & Data textures (no WebGL tear-down!)
  useEffect(() => {
    const h = sceneHandlesRef.current;
    if (!h) return;
    const now = new Date();
    const env = resolveActiveStudioEnvironment(currentDevSlot, studioWeather, now);
    const effectiveCustom: OfficeCustomizationConfig =
      customization.lightingMood === 'auto'
        ? {
            ...customization,
            lightingMood:
              env.dayPhase === 'night'
                ? 'cozy_night'
                : env.dayPhase === 'dawn' || env.dayPhase === 'dusk'
                  ? 'golden_hour'
                  : 'daylight',
          }
        : customization;
    const mood = resolveOfficeLighting(settings.theme, effectiveCustom);
    const isDark = mood.isDarkVisual;

    h.scene.background = new THREE.Color(mood.background);
    if (h.scene.fog instanceof THREE.Fog) h.scene.fog.color.setHex(mood.fog);
    h.renderer.toneMappingExposure = mood.toneMappingExposure;
    h.wallMat.color.setHex(mood.wallColor);
    h.baseboardMat.color.setHex(mood.baseboardColor);

    h.hemi.color.setHex(mood.hemiSky);
    h.hemi.groundColor.setHex(mood.hemiGround);
    h.hemi.intensity = mood.hemiIntensity;
    h.keyLight.color.setHex(mood.keyColor);
    h.keyLight.intensity = mood.keyIntensity;
    h.fillLight.color.setHex(mood.fillColor);
    h.fillLight.intensity = mood.fillIntensity;
    h.rimLight.color.setHex(mood.rimColor);
    h.rimLight.intensity = mood.rimIntensity;
    const dev1Presence = studioLive?.presence.dev1;
    const dev2Presence = studioLive?.presence.dev2;
    const dev1Meta = PRESENCE_STATUS_META[dev1Presence?.status ?? 'available'];
    const dev2Meta = PRESENCE_STATUS_META[dev2Presence?.status ?? 'available'];

    h.sharedLamp.color.setHex(mood.lampColor);
    if (dev1Presence && dev1Presence.status !== 'available') {
      h.dev1Lamp.color.set(dev1Meta.lampHex);
    } else {
      h.dev1Lamp.color.setHex(mood.lampColor);
    }
    if (dev2Presence && dev2Presence.status !== 'available') {
      h.dev2Lamp.color.set(dev2Meta.lampHex);
    } else {
      h.dev2Lamp.color.setHex(mood.lampColor);
    }
    const acc = customization.accessories;
    h.sharedLamp.intensity = acc.deskLamps ? mood.lampIntensity : 0;
    h.dev1Lamp.intensity = acc.deskLamps ? mood.lampIntensity * 0.85 * dev1Meta.lampBoost : 0;
    h.dev2Lamp.intensity = acc.deskLamps ? mood.lampIntensity * 0.85 * dev2Meta.lampBoost : 0;
    h.pendantBulbMat.emissiveIntensity = acc.pendantLamp ? mood.pendantEmissiveIntensity : 0;

    // Desk tabletop material finish
    const finish = getDeskFinishMeta(customization.deskFinish);
    h.sharedTabletopMat.color.setHex(finish.sharedColor);
    h.sharedTabletopMat.roughness = finish.roughness;
    h.sharedTabletopMat.metalness = finish.metalness;
    h.dev1TabletopMat.color.setHex(finish.dev1Color);
    h.dev1TabletopMat.roughness = finish.roughness;
    h.dev1TabletopMat.metalness = finish.metalness;
    h.dev2TabletopMat.color.setHex(finish.dev2Color);
    h.dev2TabletopMat.roughness = finish.roughness;
    h.dev2TabletopMat.metalness = finish.metalness;

    // Live desk & studio accessory visibility
    h.sharedLampGroup.visible = acc.deskLamps;
    h.dev1LampGroup.visible = acc.deskLamps;
    h.dev2LampGroup.visible = acc.deskLamps;
    h.sharedCoffeeGroup.visible = acc.coffeeMugs;
    h.dev1MugMesh.visible = acc.coffeeMugs;
    h.dev2MugMesh.visible = acc.coffeeMugs;
    h.sharedBlueprintGroup.visible = acc.blueprintRoll;
    h.sharedSpeakerGroup.visible = acc.deskSpeaker;
    h.plantLeft.visible = acc.studioPlants;
    h.plantRight.visible = acc.studioPlants;
    h.dev1PlantGroup.visible = acc.studioPlants;
    h.dev2PlantGroup.visible = acc.studioPlants;
    h.credenzaGroup.visible = acc.bookshelfVinyl;
    h.studioCatGroup.visible = acc.studioCat;
    h.pendantGroup.visible = acc.pendantLamp;
    h.wallClockGroup.visible = acc.wallClock;
    h.dev1SecondaryMonitor.visible = acc.dualMonitors;
    h.dev2SecondaryMonitor.visible = acc.dualMonitors;

    // Camera FOV & gentle studio auto-orbit
    const basePose = computeResponsiveCameraPose(
      OFFICE_CAMERA_PRESETS[activePresetRef.current],
      h.camera.aspect,
      activePresetRef.current
    );
    const nextFov = Math.max(24, Math.min(72, basePose.fov + customization.fovOffset));
    if (Math.abs(h.camera.fov - nextFov) > 0.15) {
      h.camera.fov = nextFov;
      h.camera.updateProjectionMatrix();
    }
    h.controls.autoRotate = !h.isSoftwareGl && customization.autoOrbitSpeed > 0;
    h.controls.autoRotateSpeed = customization.autoOrbitSpeed;

    // Atmosphere & sunbeams toggle
    const showAtmo = customization.sunbeamsEnabled && powerModeRef.current === 'smooth';
    h.sunbeamGroup.visible = showAtmo;
    h.dustPoints.visible = showAtmo;

    const oldFloor = h.floorMat.map;
    h.floorMat.map = createWoodFloorTexture(isDark, h.maxAniso);
    h.floorMat.needsUpdate = true;
    oldFloor?.dispose();

    const oldRug = h.rugMat.map;
    h.rugMat.map = createRugTexture(isDark, h.maxAniso);
    h.rugMat.needsUpdate = true;
    oldRug?.dispose();

    const oldSky = h.windowSkyMat.map;
    h.windowSkyMat.map = createWindowSkyTexture(env.dayPhase, env.activeWeather.category, h.maxAniso);
    h.windowSkyMat.needsUpdate = true;
    oldSky?.dispose();

    const isHeavyOvercast =
      env.activeWeather.category === 'rain' ||
      env.activeWeather.category === 'storm' ||
      env.activeWeather.category === 'fog' ||
      env.activeWeather.category === 'cloudy' ||
      env.activeWeather.category === 'snow';
    const oldBeam = h.sunbeamMat.map;
    h.sunbeamMat.map = createSunbeamTexture(env.dayPhase);
    h.sunbeamMat.opacity = isHeavyOvercast ? mood.sunbeamOpacity * 0.22 : mood.sunbeamOpacity;
    h.sunbeamMat.needsUpdate = true;
    oldBeam?.dispose();

    const sharedBadgeText = studioLive?.focus.running ? 'ORTAK MASA · ODAK' : 'ORTAK MASA';
    const sharedAccentHex = studioLive?.focus.running ? '#c2593f' : '#e4a672';
    const oldSharedPlate = h.sharedNameplateMat.map;
    h.sharedNameplateMat.map = createNameplateTexture(
      sharedBadgeText,
      sharedAccentHex,
      isDark,
      h.maxAniso
    );
    h.sharedNameplateMat.needsUpdate = true;
    oldSharedPlate?.dispose();

    const dev1BadgeText = formatPresenceDeskBadge(
      settings.dev1Name,
      dev1Presence?.status,
      dev1Presence?.online
    );
    const dev1AccentHex =
      dev1Presence && dev1Presence.status !== 'available' ? dev1Meta.dotColor : '#9a5438';
    const oldDev1Plate = h.dev1NameplateMat.map;
    h.dev1NameplateMat.map = createNameplateTexture(
      dev1BadgeText,
      dev1AccentHex,
      isDark,
      h.maxAniso
    );
    h.dev1NameplateMat.needsUpdate = true;
    oldDev1Plate?.dispose();

    const dev2BadgeText = formatPresenceDeskBadge(
      settings.dev2Name,
      dev2Presence?.status,
      dev2Presence?.online
    );
    const dev2AccentHex =
      dev2Presence && dev2Presence.status !== 'available' ? dev2Meta.dotColor : '#5f8d68';
    const oldDev2Plate = h.dev2NameplateMat.map;
    h.dev2NameplateMat.map = createNameplateTexture(
      dev2BadgeText,
      dev2AccentHex,
      isDark,
      h.maxAniso
    );
    h.dev2NameplateMat.needsUpdate = true;
    oldDev2Plate?.dispose();

    drawProjectsBoardCanvas(h.projectsCanvas, projects, isDark);
    h.projectsTex.needsUpdate = true;

    drawTimelineBoardCanvas(h.timelineCanvas, projects, isDark);
    h.timelineTex.needsUpdate = true;

    drawTodoBoardCanvas(h.todoCanvas, projects, reminders, isDark);
    h.todoTex.needsUpdate = true;

    // Live Diagram Blueprint Mat on Ortak Masa
    drawDiagramBlueprintCanvas(h.blueprintCanvas, diagrams[0] ?? null, isDark);
    h.blueprintTex.needsUpdate = true;

    // Floating Active Project Summary Card above Ortak Masa
    const featuredProject = projects.find((p) => p.status === 'active') ?? projects[0] ?? null;
    drawFloatingProjectCardCanvas(h.projectCardCanvas, featuredProject, isDark);
    h.projectCardTex.needsUpdate = true;

    // Readable 3D Sticky Notes on Ortak Masa
    const looseSharedNotes = notes.filter((n) => n.projectId === null && n.scope !== 'personal');
    syncSharedDeskStickies(h.sharedStickyGroup, looseSharedNotes, h.maxAniso);

    // Update zoned analog wall clock dial, hands contrast & dual-city Sakarya/Girne weather display
    drawWallClockFaceCanvas(
      h.wallClockCanvas,
      env.cityMeta.clockCityLabel,
      env.clock.formattedHHMM,
      env.isNight
    );
    h.wallClockTex.needsUpdate = true;
    h.wallClockHourMat.color.setHex(env.isNight ? 0xf8fafc : 0x141b30);
    h.wallClockMinuteMat.color.setHex(env.isNight ? 0xe2e8f0 : 0x24304f);

    drawWallWeatherBoardCanvas(h.weatherBoardCanvas, studioWeather, currentDevSlot, now);
    h.weatherBoardTex.needsUpdate = true;

    // Outside window weather simulation (live Sakarya for Erkan, Girne for Yigit, plus Rain soundscape)
    const wCat = env.activeWeather.category;
    const isRaining = activeAmbientSound === 'rain' || wCat === 'rain' || wCat === 'storm';
    const isSnowing = !isRaining && wCat === 'snow';
    const showClouds = wCat !== 'clear';

    h.rainLines.visible = isRaining;
    h.snowPoints.visible = isSnowing;
    h.cloudsGroup.visible = showClouds;

    // Tint 3D drifting clouds according to real time-of-day & weather
    if (env.isNight) {
      h.cloudMat.color.setHex(isRaining ? 0x3b465e : 0x566487);
      h.cloudMat.opacity = isRaining ? 0.68 : 0.45;
    } else if (env.dayPhase === 'dawn' || env.dayPhase === 'dusk') {
      h.cloudMat.color.setHex(isRaining ? 0x7b7585 : 0xffd2b3);
      h.cloudMat.opacity = 0.68;
    } else if (wCat === 'storm') {
      h.cloudMat.color.setHex(0x526072);
      h.cloudMat.opacity = 0.82;
    } else if (isRaining || wCat === 'cloudy' || wCat === 'fog') {
      h.cloudMat.color.setHex(0xc8d2de);
      h.cloudMat.opacity = 0.78;
    } else {
      h.cloudMat.color.setHex(0xfffaf0);
      h.cloudMat.opacity = 0.64;
    }

    h.wakeRenderer();

    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (cancelled) return;
        drawProjectsBoardCanvas(h.projectsCanvas, projects, isDark);
        h.projectsTex.needsUpdate = true;
        drawTimelineBoardCanvas(h.timelineCanvas, projects, isDark);
        h.timelineTex.needsUpdate = true;
        drawTodoBoardCanvas(h.todoCanvas, projects, reminders, isDark);
        h.todoTex.needsUpdate = true;
        drawWallClockFaceCanvas(
          h.wallClockCanvas,
          env.cityMeta.clockCityLabel,
          env.clock.formattedHHMM,
          env.isNight
        );
        h.wallClockTex.needsUpdate = true;
        drawWallWeatherBoardCanvas(h.weatherBoardCanvas, studioWeather, currentDevSlot, new Date());
        h.weatherBoardTex.needsUpdate = true;
        h.wakeRenderer();
      });
    }
    return () => {
      cancelled = true;
    };
  }, [
    settings.theme,
    settings.dev1Name,
    settings.dev2Name,
    currentDevSlot,
    studioWeather,
    clockMinuteTick,
    projects,
    notes,
    diagrams,
    reminders,
    customization,
    studioLive,
    activeAmbientSound,
  ]);

  // 1Hz live update for 3D Pomodoro Desk Clock OLED face & terracotta glow
  useEffect(() => {
    const updateClockFace = () => {
      const h = sceneHandlesRef.current;
      if (!h) return;
      const mood = resolveOfficeLighting(settings.theme, customization);
      const focus = studioLive?.focus;
      const rem = focus ? computeFocusRemainingSec(focus, Date.now()) : 25 * 60;
      const label = focus ? FOCUS_MODE_PRESETS[focus.mode].label : 'Odak 25 dk';
      const running = Boolean(focus?.running);
      drawDeskPomodoroCanvas(h.pomodoroCanvas, formatTimerClock(rem), label, running, mood.isDarkVisual);
      h.pomodoroTex.needsUpdate = true;
      h.pomodoroBezelMat.color.setHex(running ? 0xc2593f : 0xd8a85c);
      h.pomodoroScreenMat.emissiveIntensity = running ? 0.95 : 0.65;
      h.wakeRenderer();
    };

    updateClockFace();
    if (!studioLive?.focus.running) return;
    const id = window.setInterval(updateClockFace, 1000);
    return () => window.clearInterval(id);
  }, [studioLive?.focus, settings.theme, customization]);

  // Trigger 3D celebration confetti whenever a stage, reminder, or Pomodoro finishes
  useEffect(() => {
    if (celebrationSeq > 0) {
      sceneHandlesRef.current?.triggerConfetti();
    }
  }, [celebrationSeq]);

  if (webglFailed) {
    return (
      <div className="pro-card p-10 text-center space-y-4">
        <p className="text-sm text-[var(--muted)]">
          Bu tarayıcıda 3D Ofis Görünümü başlatılamadı. Klasik Ortak Masa görünümüyle devam edebilirsiniz.
        </p>
        <button type="button" onClick={onSwitchToClassic} className="pro-btn pro-btn-primary">
          <LayoutGrid className="h-4 w-4" aria-hidden="true" />
          <span>Klasik Görünüme Geç</span>
        </button>
      </div>
    );
  }

  const hoveredMeta = hoveredZone ? stats[hoveredZone] : null;
  const dockButtons: OfficeHotspotId[] = [
    'overview',
    'shared_desk',
    'dev1_desk',
    'dev2_desk',
    'projects_board',
    'timeline_board',
    'todo_board',
  ];

  const getDockLabel = (id: OfficeHotspotId) => {
    if (id === 'dev1_desk') return shortDeskLabel(settings.dev1Name);
    if (id === 'dev2_desk') return shortDeskLabel(settings.dev2Name);
    return OFFICE_CAMERA_PRESETS[id].label;
  };

  return (
    <section
      aria-label="İnteraktif 3D Stüdyo Ofisi"
      className="relative w-full h-[calc(100dvh-148px-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] min-h-[380px] lg:h-[calc(100vh-148px)] lg:min-h-[540px] max-h-[820px] rounded-[20px] border border-[var(--line)] overflow-hidden bg-[var(--surface-2)]"
    >
      {/* Dedicated isolated WebGL canvas container (touch-none ensures smooth mobile orbit/pinch) */}
      <div ref={mountRef} className="w-full h-full touch-none" />

      {/* Minimal Top-Left Spec Badge (Zero Viewport Clutter) */}
      <div className="absolute top-3 left-3 sm:top-4 sm:left-4 z-10 flex items-center gap-2 sm:gap-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)]/95 px-2 py-1.5 sm:px-3 sm:py-2 shadow-sm max-w-[46%] sm:max-w-none">
        <NexusMark size={24} />
        <div className="leading-tight min-w-0">
          <div className="text-[10.5px] sm:text-[11px] font-mono font-semibold text-[var(--accent)] tracking-[0.06em] truncate">
            {isMobile ? 'NEXUS' : 'NEXUS STÜDYO'}
          </div>
          <div className="hidden sm:block text-xs text-[var(--muted)]">
            Masalara veya tahtalara dokunun
          </div>
        </div>
      </div>

      {/* Mobile Top-Right Quick Controls: Customize, Battery Mode & 2D Fallback */}
      {unreadDeskNoteCount > 0 && (
        <button
          type="button"
          onClick={() => {
            const ownDesk: InteractiveOfficeZone =
              currentDevSlot === 'dev2' ? 'dev2_desk' : 'dev1_desk';
            setTourActive(false);
            if (walkMode) toggleWalkMode(false);
            flyTo(ownDesk);
            onSelectZone(ownDesk);
          }}
          className="absolute top-3 left-3 z-20 inline-flex items-center gap-2 rounded-full border border-[var(--accent)]/60 bg-[var(--surface)]/95 px-3 py-1.5 text-xs font-semibold text-[var(--ink)] shadow-md hover:bg-[var(--surface-2)] transition-colors cursor-pointer"
        >
          <span className="h-2 w-2 rounded-full bg-[var(--accent)] animate-pulse" aria-hidden="true" />
          <span className="tabular-nums">{unreadDeskNoteCount} yeni masa notu</span>
        </button>
      )}

      {isMobile && (
        <div className="absolute top-3 right-3 z-10 flex items-center gap-1 rounded-[12px] border border-[var(--line)] bg-[var(--surface)]/95 p-1 shadow-sm">
          <button
            type="button"
            onClick={() => setCustomizeOpen(true)}
            aria-label="3D Ofisi Özelleştir"
            className="inline-flex items-center gap-1 rounded-[8px] px-2 py-1 text-[11px] font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] transition-colors"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            <span>Stüdyo</span>
          </button>
          <button
            type="button"
            onClick={togglePowerMode}
            aria-pressed={powerMode === 'eco'}
            className={`inline-flex items-center gap-1 rounded-[8px] px-2 py-1 text-[11px] font-medium transition-colors ${
              powerMode === 'eco'
                ? 'bg-[#5f8d68]/18 text-[#2f5d38] dark:text-[#98c8a0]'
                : 'text-[var(--ink-2)] hover:bg-[var(--surface-2)]'
            }`}
          >
            {powerMode === 'eco' ? (
              <BatteryCharging className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Zap className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            )}
            <span>{powerMode === 'eco' ? 'Eko Pil' : 'Akıcı'}</span>
          </button>
          <button
            type="button"
            onClick={onSwitchToClassic}
            className="inline-flex items-center gap-1 rounded-[8px] px-2 py-1 text-[11px] font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] transition-colors"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            <span>2D</span>
          </button>
        </div>
      )}

      {/* Hover Hotspot Tooltip (desktop hover only to avoid sticky tap tooltips on mobile) */}
      {!isMobile && hoveredMeta && (
        <div
          className="pointer-events-none absolute z-20 max-w-[260px] rounded-[10px] border border-[var(--line)] bg-[var(--surface)]/95 px-3 py-1.5 shadow-md"
          style={{
            left: Math.min(tooltipPos.x + 14, 900),
            top: Math.max(tooltipPos.y - 52, 12),
          }}
        >
          <div className="text-xs font-semibold text-[var(--ink)] truncate">
            {hoveredSticky ? hoveredSticky.title : hoveredMeta.title}
          </div>
          <div className="text-[11px] text-[var(--muted)] line-clamp-2">
            {hoveredSticky
              ? hoveredSticky.snippet || 'Ortak Masa yapışkan notu · Açmak için dokunun'
              : (hoveredZone === 'dev1_desk' && currentDevSlot !== 'dev1') ||
                  (hoveredZone === 'dev2_desk' && currentDevSlot !== 'dev2')
                ? 'Not bırakmak için tıklayın'
                : hoveredMeta.subtitle}
          </div>
        </div>
      )}

      {/* Unified Collapsible Bottom Camera & View Dock */}
      <div className="absolute bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-1.5 max-w-[96%]">
        {walkMode && (
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--accent)]/60 bg-[var(--surface)]/95 px-3.5 py-1 text-[11px] font-medium text-[var(--ink)] shadow-sm">
            <span className="font-mono text-[var(--accent)] font-semibold">W A S D</span>
            <span>Yürü · Sürükle: Etrafa Bak · Shift: Hızlı</span>
            <button
              type="button"
              onClick={() => toggleWalkMode(false)}
              className="ml-1 rounded-md border border-[var(--line)] bg-[var(--bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--muted)] hover:text-[var(--ink)]"
            >
              ESC Çık
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          aria-expanded={!dockCollapsed}
          aria-label={dockCollapsed ? 'Kamera çubuğunu göster' : 'Kamera çubuğunu gizle'}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface)]/95 px-3 py-1 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--ink)] shadow-sm"
        >
          {dockCollapsed ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          <span>{dockCollapsed ? 'Kontrolleri Göster' : isMobile ? 'Gizle' : 'Gizle (H)'}</span>
        </button>

        {!dockCollapsed && (
          <div className="flex items-center gap-1 rounded-[14px] border border-[var(--line)] bg-[var(--surface)]/95 p-1 shadow-md overflow-x-auto no-scrollbar max-w-full">
            {dockButtons.map((id) => {
              const isSelected = !walkMode && activePreset === id;
              const isOverview = id === 'overview';
              return (
                <button
                  key={id}
                  type="button"
                  title={
                    (id === 'dev1_desk' && currentDevSlot !== 'dev1') ||
                    (id === 'dev2_desk' && currentDevSlot !== 'dev2')
                      ? `${getDockLabel(id)} — Not bırakmak için tıkla`
                      : undefined
                  }
                  onClick={() => {
                    setTourActive(false);
                    if (walkMode) toggleWalkMode(false);
                    if (isOverview) {
                      flyTo('overview');
                    } else {
                      flyTo(id);
                      onSelectZone(id);
                    }
                  }}
                  className={`relative inline-flex items-center gap-1 rounded-[10px] min-h-[36px] sm:min-h-0 px-3 sm:px-2 py-1.5 text-[12px] sm:text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors active:scale-[0.97] ${
                    isSelected
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--ink-2)] hover:bg-[var(--surface-2)]'
                  }`}
                >
                  {isOverview && <RotateCcw className="h-3.5 w-3.5 sm:h-3 sm:w-3" aria-hidden="true" />}
                  <span>{getDockLabel(id)}</span>
                  {unreadDeskNoteCount > 0 &&
                    ((id === 'dev1_desk' && currentDevSlot === 'dev1') ||
                      (id === 'dev2_desk' && currentDevSlot === 'dev2')) && (
                      <span
                        className="inline-flex items-center justify-center min-w-[16px] h-[16px] rounded-full bg-[var(--accent)] px-1 text-[9.5px] font-bold text-white tabular-nums leading-none"
                        aria-label={`${unreadDeskNoteCount} okunmamış not`}
                      >
                        {unreadDeskNoteCount}
                      </span>
                    )}
                </button>
              );
            })}

            <span className="h-4 w-px bg-[var(--line)] mx-0.5 shrink-0" aria-hidden="true" />

            {!isMobile && (
              <>
                <button
                  type="button"
                  onClick={() => toggleWalkMode()}
                  aria-pressed={walkMode}
                  title="Klavyeden W, A, S, D veya yön tuşlarıyla stüdyoda göz hizasında gezinin"
                  className={`inline-flex items-center gap-1 rounded-[9px] px-2 py-1.5 text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    walkMode
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--ink-2)] hover:bg-[var(--surface-2)]'
                  }`}
                >
                  <Footprints
                    className={`h-3.5 w-3.5 ${walkMode ? 'text-white' : 'text-[var(--accent)]'}`}
                    aria-hidden="true"
                  />
                  <span>{walkMode ? 'Geziniyor' : 'WASD'}</span>
                </button>

                <button
                  type="button"
                  onClick={togglePowerMode}
                  aria-pressed={powerMode === 'eco'}
                  title={
                    powerMode === 'eco'
                      ? 'Eko Pil Modu: Etkileşim yoksa 0 FPS uykuya geçer, düşük GPU tüketir'
                      : 'Akıcı Mod: Sürekli 60 FPS stüdyo animasyonları'
                  }
                  className={`inline-flex items-center gap-1 rounded-[9px] px-2 py-1.5 text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    powerMode === 'eco'
                      ? 'bg-[#5f8d68]/18 text-[#2f5d38] dark:text-[#98c8a0]'
                      : 'text-[var(--ink-2)] hover:bg-[var(--surface-2)]'
                  }`}
                >
                  {powerMode === 'eco' ? (
                    <BatteryCharging className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Zap className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                  )}
                  <span>{powerMode === 'eco' ? 'Eko' : 'Akıcı'}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                if (walkMode) toggleWalkMode(false);
                setTourActive((prev) => !prev);
                sceneHandlesRef.current?.wakeRenderer();
              }}
              aria-pressed={tourActive}
              className={`inline-flex items-center gap-1 rounded-[9px] px-2 py-1.5 text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                tourActive
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--ink-2)] hover:bg-[var(--surface-2)]'
              }`}
            >
              {tourActive ? (
                <Pause className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Play className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{tourActive ? 'Durdur' : 'Tur'}</span>
            </button>

            {onOpenMeetingMode && (
              <button
                type="button"
                onClick={onOpenMeetingMode}
                className="inline-flex items-center gap-1 rounded-[9px] px-2 py-1.5 text-[11.5px] font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0 transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                <span>Toplantı</span>
              </button>
            )}

            {!isMobile && (
              <>
                <button
                  type="button"
                  onClick={() => setCustomizeOpen(true)}
                  aria-haspopup="dialog"
                  aria-expanded={customizeOpen}
                  className={`inline-flex items-center gap-1 rounded-[9px] px-2 py-1.5 text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    customizeOpen
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--ink-2)] hover:bg-[var(--surface-2)]'
                  }`}
                >
                  <SlidersHorizontal
                    className={`h-3.5 w-3.5 ${customizeOpen ? 'text-white' : 'text-[var(--accent)]'}`}
                    aria-hidden="true"
                  />
                  <span>Özelleştir</span>
                </button>

                <button
                  type="button"
                  onClick={onSwitchToClassic}
                  className="inline-flex items-center gap-1 rounded-[9px] px-2 py-1.5 text-[11.5px] font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0 transition-colors"
                >
                  <LayoutGrid className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                  <span>Klasik</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <OfficeCustomizationModal
        open={customizeOpen}
        config={customization}
        activePreset={activePreset}
        dev1Name={settings.dev1Name}
        dev2Name={settings.dev2Name}
        onClose={() => setCustomizeOpen(false)}
        onChange={handleCustomizationChange}
        onReset={handleResetCustomization}
        onPreviewPreset={(id) => {
          setTourActive(false);
          flyTo(id);
        }}
        onPreviewCustomCamera={(cam) => {
          setTourActive(false);
          sceneHandlesRef.current?.flyToCustomPose(cam.position, cam.target);
        }}
        onCaptureCurrentCamera={handleCaptureCurrentCamera}
      />
    </section>
  );
};
