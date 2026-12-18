import * as THREE from 'three';

function hash2D(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, octaves = 5): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    value += amp * valueNoise(x * freq, y * freq);
    freq *= 2.04;
    amp *= 0.5;
  }
  return value;
}

function continentMask(lonDeg: number, latDeg: number): number {
  const blobs: Array<[number, number, number, number, number]> = [
    // North America
    [-104, 45, 30, 20, 1.0],
    [-118, 58, 26, 14, 0.85],
    [-92, 23, 12, 12, 0.72],
    // South America
    [-60, -12, 16, 24, 1.05],
    [-67, -36, 9, 17, 0.82],
    // Europe
    [15, 50, 20, 13, 0.92],
    [18, 63, 12, 10, 0.78],
    // Africa
    [18, 8, 24, 24, 1.08],
    [26, -18, 15, 17, 0.92],
    // Asia
    [76, 54, 48, 22, 1.05],
    [105, 35, 30, 17, 0.96],
    [78, 20, 13, 13, 0.8],
    [136, 61, 24, 13, 0.82],
    [46, 24, 14, 12, 0.84], // Arabian peninsula
    // Australia & Indonesia
    [134, -25, 18, 12, 0.96],
    [116, -2, 14, 7, 0.58],
    // Greenland & Antarctica
    [-42, 72, 15, 10, 0.9],
    [0, -84, 180, 10, 1.0],
  ];

  let best = 0;
  for (let i = 0; i < blobs.length; i++) {
    const [cx, cy, rx, ry, w] = blobs[i];
    const dx = (lonDeg - cx) / rx;
    const dy = (latDeg - cy) / ry;
    const d = Math.sqrt(dx * dx + dy * dy);
    const val = Math.max(0, 1 - d) * w;
    if (val > best) best = val;
  }
  return best;
}

export interface EarthTextureSet {
  albedoMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  nightMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export function createEarthTextures(maxAnisotropy = 4): EarthTextureSet {
  const width = 1024;
  const height = 512;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const albedoCtx = albedoCanvas.getContext('2d')!;
  const albedoImg = albedoCtx.createImageData(width, height);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(width, height);

  const nightCanvas = document.createElement('canvas');
  nightCanvas.width = width;
  nightCanvas.height = height;
  const nightCtx = nightCanvas.getContext('2d')!;
  const nightImg = nightCtx.createImageData(width, height);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bumpCtx = bumpCanvas.getContext('2d')!;
  const bumpImg = bumpCtx.createImageData(width, height);

  const aData = albedoImg.data;
  const rData = roughImg.data;
  const nData = nightImg.data;
  const bData = bumpImg.data;

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);
    const latDeg = 90 - v * 180;
    const absLat = Math.abs(latDeg);

    for (let x = 0; x < width; x++) {
      const u = x / width;
      const lonDeg = u * 360 - 180;

      const angle = u * Math.PI * 2;
      const nx = Math.cos(angle) * 2.8 + 5.0;
      const nz = Math.sin(angle) * 2.8 + 5.0;
      const ny = v * 5.6;

      const detail = fbm(nx + ny * 0.3, nz + ny * 0.8, 5);
      const fine = fbm(nx * 3.8 + 14, nz * 3.8 + ny * 2.4, 4);
      const ridge = 1.0 - Math.abs(fine * 2.0 - 1.0);
      const mask = continentMask(lonDeg, latDeg);
      const elevation = mask * 0.78 + detail * 0.44 - 0.37;

      const iceThreshold = 73 + (detail - 0.5) * 14;
      const isIce = absLat > iceThreshold || latDeg < -76;

      let r = 0;
      let g = 0;
      let b = 0;
      let roughnessByte = 52; // Ocean glossy ~0.20
      let bumpByte = 0;
      let cityGlow = 0;

      if (isIce) {
        r = 224 + fine * 22;
        g = 232 + fine * 18;
        b = 240 + fine * 12;
        roughnessByte = 165;
        bumpByte = 90;
      } else if (elevation > 0.03) {
        // Landmasses: photorealistic muted forest greens, Sahara ochres, rocky mountain ridges
        const desertBelt = Math.max(0, 1 - Math.abs(absLat - 25) / 17);
        const arid = desertBelt * (0.35 + fine * 0.65);
        const boreal = Math.max(0, Math.min(1, (absLat - 46) / 22));
        const mountain = Math.min(1, Math.max(0, (elevation - 0.2) * 2.8 + ridge * 0.25));

        const forestR = 34 + fine * 22;
        const forestG = 68 + fine * 26;
        const forestB = 36 + fine * 14;

        const desertR = 164 + fine * 28;
        const desertG = 138 + fine * 24;
        const desertB = 96 + fine * 18;

        r = forestR + (desertR - forestR) * arid;
        g = forestG + (desertG - forestG) * arid;
        b = forestB + (desertB - forestB) * arid;

        // Boreal tundra tint
        r = r + (74 - r) * boreal * 0.5;
        g = g + (86 - g) * boreal * 0.5;
        b = b + (70 - b) * boreal * 0.5;

        // Alpine rock / snow ridges
        const snowLine = Math.max(0, (mountain - 0.58) * 2.4);
        r = r + (116 - r) * mountain * 0.65 + (225 - r) * snowLine;
        g = g + (112 - g) * mountain * 0.65 + (230 - g) * snowLine;
        b = b + (108 - b) * mountain * 0.65 + (235 - b) * snowLine;

        roughnessByte = 220; // Matte land ~0.86
        bumpByte = Math.min(255, Math.round(60 + elevation * 260 + ridge * 70));

        // Coastal & temperate city light clusters
        if (absLat < 60 && mountain < 0.45) {
          const coastFactor = Math.max(0, 1 - (elevation - 0.03) * 6.5);
          const urbanNoise = hash2D(Math.floor(x * 0.65), Math.floor(y * 0.65));
          const metroCluster = fbm(nx * 5.2 + 3, nz * 5.2 + ny * 3.1, 3);
          if (urbanNoise > 0.78 && metroCluster > 0.52) {
            cityGlow = Math.min(1, (coastFactor * 0.75 + 0.35) * (urbanNoise - 0.72) * 4.0);
          }
        }
      } else {
        // Deep realistic orbital ocean palette (deep navy-indigo with subtle coastal shelves)
        const shelf = Math.max(0, Math.min(1, (elevation + 0.1) / 0.13));
        const deepR = 7;
        const deepG = 28;
        const deepB = 72;

        const shallowR = 16;
        const shallowG = 78;
        const shallowB = 124;

        r = deepR + (shallowR - deepR) * shelf + fine * 4;
        g = deepG + (shallowG - deepG) * shelf + fine * 7;
        b = deepB + (shallowB - deepB) * shelf + fine * 10;
        roughnessByte = 56; // Ocean catches crisp solar specular glint
        bumpByte = 0;
      }

      const idx = (y * width + x) * 4;
      aData[idx] = Math.min(255, Math.max(0, r));
      aData[idx + 1] = Math.min(255, Math.max(0, g));
      aData[idx + 2] = Math.min(255, Math.max(0, b));
      aData[idx + 3] = 255;

      rData[idx] = roughnessByte;
      rData[idx + 1] = roughnessByte;
      rData[idx + 2] = roughnessByte;
      rData[idx + 3] = 255;

      bData[idx] = bumpByte;
      bData[idx + 1] = bumpByte;
      bData[idx + 2] = bumpByte;
      bData[idx + 3] = 255;

      nData[idx] = Math.round(cityGlow * 255);
      nData[idx + 1] = Math.round(cityGlow * 195);
      nData[idx + 2] = Math.round(cityGlow * 105);
      nData[idx + 3] = 255;
    }
  }

  albedoCtx.putImageData(albedoImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  nightCtx.putImageData(nightImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  const nightMap = new THREE.CanvasTexture(nightCanvas);
  nightMap.colorSpace = THREE.SRGBColorSpace;
  nightMap.wrapS = THREE.RepeatWrapping;
  nightMap.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAnisotropy;

  return { albedoMap, roughnessMap, nightMap, bumpMap };
}

export function createCloudTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const width = 1024;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  const data = img.data;

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);
    const latFactor = Math.sin(v * Math.PI);
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const angle = u * Math.PI * 2;
      const nx = Math.cos(angle) * 3.8 + 11.0;
      const nz = Math.sin(angle) * 3.8 + 11.0;
      const ny = v * 7.2;

      const swirl = fbm(nx + Math.sin(ny * 2.5) * 0.55, nz + ny * 0.9, 5);
      const wisps = fbm(nx * 3.1 + 25, nz * 3.1 + ny * 2.2, 4);
      const density = swirl * 0.65 + wisps * 0.35;

      // Realistic patchy cyclone/trade-wind cloud bands
      const alpha = Math.max(0, Math.min(1, (density - 0.48) * 3.8)) * (0.4 + 0.6 * latFactor);
      const idx = (y * width + x) * 4;
      data[idx] = 248;
      data[idx + 1] = 250;
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(alpha * 215);
    }
  }

  ctx.putImageData(img, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = maxAnisotropy;
  return texture;
}

export function createSolarPanelTexture(
  variant: 'iss' | 'orion' | 'dragon' = 'iss',
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  if (variant === 'iss') {
    // ISS Kapton-gold/amber-tinted & dark-silicon photovoltaic blankets
    ctx.fillStyle = '#181410';
    ctx.fillRect(0, 0, size, size);
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, 'rgba(180, 120, 42, 0.34)');
    grad.addColorStop(0.5, 'rgba(30, 58, 110, 0.45)');
    grad.addColorStop(1, 'rgba(146, 94, 34, 0.32)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  } else {
    // Deep sapphire/indigo aerospace GaAs solar cells
    ctx.fillStyle = '#09152e';
    ctx.fillRect(0, 0, size, size);
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, 'rgba(30, 64, 175, 0.28)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0.35)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  // Fine photovoltaic cell grid & silver busbars
  ctx.strokeStyle = variant === 'iss' ? 'rgba(217, 170, 96, 0.45)' : 'rgba(148, 163, 184, 0.42)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= size; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
  }
  for (let i = 0; i <= size; i += 32) {
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = maxAnisotropy;
  return texture;
}

export function createSpacecraftHullTexture(
  style: 'dragon' | 'orion',
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // NASA / SpaceX matte-white & light-titanium thermal protection skin
  ctx.fillStyle = style === 'dragon' ? '#edeff2' : '#e5e7eb';
  ctx.fillRect(0, 0, size, size);

  // Subtle thermal tile & panel seams
  ctx.strokeStyle = 'rgba(72, 82, 91, 0.16)';
  ctx.lineWidth = 1.5;
  for (let y = 0; y < size; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  for (let x = 0; x < size; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }

  // Soft variation between thermal blankets and the darker seal at the base.
  const skirt = ctx.createLinearGradient(0, 155, 0, 235);
  skirt.addColorStop(0, 'rgba(56, 59, 64, 0)');
  skirt.addColorStop(0.7, 'rgba(56, 59, 64, 0.16)');
  skirt.addColorStop(1, 'rgba(56, 59, 64, 0)');
  ctx.fillStyle = skirt;
  ctx.fillRect(0, 155, size, 80);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  return texture;
}

export function createCockpitMfdTexture(
  callsign: string,
  accentHex: string,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Dark glass cockpit bezel
  ctx.fillStyle = '#050b14';
  ctx.fillRect(0, 0, w, h);

  // Draw 3 realistic glass-cockpit MFD panels side-by-side
  const panels = [14, 178, 342];
  for (let p = 0; p < 3; p++) {
    const px = panels[p];
    ctx.fillStyle = '#091322';
    ctx.fillRect(px, 16, 156, 224);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.strokeRect(px, 16, 156, 224);
  }

  // Left MFD: Orbital Navigation & Systems Bars
  ctx.fillStyle = accentHex;
  ctx.font = 'bold 15px monospace';
  ctx.fillText(callsign.toUpperCase(), 26, 40);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '12px monospace';
  ctx.fillText('RCS FUEL', 26, 72);
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(26, 80, 118, 12);
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('O2 / CABIN', 26, 116);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(26, 124, 126, 12);
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('SOLAR PWR', 26, 160);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(26, 168, 110, 12);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText('SYS NOMINAL', 26, 214);

  // Center MFD: Artificial Horizon / Orbital Attitude Ball
  const cx = 256;
  const cy = 128;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 56, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(cx - 60, cy - 60, 120, 60);
  ctx.fillStyle = '#451a03';
  ctx.fillRect(cx - 60, cy, 120, 60);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 56, cy);
  ctx.lineTo(cx + 56, cy);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('ATTITUDE', cx - 32, 38);

  // Right MFD: ISS Rendezvous Radar Crosshair
  const rx = 420;
  const ry = 128;
  ctx.strokeStyle = '#1e3a5f';
  ctx.lineWidth = 1.5;
  for (const rad of [20, 40, 58]) {
    ctx.beginPath();
    ctx.arc(rx, ry, rad, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(rx - 60, ry);
  ctx.lineTo(rx + 60, ry);
  ctx.moveTo(rx, ry - 60);
  ctx.lineTo(rx, ry + 60);
  ctx.stroke();

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('WAYPOINT', rx - 32, 38);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  return texture;
}
