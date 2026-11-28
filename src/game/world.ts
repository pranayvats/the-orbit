import * as THREE from 'three';
import {
  createCloudTexture,
  createEarthTextures,
  createSolarPanelTexture,
} from './textures';

export const EARTH_RADIUS = 220;
export const ORBIT_MIN_RADIUS = 238;
export const ORBIT_IDEAL_RADIUS = 272;
export const ORBIT_MAX_RADIUS = 345;
export const ISS_POSITION = new THREE.Vector3(0, 274, -70);

export interface DebrisItem {
  mesh: THREE.Group;
  orbitAngle: number;
  orbitRadius: number;
  orbitSpeed: number;
  orbitY: number;
  spinAxis: THREE.Vector3;
  spinSpeed: number;
  hitRadius: number;
}

export interface OrbitalWorld {
  earthGroup: THREE.Group;
  earthMesh: THREE.Mesh;
  cloudMesh: THREE.Mesh;
  issGroup: THREE.Group;
  debris: DebrisItem[];
  update: (delta: number, elapsed: number) => void;
  dispose: () => void;
}

export function createOrbitalWorld(
  scene: THREE.Scene,
  isSoftwareGl: boolean,
  maxAnisotropy: number,
): OrbitalWorld {
  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Natural Orbital Sunlight (High-contrast directional solar key + subtle earthshine fill)
  const sunDir = new THREE.Vector3(560, 340, 420).normalize();
  const sunLight = new THREE.DirectionalLight(0xfff9ee, 3.1);
  sunLight.position.copy(sunDir).multiplyScalar(800);
  if (!isSoftwareGl) {
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 200;
    sunLight.shadow.camera.far = 1250;
    const d = 175;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.02;
  }
  scene.add(sunLight);

  // Subtle cool-blue Earthshine bounce from below + near-black space ambient
  const hemiLight = new THREE.HemisphereLight(0x28436b, 0x1d4ed8, 0.34);
  scene.add(hemiLight);

  // Distant crisp Solar Disc (realistic angular glare)
  const sunDiscGeo = new THREE.SphereGeometry(18, 32, 24);
  const sunDiscMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb });
  const sunHaloGeo = new THREE.SphereGeometry(30, 32, 24);
  const sunHaloMat = new THREE.MeshBasicMaterial({
    color: 0xfef3c7,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  disposables.push(sunDiscGeo, sunDiscMat, sunHaloGeo, sunHaloMat);
  const sunDisc = new THREE.Mesh(sunDiscGeo, sunDiscMat);
  sunDisc.position.copy(sunDir).multiplyScalar(1300);
  scene.add(sunDisc);
  const sunHalo = new THREE.Mesh(sunHaloGeo, sunHaloMat);
  sunHalo.position.copy(sunDisc.position);
  scene.add(sunHalo);

  // 2. Subtle Deep-Space Starfield (pinprick stars with realistic stellar temperatures)
  const starCount = isSoftwareGl ? 1800 : 3200;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  const starPalette = [
    new THREE.Color(0xffffff),
    new THREE.Color(0xe2e8f0),
    new THREE.Color(0xdbeafe),
    new THREE.Color(0xfef3c7),
  ];

  for (let i = 0; i < starCount; i++) {
    const u = Math.random();
    const v = Math.random();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const radius = 1400 + Math.random() * 450;

    starPos[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
    starPos[i * 3 + 2] = radius * Math.cos(phi);

    const c = starPalette[i % starPalette.length];
    const mag = 0.35 + Math.pow(Math.random(), 2.2) * 0.65;
    starCol[i * 3] = c.r * mag;
    starCol[i * 3 + 1] = c.g * mag;
    starCol[i * 3 + 2] = c.b * mag;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
  const starMat = new THREE.PointsMaterial({
    size: 2.1,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
  });
  disposables.push(starGeo, starMat);
  const stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);

  // 3. Photorealistic Earth with Ocean Specular, Mountain Bump, Day/Night City Lights, Clouds & Thin Atmosphere
  const earthGroup = new THREE.Group();
  scene.add(earthGroup);

  const earthTex = createEarthTextures(maxAnisotropy);
  const cloudTex = createCloudTexture(maxAnisotropy);
  disposables.push(
    earthTex.albedoMap,
    earthTex.roughnessMap,
    earthTex.nightMap,
    earthTex.bumpMap,
    cloudTex,
  );

  const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, isSoftwareGl ? 48 : 96, isSoftwareGl ? 32 : 64);
  const earthMat = new THREE.MeshStandardMaterial({
    map: earthTex.albedoMap,
    roughnessMap: earthTex.roughnessMap,
    roughness: 1.0,
    metalness: 0.06,
    bumpMap: earthTex.bumpMap,
    bumpScale: 0.48,
  });

  // Inject night-side city lights cleanly along the solar terminator
  earthMat.onBeforeCompile = (shader) => {
    shader.uniforms.uNightMap = { value: earthTex.nightMap };
    shader.uniforms.uSunDir = { value: sunDir };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vEarthWorldNormal;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
         vEarthWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uNightMap;
         uniform vec3 uSunDir;
         varying vec3 vEarthWorldNormal;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float sunDot = dot(normalize(vEarthWorldNormal), normalize(uSunDir));
         float nightMask = (1.0 - smoothstep(-0.22, 0.14, sunDot));
         vec3 cityLight = texture2D(uNightMap, vMapUv).rgb * nightMask * 1.45;
         totalEmissiveRadiance += cityLight;`,
      );
  };

  disposables.push(earthGeo, earthMat);
  const earthMesh = new THREE.Mesh(earthGeo, earthMat);
  earthMesh.receiveShadow = !isSoftwareGl;
  earthMesh.rotation.y = -0.85;
  earthGroup.add(earthMesh);

  // Detailed Orbital Cloud Layer
  const cloudGeo = new THREE.SphereGeometry(EARTH_RADIUS + 2.5, isSoftwareGl ? 32 : 64, isSoftwareGl ? 24 : 48);
  const cloudMat = new THREE.MeshStandardMaterial({
    map: cloudTex,
    roughness: 0.92,
    metalness: 0.0,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  disposables.push(cloudGeo, cloudMat);
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  earthGroup.add(cloudMesh);

  // Thin, Crisp Blue Rayleigh Atmospheric Limb (matches NASA orbital photography)
  const atmosGeo = new THREE.SphereGeometry(EARTH_RADIUS + 8.5, isSoftwareGl ? 32 : 64, isSoftwareGl ? 24 : 48);
  const atmosMat = new THREE.ShaderMaterial({
    uniforms: {
      sunDirection: { value: sunDir.clone() },
    },
    vertexShader: `
      varying vec3 vNormalWorld;
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 sunDirection;
      varying vec3 vNormalWorld;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float rim = clamp(1.0 - max(0.0, dot(viewDir, -vNormalWorld)), 0.0, 1.0);
        float glow = pow(rim, 5.2);
        float dayFactor = smoothstep(-0.28, 0.45, dot(vNormalWorld, sunDirection));
        vec3 dayAtmos = vec3(0.24, 0.53, 1.0);
        vec3 terminatorAtmos = vec3(0.14, 0.32, 0.72);
        vec3 col = mix(terminatorAtmos, dayAtmos, dayFactor);
        gl_FragColor = vec4(col, glow * (0.18 + 0.72 * dayFactor));
      }
    `,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  disposables.push(atmosGeo, atmosMat);
  const atmosMesh = new THREE.Mesh(atmosGeo, atmosMat);
  earthGroup.add(atmosMesh);

  // 4. Recognisable International Space Station (ISS)
  const issGroup = buildRealisticISS(isSoftwareGl, maxAnisotropy, disposables);
  issGroup.position.copy(ISS_POSITION);
  issGroup.rotation.set(0.14, 0.35, -0.06);
  scene.add(issGroup);

  // 5. Realistic Moving Space Debris (defunct upper-stage shells, MLI foil, rock fragments)
  const debris = buildRealisticDebris(scene, disposables);

  return {
    earthGroup,
    earthMesh,
    cloudMesh,
    issGroup,
    debris,
    update: (delta: number, elapsed: number) => {
      earthMesh.rotation.y += delta * 0.006;
      cloudMesh.rotation.y += delta * 0.0095;

      issGroup.position.y = ISS_POSITION.y + Math.sin(elapsed * 0.35) * 0.45;

      for (let i = 0; i < debris.length; i++) {
        const d = debris[i];
        d.orbitAngle += d.orbitSpeed * delta;
        const x = Math.sin(d.orbitAngle) * d.orbitRadius;
        const z = -Math.cos(d.orbitAngle) * d.orbitRadius;
        d.mesh.position.set(x, d.orbitY, z);
        d.mesh.rotateOnAxis(d.spinAxis, d.spinSpeed * delta);
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

function buildRealisticISS(
  isSoftwareGl: boolean,
  maxAnisotropy: number,
  disposables: Array<{ dispose: () => void }>,
): THREE.Group {
  const iss = new THREE.Group();

  const solarTex = createSolarPanelTexture('iss', maxAnisotropy);
  disposables.push(solarTex);

  const moduleWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xe8ecf0,
    roughness: 0.46,
    metalness: 0.28,
  });
  const trussMetalMat = new THREE.MeshStandardMaterial({
    color: 0x8d99ae,
    roughness: 0.38,
    metalness: 0.78,
  });
  const kaptonMat = new THREE.MeshStandardMaterial({
    color: 0xd99b26,
    roughness: 0.25,
    metalness: 0.88,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    map: solarTex,
    color: 0xffffff,
    roughness: 0.24,
    metalness: 0.48,
    side: THREE.DoubleSide,
  });
  const radiatorMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.62,
    metalness: 0.14,
  });
  const darkPortMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.55,
    metalness: 0.7,
  });

  disposables.push(
    moduleWhiteMat,
    trussMetalMat,
    kaptonMat,
    solarMat,
    radiatorMat,
    darkPortMat,
  );

  // 1. Integrated Truss Structure (ITS) — Port & Starboard main girder spine (along X)
  const mainTrussGeo = new THREE.BoxGeometry(44, 0.95, 1.05);
  const crossBraceGeo = new THREE.BoxGeometry(0.18, 1.15, 1.25);
  disposables.push(mainTrussGeo, crossBraceGeo);

  const mainTruss = new THREE.Mesh(mainTrussGeo, trussMetalMat);
  mainTruss.castShadow = !isSoftwareGl;
  iss.add(mainTruss);

  for (let x = -20; x <= 20; x += 2.5) {
    const brace = new THREE.Mesh(crossBraceGeo, trussMetalMat);
    brace.position.set(x, 0, 0);
    iss.add(brace);
  }

  // 2. Pressurized Module Spine (along Z: Zvezda aft -> Zarya -> Unity -> Destiny -> Harmony fwd)
  const moduleBodyGeo = new THREE.CylinderGeometry(1.12, 1.12, 4.4, 16);
  moduleBodyGeo.rotateX(Math.PI / 2);
  const nodeGeo = new THREE.CylinderGeometry(1.22, 1.22, 2.4, 16);
  nodeGeo.rotateX(Math.PI / 2);
  const collarGeo = new THREE.CylinderGeometry(1.28, 1.28, 0.25, 16);
  collarGeo.rotateX(Math.PI / 2);
  disposables.push(moduleBodyGeo, nodeGeo, collarGeo);

  // Harmony (Node 2) forward
  const harmony = new THREE.Mesh(nodeGeo, moduleWhiteMat);
  harmony.position.set(0, -0.35, -7.2);
  iss.add(harmony);

  // Destiny US Lab
  const destiny = new THREE.Mesh(moduleBodyGeo, moduleWhiteMat);
  destiny.position.set(0, -0.35, -3.5);
  iss.add(destiny);

  // Unity (Node 1) under S0 truss
  const unity = new THREE.Mesh(nodeGeo, moduleWhiteMat);
  unity.position.set(0, -0.35, 0.2);
  iss.add(unity);

  // Zarya FGB (with dark thermal trim)
  const zarya = new THREE.Mesh(moduleBodyGeo, moduleWhiteMat);
  zarya.position.set(0, -0.35, 4.0);
  iss.add(zarya);

  // Zvezda Service Module (aft)
  const zvezda = new THREE.Mesh(moduleBodyGeo, moduleWhiteMat);
  zvezda.position.set(0, -0.35, 8.6);
  iss.add(zvezda);

  // Berthing adapter rings between modules
  for (const cz of [-5.8, -1.4, 1.7, 6.3]) {
    const collar = new THREE.Mesh(collarGeo, darkPortMat);
    collar.position.set(0, -0.35, cz);
    iss.add(collar);
  }

  // 3. Columbus (ESA, Starboard) & Kibo + Exposed Facility (JAXA, Port) attached to Harmony
  const labSideGeo = new THREE.CylinderGeometry(0.95, 0.95, 4.5, 14);
  labSideGeo.rotateZ(Math.PI / 2);
  const kiboPalletGeo = new THREE.BoxGeometry(2.6, 0.55, 2.0);
  disposables.push(labSideGeo, kiboPalletGeo);

  const columbus = new THREE.Mesh(labSideGeo, moduleWhiteMat);
  columbus.position.set(3.4, -0.35, -7.2);
  iss.add(columbus);

  const kibo = new THREE.Mesh(labSideGeo, moduleWhiteMat);
  kibo.position.set(-3.4, -0.35, -7.2);
  iss.add(kibo);

  const kiboEF = new THREE.Mesh(kiboPalletGeo, trussMetalMat);
  kiboEF.position.set(-6.6, -0.45, -7.2);
  iss.add(kiboEF);

  // 4. Quest Airlock (starboard of Unity) & Tranquility + Cupola (nadir facing Earth)
  const airlock = new THREE.Mesh(labSideGeo, moduleWhiteMat);
  airlock.scale.set(0.6, 0.75, 0.75);
  airlock.position.set(2.4, -0.35, 0.2);
  iss.add(airlock);

  const cupolaGeo = new THREE.CylinderGeometry(0.65, 0.92, 0.75, 8);
  disposables.push(cupolaGeo);
  const cupola = new THREE.Mesh(cupolaGeo, darkPortMat);
  cupola.position.set(0, -1.9, 0.2);
  iss.add(cupola);

  // 5. Docked Forward Crew Vehicle (IDA-2) & Aft Soyuz Capsule
  const dockedConeGeo = new THREE.ConeGeometry(0.95, 2.2, 14);
  dockedConeGeo.rotateX(-Math.PI / 2);
  disposables.push(dockedConeGeo);

  const fwdDocked = new THREE.Mesh(dockedConeGeo, moduleWhiteMat);
  fwdDocked.position.set(0, -0.35, -10.2);
  iss.add(fwdDocked);

  const aftSoyuz = new THREE.Mesh(dockedConeGeo, darkPortMat);
  aftSoyuz.rotation.y = Math.PI;
  aftSoyuz.position.set(0, -0.35, 11.9);
  iss.add(aftSoyuz);

  // 6. 8 Double-Blanket Photovoltaic Solar Array Wings (SAW: P6, P4, S4, S6)
  const blanketGeo = new THREE.BoxGeometry(2.35, 0.05, 13.8);
  const mastGeo = new THREE.CylinderGeometry(0.12, 0.12, 29.5, 8);
  mastGeo.rotateX(Math.PI / 2);
  const betaGimbalGeo = new THREE.CylinderGeometry(0.55, 0.55, 1.3, 12);
  disposables.push(blanketGeo, mastGeo, betaGimbalGeo);

  const sawXPositions = [-20.4, -15.6, 15.6, 20.4];
  for (const sx of sawXPositions) {
    const gimbal = new THREE.Mesh(betaGimbalGeo, kaptonMat);
    gimbal.position.set(sx, 0, 0);
    iss.add(gimbal);

    const mast = new THREE.Mesh(mastGeo, trussMetalMat);
    mast.position.set(sx, 0, 0);
    iss.add(mast);

    // Split twin solar blankets (port/starboard of central mast, forward & aft)
    for (const zSign of [-1, 1]) {
      for (const bOffset of [-1.35, 1.35]) {
        const blanket = new THREE.Mesh(blanketGeo, solarMat);
        blanket.position.set(sx + bOffset, 0, zSign * 8.1);
        blanket.rotation.z = 0.16;
        iss.add(blanket);
      }
    }
  }

  // 7. 6 Large White Thermal Control Radiators (S1 & P1 Trusses)
  const radPanelGeo = new THREE.BoxGeometry(1.5, 0.06, 8.2);
  disposables.push(radPanelGeo);
  for (const rx of [-8.8, -6.8, -4.8, 4.8, 6.8, 8.8]) {
    const rad = new THREE.Mesh(radPanelGeo, radiatorMat);
    rad.position.set(rx, 0.45, 4.8);
    iss.add(rad);
  }

  // 8. Zarya/Zvezda Aft Russian Solar Wings
  const rusSolarGeo = new THREE.BoxGeometry(5.6, 0.05, 1.4);
  disposables.push(rusSolarGeo);
  for (const rSign of [-1, 1]) {
    const zWing = new THREE.Mesh(rusSolarGeo, solarMat);
    zWing.position.set(rSign * 3.8, -0.35, 8.4);
    iss.add(zWing);
  }

  return iss;
}

function buildRealisticDebris(
  scene: THREE.Scene,
  disposables: Array<{ dispose: () => void }>,
): DebrisItem[] {
  const debrisList: DebrisItem[] = [];

  const rockGeo = new THREE.IcosahedronGeometry(1.3, 1);
  const plateGeo = new THREE.BoxGeometry(2.3, 0.08, 1.3);
  const stageGeo = new THREE.CylinderGeometry(0.7, 0.78, 2.2, 12);

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x6b7280,
    roughness: 0.88,
    metalness: 0.15,
    flatShading: true,
  });
  const foilMat = new THREE.MeshStandardMaterial({
    color: 0xd99b26,
    roughness: 0.28,
    metalness: 0.88,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.4,
    metalness: 0.75,
  });

  disposables.push(rockGeo, plateGeo, stageGeo, rockMat, foilMat, titaniumMat);

  const count = 34;
  for (let i = 0; i < count; i++) {
    const group = new THREE.Group();
    const kind = i % 3;

    if (kind === 0) {
      const m1 = new THREE.Mesh(rockGeo, rockMat);
      m1.scale.set(1.2, 0.85, 1.0);
      group.add(m1);
    } else if (kind === 1) {
      const stage = new THREE.Mesh(stageGeo, titaniumMat);
      const panel = new THREE.Mesh(plateGeo, foilMat);
      panel.position.set(1.15, 0.1, 0);
      panel.rotation.z = 0.45;
      group.add(stage, panel);
    } else {
      const plate = new THREE.Mesh(plateGeo, foilMat);
      const strut = new THREE.Mesh(stageGeo, titaniumMat);
      strut.scale.set(0.3, 1.1, 0.3);
      strut.rotation.z = 1.1;
      group.add(plate, strut);
    }

    const scale = 0.8 + ((i * 37) % 10) * 0.07;
    group.scale.setScalar(scale);

    const orbitAngle = -1.1 + (i / count) * 2.2;
    const orbitRadius = 256 + ((i * 19) % 42);
    const orbitY = 254 + ((i * 23) % 44);
    const orbitSpeed = (i % 2 === 0 ? 1 : -1) * (0.018 + (i % 5) * 0.005);

    group.position.set(
      Math.sin(orbitAngle) * orbitRadius,
      orbitY,
      -Math.cos(orbitAngle) * orbitRadius,
    );
    scene.add(group);

    debrisList.push({
      mesh: group,
      orbitAngle,
      orbitRadius,
      orbitSpeed,
      orbitY,
      spinAxis: new THREE.Vector3(
        Math.sin(i + 1),
        Math.cos(i * 1.7),
        Math.sin(i * 2.3),
      ).normalize(),
      spinSpeed: 0.55 + (i % 4) * 0.3,
      hitRadius: 2.1 * scale,
    });
  }

  return debrisList;
}
