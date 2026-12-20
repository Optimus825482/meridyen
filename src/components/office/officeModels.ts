import * as THREE from 'three';
import type { InteractiveOfficeZone } from '../../utils/officeSceneData';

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
  stickyGroup: THREE.Group;
  steamParticles: THREE.Mesh[];
  hoverRing: THREE.Mesh;
  lampLight: THREE.PointLight;
}

export function buildSharedDesk(shadowTex: THREE.Texture): SharedDeskRig {
  const group = new THREE.Group();
  group.name = 'shared_desk';

  const oakMat = new THREE.MeshStandardMaterial({ color: 0xdca771, roughness: 0.58, metalness: 0.04 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x262c3f, roughness: 0.34, metalness: 0.78 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a45c, roughness: 0.28, metalness: 0.88 });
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

  // Sketch diagram blueprint roll
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.92, 16), rollMat);
  roll.rotation.z = Math.PI / 2;
  roll.rotation.y = 0.28;
  roll.position.set(-0.9, 0.965, -0.35);
  roll.castShadow = true;
  group.add(roll);

  // Stacked paper sheets
  for (let i = 0; i < 3; i++) {
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.015, 0.42), paperMat);
    sheet.position.set(0.68, 0.892 + i * 0.016, -0.22);
    sheet.rotation.y = (i - 1) * 0.08;
    sheet.castShadow = true;
    group.add(sheet);
  }

  // Dynamic sticky note papers group (re-synced when note count changes)
  const stickyGroup = new THREE.Group();
  stickyGroup.position.y = 0.895;
  group.add(stickyGroup);

  // Architect desk lamp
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

  // Ceramic coffee mug + animated steam wisps
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.068, 0.15, 16), ceramicMat);
  mug.position.set(-0.25, 0.96, 0.42);
  mug.castShadow = true;
  group.add(mug);
  const coffeeTop = new THREE.Mesh(
    new THREE.CircleGeometry(0.062, 14),
    new THREE.MeshStandardMaterial({ color: 0x452817, roughness: 0.15 })
  );
  coffeeTop.rotation.x = -Math.PI / 2;
  coffeeTop.position.set(-0.25, 1.036, 0.42);
  group.add(coffeeTop);

  const steamParticles: THREE.Mesh[] = [];
  const steamGeo = new THREE.SphereGeometry(0.045, 8, 8);
  for (let i = 0; i < 4; i++) {
    const s = new THREE.Mesh(
      steamGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.26, depthWrite: false })
    );
    s.position.set(-0.25, 1.08 + i * 0.12, 0.42);
    s.userData.phase = i * 1.4;
    group.add(s);
    steamParticles.push(s);
  }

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
  return { group, stickyGroup, steamParticles, hoverRing, lampLight };
}

export function syncSharedDeskStickies(stickyGroup: THREE.Group, count: number): void {
  while (stickyGroup.children.length > 0) {
    const child = stickyGroup.children.pop() as THREE.Mesh;
    child.geometry?.dispose();
    (child.material as THREE.Material)?.dispose();
  }
  const palette = [0xebb955, 0xe39274, 0x7db0dd, 0x82b890];
  const visible = Math.min(Math.max(count, 1), 8);
  for (let i = 0; i < visible; i++) {
    const mat = new THREE.MeshStandardMaterial({ color: palette[i % palette.length], roughness: 0.85 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.012, 0.28), mat);
    const col = i % 4;
    const row = Math.floor(i / 4);
    mesh.position.set(-0.55 + col * 0.36, 0.008, -0.05 + row * 0.36);
    mesh.rotation.y = ((i % 3) - 1) * 0.16;
    mesh.castShadow = true;
    stickyGroup.add(mesh);
  }
}

export interface PersonalDeskRig {
  group: THREE.Group;
  avatarGroup: THREE.Group;
  hoverRing: THREE.Mesh;
  lampLight: THREE.PointLight;
}

export function buildPersonalDesk(options: {
  zoneId: 'dev1_desk' | 'dev2_desk';
  woodColor: number;
  shirtColor: number;
  accentColor: number;
  monitorTexture: THREE.Texture;
  shadowTex: THREE.Texture;
  facingAngle: number;
}): PersonalDeskRig {
  const { zoneId, woodColor, shirtColor, accentColor, monitorTexture, shadowTex, facingAngle } = options;
  const group = new THREE.Group();
  group.name = zoneId;
  group.rotation.y = facingAngle;

  const woodMat = new THREE.MeshStandardMaterial({ color: woodColor, roughness: 0.62, metalness: 0.04 });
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

  // Small terracotta succulent pot on desk
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.07, 0.14, 14),
    new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.78 })
  );
  pot.position.set(-0.82, 0.89, -0.22);
  pot.castShadow = true;
  group.add(pot);
  const foliage = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.11, 0),
    new THREE.MeshStandardMaterial({ color: 0x5f8d68, roughness: 0.72 })
  );
  foliage.position.set(-0.82, 1.03, -0.22);
  group.add(foliage);

  // Desk lamp
  const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.42, 8), darkMetal);
  lampStem.position.set(0.84, 1.0, -0.22);
  group.add(lampStem);
  const lampHead = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0xf0be86, emissive: 0xffc785, emissiveIntensity: 0.85, roughness: 0.3 })
  );
  lampHead.position.set(0.76, 1.2, -0.18);
  group.add(lampHead);
  const lampLight = new THREE.PointLight(0xffcb8c, 0.9, 4.5, 1.7);
  lampLight.position.set(0.7, 1.12, -0.1);
  group.add(lampLight);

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

  // Stylized wooden/clay studio developer figurine (animated breathing)
  const avatarGroup = new THREE.Group();
  avatarGroup.position.set(0, 0.55, 0.82);
  const torso = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.18, 0.28, 6, 12),
    new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.72 })
  );
  torso.position.y = 0.32;
  torso.castShadow = true;
  avatarGroup.add(torso);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.165, 16, 14),
    new THREE.MeshStandardMaterial({ color: 0xeec6a4, roughness: 0.64 })
  );
  head.position.y = 0.68;
  head.castShadow = true;
  avatarGroup.add(head);
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.172, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
    new THREE.MeshStandardMaterial({ color: zoneId === 'dev1_desk' ? 0x2a2420 : 0x5c3624, roughness: 0.82 })
  );
  hair.position.set(0, 0.7, 0.02);
  avatarGroup.add(hair);
  group.add(avatarGroup);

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
  return { group, avatarGroup, hoverRing, lampLight };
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

export function buildWallClock(): {
  group: THREE.Group;
  minuteHand: THREE.Object3D;
  hourHand: THREE.Object3D;
} {
  const group = new THREE.Group();
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.045, 12, 32),
    new THREE.MeshStandardMaterial({ color: 0x232840, roughness: 0.35, metalness: 0.7 })
  );
  group.add(rim);

  const face = new THREE.Mesh(
    new THREE.CircleGeometry(0.4, 32),
    new THREE.MeshStandardMaterial({ color: 0xfffdf9, roughness: 0.6 })
  );
  face.position.z = -0.01;
  group.add(face);

  const handMat = new THREE.MeshStandardMaterial({ color: 0x232840, roughness: 0.4 });
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.22, 0.015), handMat);
  hourHand.geometry.translate(0, 0.08, 0);
  hourHand.position.z = 0.015;
  group.add(hourHand);

  const minuteHand = new THREE.Mesh(
    new THREE.BoxGeometry(0.02, 0.31, 0.015),
    new THREE.MeshStandardMaterial({ color: 0x9a5438, roughness: 0.4 })
  );
  minuteHand.geometry.translate(0, 0.12, 0);
  minuteHand.position.z = 0.025;
  group.add(minuteHand);

  return { group, minuteHand, hourHand };
}
