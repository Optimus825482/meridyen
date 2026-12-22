import * as THREE from 'three';
import type { InteractiveOfficeZone } from '../../utils/officeSceneData';
import { createStickyNoteTexture } from './officeTextures';

export function tagInteractiveZone(object: THREE.Object3D, zoneId: InteractiveOfficeZone): void {
  object.userData.zoneId = zoneId;
  object.traverse((child) => {
    child.userData.zoneId = zoneId;
    if ((child as THREE.Mesh).isMesh) {
      child.layers.enable(1);
    }
  });
}

function makeRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const shape = new THREE.Shape();
  const hw = w / 2;
  const hh = h / 2;
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return shape;
}

export interface SharedDeskRig {
  group: THREE.Group;
  tabletopMat: THREE.MeshStandardMaterial;
  stickyGroup: THREE.Group;
  lampGroup: THREE.Group;
  coffeeGroup: THREE.Group;
  blueprintGroup: THREE.Group;
  speakerGroup: THREE.Group;
  pomodoroGroup: THREE.Group;
  pomodoroBezelMat: THREE.MeshStandardMaterial;
  pomodoroScreenMat: THREE.MeshStandardMaterial;
  projectCardGroup: THREE.Group;
  steamParticles: THREE.Mesh[];
  hoverRing: THREE.Mesh;
  lampLight: THREE.PointLight;
  nameplateMat: THREE.MeshBasicMaterial;
}

export function buildSharedDesk(
  shadowTex: THREE.Texture,
  nameplateTex: THREE.Texture,
  woodBumpTex: THREE.Texture,
  blueprintTex: THREE.Texture,
  pomodoroTex: THREE.Texture,
  projectCardTex: THREE.Texture
): SharedDeskRig {
  const group = new THREE.Group();
  group.name = 'shared_desk';

  const oakMat = new THREE.MeshStandardMaterial({
    color: 0xdca771,
    roughness: 0.56,
    metalness: 0.04,
    bumpMap: woodBumpTex,
    bumpScale: 0.012,
  });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x262c3f, roughness: 0.34, metalness: 0.78 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd8a85c, roughness: 0.22, metalness: 0.9 });
  const ceramicMat = new THREE.MeshStandardMaterial({ color: 0xf7f2e7, roughness: 0.22, metalness: 0.02 });
  const paperMat = new THREE.MeshStandardMaterial({ color: 0xfffaf0, roughness: 0.9, metalness: 0 });
  const rollMat = new THREE.MeshStandardMaterial({ color: 0xc8d9ea, roughness: 0.72, metalness: 0 });

  // Soft contact grounding shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 2.5),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.48 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  group.add(shadow);

  // Beveled tabletop
  const topGeo = new THREE.ExtrudeGeometry(makeRoundedRectShape(3.5, 1.85, 0.14), {
    depth: 0.11,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  topGeo.rotateX(Math.PI / 2);
  const tabletop = new THREE.Mesh(topGeo, oakMat);
  tabletop.position.y = 0.86;
  tabletop.castShadow = true;
  tabletop.receiveShadow = true;
  group.add(tabletop);

  // Steel A-frame legs (4 legs + 2 crossbars)
  const legPositions: Array<[number, number, number]> = [
    [-1.4, 0.38, -0.66],
    [-1.4, 0.38, 0.66],
    [1.4, 0.38, -0.66],
    [1.4, 0.38, 0.66],
  ];
  const legGeo = new THREE.BoxGeometry(0.08, 0.78, 0.08);
  for (const [lx, ly, lz] of legPositions) {
    const leg = new THREE.Mesh(legGeo, steelMat);
    leg.position.set(lx, ly, lz);
    leg.castShadow = true;
    group.add(leg);
  }
  const crossbar = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.06, 0.06), steelMat);
  crossbar.position.set(0, 0.25, 0);
  group.add(crossbar);

  // Sketch diagram blueprint roll + stacked paper sheets (toggleable accessory group)
  const blueprintGroup = new THREE.Group();
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.92, 16), rollMat);
  roll.rotation.z = Math.PI / 2;
  roll.rotation.y = 0.28;
  roll.position.set(-0.9, 0.965, -0.35);
  roll.castShadow = true;
  blueprintGroup.add(roll);

  for (let i = 0; i < 3; i++) {
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.014, 0.48), paperMat);
    sheet.position.set(0.68, 0.892 + i * 0.015, -0.22);
    sheet.rotation.y = (i - 1) * 0.07;
    sheet.castShadow = true;
    blueprintGroup.add(sheet);
  }
  // Live Diagram Blueprint Mat printed onto top sheet (zero Z-fighting via polygonOffset)
  const blueprintMat = new THREE.MeshBasicMaterial({
    map: blueprintTex,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const blueprintSheet = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.44), blueprintMat);
  blueprintSheet.rotation.set(-Math.PI / 2, 0, 0.07);
  blueprintSheet.position.set(0.68, 0.932, -0.22);
  blueprintGroup.add(blueprintSheet);
  group.add(blueprintGroup);

  // Dynamic sticky note papers group (re-synced when note count changes)
  const stickyGroup = new THREE.Group();
  stickyGroup.position.y = 0.895;
  group.add(stickyGroup);

  // Architect desk lamp (toggleable accessory group)
  const lampGroup = new THREE.Group();
  lampGroup.position.set(1.22, 0.885, -0.52);
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.05, 18), brassMat);
  lampBase.castShadow = true;
  lampGroup.add(lampBase);
  const arm1 = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.56, 10), brassMat);
  arm1.position.set(-0.08, 0.26, 0);
  arm1.rotation.z = 0.28;
  lampGroup.add(arm1);
  const shade = new THREE.Mesh(
    new THREE.ConeGeometry(0.2, 0.22, 18, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x9a5438, roughness: 0.45, metalness: 0.25, side: THREE.DoubleSide })
  );
  shade.position.set(-0.22, 0.52, 0.08);
  shade.rotation.z = -0.35;
  lampGroup.add(shade);
  const lampLight = new THREE.PointLight(0xffcf99, 1.1, 6, 1.6);
  lampLight.position.set(-0.22, 0.4, 0.1);
  lampGroup.add(lampLight);
  group.add(lampGroup);

  // Ceramic coffee mug + animated steam wisps (toggleable accessory group)
  const coffeeGroup = new THREE.Group();
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.068, 0.15, 16), ceramicMat);
  mug.position.set(-0.25, 0.96, 0.42);
  mug.castShadow = true;
  coffeeGroup.add(mug);
  const coffeeTop = new THREE.Mesh(
    new THREE.CircleGeometry(0.062, 14),
    new THREE.MeshStandardMaterial({ color: 0x452817, roughness: 0.15 })
  );
  coffeeTop.rotation.x = -Math.PI / 2;
  coffeeTop.position.set(-0.25, 1.036, 0.42);
  coffeeGroup.add(coffeeTop);

  const steamParticles: THREE.Mesh[] = [];
  const steamGeo = new THREE.SphereGeometry(0.045, 8, 8);
  for (let i = 0; i < 4; i++) {
    const s = new THREE.Mesh(
      steamGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.26, depthWrite: false })
    );
    s.position.set(-0.25, 1.08 + i * 0.12, 0.42);
    s.userData.phase = i * 1.4;
    coffeeGroup.add(s);
    steamParticles.push(s);
  }
  group.add(coffeeGroup);

  // Composite 5-part retro walnut & brass studio monitor speaker on front-left corner
  const speakerGroup = new THREE.Group();
  speakerGroup.position.set(-1.32, 0.885, 0.42);
  speakerGroup.rotation.y = 0.42;
  const spkWoodMat = new THREE.MeshStandardMaterial({ color: 0x6f472c, roughness: 0.62, metalness: 0.04 });
  const spkGrilleMat = new THREE.MeshStandardMaterial({ color: 0x262a36, roughness: 0.9, metalness: 0.05 });
  const spkCabinet = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.2), spkWoodMat);
  spkCabinet.position.y = 0.11;
  spkCabinet.castShadow = true;
  speakerGroup.add(spkCabinet);
  const spkFace = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.17, 0.016), spkGrilleMat);
  spkFace.position.set(0, 0.11, 0.098);
  speakerGroup.add(spkFace);
  const spkWoofer = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.011, 10, 20), brassMat);
  spkWoofer.position.set(-0.052, 0.105, 0.108);
  speakerGroup.add(spkWoofer);
  const spkTweeter = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 14), brassMat);
  spkTweeter.rotation.x = Math.PI / 2;
  spkTweeter.position.set(0.068, 0.128, 0.108);
  speakerGroup.add(spkTweeter);
  const spkKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.022, 14), brassMat);
  spkKnob.position.set(0.085, 0.23, 0.02);
  speakerGroup.add(spkKnob);
  group.add(speakerGroup);

  // Composite 4-part 3D Pomodoro Desk Clock on front-right corner of shared desk
  const pomodoroGroup = new THREE.Group();
  pomodoroGroup.position.set(1.24, 0.885, 0.46);
  pomodoroGroup.rotation.y = -0.38;
  const pomoWoodMat = new THREE.MeshStandardMaterial({
    color: 0x5c3c24,
    roughness: 0.58,
    metalness: 0.04,
    bumpMap: woodBumpTex,
    bumpScale: 0.008,
  });
  const pomodoroBezelMat = new THREE.MeshStandardMaterial({
    color: 0xd8a85c,
    roughness: 0.24,
    metalness: 0.88,
  });
  const pomodoroScreenMat = new THREE.MeshStandardMaterial({
    map: pomodoroTex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: pomodoroTex,
    emissiveIntensity: 0.72,
    roughness: 0.22,
    metalness: 0.08,
  });
  const pomoBase = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.048, 0.22), pomoWoodMat);
  pomoBase.position.y = 0.024;
  pomoBase.castShadow = true;
  pomodoroGroup.add(pomoBase);
  const pomoBody = new THREE.Mesh(new THREE.BoxGeometry(0.41, 0.22, 0.13), pomodoroBezelMat);
  pomoBody.position.set(0, 0.145, -0.01);
  pomoBody.rotation.x = -0.18;
  pomoBody.castShadow = true;
  pomodoroGroup.add(pomoBody);
  const pomoScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.175), pomodoroScreenMat);
  pomoScreen.position.set(0, 0.147, 0.058);
  pomoScreen.rotation.x = -0.18;
  pomodoroGroup.add(pomoScreen);
  const pomoButton = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.03, 16), pomodoroBezelMat);
  pomoButton.position.set(0, 0.268, -0.025);
  pomodoroGroup.add(pomoButton);
  group.add(pomodoroGroup);

  // 3D Floating Active Project Summary Card hovering gently above rear-center of shared desk
  const projectCardGroup = new THREE.Group();
  projectCardGroup.position.set(0, 1.56, -0.58);
  const cardFrame = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.56, 0.036), brassMat);
  cardFrame.castShadow = true;
  projectCardGroup.add(cardFrame);
  const cardFaceMat = new THREE.MeshBasicMaterial({
    map: projectCardTex,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const cardFace = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.48), cardFaceMat);
  cardFace.position.z = 0.021;
  projectCardGroup.add(cardFace);
  const cardPin = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.28, 10), brassMat);
  cardPin.position.y = -0.42;
  projectCardGroup.add(cardPin);
  group.add(projectCardGroup);

  // Front wooden nameplate plaque ("ORTAK MASA")
  const plaqueBase = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.28, 0.05), steelMat);
  plaqueBase.position.set(0, 0.8, 0.94);
  group.add(plaqueBase);
  const nameplateMat = new THREE.MeshBasicMaterial({ map: nameplateTex, toneMapped: false });
  const plaqueFace = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.24), nameplateMat);
  plaqueFace.position.set(0, 0.8, 0.968);
  group.add(plaqueFace);

  // Hover highlight floor ring
  const hoverRing = new THREE.Mesh(
    new THREE.RingGeometry(2.15, 2.28, 48),
    new THREE.MeshBasicMaterial({
      color: 0x9a5438,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  hoverRing.rotation.x = -Math.PI / 2;
  hoverRing.position.y = 0.032;
  group.add(hoverRing);

  tagInteractiveZone(group, 'shared_desk');
  // Floating project card opens the Projects board directly on click
  tagInteractiveZone(projectCardGroup, 'projects_board');

  return {
    group,
    tabletopMat: oakMat,
    stickyGroup,
    lampGroup,
    coffeeGroup,
    blueprintGroup,
    speakerGroup,
    pomodoroGroup,
    pomodoroBezelMat,
    pomodoroScreenMat,
    projectCardGroup,
    steamParticles,
    hoverRing,
    lampLight,
    nameplateMat,
  };
}

export interface StickyDeskNoteItem {
  id: number;
  title: string;
  content: string;
}

const STICKY_HEX_PALETTE = ['#f0c563', '#eb9b7e', '#86bce6', '#8ec29a', '#e8b4d2', '#f3d98c'];
const STICKY_SLOTS: Array<[number, number, number]> = [
  [-0.78, -0.02, -0.14],
  [-0.4, -0.04, 0.09],
  [-0.02, -0.02, -0.07],
  [-0.78, 0.36, 0.12],
  [0.18, 0.36, -0.11],
  [0.56, 0.36, 0.08],
];

export function syncSharedDeskStickies(
  stickyGroup: THREE.Group,
  looseNotes: StickyDeskNoteItem[],
  maxAniso = 4
): void {
  while (stickyGroup.children.length > 0) {
    const child = stickyGroup.children.pop() as THREE.Mesh;
    child.geometry?.dispose();
    const mat = child.material;
    if (Array.isArray(mat)) {
      const seen = new Set<THREE.Material>();
      for (const m of mat) {
        if (seen.has(m)) continue;
        seen.add(m);
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        m.dispose();
      }
    } else if (mat) {
      const std = mat as THREE.MeshStandardMaterial;
      std.map?.dispose();
      mat.dispose();
    }
  }

  const items: StickyDeskNoteItem[] =
    looseNotes.length > 0
      ? looseNotes.slice(0, STICKY_SLOTS.length)
      : [{ id: 0, title: 'Ortak Masa Notu', content: 'Hızlı fikir veya not bırakın' }];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const hex = STICKY_HEX_PALETTE[i % STICKY_HEX_PALETTE.length];
    const topTex = createStickyNoteTexture(item.title, hex, maxAniso);
    const sideMat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.88 });
    const topMat = new THREE.MeshStandardMaterial({
      map: topTex,
      roughness: 0.82,
      metalness: 0,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.013, 0.31), [
      sideMat,
      sideMat,
      topMat,
      sideMat,
      sideMat,
      sideMat,
    ]);
    const [sx, sz, rotY] = STICKY_SLOTS[i];
    mesh.position.set(sx, 0.008, sz);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    mesh.layers.enable(1);
    mesh.userData.zoneId = 'shared_desk';
    mesh.userData.stickyTitle = item.title;
    mesh.userData.stickySnippet = (item.content || '').replace(/\s+/g, ' ').trim().slice(0, 76);
    stickyGroup.add(mesh);
  }
}

export interface PersonalDeskRig {
  group: THREE.Group;
  tabletopMat: THREE.MeshStandardMaterial;
  lampGroup: THREE.Group;
  plantGroup: THREE.Group;
  mugMesh: THREE.Mesh;
  secondaryMonitorGroup: THREE.Group;
  avatarGroup: THREE.Group;
  leftHand: THREE.Mesh;
  rightHand: THREE.Mesh;
  hoverRing: THREE.Mesh;
  lampLight: THREE.PointLight;
  nameplateMat: THREE.MeshBasicMaterial;
}

export function buildPersonalDesk(options: {
  zoneId: 'dev1_desk' | 'dev2_desk';
  woodColor: number;
  shirtColor: number;
  accentColor: number;
  monitorTexture: THREE.Texture;
  nameplateTexture: THREE.Texture;
  shadowTex: THREE.Texture;
  woodBumpTex?: THREE.Texture;
  facingAngle: number;
}): PersonalDeskRig {
  const {
    zoneId,
    woodColor,
    shirtColor,
    accentColor,
    monitorTexture,
    nameplateTexture,
    shadowTex,
    woodBumpTex,
    facingAngle,
  } = options;
  const group = new THREE.Group();
  group.name = zoneId;
  group.rotation.y = facingAngle;

  const woodMat = new THREE.MeshStandardMaterial({
    color: woodColor,
    roughness: 0.6,
    metalness: 0.04,
    bumpMap: woodBumpTex ?? null,
    bumpScale: woodBumpTex ? 0.012 : 0,
  });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x222638, roughness: 0.32, metalness: 0.8 });
  const screenMat = new THREE.MeshStandardMaterial({
    map: monitorTexture,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: monitorTexture,
    emissiveIntensity: 0.38,
    roughness: 0.25,
  });

  // Contact shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 2.3),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.44 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  group.add(shadow);

  // Tabletop
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 1.1), woodMat);
  top.position.set(0, 0.78, 0);
  top.castShadow = true;
  top.receiveShadow = true;
  group.add(top);

  // 4 steel legs
  const legGeo = new THREE.CylinderGeometry(0.035, 0.03, 0.76, 10);
  for (const [lx, lz] of [[-0.95, -0.44], [0.95, -0.44], [-0.95, 0.44], [0.95, 0.44]]) {
    const leg = new THREE.Mesh(legGeo, darkMetal);
    leg.position.set(lx, 0.38, lz);
    leg.castShadow = true;
    group.add(leg);
  }

  // Monitor stand + display
  const standBase = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.03, 0.24), darkMetal);
  standBase.position.set(0, 0.835, -0.28);
  group.add(standBase);
  const standNeck = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.34, 0.05), darkMetal);
  standNeck.position.set(0, 1.0, -0.32);
  group.add(standNeck);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.68, 0.05), darkMetal);
  frame.position.set(0, 1.24, -0.28);
  frame.castShadow = true;
  group.add(frame);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.08, 0.6), screenMat);
  screen.position.set(0, 1.24, -0.252);
  group.add(screen);

  // Keyboard & mouse
  const kb = new THREE.Mesh(
    new THREE.BoxGeometry(0.58, 0.028, 0.2),
    new THREE.MeshStandardMaterial({ color: 0xe8e3d9, roughness: 0.55 })
  );
  kb.position.set(-0.08, 0.835, 0.14);
  group.add(kb);
  const mouse = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.03, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x3a405a, roughness: 0.4 })
  );
  mouse.position.set(0.36, 0.835, 0.14);
  group.add(mouse);

  // Composite 4-part angled secondary vertical developer monitor (toggleable dual-monitor upgrade)
  const secondaryMonitorGroup = new THREE.Group();
  const sideDir = zoneId === 'dev1_desk' ? -1 : 1;
  secondaryMonitorGroup.position.set(sideDir * 0.82, 0.82, -0.02);
  secondaryMonitorGroup.rotation.y = -sideDir * 0.42;
  const secBase = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.026, 0.16), darkMetal);
  secBase.position.y = 0.013;
  secondaryMonitorGroup.add(secBase);
  const secPole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.34, 10), darkMetal);
  secPole.position.set(0, 0.18, -0.03);
  secondaryMonitorGroup.add(secPole);
  const secFrame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.68, 0.042), darkMetal);
  secFrame.position.set(0, 0.43, 0);
  secFrame.castShadow = true;
  secondaryMonitorGroup.add(secFrame);
  const secScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.6), screenMat);
  secScreen.position.set(0, 0.43, 0.024);
  secondaryMonitorGroup.add(secScreen);
  secondaryMonitorGroup.visible = false;
  group.add(secondaryMonitorGroup);

  // Small terracotta succulent pot on desk (toggleable accessory group)
  const plantGroup = new THREE.Group();
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.07, 0.14, 14),
    new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.78 })
  );
  pot.position.set(-0.92, 0.89, -0.36);
  pot.castShadow = true;
  plantGroup.add(pot);
  const foliage = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.11, 0),
    new THREE.MeshStandardMaterial({ color: 0x5f8d68, roughness: 0.72 })
  );
  foliage.position.set(-0.92, 1.03, -0.36);
  plantGroup.add(foliage);
  group.add(plantGroup);

  // Desk lamp (toggleable accessory group)
  const lampGroup = new THREE.Group();
  const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.42, 8), darkMetal);
  lampStem.position.set(0.92, 1.0, -0.36);
  lampGroup.add(lampStem);
  const lampHead = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0xf0be86, emissive: 0xffc785, emissiveIntensity: 0.85, roughness: 0.3 })
  );
  lampHead.position.set(0.84, 1.2, -0.32);
  lampGroup.add(lampHead);
  const lampLight = new THREE.PointLight(0xffcb8c, 0.9, 4.5, 1.7);
  lampLight.position.set(0.78, 1.12, -0.22);
  lampGroup.add(lampLight);
  group.add(lampGroup);

  // Ergonomic studio chair
  const chair = new THREE.Group();
  chair.position.set(0, 0, 0.88);
  const seatMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.82 });
  const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.05, 16), darkMetal);
  baseRing.position.y = 0.08;
  chair.add(baseRing);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.42, 10), darkMetal);
  pole.position.y = 0.28;
  chair.add(pole);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.09, 0.52), seatMat);
  seat.position.y = 0.5;
  seat.castShadow = true;
  chair.add(seat);
  const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.56, 0.08), seatMat);
  backrest.position.set(0, 0.8, 0.24);
  backrest.rotation.x = -0.08;
  backrest.castShadow = true;
  chair.add(backrest);
  group.add(chair);

  // Stylized wooden/clay studio developer figurine (animated breathing + typing hands)
  const avatarGroup = new THREE.Group();
  avatarGroup.position.set(0, 0.55, 0.82);
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xeec6a4, roughness: 0.64 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.72 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.28, 6, 12), shirtMat);
  torso.position.y = 0.32;
  torso.castShadow = true;
  avatarGroup.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.165, 16, 14), skinMat);
  head.position.y = 0.68;
  head.castShadow = true;
  avatarGroup.add(head);
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.172, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
    new THREE.MeshStandardMaterial({ color: zoneId === 'dev1_desk' ? 0x2a2420 : 0x5c3624, roughness: 0.82 })
  );
  hair.position.set(0, 0.7, 0.02);
  avatarGroup.add(hair);

  // Studio headphones for dev1 or glasses/collar detail for dev2
  if (zoneId === 'dev1_desk') {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.178, 0.018, 8, 20, Math.PI), darkMetal);
    band.position.set(0, 0.7, 0);
    avatarGroup.add(band);
    for (const sx of [-0.175, 0.175]) {
      const cup = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.04, 12),
        new THREE.MeshStandardMaterial({ color: 0x9a5438, roughness: 0.45 })
      );
      cup.rotation.z = Math.PI / 2;
      cup.position.set(sx, 0.67, 0);
      avatarGroup.add(cup);
    }
  } else {
    // Sketchbook + brass stylus next to keyboard on Yiğit's desk
    const sketch = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.024, 0.4),
      new THREE.MeshStandardMaterial({ color: 0xfff8eb, roughness: 0.88 })
    );
    sketch.position.set(-0.68, 0.835, 0.2);
    sketch.rotation.y = 0.18;
    group.add(sketch);
    const stylus = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.006, 0.24, 8),
      new THREE.MeshStandardMaterial({ color: 0x9a5438, roughness: 0.4, metalness: 0.4 })
    );
    stylus.rotation.z = Math.PI / 2;
    stylus.rotation.y = -0.35;
    stylus.position.set(-0.66, 0.855, 0.22);
    group.add(stylus);
  }

  // Personal coffee mug on corner
  const devMug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.058, 0.052, 0.12, 14),
    new THREE.MeshStandardMaterial({ color: zoneId === 'dev1_desk' ? 0xf5efe2 : 0xe4a672, roughness: 0.28 })
  );
  devMug.position.set(0.74, 0.88, 0.24);
  devMug.castShadow = true;
  group.add(devMug);

  // Articulated typing hands resting near keyboard
  const handGeo = new THREE.SphereGeometry(0.052, 10, 10);
  const leftHand = new THREE.Mesh(handGeo, skinMat);
  leftHand.position.set(-0.18, 0.87, 0.22);
  group.add(leftHand);
  const rightHand = new THREE.Mesh(handGeo, skinMat);
  rightHand.position.set(0.12, 0.87, 0.22);
  group.add(rightHand);

  group.add(avatarGroup);

  // Standing nameplate on outer front corner of personal desk (unoccluded by chair)
  const nameplateMat = new THREE.MeshBasicMaterial({ map: nameplateTexture, toneMapped: false });
  const plateX = zoneId === 'dev1_desk' ? -0.66 : 0.66;
  const plateStand = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.22, 0.045), darkMetal);
  plateStand.position.set(plateX, 0.93, 0.44);
  plateStand.rotation.x = -0.22;
  group.add(plateStand);
  const plateFace = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.18), nameplateMat);
  plateFace.position.set(plateX, 0.935, 0.468);
  plateFace.rotation.x = -0.22;
  group.add(plateFace);

  // Hover highlight floor ring
  const hoverRing = new THREE.Mesh(
    new THREE.RingGeometry(1.5, 1.63, 40),
    new THREE.MeshBasicMaterial({
      color: accentColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  hoverRing.rotation.x = -Math.PI / 2;
  hoverRing.position.set(0, 0.032, 0.22);
  group.add(hoverRing);

  tagInteractiveZone(group, zoneId);
  return {
    group,
    tabletopMat: woodMat,
    lampGroup,
    plantGroup,
    mugMesh: devMug,
    secondaryMonitorGroup,
    avatarGroup,
    leftHand,
    rightHand,
    hoverRing,
    lampLight,
    nameplateMat,
  };
}

export function buildWallBoard(options: {
  zoneId: InteractiveOfficeZone;
  width: number;
  height: number;
  frameColor: number;
  texture: THREE.CanvasTexture;
}): { group: THREE.Group; borderGlow: THREE.Mesh } {
  const { zoneId, width, height, frameColor, texture } = options;
  const group = new THREE.Group();
  group.name = zoneId;

  const frameMat = new THREE.MeshStandardMaterial({ color: frameColor, roughness: 0.48, metalness: 0.22 });
  const outer = new THREE.Mesh(new THREE.BoxGeometry(width + 0.22, height + 0.22, 0.11), frameMat);
  outer.castShadow = true;
  outer.receiveShadow = true;
  group.add(outer);

  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({
      map: texture,
      toneMapped: false,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  face.position.z = 0.06;
  group.add(face);

  // Marker tray along bottom
  const tray = new THREE.Mesh(new THREE.BoxGeometry(width * 0.55, 0.05, 0.12), frameMat);
  tray.position.set(0, -height / 2 - 0.1, 0.09);
  group.add(tray);

  const borderGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(width + 0.38, height + 0.38),
    new THREE.MeshBasicMaterial({
      color: 0xe4a672,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  borderGlow.position.z = -0.02;
  group.add(borderGlow);

  tagInteractiveZone(group, zoneId);
  return { group, borderGlow };
}

export function buildStudioPlant(scale = 1): THREE.Group {
  const plant = new THREE.Group();
  const potMat = new THREE.MeshStandardMaterial({ color: 0xb86f50, roughness: 0.78 });
  const soilMat = new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.95 });
  const leafColors = [0x4c7c57, 0x5d8f66, 0x3e6848];

  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.24, 0.56, 16), potMat);
  pot.position.y = 0.28;
  pot.castShadow = true;
  pot.receiveShadow = true;
  plant.add(pot);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.04, 10, 20), potMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.55;
  plant.add(rim);

  const soil = new THREE.Mesh(new THREE.CircleGeometry(0.28, 16), soilMat);
  soil.rotation.x = -Math.PI / 2;
  soil.position.y = 0.52;
  plant.add(soil);

  const foliage = new THREE.Group();
  foliage.position.y = 0.52;
  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * Math.PI * 2;
    const stemLen = 0.48 + (i % 3) * 0.18;
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.024, stemLen, 6),
      new THREE.MeshStandardMaterial({ color: 0x3c6343, roughness: 0.78 })
    );
    stem.position.set(Math.cos(angle) * 0.12, stemLen * 0.42, Math.sin(angle) * 0.12);
    stem.rotation.z = -Math.cos(angle) * 0.42;
    stem.rotation.x = Math.sin(angle) * 0.42;
    foliage.add(stem);

    const leaf = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 8),
      new THREE.MeshStandardMaterial({ color: leafColors[i % leafColors.length], roughness: 0.68 })
    );
    leaf.scale.set(1.25, 0.22, 0.82);
    leaf.position.set(Math.cos(angle) * 0.32, stemLen * 0.86, Math.sin(angle) * 0.32);
    leaf.rotation.y = -angle;
    leaf.rotation.z = -0.25;
    leaf.castShadow = true;
    foliage.add(leaf);
  }
  plant.add(foliage);
  plant.userData.foliage = foliage;
  plant.scale.setScalar(scale);
  return plant;
}

export function buildWallClock(faceTexture?: THREE.CanvasTexture): {
  group: THREE.Group;
  minuteHand: THREE.Object3D;
  hourHand: THREE.Object3D;
  secondHand: THREE.Object3D;
  hourHandMat: THREE.MeshBasicMaterial;
  minuteHandMat: THREE.MeshBasicMaterial;
} {
  const group = new THREE.Group();
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.92, 0.068, 16, 48),
    new THREE.MeshStandardMaterial({ color: 0x232840, roughness: 0.3, metalness: 0.72 })
  );
  group.add(rim);

  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.86, 0.022, 12, 48),
    new THREE.MeshStandardMaterial({ color: 0xe4b264, roughness: 0.25, metalness: 0.85 })
  );
  innerRing.position.z = 0.02;
  group.add(innerRing);

  const face = new THREE.Mesh(
    new THREE.CircleGeometry(0.875, 48),
    faceTexture
      ? new THREE.MeshBasicMaterial({ map: faceTexture, toneMapped: false, fog: false })
      : new THREE.MeshStandardMaterial({ color: 0xfffdf9, roughness: 0.6 })
  );
  face.position.z = -0.004;
  group.add(face);

  const hourHandMat = new THREE.MeshBasicMaterial({
    color: 0x141b30,
    toneMapped: false,
    fog: false,
  });
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.48, 0.02), hourHandMat);
  hourHand.geometry.translate(0, 0.18, 0);
  hourHand.position.z = 0.026;
  group.add(hourHand);

  const minuteHandMat = new THREE.MeshBasicMaterial({
    color: 0x24304f,
    toneMapped: false,
    fog: false,
  });
  const minuteHand = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.68, 0.02), minuteHandMat);
  minuteHand.geometry.translate(0, 0.27, 0);
  minuteHand.position.z = 0.04;
  group.add(minuteHand);

  const secondHand = new THREE.Mesh(
    new THREE.BoxGeometry(0.02, 0.72, 0.015),
    new THREE.MeshBasicMaterial({ color: 0xf97352, toneMapped: false, fog: false })
  );
  secondHand.geometry.translate(0, 0.25, 0);
  secondHand.position.z = 0.052;
  group.add(secondHand);

  const pin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 0.04, 20),
    new THREE.MeshStandardMaterial({ color: 0xe4b264, roughness: 0.22, metalness: 0.85 })
  );
  pin.rotation.x = Math.PI / 2;
  pin.position.z = 0.058;
  group.add(pin);

  return { group, minuteHand, hourHand, secondHand, hourHandMat, minuteHandMat };
}

export function buildWallWeatherDisplay(texture: THREE.CanvasTexture): {
  group: THREE.Group;
} {
  const group = new THREE.Group();
  group.name = 'wall_weather_display';

  const width = 4.35;
  const height = 1.98;

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x1c2236,
    roughness: 0.35,
    metalness: 0.68,
  });
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(width + 0.18, height + 0.18, 0.1), frameMat);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  group.add(chassis);

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xe4a672,
    roughness: 0.28,
    metalness: 0.82,
  });
  const topTrim = new THREE.Mesh(new THREE.BoxGeometry(width + 0.2, 0.036, 0.115), trimMat);
  topTrim.position.set(0, height / 2 + 0.092, 0.006);
  group.add(topTrim);

  const bottomTrim = new THREE.Mesh(new THREE.BoxGeometry(width + 0.2, 0.024, 0.11), trimMat);
  bottomTrim.position.set(0, -height / 2 - 0.09, 0.005);
  group.add(bottomTrim);

  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({
      map: texture,
      toneMapped: false,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  screen.position.z = 0.054;
  group.add(screen);

  return { group };
}

export function buildBookshelfCredenza(): {
  group: THREE.Group;
  vinylPlatter: THREE.Group;
} {
  const group = new THREE.Group();
  const oakMat = new THREE.MeshStandardMaterial({ color: 0x9c6e49, roughness: 0.62, metalness: 0.05 });
  const darkOak = new THREE.MeshStandardMaterial({ color: 0x6f4a30, roughness: 0.68 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x232840, roughness: 0.35, metalness: 0.78 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd9a85c, roughness: 0.25, metalness: 0.85 });

  // Credenza cabinet body
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.88, 2.5), oakMat);
  body.position.set(0, 0.66, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Shelf divider trim
  const trim = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 2.54), darkOak);
  trim.position.set(0, 1.12, 0);
  group.add(trim);

  // 4 tapered legs
  const legGeo = new THREE.CylinderGeometry(0.028, 0.02, 0.24, 8);
  for (const [lx, lz] of [[-0.24, -1.05], [0.24, -1.05], [-0.24, 1.05], [0.24, 1.05]]) {
    const leg = new THREE.Mesh(legGeo, steelMat);
    leg.position.set(lx, 0.12, lz);
    group.add(leg);
  }

  // Colorful books leaning along the front half
  const bookColors = [0x9a5438, 0x232840, 0xe4a672, 0x5f8d68, 0xc76b4c, 0x3b4d7a, 0xd8c3a5];
  for (let i = 0; i < 7; i++) {
    const h = 0.28 + (i % 3) * 0.055;
    const book = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, h, 0.068),
      new THREE.MeshStandardMaterial({ color: bookColors[i], roughness: 0.78 })
    );
    book.position.set(0.04, 1.15 + h / 2, 0.38 + i * 0.088);
    if (i === 6) book.rotation.x = -0.18;
    book.castShadow = true;
    group.add(book);
  }

  // Vinyl turntable player on back half of credenza
  const deckBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.56), darkOak);
  deckBase.position.set(0, 1.195, -0.58);
  deckBase.castShadow = true;
  group.add(deckBase);

  const vinylPlatter = new THREE.Group();
  vinylPlatter.position.set(-0.02, 1.252, -0.62);
  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.185, 0.185, 0.014, 24),
    new THREE.MeshStandardMaterial({ color: 0x161922, roughness: 0.28, metalness: 0.45 })
  );
  vinylPlatter.add(disc);
  const label = new THREE.Mesh(
    new THREE.CylinderGeometry(0.062, 0.062, 0.017, 16),
    new THREE.MeshStandardMaterial({ color: 0xe4a672, roughness: 0.5 })
  );
  vinylPlatter.add(label);
  const grooveMark = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.018, 0.015),
    new THREE.MeshStandardMaterial({ color: 0x3a405a, roughness: 0.35 })
  );
  grooveMark.position.x = 0.09;
  vinylPlatter.add(grooveMark);
  group.add(vinylPlatter);

  // Brass tonearm
  const tonearm = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.24, 6), brassMat);
  tonearm.rotation.x = Math.PI / 2;
  tonearm.rotation.z = -0.22;
  tonearm.position.set(0.13, 1.27, -0.5);
  group.add(tonearm);

  return { group, vinylPlatter };
}

export function buildPendantLamp(): {
  group: THREE.Group;
  bulbMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  const cordMat = new THREE.MeshStandardMaterial({ color: 0x232840, roughness: 0.5 });
  const shadeMat = new THREE.MeshStandardMaterial({
    color: 0x9a5438,
    roughness: 0.42,
    metalness: 0.3,
    side: THREE.DoubleSide,
  });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xe0b068, roughness: 0.24, metalness: 0.85 });

  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.85, 8), cordMat);
  cord.position.y = -0.425;
  group.add(cord);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.12, 14), brassMat);
  cap.position.y = -0.88;
  group.add(cap);

  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.24, 24, 1, true), shadeMat);
  shade.position.y = -1.04;
  group.add(shade);

  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff5dc,
    emissive: 0xffd28c,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 12), bulbMat);
  bulb.position.y = -1.06;
  group.add(bulb);

  return { group, bulbMat };
}

export function buildStudioCat(): {
  group: THREE.Group;
  body: THREE.Mesh;
  tail: THREE.Mesh;
} {
  const group = new THREE.Group();

  // Soft stitched terracotta cushion
  const cushion = new THREE.Mesh(
    new THREE.CylinderGeometry(0.48, 0.52, 0.12, 20),
    new THREE.MeshStandardMaterial({ color: 0xb86f50, roughness: 0.9 })
  );
  cushion.position.y = 0.06;
  cushion.receiveShadow = true;
  group.add(cushion);

  // Curled ginger-cream cat body
  const furMat = new THREE.MeshStandardMaterial({ color: 0xe4a672, roughness: 0.85 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), furMat);
  body.scale.set(1.25, 0.72, 0.96);
  body.position.set(0, 0.21, 0);
  body.castShadow = true;
  group.add(body);

  // Sleeping head + tiny ears
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), furMat);
  head.position.set(0.22, 0.24, 0.08);
  group.add(head);

  const earGeo = new THREE.ConeGeometry(0.045, 0.09, 4);
  for (const ez of [-0.055, 0.055]) {
    const ear = new THREE.Mesh(earGeo, furMat);
    ear.position.set(0.22, 0.36, 0.08 + ez);
    group.add(ear);
  }

  // Swaying tail
  const tailGeo = new THREE.CylinderGeometry(0.025, 0.032, 0.36, 8);
  tailGeo.translate(0, 0.18, 0);
  const tail = new THREE.Mesh(tailGeo, new THREE.MeshStandardMaterial({ color: 0xc9844e, roughness: 0.85 }));
  tail.position.set(-0.26, 0.18, 0.05);
  tail.rotation.z = 1.25;
  group.add(tail);

  return { group, body, tail };
}

export function buildPaperPlane(): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xfffaf0,
    roughness: 0.65,
    side: THREE.DoubleSide,
  });

  const leftWing = new THREE.BufferGeometry();
  leftWing.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, 0.24, -0.18, 0.03, -0.16, 0, -0.02, -0.12], 3)
  );
  leftWing.computeVertexNormals();
  group.add(new THREE.Mesh(leftWing, mat));

  const rightWing = new THREE.BufferGeometry();
  rightWing.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, 0.24, 0, -0.02, -0.12, 0.18, 0.03, -0.16], 3)
  );
  rightWing.computeVertexNormals();
  group.add(new THREE.Mesh(rightWing, mat));

  const keel = new THREE.BufferGeometry();
  keel.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, 0.24, 0, -0.08, -0.12, 0, -0.02, -0.12], 3)
  );
  keel.computeVertexNormals();
  group.add(new THREE.Mesh(keel, new THREE.MeshStandardMaterial({ color: 0xe6dbc7, side: THREE.DoubleSide })));

  group.visible = false;
  return group;
}

export function buildFocusBeacon(): THREE.Mesh {
  const beacon = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.16, 0),
    new THREE.MeshStandardMaterial({
      color: 0xe4a672,
      emissive: 0x9a5438,
      emissiveIntensity: 0.5,
      roughness: 0.28,
      metalness: 0.65,
      transparent: true,
      opacity: 0,
    })
  );
  beacon.scale.set(0.85, 1.35, 0.85);
  return beacon;
}

export interface WindowWeatherRig {
  group: THREE.Group;
  rainLines: THREE.LineSegments;
  rainPositions: Float32Array;
  rainSpeeds: Float32Array;
  rainCount: number;
  snowPoints: THREE.Points;
  snowPositions: Float32Array;
  snowSpeeds: Float32Array;
  snowCount: number;
  cloudsGroup: THREE.Group;
  cloudMat: THREE.MeshBasicMaterial;
  clouds: Array<{ mesh: THREE.Group; speed: number; baseY: number }>;
}

export function buildWindowWeatherRig(): WindowWeatherRig {
  const group = new THREE.Group();
  group.name = 'window_weather';

  // Pre-allocated falling rain streaks visible right behind window mullions
  const rainCount = 80;
  const rainPositions = new Float32Array(rainCount * 6);
  const rainSpeeds = new Float32Array(rainCount);
  for (let i = 0; i < rainCount; i++) {
    const z = -2.55 + Math.random() * 4.9;
    const y = 1.48 + Math.random() * 2.7;
    const x = 7.595 + (Math.random() - 0.5) * 0.025;
    const streakLen = 0.22 + Math.random() * 0.14;
    rainPositions[i * 6] = x;
    rainPositions[i * 6 + 1] = y;
    rainPositions[i * 6 + 2] = z;
    rainPositions[i * 6 + 3] = x;
    rainPositions[i * 6 + 4] = y - streakLen;
    rainPositions[i * 6 + 5] = z + 0.06;
    rainSpeeds[i] = 3.2 + Math.random() * 1.9;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xcbe3fa,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.visible = false;
  group.add(rainLines);

  // Pre-allocated falling snowflakes visible outside window during snow weather
  const snowCount = 96;
  const snowPositions = new Float32Array(snowCount * 3);
  const snowSpeeds = new Float32Array(snowCount);
  for (let i = 0; i < snowCount; i++) {
    snowPositions[i * 3] = 7.59 + (Math.random() - 0.5) * 0.03;
    snowPositions[i * 3 + 1] = 1.46 + Math.random() * 2.75;
    snowPositions[i * 3 + 2] = -2.55 + Math.random() * 4.9;
    snowSpeeds[i] = 0.45 + Math.random() * 0.55;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  const snowMat = new THREE.PointsMaterial({
    color: 0xf4f9ff,
    size: 0.075,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.visible = false;
  group.add(snowPoints);

  // Soft drifting sky clouds visible in clear / cloudy weather
  const cloudsGroup = new THREE.Group();
  const cloudMat = new THREE.MeshBasicMaterial({
    color: 0xfffaf0,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const clouds: Array<{ mesh: THREE.Group; speed: number; baseY: number }> = [];
  const cloudConfigs: Array<{ z: number; y: number; scale: number; speed: number }> = [
    { z: -1.6, y: 3.55, scale: 1.0, speed: 0.16 },
    { z: 0.35, y: 3.85, scale: 0.85, speed: 0.12 },
    { z: 1.85, y: 3.32, scale: 0.72, speed: 0.2 },
    { z: -0.6, y: 3.2, scale: 0.9, speed: 0.14 },
  ];
  const puffGeo = new THREE.SphereGeometry(0.28, 10, 8);
  for (const cfg of cloudConfigs) {
    const c = new THREE.Group();
    const p1 = new THREE.Mesh(puffGeo, cloudMat);
    p1.scale.set(0.18, 0.58, 1.35);
    c.add(p1);
    const p2 = new THREE.Mesh(puffGeo, cloudMat);
    p2.position.set(0, 0.09, -0.24);
    p2.scale.set(0.16, 0.48, 0.95);
    c.add(p2);
    const p3 = new THREE.Mesh(puffGeo, cloudMat);
    p3.position.set(0, 0.06, 0.26);
    p3.scale.set(0.16, 0.44, 0.88);
    c.add(p3);
    c.position.set(7.61, cfg.y, cfg.z);
    c.scale.setScalar(cfg.scale);
    cloudsGroup.add(c);
    clouds.push({ mesh: c, speed: cfg.speed, baseY: cfg.y });
  }
  group.add(cloudsGroup);

  return {
    group,
    rainLines,
    rainPositions,
    rainSpeeds,
    rainCount,
    snowPoints,
    snowPositions,
    snowSpeeds,
    snowCount,
    cloudsGroup,
    cloudMat,
    clouds,
  };
}

export interface CelebrationConfettiRig {
  mesh: THREE.InstancedMesh;
  count: number;
  positions: Float32Array;
  velocities: Float32Array;
  rotations: Float32Array;
  rotSpeeds: Float32Array;
}

export function buildCelebrationConfetti(count = 36): CelebrationConfettiRig {
  const geo = new THREE.BoxGeometry(0.09, 0.012, 0.055);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.45,
    metalness: 0.15,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  mesh.visible = false;

  const palette = [0xc2593f, 0xe4a672, 0x5f8d68, 0xfaf2e4, 0x4b74b8];
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    color.setHex(palette[i % palette.length]);
    mesh.setColorAt(i, color);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  return {
    mesh,
    count,
    positions: new Float32Array(count * 3),
    velocities: new Float32Array(count * 3),
    rotations: new Float32Array(count * 3),
    rotSpeeds: new Float32Array(count * 3),
  };
}

