import * as THREE from 'three';
import { markSurface } from './orbitalMaterials';
import {
  createCockpitMfdTexture,
  createSolarPanelTexture,
  createSpacecraftHullTexture,
} from './textures';

export interface SpacecraftModel {
  root: THREE.Group;
  canopyGlass: THREE.Mesh;
  cockpitAnchor: THREE.Object3D;
  updateInstruments: (speed: number, altitude: number, dir: [number, number], behind: boolean) => void;
  /** Exterior meshes hidden while this ship's cockpit camera is active. */
  cockpitOccluders: THREE.Object3D[];
  thrusterCones: THREE.Mesh[];
  shieldBubble: THREE.Mesh;
  beaconLight: THREE.PointLight;
  dispose: () => void;
}

export function createSpacecraftModel(
  playerId: 1 | 2,
  isSoftwareGl: boolean,
  maxAnisotropy: number,
): SpacecraftModel {
  return playerId === 1
    ? buildCrewDragonModel(isSoftwareGl, maxAnisotropy)
    : buildOrionMpcmModel(isSoftwareGl, maxAnisotropy);
}

// One instanced draw for docking alignment tabs, not a group of individual meshes.
function addDockingTabs(root: THREE.Group, z: number, radius: number, material: THREE.Material,
  disposables: Array<{ dispose: () => void }>) {
  const geo = new THREE.BoxGeometry(0.12, 0.075, 0.085);
  const tabs = new THREE.InstancedMesh(geo, material, 12);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6;
    tabs.setMatrixAt(i, matrix.makeRotationZ(angle).setPosition(radius * Math.cos(angle), radius * Math.sin(angle), z));
  }
  tabs.userData.orbitalDetail = true;
  root.add(tabs);
  disposables.push(geo, tabs);
}

// Recessed thermal plate and radial fasteners seen from the chase camera.
function servicePlate(root: THREE.Group, z: number, metal: THREE.Material, insulation: THREE.Material,
  disposables: Array<{ dispose: () => void }>) {
  const plateGeo = new THREE.CircleGeometry(1.29, 48);
  const lipGeo = new THREE.TorusGeometry(1.29, 0.047, 6, 48);
  const latchGeo = new THREE.BoxGeometry(0.16, 0.074, 0.065);
  const plate = new THREE.Mesh(plateGeo, insulation);
  const rim = new THREE.Mesh(lipGeo, metal);
  const latches = new THREE.InstancedMesh(latchGeo, metal, 16);
  const t = new THREE.Matrix4();
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8;
    latches.setMatrixAt(i, t.makeRotationZ(a).setPosition(Math.cos(a) * 1.16, Math.sin(a) * 1.16, 0.03));
  }
  plate.position.z = z;
  plate.add(rim, latches);
  root.add(plate);
  disposables.push(plateGeo, lipGeo, latchGeo, latches);
}

function addCockpitInterior(
  root: THREE.Group,
  callsign: string,
  accentHex: string,
  anchorPos: THREE.Vector3,
  mfdPos: THREE.Vector3,
  disposables: Array<{ dispose: () => void }>,
  maxAnisotropy: number,
): Pick<SpacecraftModel, 'cockpitAnchor' | 'updateInstruments'> {
  const mfdTex = createCockpitMfdTexture(callsign, accentHex, maxAnisotropy);
  disposables.push(mfdTex);

  const consoleMat = new THREE.MeshStandardMaterial({
    color: 0x293747,
    roughness: 0.74,
    metalness: 0.45,
  });
  const mfdMat = new THREE.MeshBasicMaterial({
    map: mfdTex,
  });
  const switchMetalMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.25,
    metalness: 0.9,
  });
  const guardAmberMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    roughness: 0.4,
    metalness: 0.3,
  });
  const ledGreenMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  const ledCyanMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

  disposables.push(
    consoleMat,
    mfdMat,
    switchMetalMat,
    guardAmberMat,
    ledGreenMat,
    ledCyanMat,
  );

  const cockpitGroup = new THREE.Group();
  cockpitGroup.userData.isCockpitInterior = true;
  cockpitGroup.position.copy(mfdPos);
  cockpitGroup.scale.set(0.84, 0.85, 0.96);
  cockpitGroup.visible = false;
  root.add(cockpitGroup);

  // Angled Glare Shield & Console Backing
  const dashGeo = new THREE.BoxGeometry(1.18, 0.34, 0.26);
  const glareGeo = new THREE.BoxGeometry(1.24, 0.05, 0.34);
  disposables.push(dashGeo, glareGeo);

  const dash = new THREE.Mesh(dashGeo, consoleMat);
  dash.rotation.x = -0.28;
  cockpitGroup.add(dash);

  const glare = new THREE.Mesh(glareGeo, consoleMat);
  glare.position.set(0, 0.18, -0.02);
  glare.rotation.x = -0.1;
  cockpitGroup.add(glare);

  // Crisp 3-Panel Glass Cockpit Display Plane
  const screenGeo = new THREE.PlaneGeometry(1.06, 0.28);
  disposables.push(screenGeo);
  const screen = new THREE.Mesh(screenGeo, mfdMat);
  screen.position.set(0, 0.02, 0.135);
  screen.rotation.x = -0.28;
  cockpitGroup.add(screen);

  // Tactile Switch Bank & Guards below MFDs
  const toggleGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.045, 6);
  const knobGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.025, 8);
  const ledGeo = new THREE.BoxGeometry(0.025, 0.015, 0.01);
  disposables.push(toggleGeo, knobGeo, ledGeo);

  for (let i = -5; i <= 5; i++) {
    const sw = new THREE.Mesh(toggleGeo, switchMetalMat);
    sw.position.set(i * 0.085, -0.15, 0.17);
    sw.rotation.x = Math.PI / 2 - 0.3;
    cockpitGroup.add(sw);
  }
  for (const kx of [-0.36, -0.18, 0.18, 0.36]) {
    const knob = new THREE.Mesh(knobGeo, guardAmberMat);
    knob.position.set(kx, -0.15, 0.19);
    knob.rotation.x = Math.PI / 2 - 0.3;
    cockpitGroup.add(knob);
  }
  for (let i = 0; i < 4; i++) {
    const led = new THREE.Mesh(ledGeo, i % 2 === 0 ? ledGreenMat : ledCyanMat);
    led.position.set(-0.24 + i * 0.16, 0.17, 0.12);
    cockpitGroup.add(led);
  }

  // Structural Window Mullions (visible framing Earth/ISS from Cockpit View)
  const postGeo = new THREE.BoxGeometry(0.045, 0.56, 0.06);
  const browGeo = new THREE.BoxGeometry(1.18, 0.05, 0.08);
  disposables.push(postGeo, browGeo);

  for (const px of [-0.53, 0.53]) {
    const post = new THREE.Mesh(postGeo, consoleMat);
    post.position.set(px, 0.48, -0.14);
    post.rotation.x = 0.35;
    if (px < 0) post.rotation.z = -0.16;
    if (px > 0) post.rotation.z = 0.16;
    cockpitGroup.add(post);
  }
  const brow = new THREE.Mesh(browGeo, consoleMat);
  brow.position.set(0, 0.78, -0.02);
  cockpitGroup.add(brow);

  const cockpitAnchor = new THREE.Object3D();
  cockpitAnchor.position.copy(anchorPos);
  root.add(cockpitAnchor);
  const canvas = mfdTex.image as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  const display = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let lastReadout = '';
  return {
    cockpitAnchor,
    updateInstruments(speed, altitude, [x, y], behind) {
      const radarX = Math.round(x * 49);
      const radarY = Math.round(y * 49);
      const readout = `${speed}:${altitude}:${radarX}:${radarY}:${behind}`;
      if (readout === lastReadout) return;
      lastReadout = readout;
      ctx.putImageData(display, 0, 0);
      ctx.fillStyle = '#091322';
      ctx.fillRect(26, 55, 127, 146);
      ctx.font = '14px monospace';
      ctx.fillStyle = '#b8c7d8';
      ctx.fillText('SPEED', 26, 76);
      ctx.fillText('ALTITUDE', 26, 145);
      ctx.font = 'bold 20px monospace';
      ctx.fillStyle = accentHex;
      ctx.fillText(`${speed} M/S`, 26, 104);
      ctx.fillText(`${altitude} KM`, 26, 173);
      ctx.fillRect(417 + radarX, 125 - radarY, 6, 6);
      if (behind) {
        ctx.font = '14px monospace';
        ctx.fillText('TURN AROUND', 372, 213);
      }
      mfdTex.needsUpdate = true;
    },
  };
}

function buildCrewDragonModel(
  isSoftwareGl: boolean,
  maxAnisotropy: number,
): SpacecraftModel {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const hullTex = createSpacecraftHullTexture('dragon', maxAnisotropy);
  const solarTex = createSolarPanelTexture('dragon', maxAnisotropy);
  disposables.push(hullTex, solarTex);

  const whiteHullMat = new THREE.MeshStandardMaterial({
    color: 0xf4f6f8,
    map: hullTex,
    roughness: 0.53,
    metalness: 0.14,
  });
  const darkCarbonMat = new THREE.MeshStandardMaterial({
    color: 0x1c2026,
    roughness: 0.84,
    metalness: 0.22,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.32,
    metalness: 0.82,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    map: solarTex,
    color: 0x738999,
    roughness: 0.24,
    metalness: 0.52,
  });
  const windowMat = new THREE.MeshPhysicalMaterial({
    color: 0x738999,
    roughness: 0.18,
    metalness: 0.1,
    clearcoat: 1.0,
    clearcoatRoughness: 0.12,
    transparent: true,
    opacity: isSoftwareGl ? 0.45 : 0.62,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const exhaustMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const navCyanMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const navGreenMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  const navRedMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

  disposables.push(
    whiteHullMat,
    darkCarbonMat,
    titaniumMat,
    solarMat,
    windowMat,
    exhaustMat,
    navCyanMat,
    navGreenMat,
    navRedMat,
  );

  markSurface(whiteHullMat, 'ceramic');
  markSurface(darkCarbonMat, 'heatshield');
  markSurface(titaniumMat, 'metal');
  markSurface(solarMat, 'solar');
  addDockingTabs(root, -2.57, 0.52, titaniumMat, disposables);

  // 1. Sculpted Dragon Pressurized Capsule (points forward along -Z)
  const capPts = [
    new THREE.Vector2(0.0, 2.35), // Forward docking nose
    new THREE.Vector2(0.55, 2.35),
    new THREE.Vector2(0.72, 2.15),
    new THREE.Vector2(1.18, 1.15),
    new THREE.Vector2(1.42, 0.2),
    new THREE.Vector2(1.45, -0.35),
    new THREE.Vector2(1.22, -0.52), // PICA-X Heat shield bevel
    new THREE.Vector2(0.0, -0.52),
  ];
  const capGeo = new THREE.LatheGeometry(capPts, 36);
  capGeo.rotateX(-Math.PI / 2);
  disposables.push(capGeo);
  const capsule = new THREE.Mesh(capGeo, whiteHullMat);
  capsule.castShadow = !isSoftwareGl;
  capsule.receiveShadow = !isSoftwareGl;
  root.add(capsule);

  // 2. Forward Docking Mechanism Ring & Alignment Petals
  const dockRingGeo = new THREE.TorusGeometry(0.54, 0.065, 10, 24);
  const dockCollarGeo = new THREE.CylinderGeometry(0.46, 0.56, 0.24, 18);
  dockCollarGeo.rotateX(Math.PI / 2);
  disposables.push(dockRingGeo, dockCollarGeo);

  const dockCollar = new THREE.Mesh(dockCollarGeo, titaniumMat);
  dockCollar.position.set(0, 0, -2.42);
  root.add(dockCollar);

  const dockRing = new THREE.Mesh(dockRingGeo, darkCarbonMat);
  dockRing.position.set(0, 0, -2.54);
  root.add(dockRing);

  // 3. PICA-X Heat Shield Base Ring
  const shieldRingGeo = new THREE.CylinderGeometry(1.42, 1.46, 0.24, 32);
  shieldRingGeo.rotateX(Math.PI / 2);
  disposables.push(shieldRingGeo);
  const heatShield = new THREE.Mesh(shieldRingGeo, darkCarbonMat);
  heatShield.position.set(0, 0, 0.42);
  root.add(heatShield);

  // 4. Cylindrical Service Trunk with Wrap-Around Solar Array Panels & 4 Thermal Fins
  const trunkGeo = new THREE.CylinderGeometry(1.43, 1.43, 2.25, 32);
  trunkGeo.rotateX(Math.PI / 2);
  const wrapSolarGeo = new THREE.CylinderGeometry(1.45, 1.45, 1.85, 32, 1, true, -Math.PI * 0.35, Math.PI * 0.7);
  wrapSolarGeo.rotateX(Math.PI / 2);
  const trunkFinGeo = new THREE.BoxGeometry(0.08, 0.42, 2.1);
  disposables.push(trunkGeo, wrapSolarGeo, trunkFinGeo);

  const trunk = new THREE.Mesh(trunkGeo, whiteHullMat);
  trunk.position.set(0, 0, 1.65);
  trunk.castShadow = !isSoftwareGl;
  root.add(trunk);
  servicePlate(root, 2.79, titaniumMat, darkCarbonMat, disposables);

  // Two opposing curved solar blankets hugging the Dragon trunk
  const solarTop = new THREE.Mesh(wrapSolarGeo, solarMat);
  solarTop.position.set(0, 0, 1.65);
  root.add(solarTop);

  const solarBottom = new THREE.Mesh(wrapSolarGeo, solarMat);
  solarBottom.position.set(0, 0, 1.65);
  solarBottom.rotation.z = Math.PI;
  root.add(solarBottom);

  // 4 Trunk stabilizing/radiator fins (cross layout)
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(trunkFinGeo, whiteHullMat);
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    fin.position.set(Math.cos(angle) * 1.56, Math.sin(angle) * 1.56, 1.68);
    fin.rotation.z = angle + Math.PI / 2;
    root.add(fin);
  }

  // 5. 4 Sculpted SuperDraco Thruster Nacelle Fairings around Capsule Skirt
  const podGeo = new THREE.CapsuleGeometry(0.18, 0.65, 6, 10);
  podGeo.rotateX(Math.PI / 2);
  const rcsNozzleGeo = new THREE.CylinderGeometry(0.045, 0.07, 0.14, 8);
  disposables.push(podGeo, rcsNozzleGeo);

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const pod = new THREE.Mesh(podGeo, whiteHullMat);
    pod.position.set(Math.cos(a) * 1.38, Math.sin(a) * 1.38, -0.05);
    root.add(pod);
  }

  // Forward RCS Quad Thrusters on Nose Shoulder
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const rcs = new THREE.Mesh(rcsNozzleGeo, titaniumMat);
    rcs.position.set(Math.cos(a) * 0.85, Math.sin(a) * 0.85, -1.78);
    rcs.rotation.z = a - Math.PI / 2;
    root.add(rcs);
  }

  // 6. Aft Orbital Engine Nozzle Bells & Subtle Vacuum Plumes
  const bellGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.18, 0),
      new THREE.Vector2(0.24, -0.22),
      new THREE.Vector2(0.36, -0.52),
    ],
    14,
  );
  bellGeo.rotateX(-Math.PI / 2);
  const plumeGeo = new THREE.ConeGeometry(0.26, 1.25, 12);
  plumeGeo.rotateX(Math.PI / 2);
  plumeGeo.translate(0, 0, 0.62);
  disposables.push(bellGeo, plumeGeo);

  const thrusterCones: THREE.Mesh[] = [];
  for (const offset of [
    [-0.48, 0],
    [0.48, 0],
    [0, 0.42],
    [0, -0.42],
  ]) {
    const bell = new THREE.Mesh(bellGeo, titaniumMat);
    bell.position.set(offset[0], offset[1], 2.78);
    root.add(bell);

    const plume = new THREE.Mesh(plumeGeo, exhaustMat);
    plume.position.set(offset[0], offset[1], 3.25);
    root.add(plume);
    thrusterCones.push(plume);
  }

  // 7. Forward Flight-Deck Window Canopy + Detailed Cockpit Interior
  const canopyGeo = new THREE.BoxGeometry(1.12, 0.42, 0.14);
  disposables.push(canopyGeo);
  const canopyGlass = new THREE.Mesh(canopyGeo, windowMat);
  canopyGlass.position.set(0, 0.72, -1.25);
  canopyGlass.rotation.x = -0.48;
  canopyGlass.renderOrder = 2;
  root.add(canopyGlass);

  const { cockpitAnchor, updateInstruments } = addCockpitInterior(
    root,
    'DRAGON-1',
    '#38bdf8',
    new THREE.Vector3(0, 0.68, -0.45),
    new THREE.Vector3(0, 0.38, -1.17),
    disposables,
    maxAnisotropy,
  );

  // 8. Communications Antenna & Navigation Lights
  const antGeo = new THREE.CylinderGeometry(0.025, 0.035, 0.65, 8);
  const navGeo = new THREE.SphereGeometry(0.075, 8, 8);
  disposables.push(antGeo, navGeo);

  const antenna = new THREE.Mesh(antGeo, titaniumMat);
  antenna.position.set(0, 1.62, 1.9);
  antenna.rotation.x = 0.25;
  root.add(antenna);

  const portNav = new THREE.Mesh(navGeo, navRedMat);
  portNav.position.set(-1.55, 0, 1.75);
  root.add(portNav);

  const stbdNav = new THREE.Mesh(navGeo, navGreenMat);
  stbdNav.position.set(1.55, 0, 1.75);
  root.add(stbdNav);

  const shieldGeo = new THREE.SphereGeometry(3.4, 20, 16);
  const shieldMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.22,
    wireframe: true,
  });
  disposables.push(shieldGeo, shieldMat);
  const shieldBubble = new THREE.Mesh(shieldGeo, shieldMat);
  shieldBubble.visible = false;
  root.add(shieldBubble);

  const beaconLight = new THREE.PointLight(0x38bdf8, 0.9, 14, 2);
  beaconLight.position.set(0, 1.5, 1.8);
  root.add(beaconLight);

  return {
    root,
    canopyGlass,
    cockpitAnchor,
    updateInstruments,
    cockpitOccluders: root.children.filter(
      (child) => child !== beaconLight && child !== cockpitAnchor && child !== canopyGlass && !child.userData.isCockpitInterior,
    ),
    thrusterCones,
    shieldBubble,
    beaconLight,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

function buildOrionMpcmModel(
  isSoftwareGl: boolean,
  maxAnisotropy: number,
): SpacecraftModel {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const hullTex = createSpacecraftHullTexture('orion', maxAnisotropy);
  const solarTex = createSolarPanelTexture('orion', maxAnisotropy);
  disposables.push(hullTex, solarTex);

  const crewHullMat = new THREE.MeshStandardMaterial({
    color: 0xeff2f6,
    map: hullTex,
    roughness: 0.51,
    metalness: 0.25,
  });
  const kaptonGoldMat = new THREE.MeshStandardMaterial({
    color: 0xd99b26,
    roughness: 0.26,
    metalness: 0.88,
  });
  const avcoatMat = new THREE.MeshStandardMaterial({
    color: 0x2b241f,
    roughness: 0.88,
    metalness: 0.14,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.3,
    metalness: 0.82,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    map: solarTex,
    color: 0x738999,
    roughness: 0.22,
    metalness: 0.55,
  });
  const windowMat = new THREE.MeshPhysicalMaterial({
    color: 0xfde68a,
    roughness: 0.18,
    metalness: 0.1,
    clearcoat: 1.0,
    clearcoatRoughness: 0.12,
    transparent: true,
    opacity: isSoftwareGl ? 0.45 : 0.62,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const exhaustMat = new THREE.MeshBasicMaterial({
    color: 0xfdba74,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const navGreenMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  const navRedMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

  disposables.push(
    crewHullMat,
    kaptonGoldMat,
    avcoatMat,
    titaniumMat,
    solarMat,
    windowMat,
    exhaustMat,
    navGreenMat,
    navRedMat,
  );

  markSurface(crewHullMat, 'ceramic');
  markSurface(kaptonGoldMat, 'foil');
  markSurface(avcoatMat, 'heatshield');
  markSurface(titaniumMat, 'metal');
  markSurface(solarMat, 'solar');
  addDockingTabs(root, -2.55, 0.48, titaniumMat, disposables);

  // 1. Authentic Orion Blunt-Body Conical Crew Module (pointing forward -Z)
  const orionPts = [
    new THREE.Vector2(0.0, 2.25), // Forward docking ring
    new THREE.Vector2(0.52, 2.25),
    new THREE.Vector2(0.68, 2.0),
    new THREE.Vector2(1.56, 0.55), // 57.5 deg conical flare
    new THREE.Vector2(1.64, 0.18),
    new THREE.Vector2(1.48, -0.08),
    new THREE.Vector2(0.0, -0.08),
  ];
  const cmGeo = new THREE.LatheGeometry(orionPts, 36);
  cmGeo.rotateX(-Math.PI / 2);
  disposables.push(cmGeo);
  const crewModule = new THREE.Mesh(cmGeo, crewHullMat);
  crewModule.castShadow = !isSoftwareGl;
  crewModule.receiveShadow = !isSoftwareGl;
  root.add(crewModule);

  // 2. Avcoat Heat Shield Base & Forward Docking Port
  const avcoatGeo = new THREE.CylinderGeometry(1.52, 1.62, 0.22, 32);
  avcoatGeo.rotateX(Math.PI / 2);
  const dockGeo = new THREE.CylinderGeometry(0.45, 0.54, 0.3, 18);
  dockGeo.rotateX(Math.PI / 2);
  const dockTorusGeo = new THREE.TorusGeometry(0.48, 0.055, 8, 22);
  disposables.push(avcoatGeo, dockGeo, dockTorusGeo);

  const heatShield = new THREE.Mesh(avcoatGeo, avcoatMat);
  heatShield.position.set(0, 0, 0.05);
  root.add(heatShield);

  const dock = new THREE.Mesh(dockGeo, titaniumMat);
  dock.position.set(0, 0, -2.35);
  root.add(dock);

  const dockRing = new THREE.Mesh(dockTorusGeo, titaniumMat);
  dockRing.position.set(0, 0, -2.5);
  root.add(dockRing);

  // 3. European Service Module (ESM) Cylinder with Kapton Gold Foil & Structural Bands
  const esmGeo = new THREE.CylinderGeometry(1.38, 1.38, 2.15, 28);
  esmGeo.rotateX(Math.PI / 2);
  const esmBandGeo = new THREE.CylinderGeometry(1.42, 1.42, 0.22, 28);
  esmBandGeo.rotateX(Math.PI / 2);
  disposables.push(esmGeo, esmBandGeo);

  const esm = new THREE.Mesh(esmGeo, kaptonGoldMat);
  esm.position.set(0, 0, 1.25);
  esm.castShadow = !isSoftwareGl;
  root.add(esm);
  servicePlate(root, esm.position.z + 1.09, titaniumMat, avcoatMat, disposables);

  for (const bz of [0.35, 1.25, 2.15]) {
    const band = new THREE.Mesh(esmBandGeo, titaniumMat);
    band.position.set(0, 0, bz);
    root.add(band);
  }

  // 4. Signature Orion 4-Wing Articulated X-Wing Solar Arrays
  const yokeGeo = new THREE.BoxGeometry(0.75, 0.12, 0.28);
  const panelGeo = new THREE.BoxGeometry(2.55, 0.07, 0.92);
  disposables.push(yokeGeo, panelGeo);

  const wingAngles = [Math.PI / 4, (3 * Math.PI) / 4, -(Math.PI / 4), -(3 * Math.PI) / 4];
  for (const angle of wingAngles) {
    const armGroup = new THREE.Group();
    armGroup.position.set(0, 0, 1.45);
    armGroup.rotation.z = angle;

    const yoke = new THREE.Mesh(yokeGeo, titaniumMat);
    yoke.position.set(1.62, 0, 0);
    armGroup.add(yoke);

    const solarWing = new THREE.Mesh(panelGeo, solarMat);
    solarWing.position.set(3.2, 0, 0);
    solarWing.rotation.x = 0.24; // Angled toward orbital sun
    armGroup.add(solarWing);

    root.add(armGroup);
  }

  // 5. AJ10 Main Orbital Maneuvering Engine Bell + Auxiliary RCS Pods
  const mainBellGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.28, 0),
      new THREE.Vector2(0.36, -0.35),
      new THREE.Vector2(0.56, -0.82),
    ],
    18,
  );
  mainBellGeo.rotateX(-Math.PI / 2);
  const auxBellGeo = new THREE.ConeGeometry(0.14, 0.32, 10);
  auxBellGeo.rotateX(-Math.PI / 2);
  const mainPlumeGeo = new THREE.ConeGeometry(0.42, 1.45, 12);
  mainPlumeGeo.rotateX(Math.PI / 2);
  mainPlumeGeo.translate(0, 0, 0.72);
  disposables.push(mainBellGeo, auxBellGeo, mainPlumeGeo);

  const mainBell = new THREE.Mesh(mainBellGeo, titaniumMat);
  mainBell.position.set(0, 0, 2.32);
  root.add(mainBell);

  const thrusterCones: THREE.Mesh[] = [];
  const mainPlume = new THREE.Mesh(mainPlumeGeo, exhaustMat);
  mainPlume.position.set(0, 0, 3.05);
  root.add(mainPlume);
  thrusterCones.push(mainPlume);

  for (const [ax, ay] of [
    [-0.95, 0],
    [0.95, 0],
  ]) {
    const aux = new THREE.Mesh(auxBellGeo, titaniumMat);
    aux.position.set(ax, ay, 2.42);
    root.add(aux);
  }

  // 6. Parabolic High-Gain Communications Dish Antenna
  const dishStemGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.55, 8);
  const dishGeo = new THREE.ConeGeometry(0.38, 0.16, 14, 1, true);
  disposables.push(dishStemGeo, dishGeo);

  const dishStem = new THREE.Mesh(dishStemGeo, titaniumMat);
  dishStem.position.set(0, 1.6, 1.05);
  root.add(dishStem);

  const dish = new THREE.Mesh(dishGeo, crewHullMat);
  dish.position.set(0, 1.88, 1.05);
  dish.rotation.x = 0.65;
  root.add(dish);

  // 7. Forward Crew Module Windows + Detailed Cockpit Interior
  const canopyGeo = new THREE.BoxGeometry(1.18, 0.42, 0.14);
  disposables.push(canopyGeo);
  const canopyGlass = new THREE.Mesh(canopyGeo, windowMat);
  canopyGlass.position.set(0, 0.82, -1.12);
  canopyGlass.rotation.x = -0.52;
  canopyGlass.renderOrder = 2;
  root.add(canopyGlass);

  const { cockpitAnchor, updateInstruments } = addCockpitInterior(
    root,
    'ORION-2',
    '#f59e0b',
    new THREE.Vector3(0, 0.72, -0.35),
    new THREE.Vector3(0, 0.43, -1.09),
    disposables,
    maxAnisotropy,
  );

  // 8. Navigation Strobes on Outer Solar Wingtips
  const navGeo = new THREE.SphereGeometry(0.08, 8, 8);
  disposables.push(navGeo);
  const portNav = new THREE.Mesh(navGeo, navRedMat);
  portNav.position.set(-3.15, 2.95, 1.45);
  root.add(portNav);

  const stbdNav = new THREE.Mesh(navGeo, navGreenMat);
  stbdNav.position.set(3.15, 2.95, 1.45);
  root.add(stbdNav);

  const shieldGeo = new THREE.SphereGeometry(4.2, 20, 16);
  const shieldMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.22,
    wireframe: true,
  });
  disposables.push(shieldGeo, shieldMat);
  const shieldBubble = new THREE.Mesh(shieldGeo, shieldMat);
  shieldBubble.visible = false;
  root.add(shieldBubble);

  const beaconLight = new THREE.PointLight(0xf59e0b, 0.9, 14, 2);
  beaconLight.position.set(0, 1.5, 1.8);
  root.add(beaconLight);

  return {
    root,
    canopyGlass,
    cockpitAnchor,
    updateInstruments,
    cockpitOccluders: root.children.filter(
      (child) => child !== beaconLight && child !== cockpitAnchor && child !== canopyGlass && !child.userData.isCockpitInterior,
    ),
    thrusterCones,
    shieldBubble,
    beaconLight,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

