import * as THREE from 'three';
import { markSurface } from './orbitalMaterials';
import { GRAPHICS_QUALITY, type GraphicsTier } from './graphics';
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
  setGraphics: (tier: GraphicsTier) => void;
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
  const sunTarget = new THREE.Object3D();
  sunTarget.position.copy(ISS_POSITION);
  scene.add(sunTarget);
  const sunLight = new THREE.DirectionalLight(0xfffcf7, 3.25);
  sunLight.position.copy(sunDir).multiplyScalar(800).add(ISS_POSITION);
  sunLight.target = sunTarget;
  if (!isSoftwareGl) {
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 200;
    sunLight.shadow.camera.far = 1250;
    const d = 55;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.035;
  }
  scene.add(sunLight);
  disposables.push(sunLight.shadow);

  // Subtle cool-blue Earthshine bounce from below + near-black space ambient
  const hemiLight = new THREE.HemisphereLight(0x43557d, 0x85baff, 0.76);
  scene.add(hemiLight);

  // Distant crisp Solar Disc (realistic angular glare)
  const sunDiscGeo = new THREE.SphereGeometry(7, 20, 12);
  const sunDiscMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb });
  // Shared radial mask keeps stars round and gives the Sun a soft falloff.
  const glowSize = 32;
  const glowPixels = new Uint8Array(glowSize * glowSize * 4);
  for (let y = 0; y < glowSize; y++) {
    for (let x = 0; x < glowSize; x++) {
      const radius = Math.hypot((2 * x + 1) / glowSize - 1, (2 * y + 1) / glowSize - 1);
      const falloff = Math.max(0, 1 - radius);
      const offset = (y * glowSize + x) * 4;
      glowPixels.set([255, 255, 255, Math.round(255 * falloff * falloff)], offset);
    }
  }
  const glowMap = new THREE.DataTexture(glowPixels, glowSize, glowSize);
  glowMap.magFilter = THREE.LinearFilter;
  glowMap.minFilter = THREE.LinearFilter;
  glowMap.needsUpdate = true;
  const sunHaloMat = new THREE.SpriteMaterial({
    map: glowMap,
    color: 0xffdf9a,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  disposables.push(sunDiscGeo, sunDiscMat, glowMap, sunHaloMat);
  const sunDisc = new THREE.Mesh(sunDiscGeo, sunDiscMat);
  sunDisc.position.copy(sunDir).multiplyScalar(1300);
  scene.add(sunDisc);
  const sunHalo = new THREE.Sprite(sunHaloMat);
  sunHalo.scale.set(116, 116, 1);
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
    size: 2.3,
    map: glowMap,
    depthWrite: false,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.66,
  });
  disposables.push(starGeo, starMat);
  const stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);

  // 3. Photorealistic Earth with Ocean Specular, Mountain Bump, Day/Night City Lights, Clouds & Thin Atmosphere
  const earthGroup = new THREE.Group();
  scene.add(earthGroup);

  const earthTex = createEarthTextures(maxAnisotropy);
  const loader = new THREE.TextureLoader();
  let disposed = false;
  let requestedWidth = 0;
  let mapRequest = 0;
  let imageMaps: THREE.Texture[] = [];
  const nightUniform = { value: earthTex.nightMap as THREE.Texture };
  const photographicUniform = { value: 0 };
  const surfaceDetail = { value: 0 };
  const cloudTex = createCloudTexture(maxAnisotropy);
  disposables.push(
    earthTex.albedoMap,
    earthTex.roughnessMap,
    earthTex.nightMap,
    earthTex.bumpMap,
    cloudTex,
  );

  // At least 96 meridians keep the independently rotating cloud shell
  // above the surface, even between the vertices of a low-quality globe.
  const segments = isSoftwareGl ? 96 : 144;
  const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, segments, segments / 2);
  const earthMat = new THREE.MeshStandardMaterial({
    map: earthTex.albedoMap,
    roughnessMap: earthTex.roughnessMap,
    roughness: 0.92,
    metalness: 0.0,
    bumpMap: earthTex.bumpMap,
    bumpScale: 0.18,
  });

  // Inject night-side city lights cleanly along the solar terminator
  earthMat.onBeforeCompile = (shader) => {
    shader.uniforms.uNightMap = nightUniform;
    shader.uniforms.uPhotographic = photographicUniform;
    shader.uniforms.uSurfaceDetail = surfaceDetail;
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
         uniform float uPhotographic;
         uniform float uSurfaceDetail;
         uniform vec3 uSunDir;
         varying vec3 vEarthWorldNormal;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         float ocean = smoothstep(0.012, 0.088, diffuseColor.b - max(diffuseColor.r, diffuseColor.g));
         roughnessFactor = mix(roughnessFactor, mix(0.94, 0.38, ocean), uPhotographic);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float sunDot = dot(normalize(vEarthWorldNormal), normalize(uSunDir));
         float nightMask = 1.0 - smoothstep(-0.16, 0.06, sunDot);
         vec3 nightSample = texture2D(uNightMap, vMapUv).rgb;
         vec3 cityLight = mix(nightSample, nightSample * vec3(1.0, 0.72, 0.38), uPhotographic) * nightMask * 0.94;
         float dusk = (sunDot + 0.055) * 14.0;
         float twilight = exp(-dusk * dusk);
         float grazing = 1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
         float haze = grazing * grazing * grazing;
         totalEmissiveRadiance += haze * (vec3(0.064, 0.22, 0.52) * smoothstep(-0.2, 0.45, sunDot)
             + vec3(0.035, 0.12, 0.24) * twilight);
         totalEmissiveRadiance += diffuseColor.rgb * vec3(0.02, 0.04, 0.075) * twilight;
         totalEmissiveRadiance += cityLight;
`,
      )
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
         if (uSurfaceDetail > 0.0) {
           vec3 eye = normalize(vViewPosition);
           vec3 sunView = normalize(mat3(viewMatrix) * uSunDir);
           float glint = pow(max(0.0, dot(normalize(eye + sunView), normal)), 160.0);
           totalEmissiveRadiance += vec3(0.38, 0.54, 0.64) * glint * ocean * uSurfaceDetail
             * smoothstep(0.0, 0.28, dot(normalize(vEarthWorldNormal), uSunDir)) * uPhotographic;
         }`);
  };

  disposables.push(earthGeo, earthMat);
  const earthMesh = new THREE.Mesh(earthGeo, earthMat);
  earthMat.envMapIntensity = 0.035;
  earthMesh.rotation.y = -0.85;
  earthGroup.add(earthMesh);

  // Detailed Orbital Cloud Layer
  const cloudGeo = new THREE.SphereGeometry(EARTH_RADIUS + 0.9, segments, segments / 2);
  const cloudMat = new THREE.MeshStandardMaterial({
    map: cloudTex,
    roughness: 0.92,
    metalness: 0.0,
    transparent: true,
    opacity: 0.76,
    depthWrite: false,
  });
  // Give high clouds finer filaments. Fade reflected light after sunset
  // so the soft blue fill for nearby ships never lights the night side.
  cloudMat.onBeforeCompile = shader => {
    shader.uniforms.uDetail = surfaceDetail;
    shader.uniforms.uSun = { value: sunDir };
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uDetail;
      uniform vec3 uSun;`).replace('#include <opaque_fragment>', `
      float incidence = dot(normal, mat3(viewMatrix) * uSun);
      float daylight = smoothstep(-0.17, 0.32, incidence);
      if (uDetail > 0.0) {
        float wisps = texture2D(map, vMapUv * 6.0).a;
        diffuseColor.a *= mix(1.0, 0.64 + wisps, uDetail);
      }
      diffuseColor.a *= mix(0.09, 1.0, daylight);
      outgoingLight *= mix(vec3(0.65,0.78,1.0), vec3(1.0), daylight);
      #include <opaque_fragment>`);
  };
  disposables.push(cloudGeo, cloudMat);
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  earthGroup.add(cloudMesh);

  // Thin, Crisp Blue Rayleigh Atmospheric Limb (matches NASA orbital photography)
  const atmosGeo = new THREE.SphereGeometry(EARTH_RADIUS + 4.2, segments, segments / 2);
  const atmosMat = new THREE.ShaderMaterial({
    uniforms: {
      sunDirection: { value: sunDir.clone() },
      scatterDetail: { value: 0 },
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
      uniform float scatterDetail;
      varying vec3 vNormalWorld;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float rim = 1.0 - abs(dot(viewDir, vNormalWorld));
        float incidence = dot(vNormalWorld, sunDirection);
        float day = smoothstep(-0.24, 0.52, incidence);
        float twilight = smoothstep(-0.28, -0.07, incidence) * (1.0 - smoothstep(0.0, 0.26, incidence));
        float glow = pow(clamp(rim, 0.0, 1.0), 8.0);
        vec3 blue = mix(vec3(0.016, 0.048, 0.17), vec3(0.10, 0.38, 0.88), day);
        vec3 rimLight = vec3(0.06, 0.23, 0.48) * twilight * scatterDetail;
        gl_FragColor = vec4(blue + rimLight, glow * (0.11 + 0.74 * max(day, twilight)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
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
  issGroup.rotation.set(0.14, 0.18, -0.12);
  scene.add(issGroup);

  // 5. Realistic Moving Space Debris (defunct upper-stage shells, MLI foil, rock fragments)
  const debris = buildRealisticDebris(scene, disposables);

  return {
    earthGroup,
    earthMesh,
    cloudMesh,
    issGroup,
    debris,
    setGraphics(tier) {
      const quality = GRAPHICS_QUALITY[tier];
      sunHalo.visible = quality.glare;
      surfaceDetail.value = tier === 'ultra' ? 1 : tier === 'high' ? 0.5 : 0;
      starMat.size = tier === 'low' ? 2.3 : 1.85;
      sunHaloMat.opacity = tier === 'ultra' ? 0.58 : 0.38;
      atmosMat.uniforms.scatterDetail.value = tier === 'ultra' ? 1.32 : tier === 'low' ? 0 : 1;
      starGeo.setDrawRange(0, tier === 'low' ? Math.min(starCount, 900) : starCount);
      issGroup.traverse((object) => {
        if (object.userData.ultra) object.visible = tier === 'ultra';
        if (object.userData.detail) object.visible = tier !== 'low';
      });

      const width = quality.textureWidth;
      if (width === requestedWidth) return;
      requestedWidth = width;
      const request = ++mapRequest;
      const loadMap = (name: string, size: number) =>
        loader.loadAsync(`${import.meta.env.BASE_URL}textures/earth-${name}-${size}.webp`);
      void Promise.allSettled([loadMap('day', width), loadMap('night', Math.min(width, 2048))]).then((result) => {
        const [day, night] = result;
        if (disposed || request !== mapRequest || day.status !== 'fulfilled' || night.status !== 'fulfilled') {
          for (const map of result) {
            if (map.status === 'fulfilled') map.value.dispose();
          }
          if (!disposed && request === mapRequest) requestedWidth = 0;
          return;
        }
        for (const map of imageMaps) map.dispose();
        imageMaps = [day.value, night.value];
        for (const map of imageMaps) {
          map.colorSpace = THREE.SRGBColorSpace;
          map.anisotropy = Math.min(maxAnisotropy, 4);
        }
        earthMat.map = day.value;
        earthMat.bumpMap = null;
        earthMat.roughnessMap = null;
        earthMat.needsUpdate = true;
        nightUniform.value = night.value;
        photographicUniform.value = 1;
      });
    },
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
      disposed = true;
      imageMaps.forEach((map) => map.dispose());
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
    roughness: 0.63,
    metalness: 0.13,
  });
  const trussMetalMat = new THREE.MeshStandardMaterial({
    color: 0x8d99ae,
    roughness: 0.38,
    metalness: 0.78,
  });
  const kaptonMat = new THREE.MeshStandardMaterial({
    color: 0xd99b26,
    roughness: 0.33,
    metalness: 0.88,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    map: solarTex,
    color: 0xffffff,
    roughness: 0.34,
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

  markSurface(moduleWhiteMat, 'ceramic');
  markSurface(trussMetalMat, 'metal');
  markSurface(kaptonMat, 'foil');
  markSurface(solarMat, 'solar');
  markSurface(radiatorMat, 'ceramic');
  markSurface(darkPortMat, 'metal');

  // 1. Integrated Truss Structure (ITS) — Port & Starboard main girder spine (along X)
  const mainTrussGeo = new THREE.BoxGeometry(44, 0.56, 0.70);
  const crossBraceGeo = new THREE.BoxGeometry(0.15, 1.15, 1.25);
  disposables.push(mainTrussGeo, crossBraceGeo);

  const mainTruss = new THREE.Mesh(mainTrussGeo, trussMetalMat);
  mainTruss.castShadow = !isSoftwareGl;
  mainTruss.receiveShadow = !isSoftwareGl;
  iss.add(mainTruss);

  const transform = new THREE.Object3D();
  const braceCount = 17;
  const braces = new THREE.InstancedMesh(crossBraceGeo, trussMetalMat, braceCount);
  const diagonalGeo = new THREE.BoxGeometry(Math.hypot(2.5, 0.88), 0.075, 0.085);
  const diagonals = new THREE.InstancedMesh(diagonalGeo, trussMetalMat, (braceCount - 1) * 2);
  disposables.push(diagonalGeo, braces, diagonals);
  for (let i = 0; i < braceCount; i++) {
    transform.position.set(-20 + i * 2.5, 0, 0);
    transform.updateMatrix();
    braces.setMatrixAt(i, transform.matrix);
  }
  for (let i = 0; i < braceCount - 1; i++) {
    for (const side of [0, 1]) {
      transform.position.set(-18.75 + i * 2.5, 0, side === 0 ? -0.53 : 0.53);
      transform.rotation.z = (i % 2 === 0 ? 1 : -1) * Math.atan2(0.88, 2.5);
      transform.updateMatrix();
      diagonals.setMatrixAt(i * 2 + side, transform.matrix);
    }
  }
  diagonals.userData.detail = true;
  iss.add(braces, diagonals);
  transform.rotation.set(0, 0, 0);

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

  // Solar blankets, masts and joints share one draw per material in each view.
  const sawXPositions = [-20.4, -14.8, 14.8, 20.4];
  const blankets = new THREE.InstancedMesh(blanketGeo, solarMat, 16);
  const masts = new THREE.InstancedMesh(mastGeo, trussMetalMat, 4);
  const joints = new THREE.InstancedMesh(betaGimbalGeo, kaptonMat, 4);
  const sparGeo = new THREE.BoxGeometry(2.37, 0.085, 0.055);
  const spars = new THREE.InstancedMesh(sparGeo, kaptonMat, 16 * 9);
  spars.userData.ultra = true;
  blankets.castShadow = !isSoftwareGl;
  blankets.receiveShadow = !isSoftwareGl;
  disposables.push(blankets, masts, joints, spars, sparGeo);
  iss.add(blankets, masts, joints, spars);
  let panel = 0;
  let mount = 0;
  for (const sx of sawXPositions) {
    const matrix = new THREE.Matrix4().makeTranslation(sx, 0, 0);
    joints.setMatrixAt(mount, matrix);
    masts.setMatrixAt(mount++, matrix);
    for (const zSign of [-1, 1]) {
      for (const bOffset of [-1.35, 1.35]) {
        const tilt = 0.24;
        const x = sx + bOffset * Math.cos(tilt);
        const y = bOffset * Math.sin(tilt);
        matrix.makeRotationZ(tilt).setPosition(x, y, zSign * 8.1);
        blankets.setMatrixAt(panel, matrix);
        for (let seam = 0; seam <= 8; seam++) {
          matrix.setPosition(x, y, zSign * (1.2 + 13.8 * seam / 8));
          spars.setMatrixAt(panel * 9 + seam, matrix);
        }
        panel++;
      }
    }
  }

  // 7. 6 Large White Thermal Control Radiators (S1 & P1 Trusses)
  const radPanelGeo = new THREE.BoxGeometry(1.5, 0.06, 8.2);
  disposables.push(radPanelGeo);
  for (const rx of [-8.8, -6.8, -4.8, 4.8, 6.8, 8.8]) {
    const rad = new THREE.Mesh(radPanelGeo, radiatorMat);
    rad.position.set(rx, 0.45, 4.8);
    rad.receiveShadow = !isSoftwareGl;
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

  // EVA handholds around the station's cylindrical lab modules. One shared
  // instanced draw, with no changes to docking areas, collision bounds or path.
  const railGeo = new THREE.BoxGeometry(0.07, 0.07, 0.61);
  const rails = new THREE.InstancedMesh(railGeo, trussMetalMat, 48);
  const supportGeo = new THREE.BoxGeometry(0.19, 0.065, 0.08);
  const supports = new THREE.InstancedMesh(supportGeo, trussMetalMat, 96);
  const railTransform = new THREE.Matrix4();
  let railIndex = 0;
  for (const center of [-7.2, -3.5, 4, 8.6]) {
    const radius = center === -7.2 ? 1.22 : 1.12;
    for (const angle of [Math.PI / 6, Math.PI * 5 / 6, Math.PI * 7 / 6, Math.PI * 11 / 6]) {
      for (const z of [-0.75, 0, 0.75]) {
        railTransform.makeRotationZ(angle).setPosition(
          Math.cos(angle) * (radius + 0.13), -0.35 + Math.sin(angle) * (radius + 0.13), center + z);
        rails.setMatrixAt(railIndex, railTransform);
        for (const offset of [-0.27, 0.27]) {
          railTransform.setPosition(
            Math.cos(angle) * (radius + 0.055), -0.35 + Math.sin(angle) * (radius + 0.055), center + z + offset);
          supports.setMatrixAt(railIndex * 2 + Number(offset > 0), railTransform);
        }
        railIndex++;
      }
    }
  }
  rails.userData.orbitalDetail = supports.userData.orbitalDetail = true;
  iss.add(rails, supports);
  disposables.push(railGeo, rails, supportGeo, supports);

  // Module ribs and radiator folds share instanced draws on both viewports.
  const ribGeo = new THREE.TorusGeometry(1.12, 0.035, 5, 16);
  const ribs = new THREE.InstancedMesh(ribGeo, radiatorMat, 9);
  let ribIndex = 0;
  for (const center of [-3.5, 4, 8.6]) {
    for (const offset of [-1.55, 0, 1.55]) {
      transform.position.set(0, -0.35, center + offset);
      transform.updateMatrix();
      ribs.setMatrixAt(ribIndex++, transform.matrix);
    }
  }
  const foldGeo = new THREE.BoxGeometry(1.46, 0.06, 0.032);
  const folds = new THREE.InstancedMesh(foldGeo, trussMetalMat, 48);
  let foldIndex = 0;
  for (const x of [-8.8, -6.8, -4.8, 4.8, 6.8, 8.8]) {
    for (let i = 0; i < 8; i++) {
      transform.position.set(x, 0.48, 1.45 + i * 0.94);
      transform.updateMatrix();
      folds.setMatrixAt(foldIndex++, transform.matrix);
    }
  }
  const antennaMastGeo = new THREE.CylinderGeometry(0.045, 0.1, 1.8, 8);
  const antennaDishGeo = new THREE.SphereGeometry(0.78, 16, 8, 0, 2 * Math.PI, 0, Math.PI / 2);
  antennaDishGeo.scale(1, 0.32, 1);
  const antennaMast = new THREE.Mesh(antennaMastGeo, trussMetalMat);
  antennaMast.position.set(4.1, 0.76, -7.2);
  const antennaDish = new THREE.Mesh(antennaDishGeo, radiatorMat);
  antennaDish.position.set(4.1, 1.7, -7.2);
  antennaDish.rotation.z = -0.44;
  const details = new THREE.Group();
  details.userData.detail = true;
  details.add(ribs, folds, antennaMast, antennaDish);
  iss.add(details);
  disposables.push(ribGeo, ribs, foldGeo, folds, antennaMastGeo, antennaDishGeo);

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
    roughness: 0.79,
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
    // A few slow fragments below the gates are reachable in a detour.
    // The rest form a distant belt outside the playable corridor.
    const orbitRadius = i < 10 ? 108 + (i * 19) % 60 : 256 + (i * 19) % 42;
    const orbitY = i < 10 ? 241 + (i % 5) * 2 : 254 + (i * 23) % 44;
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

