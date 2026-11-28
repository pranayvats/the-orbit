import * as THREE from 'three';

const PARTICLE_COUNT = 28;
const _worldPos = new THREE.Vector3();
const _worldDir = new THREE.Vector3();
const _localEmit = new THREE.Vector3();

function createPlumeSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(186, 230, 253, 0.7)');
  grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ThrusterParticleSystem {
  private points: THREE.Points;
  private positions: Float32Array;
  private velocities: Float32Array;
  private ages: Float32Array;
  private lifetimes: Float32Array;
  private cursor = 0;
  private budget = PARTICLE_COUNT;
  private emitAcc = 0;
  private geometry: THREE.BufferGeometry;
  private material: THREE.PointsMaterial;
  private spriteTex: THREE.CanvasTexture;

  constructor(scene: THREE.Scene, tintHex: number) {
    this.positions = new Float32Array(PARTICLE_COUNT * 3);
    this.velocities = new Float32Array(PARTICLE_COUNT * 3);
    this.ages = new Float32Array(PARTICLE_COUNT);
    this.lifetimes = new Float32Array(PARTICLE_COUNT);

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.ages[i] = 99;
      this.lifetimes[i] = 0.35;
      this.positions[i * 3 + 1] = -9999;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(this.positions, 3),
    );

    this.spriteTex = createPlumeSpriteTexture();
    this.material = new THREE.PointsMaterial({
      size: 1.5,
      map: this.spriteTex,
      color: tintHex,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  public setBudget(count: number) {
    if (this.budget === count) return;
    this.budget = count;
    this.cursor = 0;
    this.geometry.setDrawRange(0, count);
    this.reset();
  }

  public setVisible(visible: boolean) {
    this.points.visible = visible;
  }

  public reset() {
    this.emitAcc = 0;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.ages[i] = 99;
      this.positions[i * 3 + 1] = -9999;
    }
    const posAttr = this.geometry.attributes.position as THREE.BufferAttribute;
    posAttr.needsUpdate = true;
  }

  private spawn(
    shipPos: THREE.Vector3,
    shipQuat: THREE.Quaternion,
    localOffsetX: number,
    localOffsetY: number,
    localOffsetZ: number,
    dirZ: number,
    speed: number,
    life: number,
  ) {
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % this.budget;

    _localEmit.set(localOffsetX, localOffsetY, localOffsetZ).applyQuaternion(shipQuat);
    _worldPos.copy(shipPos).add(_localEmit);

    _worldDir.set(
      (Math.random() - 0.5) * 0.16,
      (Math.random() - 0.5) * 0.16,
      dirZ,
    ).applyQuaternion(shipQuat);

    this.positions[idx * 3] = _worldPos.x;
    this.positions[idx * 3 + 1] = _worldPos.y;
    this.positions[idx * 3 + 2] = _worldPos.z;

    this.velocities[idx * 3] = _worldDir.x * speed;
    this.velocities[idx * 3 + 1] = _worldDir.y * speed;
    this.velocities[idx * 3 + 2] = _worldDir.z * speed;

    this.ages[idx] = 0;
    this.lifetimes[idx] = life;
  }

  public update(
    delta: number,
    shipPos: THREE.Vector3,
    shipQuat: THREE.Quaternion,
    throttle: number,
    brake: number,
    aftOffsetZ: number,
    fwdOffsetZ: number,
    active: boolean,
  ) {
    const intensity = Math.max(throttle, brake * 0.85);
    this.material.size = 0.7 + intensity * 0.95;
    this.material.opacity = 0.24 + intensity * 0.55;

    if (active) {
      const rate = throttle > 0.05 ? 24 + throttle * 30 : brake > 0.05 ? 22 + brake * 24 : 9;
      this.emitAcc += delta * rate * (this.budget / PARTICLE_COUNT);
      while (this.emitAcc >= 1) {
        this.emitAcc -= 1;
        if (brake > 0.05) {
          // Forward retro-RCS jets fire forward (+Z is aft, -Z is forward)
          const side = Math.random() > 0.5 ? 0.85 : -0.85;
          this.spawn(shipPos, shipQuat, side, 0.15, fwdOffsetZ, -1, 14 + brake * 18, 0.24);
        } else {
          // Aft orbital engine exhaust scales with acceleration
          const speed = 12 + throttle * 24;
          const spreadX = (Math.random() - 0.5) * 0.4;
          this.spawn(shipPos, shipQuat, spreadX, 0, aftOffsetZ, 1, speed, 0.22 + throttle * 0.18);
        }
      }
    }

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.ages[i] += delta;
      if (this.ages[i] >= this.lifetimes[i]) {
        this.positions[i * 3 + 1] = -9999;
        continue;
      }
      this.positions[i * 3] += this.velocities[i * 3] * delta;
      this.positions[i * 3 + 1] += this.velocities[i * 3 + 1] * delta;
      this.positions[i * 3 + 2] += this.velocities[i * 3 + 2] * delta;
    }

    const posAttr = this.geometry.attributes.position as THREE.BufferAttribute;
    posAttr.needsUpdate = true;
  }

  public dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.spriteTex.dispose();
  }
}
