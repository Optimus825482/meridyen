import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, LayoutGrid, RotateCcw } from 'lucide-react';
import type {
  DiagramRecord,
  NoteRecord,
  ProjectRecord,
  ReminderRecord,
  WorkspaceSettings,
} from '../types';
import {
  computeOfficeHotspotStats,
  computeOfficeLightingPreset,
  OFFICE_CAMERA_PRESETS,
  type InteractiveOfficeZone,
  type OfficeHotspotId,
} from '../utils/officeSceneData';
import {
  createDustMoteTexture,
  createMonitorTexture,
  createRugTexture,
  createSoftShadowTexture,
  createWindowSkyTexture,
  createWoodFloorTexture,
  drawProjectsBoardCanvas,
  drawTimelineBoardCanvas,
  drawTodoBoardCanvas,
} from './office/officeTextures';
import {
  buildPersonalDesk,
  buildSharedDesk,
  buildStudioPlant,
  buildWallBoard,
  buildWallClock,
  syncSharedDeskStickies,
} from './office/officeModels';

interface OfficeScene3DProps {
  projects: ProjectRecord[];
  notes: NoteRecord[];
  diagrams: DiagramRecord[];
  reminders: ReminderRecord[];
  settings: WorkspaceSettings;
  activeZone: InteractiveOfficeZone | null;
  onSelectZone: (zone: InteractiveOfficeZone) => void;
  onSwitchToClassic: () => void;
}

const _pointer = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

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
  activeZone,
  onSelectZone,
  onSwitchToClassic,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [hoveredZone, setHoveredZone] = useState<InteractiveOfficeZone | null>(null);
  const [activePreset, setActivePreset] = useState<OfficeHotspotId>('overview');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const onSelectZoneRef = useRef(onSelectZone);
  onSelectZoneRef.current = onSelectZone;

  const hoveredZoneRef = useRef<InteractiveOfficeZone | null>(null);
  hoveredZoneRef.current = hoveredZone;

  const activeZoneRef = useRef<InteractiveOfficeZone | null>(activeZone);
  activeZoneRef.current = activeZone;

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

  // Refs to live-update scene textures/lighting/stickies without rebuilding renderer
  const sceneHandlesRef = useRef<{
    scene: THREE.Scene;
    renderer: THREE.WebGLRenderer;
    maxAniso: number;
    wallMat: THREE.MeshStandardMaterial;
    baseboardMat: THREE.MeshStandardMaterial;
    floorMat: THREE.MeshStandardMaterial;
    rugMat: THREE.MeshStandardMaterial;
    windowSkyMat: THREE.MeshBasicMaterial;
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
    sharedStickyGroup: THREE.Group;
    flyToPreset: (presetId: OfficeHotspotId) => void;
    disposeTextures: (list: THREE.Texture[]) => void;
  } | null>(null);

  const flyTo = (presetId: OfficeHotspotId) => {
    setActivePreset(presetId);
    sceneHandlesRef.current?.flyToPreset(presetId);
  };

  // Sync camera preset when activeZone changes externally (e.g. closed drawer)
  useEffect(() => {
    if (activeZone) {
      flyTo(activeZone);
    } else {
      flyTo('overview');
    }
  }, [activeZone]);

  // Keyboard shortcut 'H' to collapse/expand bottom dock
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (e.key.toLowerCase() === 'h') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Main Three.js initialization (runs once)
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 360);
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = settings.theme === 'dark' ? 1.04 : 0.92;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const scene = new THREE.Scene();
    const initialMood = computeOfficeLightingPreset(settings.theme);
    scene.background = new THREE.Color(initialMood.background);
    scene.fog = new THREE.Fog(initialMood.fog, 16, 36);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 80);
    camera.position.set(...OFFICE_CAMERA_PRESETS.overview.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...OFFICE_CAMERA_PRESETS.overview.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 4.2;
    controls.maxDistance = 20;
    controls.minPolarAngle = 0.35;
    controls.maxPolarAngle = Math.PI / 2 - 0.14;
    controls.minAzimuthAngle = -Math.PI * 0.42;
    controls.maxAzimuthAngle = Math.PI * 0.42;
    controls.update();

    let transitionActive = false;
    _targetPos.set(...OFFICE_CAMERA_PRESETS.overview.position);
    _targetLook.set(...OFFICE_CAMERA_PRESETS.overview.target);

    const onControlStart = () => {
      transitionActive = false;
    };
    controls.addEventListener('start', onControlStart);

    // Lighting rig (balanced warm/cool contrast)
    const hemi = new THREE.HemisphereLight(
      initialMood.hemiSky,
      initialMood.hemiGround,
      initialMood.hemiIntensity
    );
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(initialMood.keyColor, initialMood.keyIntensity);
    keyLight.position.set(8.5, 11.5, 7.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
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

    const windowSkyTex = createWindowSkyTexture(isDark, maxAniso);
    const windowSkyMat = new THREE.MeshBasicMaterial({ map: windowSkyTex });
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

    // Soft studio shadows texture
    const shadowTex = createSoftShadowTexture();

    // Central shared desk ("Ortak Masa")
    const sharedDesk = buildSharedDesk(shadowTex);
    sharedDesk.group.position.set(0, 0, 0.4);
    scene.add(sharedDesk.group);
    syncSharedDeskStickies(
      sharedDesk.stickyGroup,
      notes.filter((n) => n.projectId === null && n.scope !== 'personal').length +
        diagrams.filter((d) => d.projectId === null).length
    );

    // Personal desks (Erkan left, Deniz right)
    const codeTex = createMonitorTexture('code', isDark, maxAniso);
    const designTex = createMonitorTexture('design', isDark, maxAniso);

    const dev1Desk = buildPersonalDesk({
      zoneId: 'dev1_desk',
      woodColor: 0xb9855a,
      shirtColor: 0x3b4d7a,
      accentColor: 0x9a5438,
      monitorTexture: codeTex,
      shadowTex,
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
      shadowTex,
      facingAngle: -0.34,
    });
    dev2Desk.group.position.set(4.65, 0, 0.35);
    scene.add(dev2Desk.group);

    // Wall boards (Projects Left, Timeline Center, To-Do Right)
    const projectsCanvas = document.createElement('canvas');
    projectsCanvas.width = 640;
    projectsCanvas.height = 460;
    drawProjectsBoardCanvas(projectsCanvas, projects, isDark);
    const projectsTex = new THREE.CanvasTexture(projectsCanvas);
    projectsTex.colorSpace = THREE.SRGBColorSpace;
    projectsTex.anisotropy = maxAniso;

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
    timelineCanvas.width = 760;
    timelineCanvas.height = 460;
    drawTimelineBoardCanvas(timelineCanvas, projects, isDark);
    const timelineTex = new THREE.CanvasTexture(timelineCanvas);
    timelineTex.colorSpace = THREE.SRGBColorSpace;
    timelineTex.anisotropy = maxAniso;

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
    todoCanvas.width = 640;
    todoCanvas.height = 460;
    drawTodoBoardCanvas(todoCanvas, projects, reminders, isDark);
    const todoTex = new THREE.CanvasTexture(todoCanvas);
    todoTex.colorSpace = THREE.SRGBColorSpace;
    todoTex.anisotropy = maxAniso;

    const todoBoard = buildWallBoard({
      zoneId: 'todo_board',
      width: 3.55,
      height: 2.55,
      frameColor: 0x9a5438,
      texture: todoTex,
    });
    todoBoard.group.position.set(4.15, 2.75, -4.82);
    scene.add(todoBoard.group);

    // Animated wall clock on left wall
    const wallClock = buildWallClock();
    wallClock.group.rotation.y = Math.PI / 2;
    wallClock.group.position.set(-7.44, 3.25, -0.5);
    scene.add(wallClock.group);

    // Decorative studio plants
    const plantLeft = buildStudioPlant(1.08);
    plantLeft.position.set(-6.55, 0, -3.95);
    scene.add(plantLeft);
    const plantRight = buildStudioPlant(0.95);
    plantRight.position.set(6.5, 0, -3.95);
    scene.add(plantRight);

    // Drifting sunlight dust motes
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
    scene.add(dustPoints);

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
      const hitZone = (hits[0]?.object?.userData?.zoneId as InteractiveOfficeZone | undefined) ?? null;
      if (hitZone !== hoveredZoneRef.current) {
        hoveredZoneRef.current = hitZone;
        setHoveredZone(hitZone);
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

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const onResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 360);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);

    const flyToPreset = (presetId: OfficeHotspotId) => {
      const p = OFFICE_CAMERA_PRESETS[presetId];
      _targetPos.set(...p.position);
      _targetLook.set(...p.target);
      transitionActive = true;
    };

    sceneHandlesRef.current = {
      scene,
      renderer,
      maxAniso,
      wallMat,
      baseboardMat,
      floorMat,
      rugMat,
      windowSkyMat,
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
      sharedStickyGroup: sharedDesk.stickyGroup,
      flyToPreset,
      disposeTextures: (list) => list.forEach((t) => t.dispose()),
    };

    let frameId = 0;
    let disposed = false;
    const startMs = performance.now();
    let prevMs = startMs;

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
      if (disposed) return;
      const nowMs = performance.now();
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

      controls.update();

      // Gentle alive studio animations
      dev1Desk.avatarGroup.position.y = 0.55 + Math.sin(t * 2.1) * 0.018;
      dev1Desk.avatarGroup.rotation.y = Math.sin(t * 0.65) * 0.08;
      dev2Desk.avatarGroup.position.y = 0.55 + Math.sin(t * 1.9 + 1.4) * 0.018;
      dev2Desk.avatarGroup.rotation.y = Math.sin(t * 0.72 + 1.1) * 0.08;

      const foliageL = plantLeft.userData.foliage as THREE.Object3D | undefined;
      const foliageR = plantRight.userData.foliage as THREE.Object3D | undefined;
      if (foliageL) foliageL.rotation.z = Math.sin(t * 1.1) * 0.025;
      if (foliageR) foliageR.rotation.z = Math.sin(t * 1.0 + 1.8) * 0.025;

      // Coffee mug steam wisps
      for (const s of sharedDesk.steamParticles) {
        const phase = (t * 0.6 + (s.userData.phase as number)) % 2.4;
        const progress = phase / 2.4;
        s.position.y = 1.06 + progress * 0.52;
        s.position.x = -0.25 + Math.sin(t * 2.2 + phase * 3) * 0.035;
        s.scale.setScalar(0.7 + progress * 1.25);
        (s.material as THREE.MeshBasicMaterial).opacity = Math.sin(progress * Math.PI) * 0.25;
      }

      // Dust motes drift
      const posAttr = dustGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < dustCount; i++) {
        const seed = dustSeeds[i];
        posAttr.setY(i, posAttr.getY(i) + Math.sin(t * 0.6 + seed) * 0.0012);
        posAttr.setX(i, posAttr.getX(i) + Math.cos(t * 0.35 + seed) * 0.0008);
      }
      posAttr.needsUpdate = true;

      // Wall clock real-time stylized sweep
      wallClock.minuteHand.rotation.z = -(t * 0.04) - 0.8;
      wallClock.hourHand.rotation.z = -(t * 0.004) - 1.9;

      // Hover & active glow damping
      const activeZ = activeZoneRef.current;
      const hoveredZ = hoveredZoneRef.current;
      (Object.keys(hoverRings) as InteractiveOfficeZone[]).forEach((zKey) => {
        const mesh = hoverRings[zKey];
        const targetOp = zKey === activeZ ? 0.65 : zKey === hoveredZ ? 0.42 : 0;
        const mat = mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = THREE.MathUtils.damp(mat.opacity, targetOp, 10, dt);
      });

      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    if (isSoftwareGl) {
      renderer.render(scene, camera);
      afterDraw(tick);
    } else {
      renderer.compile(scene, camera);
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      envTarget.dispose();
      floorTex.dispose();
      rugTex.dispose();
      windowSkyTex.dispose();
      codeTex.dispose();
      designTex.dispose();
      projectsTex.dispose();
      timelineTex.dispose();
      todoTex.dispose();
      shadowTex.dispose();
      dustTex.dispose();
      dustGeo.dispose();
      renderer.dispose();
      sceneHandlesRef.current = null;
    };
  }, []);

  // Reactive live updates for Theme & Data textures (no WebGL tear-down!)
  useEffect(() => {
    const h = sceneHandlesRef.current;
    if (!h) return;
    const isDark = settings.theme === 'dark';
    const mood = computeOfficeLightingPreset(settings.theme);

    h.scene.background = new THREE.Color(mood.background);
    if (h.scene.fog instanceof THREE.Fog) h.scene.fog.color.setHex(mood.fog);
    h.renderer.toneMappingExposure = isDark ? 1.04 : 0.92;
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
    h.sharedLamp.intensity = mood.lampIntensity;
    h.dev1Lamp.intensity = mood.lampIntensity * 0.85;
    h.dev2Lamp.intensity = mood.lampIntensity * 0.85;

    const oldFloor = h.floorMat.map;
    h.floorMat.map = createWoodFloorTexture(isDark, h.maxAniso);
    h.floorMat.needsUpdate = true;
    oldFloor?.dispose();

    const oldRug = h.rugMat.map;
    h.rugMat.map = createRugTexture(isDark, h.maxAniso);
    h.rugMat.needsUpdate = true;
    oldRug?.dispose();

    const oldSky = h.windowSkyMat.map;
    h.windowSkyMat.map = createWindowSkyTexture(isDark, h.maxAniso);
    h.windowSkyMat.needsUpdate = true;
    oldSky?.dispose();

    drawProjectsBoardCanvas(h.projectsCanvas, projects, isDark);
    h.projectsTex.needsUpdate = true;

    drawTimelineBoardCanvas(h.timelineCanvas, projects, isDark);
    h.timelineTex.needsUpdate = true;

    drawTodoBoardCanvas(h.todoCanvas, projects, reminders, isDark);
    h.todoTex.needsUpdate = true;

    const looseCount =
      notes.filter((n) => n.projectId === null && n.scope !== 'personal').length +
      diagrams.filter((d) => d.projectId === null).length;
    syncSharedDeskStickies(h.sharedStickyGroup, looseCount);
  }, [settings.theme, projects, notes, diagrams, reminders]);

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
    if (id === 'dev1_desk') return settings.dev1Name;
    if (id === 'dev2_desk') return settings.dev2Name;
    return OFFICE_CAMERA_PRESETS[id].label;
  };

  return (
    <section
      aria-label="İnteraktif 3D Stüdyo Ofisi"
      className="relative w-full h-[calc(100vh-148px)] min-h-[540px] max-h-[820px] rounded-[20px] border border-[var(--line)] overflow-hidden bg-[var(--surface-2)]"
    >
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Minimal Top-Left Spec Badge (Zero Viewport Clutter) */}
      <div className="absolute top-4 left-4 z-10 rounded-[12px] border border-[var(--line)] bg-[var(--surface)]/95 px-3.5 py-2 shadow-sm">
        <div className="text-[11px] font-mono text-[var(--accent)] tracking-wide">
          MERİDYEN STÜDYO
        </div>
        <div className="text-xs text-[var(--muted)]">
          Masalara veya duvar tahtalarına tıklayın
        </div>
      </div>

      {/* Top-Right Classic Mode Toggle */}
      <button
        type="button"
        onClick={onSwitchToClassic}
        className="absolute top-4 right-4 z-10 inline-flex items-center gap-1.5 rounded-[11px] border border-[var(--line)] bg-[var(--surface)]/95 px-3 py-2 text-xs font-semibold text-[var(--ink-2)] hover:bg-[var(--surface-2)] shadow-sm transition-colors whitespace-nowrap shrink-0"
      >
        <LayoutGrid className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
        <span>Klasik Görünüm</span>
      </button>

      {/* Hover Hotspot Tooltip (no pulsating dots) */}
      {hoveredMeta && (
        <div
          className="pointer-events-none absolute z-20 rounded-[10px] border border-[var(--line)] bg-[var(--surface)]/95 px-3 py-1.5 shadow-md"
          style={{
            left: Math.min(tooltipPos.x + 14, 900),
            top: Math.max(tooltipPos.y - 48, 12),
          }}
        >
          <div className="text-xs font-semibold text-[var(--ink)]">{hoveredMeta.title}</div>
          <div className="text-[11px] text-[var(--muted)]">{hoveredMeta.subtitle}</div>
        </div>
      )}

      {/* Unified Collapsible Bottom Camera Dock (threejs skill §5) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-1.5 max-w-[94%]">
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          aria-expanded={!dockCollapsed}
          aria-label={dockCollapsed ? 'Kamera çubuğunu göster' : 'Kamera çubuğunu gizle'}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface)]/95 px-3 py-1 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--ink)] shadow-sm"
        >
          {dockCollapsed ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          <span>{dockCollapsed ? 'Kontrolleri Göster' : 'Gizle (H)'}</span>
        </button>

        {!dockCollapsed && (
          <div className="flex items-center gap-1 rounded-[14px] border border-[var(--line)] bg-[var(--surface)]/95 p-1.5 shadow-md overflow-x-auto max-w-full">
            {dockButtons.map((id) => {
              const isSelected = activePreset === id;
              const isOverview = id === 'overview';
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    if (isOverview) {
                      flyTo('overview');
                    } else {
                      flyTo(id);
                      onSelectZone(id);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    isSelected
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--ink-2)] hover:bg-[var(--surface-2)]'
                  }`}
                >
                  {isOverview && <RotateCcw className="h-3 w-3" aria-hidden="true" />}
                  <span>{getDockLabel(id)}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
