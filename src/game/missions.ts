import * as THREE from 'three';
import { projectConstellation } from './checkpoints';
import { FESTIVAL_CHECKPOINTS, TARGET_NAMES } from './festivalCourse';
import { createSolarPanelTexture } from './textures';
import { soundManager } from './sound';
import { resetShipPhysics, type ShipPhysics } from './physics';
import type { DebrisItem } from './world';

export interface RaceRing {
  group: THREE.Group;
  name: string;
  sign: THREE.Sprite;
  position: THREE.Vector3;
  normal: THREE.Vector3;
  p1Marker: THREE.Mesh;
  p2Marker: THREE.Mesh;
  p1Glow: THREE.Mesh;
  p2Glow: THREE.Mesh;
  radius: number;
}

export interface DataCapsule {
  name: string;
  body: THREE.Group;
  group: THREE.Group;
  position: THREE.Vector3;
  active: boolean;
  respawnTimer: number;
}

export interface RescueSatellite {
  group: THREE.Group;
  basePos: THREE.Vector3;
  beacon: THREE.Mesh;
  beaconMat: THREE.MeshBasicMaterial;
  needsRescue: boolean;
  respawnTimer: number;
  p1Progress: number;
  p2Progress: number;
}

export interface MissionScoreState {
  scoreP1: number;
  scoreP2: number;
  capsulesP1: number;
  capsulesP2: number;
  satellitesP1: number;
  satellitesP2: number;
  ringsP1: number;
  ringsP2: number;
  debrisHitsP1: number;
  debrisHitsP2: number;
  nextRingP1: number;
  nextRingP2: number;
  rescuingProgressP1: number;
  rescuingProgressP2: number;
}

export interface MissionStepResult {
  eventP1: string | null;
  eventP2: string | null;
}

const _tmpVec = new THREE.Vector3();
const _tmpVec2 = new THREE.Vector3();
const _segment = new THREE.Vector3();
const _segmentToPoint = new THREE.Vector3();

// If a pilot strays this far from their active checkpoint, return them to its approach side.
export const RING_RETURN_DISTANCE = 115;
export const RING_RETURN_OFFSET = 30;

// Leave room to turn on approach, but retry quickly after overshooting.
function needsReturn(previous: THREE.Vector3, position: THREE.Vector3, centre: THREE.Vector3, normal: THREE.Vector3) {
  _segment.subVectors(position, centre);
  const distanceSq = _segment.lengthSq();
  if (distanceSq > RING_RETURN_DISTANCE ** 2) return true;
  // The quick retry is only for a missed approach. The plane also extends
  // across side missions, where the pilot must be free to turn back.
  const ahead = _segment.dot(normal);
  const lateralSq = Math.max(0, distanceSq - ahead * ahead);
  return lateralSq < 24 ** 2 && ahead > 28 && _segment.subVectors(previous, centre).dot(normal) <= 28;
}

/** Squared distance from a point to the ship's movement segment for fast-pass pickup checks. */
function distanceToMovementSegmentSquared(
  point: THREE.Vector3,
  previous: THREE.Vector3,
  current: THREE.Vector3,
): number {
  _segment.copy(current).sub(previous);
  const lengthSq = _segment.lengthSq();
  if (lengthSq < 1e-8) return point.distanceToSquared(current);
  _segmentToPoint.copy(point).sub(previous);
  const t = THREE.MathUtils.clamp(_segmentToPoint.dot(_segment) / lengthSq, 0, 1);
  _segment.multiplyScalar(t).add(previous);
  return point.distanceToSquared(_segment);
}

/** True only when the ship crosses the checkpoint plane inside the ring opening. */
function crossesCheckpoint(
  center: THREE.Vector3,
  normal: THREE.Vector3,
  previous: THREE.Vector3,
  current: THREE.Vector3,
  radius: number,
): boolean {
  const previousSide = _segmentToPoint.copy(previous).sub(center).dot(normal);
  _segment.copy(current).sub(previous);
  const currentSide = previousSide + _segment.dot(normal);

  // Score only a forward crossing, including a frame ending exactly on the plane.
  if (previousSide >= 0 || currentSide < 0 || Math.abs(previousSide - currentSide) < 1e-8) {
    return false;
  }

  const t = previousSide / (previousSide - currentSide);
  _segment.multiplyScalar(t).add(previous);
  return _segment.distanceToSquared(center) <= radius * radius;
}

export class MissionManager {
  private root = new THREE.Group();
  private rings: RaceRing[] = [];
  private capsules: DataCapsule[] = [];
  private satellites: RescueSatellite[] = [];
  private disposables: Array<{ dispose: () => void }> = [];
  private previousP1 = new THREE.Vector3();
  private previousP2 = new THREE.Vector3();
  private hasPreviousPositions = false;

  public state: MissionScoreState = this.createInitialState();

  constructor(scene: THREE.Scene, maxAnisotropy: number) {
    scene.add(this.root);
    this.buildRings();
    this.buildCapsules();
    this.buildSatellites(maxAnisotropy);
    this.root.visible = false;
  }

  private createInitialState(): MissionScoreState {
    return {
      scoreP1: 0,
      scoreP2: 0,
      capsulesP1: 0,
      capsulesP2: 0,
      satellitesP1: 0,
      satellitesP2: 0,
      ringsP1: 0,
      ringsP2: 0,
      debrisHitsP1: 0,
      debrisHitsP2: 0,
      nextRingP1: 0,
      nextRingP2: 0,
      rescuingProgressP1: 0,
      rescuingProgressP2: 0,
    };
  }

  private playerCount: 1 | 2 = 2;

  public setActive(active: boolean, playerCount: 1 | 2 = 2) {
    this.playerCount = playerCount;
    this.root.visible = active;
    if (active) {
      this.reset(playerCount);
    }
  }

  public reset(playerCount: 1 | 2 = this.playerCount) {
    this.playerCount = playerCount;
    this.state = this.createInitialState();
    this.hasPreviousPositions = false;

    this.capsules.forEach((cap) => {
      cap.active = true;
      cap.respawnTimer = 0;
      cap.group.visible = true;
    });

    this.satellites.forEach((sat) => {
      sat.needsRescue = true;
      sat.respawnTimer = 0;
      sat.p1Progress = 0;
      sat.p2Progress = 0;
      sat.beaconMat.color.setHex(0xf59e0b); // Amber distress
    });

    this.updateRingMarkers();
  }

  private buildRings() {
    const waypoints = FESTIVAL_CHECKPOINTS.map(({ position }) => new THREE.Vector3(...position));
    const ringGeo = new THREE.TorusGeometry(11.5, 0.24, 10, 32);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.35,
      metalness: 0.82,
    });
    const innerGlowGeo = new THREE.TorusGeometry(11.1, 0.08, 8, 32);
    const innerGlowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.4,
    });
    // Bright player-coloured target rings make the next checkpoint stand out at a distance.
    const p1MarkerGeo = new THREE.TorusGeometry(11.8, 0.65, 10, 48);
    const p1MarkerMat = new THREE.MeshBasicMaterial({
      color: 0x38baff,
      transparent: true,
      opacity: 1,
    });
    const p2MarkerGeo = new THREE.TorusGeometry(11.8, 0.65, 10, 48);
    const p2MarkerMat = new THREE.MeshBasicMaterial({
      color: 0xffaa36,
      transparent: true,
      opacity: 1,
    });
    const p1GlowGeo = new THREE.TorusGeometry(12.6, 1.2, 8, 48);
    const p1GlowMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const p2GlowGeo = new THREE.TorusGeometry(12.6, 1.2, 8, 48);
    const p2GlowMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.disposables.push(
      ringGeo,
      ringMat,
      innerGlowGeo,
      innerGlowMat,
      p1MarkerGeo,
      p1MarkerMat,
      p2MarkerGeo,
      p2MarkerMat,
      p1GlowGeo,
      p1GlowMat,
      p2GlowGeo,
      p2GlowMat,
    );

    for (let i = 0; i < waypoints.length; i++) {
      const pos = waypoints[i];
      const nextPos = waypoints[(i + 1) % waypoints.length];
      const previousPos = waypoints[(i + waypoints.length - 1) % waypoints.length];
      const normal = nextPos.clone().sub(pos).normalize()
        .add(pos.clone().sub(previousPos).normalize()).normalize();

      const group = new THREE.Group();
      group.position.copy(pos);
      group.lookAt(pos.clone().add(normal));

      const mainRing = new THREE.Mesh(ringGeo, ringMat);
      const innerGlow = new THREE.Mesh(innerGlowGeo, innerGlowMat);
      const p1Marker = new THREE.Mesh(p1MarkerGeo, p1MarkerMat);
      const p2Marker = new THREE.Mesh(p2MarkerGeo, p2MarkerMat);
      const p1Glow = new THREE.Mesh(p1GlowGeo, p1GlowMat);
      const p2Glow = new THREE.Mesh(p2GlowGeo, p2GlowMat);
      p1Marker.layers.set(1);
      p1Glow.layers.set(1);
      p2Marker.layers.set(2);
      p2Glow.layers.set(2);
      p1Marker.visible = false;
      p2Marker.visible = false;
      p1Glow.visible = false;
      p2Glow.visible = false;

      const sign = this.buildCheckpointSign(FESTIVAL_CHECKPOINTS[i]);
      sign.position.set(0, 21, 0);
      group.add(mainRing, innerGlow, p1Glow, p2Glow, p1Marker, p2Marker, sign);
      this.root.add(group);

      this.rings.push({
        group,
        name: FESTIVAL_CHECKPOINTS[i].name,
        sign,
        position: pos.clone(),
        normal,
        p1Marker,
        p2Marker,
        p1Glow,
        p2Glow,
        radius: 11.2,
      });
    }
  }

  private buildCheckpointSign(checkpoint: Pick<typeof FESTIVAL_CHECKPOINTS[number], 'name' | 'lines'> | { name: string; lines: [] }) {
    const material = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false });
    this.disposables.push(material);
    const sign = new THREE.Sprite(material);
    sign.scale.set(26, 13, 1);
    if (typeof document === 'undefined') return sign;

    const canvas = document.createElement('canvas');
    canvas.width = 384;
    canvas.height = 192;
    const ctx = canvas.getContext('2d');
    if (!ctx) return sign;

    const lines = checkpoint.lines.length ? projectConstellation(checkpoint.lines) : [];
    const points = lines.flat();
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    const left = Math.min(...xs);
    const right = Math.max(...xs);
    const top = Math.min(...ys);
    const bottom = Math.max(...ys);
    const scale = Math.min(180 / (right - left), 97 / (bottom - top));
    const toCanvas = ([x, y]: readonly [number, number]) => [
      192 + (x - (left + right) / 2) * scale,
      58 + (y - (top + bottom) / 2) * scale,
    ] as const;

    ctx.strokeStyle = '#7596b3';
    ctx.lineWidth = 1.8;
    for (const line of lines) {
      ctx.beginPath();
      ctx.moveTo(...toCanvas(line[0]));
      line.slice(1).forEach((star) => ctx.lineTo(...toCanvas(star)));
      ctx.stroke();
    }
    ctx.fillStyle = '#cde7ff';
    for (const star of points) {
      ctx.beginPath();
      ctx.arc(...toCanvas(star), 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!points.length) {
      ctx.beginPath();
      ctx.moveTo(192, 35);
      ctx.lineTo(197, 53);
      ctx.lineTo(217, 58);
      ctx.lineTo(197, 63);
      ctx.lineTo(192, 81);
      ctx.lineTo(187, 63);
      ctx.lineTo(167, 58);
      ctx.lineTo(187, 53);
      ctx.closePath();
      ctx.fill();
    }
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#07101d';
    ctx.lineWidth = 7;
    ctx.strokeText(checkpoint.name.toUpperCase(), 192, 158, 350);
    ctx.fillText(checkpoint.name.toUpperCase(), 192, 158, 350);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    material.map = texture;
    this.disposables.push(texture);
    return sign;
  }

  private buildCapsules() {
    // Shared geometry keeps the large, optional targets inexpensive in split screen.
    const coreGeo = new THREE.CylinderGeometry(0.9, 0.9, 2.2, 12);
    const collarGeo = new THREE.TorusGeometry(1.5, 0.1, 8, 20);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.3,
      metalness: 0.78,
    });
    const collarMat = new THREE.MeshStandardMaterial({
      color: 0xd99b26,
      roughness: 0.25,
      metalness: 0.88,
    });
    const beaconGeo = new THREE.SphereGeometry(0.32, 8, 8);
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });
    const starGeo = new THREE.OctahedronGeometry(1.4);
    const starMat = new THREE.MeshBasicMaterial({ color: 0xa6f9ff });
    const haloGeo = new THREE.TorusGeometry(4.2, 0.11, 6, 24);
    const starHalo = new THREE.MeshBasicMaterial({ color: 0x64ddf6 });
    const shipHalo = new THREE.MeshBasicMaterial({ color: 0xffcb72 });
    this.disposables.push(coreGeo, collarGeo, coreMat, collarMat, beaconGeo, beaconMat,
      starGeo, starMat, haloGeo, starHalo, shipHalo);

    // Spread pickups around the full orbital play area instead of one narrow arc.
    // Vary radius and altitude slightly so capsules are visible from different approaches.
    const capsuleCount = TARGET_NAMES.length;
    const positions = Array.from({ length: capsuleCount }, (_, i) => {
      const angle = (i / capsuleCount) * Math.PI * 2;
      const radius = 73 + (i % 3) * 11;
      return new THREE.Vector3(
        Math.cos(angle) * radius,
        274 + Math.sin(angle * 2) * 11 + ((i % 2) ? 3 : -3),
        -58 + Math.sin(angle) * radius,
      ).clampLength(0, 335);
    });

    for (const [index, pos] of positions.entries()) {
      const group = new THREE.Group();
      group.position.copy(pos);

      const core = new THREE.Mesh(coreGeo, coreMat);
      const collar = new THREE.Mesh(collarGeo, collarMat);
      collar.rotation.x = Math.PI / 3;
      const led = new THREE.Mesh(beaconGeo, beaconMat);
      led.position.set(0, 1.35, 0);
      const body = new THREE.Group();
      const isStar = index % 2 === 0;
      if (isStar) {
        const star = new THREE.Mesh(starGeo, starMat);
        star.scale.y = 1.55;
        body.add(star);
      } else {
        body.add(core, collar, led);
      }
      body.scale.setScalar(1.65);
      const halo = new THREE.Mesh(haloGeo, isStar ? starHalo : shipHalo);
      halo.rotation.y = -Math.atan2(pos.z + 58, pos.x);
      group.add(halo);
      const name = TARGET_NAMES[index];
      const label = this.buildCheckpointSign({ name, lines: [] });
      label.position.y = 6;
      label.scale.set(18, 9, 1);
      label.material.opacity = 0.82;
      group.add(body, label);
      this.root.add(group);

      this.capsules.push({
        name, body, group,
        position: pos.clone(),
        active: true,
        respawnTimer: 0,
      });
    }
  }

  private buildSatellites(maxAnisotropy: number) {
    const solarTex = createSolarPanelTexture('orion', maxAnisotropy);
    this.disposables.push(solarTex);

    const busGeo = new THREE.CylinderGeometry(1.1, 1.1, 2.7, 14);
    const dishGeo = new THREE.LatheGeometry([0, 0.4, 0.8, 1.25].map(r => new THREE.Vector2(r, r * r * 0.34)), 16);
    const wingGeo = new THREE.BoxGeometry(5.4, 0.06, 1.75);
    const beaconGeo = new THREE.SphereGeometry(0.45, 10, 10);

    const busMat = new THREE.MeshStandardMaterial({
      color: 0xd99b26,
      roughness: 0.25,
      metalness: 0.88,
    });
    const dishMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.35,
      metalness: 0.65,
      side: THREE.DoubleSide,
    });
    const wingMat = new THREE.MeshStandardMaterial({
      map: solarTex,
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.52,
    });

    this.disposables.push(busGeo, dishGeo, wingGeo, beaconGeo, busMat, dishMat, wingMat);

    const locations = [
      new THREE.Vector3(-42, 279, -46),
      new THREE.Vector3(48, 272, -96),
      new THREE.Vector3(-12, 265, -148),
      new THREE.Vector3(24, 286, -68),
    ];

    for (const basePos of locations) {
      const group = new THREE.Group();
      group.position.copy(basePos);

      const bus = new THREE.Mesh(busGeo, busMat);
      const dish = new THREE.Mesh(dishGeo, dishMat);
      dish.position.set(0, 1.75, 0);
      dish.rotation.x = Math.PI;

      const wingL = new THREE.Mesh(wingGeo, wingMat);
      wingL.position.set(-3.8, 0, 0);
      const wingR = new THREE.Mesh(wingGeo, wingMat);
      wingR.position.set(3.8, 0, 0);

      const beaconMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
      this.disposables.push(beaconMat);
      const beacon = new THREE.Mesh(beaconGeo, beaconMat);
      beacon.position.set(0, -1.9, 0);

      group.add(bus, dish, wingL, wingR, beacon);
      this.root.add(group);

      this.satellites.push({
        group,
        basePos: basePos.clone(),
        beacon,
        beaconMat,
        needsRescue: true,
        respawnTimer: 0,
        p1Progress: 0,
        p2Progress: 0,
      });
    }
  }

  private updateRingMarkers() {
    for (let i = 0; i < this.rings.length; i++) {
      const active = i === this.state.nextRingP1 || (this.playerCount === 2 && i === this.state.nextRingP2);
      this.rings[i].sign.material.opacity = active ? 1 : 0.32;
      this.rings[i].p1Marker.visible = i === this.state.nextRingP1;
      this.rings[i].p2Marker.visible =
        this.playerCount === 2 && i === this.state.nextRingP2;
      this.rings[i].p1Glow.visible = i === this.state.nextRingP1;
      this.rings[i].p2Glow.visible =
        this.playerCount === 2 && i === this.state.nextRingP2;
    }
  }

  public getNextRing(playerId: 1 | 2) {
    return this.rings[playerId === 1 ? this.state.nextRingP1 : this.state.nextRingP2];
  }

  public getNextRingPosition(playerId: 1 | 2): THREE.Vector3 {
    return this.getNextRing(playerId).position;
  }

  public getStartingPosition(lane: -1 | 0 | 1) {
    const first = this.rings[0];
    const side = new THREE.Vector3(first.normal.z, 0, -first.normal.x).normalize();
    return first.position.clone().addScaledVector(first.normal, -36).addScaledVector(side, lane * 7);
  }

  public update(
    delta: number,
    elapsed: number,
    ship1: ShipPhysics,
    ship2: ShipPhysics,
    debris: DebrisItem[],
    playerCount: 1 | 2 = this.playerCount,
  ): MissionStepResult {
    let eventP1: string | null = null;
    let eventP2: string | null = null;

    // Keep a short movement segment so fast ships cannot skip pickups or checkpoints
    // between rendered frames. A large jump means the ship was reset/teleported.
    if (!this.hasPreviousPositions || ship1.position.distanceToSquared(this.previousP1) > 900) {
      this.previousP1.copy(ship1.position);
    }
    if (!this.hasPreviousPositions || ship2.position.distanceToSquared(this.previousP2) > 900) {
      this.previousP2.copy(ship2.position);
    }
    this.hasPreviousPositions = true;

    // 1. Animate active rings
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      r.p1Marker.rotation.z = elapsed * 1.25;
      r.p2Marker.rotation.z = -elapsed * 1.25;
      // A slow pulse gives the active target a clear glow without a costly light effect.
      const pulse = 1 + Math.sin(elapsed * 2.6) * 0.05;
      r.p1Glow.scale.setScalar(pulse);
      r.p2Glow.scale.setScalar(pulse);
      r.p1Glow.rotation.z = -elapsed * 0.55;
      r.p2Glow.rotation.z = elapsed * 0.55;
    }

    // Keep each pilot near their current checkpoint. Straying too far returns them
    // to the approach side of that same ring, like a racing-game checkpoint reset.
    const ring1 = this.rings[this.state.nextRingP1];
    let returnedP1 = false;
    let returnedP2 = false;
    if (needsReturn(this.previousP1, ship1.position, ring1.position, ring1.normal)) {
      const spawn = ring1.position.clone().addScaledVector(ring1.normal, -RING_RETURN_OFFSET);
      resetShipPhysics(ship1, spawn, ring1.position);
      this.previousP1.copy(spawn);
      returnedP1 = true;
      eventP1 = 'Try again · returned to ring';
    }
    if (
      !returnedP1 &&
      crossesCheckpoint(
        ring1.position,
        ring1.normal,
        this.previousP1,
        ship1.position,
        ring1.radius,
      )
    ) {
      this.state.ringsP1 += 1;
      this.state.scoreP1 += 100;
      ship1.boostRemaining = 0.9;
      this.state.nextRingP1 = (this.state.nextRingP1 + 1) % this.rings.length;
      this.updateRingMarkers();
      soundManager.playRingPass();
      eventP1 = `${ring1.name} cleared! +100`;
    }

    if (playerCount === 2) {
      const ring2 = this.rings[this.state.nextRingP2];
      if (needsReturn(this.previousP2, ship2.position, ring2.position, ring2.normal)) {
        const spawn = ring2.position.clone().addScaledVector(ring2.normal, -RING_RETURN_OFFSET);
        resetShipPhysics(ship2, spawn, ring2.position);
        this.previousP2.copy(spawn);
        returnedP2 = true;
        eventP2 = 'Try again · returned to ring';
      }
      if (
        !returnedP2 &&
        crossesCheckpoint(
          ring2.position,
          ring2.normal,
          this.previousP2,
          ship2.position,
          ring2.radius,
        )
      ) {
        this.state.ringsP2 += 1;
        this.state.scoreP2 += 100;
        ship2.boostRemaining = 0.9;
        this.state.nextRingP2 = (this.state.nextRingP2 + 1) % this.rings.length;
        this.updateRingMarkers();
        soundManager.playRingPass();
        eventP2 = `${ring2.name} cleared! +100`;
      }
    }

    // 2. Data Capsules (spin + pickup + respawn)
    for (let i = 0; i < this.capsules.length; i++) {
      const cap = this.capsules[i];
      if (!cap.active) {
        cap.respawnTimer -= delta;
        if (cap.respawnTimer <= 0) {
          cap.active = true;
          cap.group.visible = true;
        }
        continue;
      }

      cap.body.rotation.y += delta * 1.2;
      cap.group.position.y = cap.position.y + Math.sin(elapsed * 2.2 + i) * 0.65;

      const pickupRadiusSq = 7.5 * 7.5;
      const p1DistanceSq = returnedP1 ? Infinity : distanceToMovementSegmentSquared(
        cap.group.position,
        this.previousP1,
        ship1.position,
      );
      const p2DistanceSq =
        playerCount === 2 && !returnedP2
          ? distanceToMovementSegmentSquared(
              cap.group.position,
              this.previousP2,
              ship2.position,
            )
          : Number.POSITIVE_INFINITY;

      // If both ships reach the same capsule in one frame, award it to the closer
      // approach. Exact ties alternate by capsule index instead of always favoring P1.
      const p1WinsTie = i % 2 === 0;
      const p1Collects =
        p1DistanceSq < pickupRadiusSq &&
        (p1DistanceSq < p2DistanceSq - 1e-6 ||
          (Math.abs(p1DistanceSq - p2DistanceSq) <= 1e-6 && p1WinsTie));
      const p2Collects =
        p2DistanceSq < pickupRadiusSq &&
        (p2DistanceSq < p1DistanceSq - 1e-6 ||
          (Math.abs(p1DistanceSq - p2DistanceSq) <= 1e-6 && !p1WinsTie));

      if (p1Collects || p2Collects) {
        cap.active = false;
        cap.group.visible = false;
        cap.respawnTimer = 6.5;
        if (p1Collects) {
          this.state.capsulesP1 += 1;
          this.state.scoreP1 += 50;
          eventP1 = `${cap.name} target! +50`;
        } else {
          this.state.capsulesP2 += 1;
          this.state.scoreP2 += 50;
          eventP2 = `${cap.name} target! +50`;
        }
        soundManager.playCapsulePickup();
      }
    }

    // 3. Satellite Rescue (fly close for 1.0s to repair)
    this.state.rescuingProgressP1 = 0;
    this.state.rescuingProgressP2 = 0;

    for (let i = 0; i < this.satellites.length; i++) {
      const sat = this.satellites[i];
      sat.group.position.y = sat.basePos.y + Math.sin(elapsed * 1.1 + i * 2) * 0.8;

      if (!sat.needsRescue) {
        sat.group.rotation.z = THREE.MathUtils.damp(sat.group.rotation.z, 0, 4, delta);
        sat.group.rotation.y += delta * 0.35;
        sat.respawnTimer -= delta;
        if (sat.respawnTimer <= 0) {
          sat.needsRescue = true;
          sat.beaconMat.color.setHex(0xf59e0b);
        }
        continue;
      }

      // Damaged satellite tumbles gently and blinks amber
      sat.group.rotation.z = Math.sin(elapsed * 1.6 + i) * 0.38;
      sat.group.rotation.x = Math.cos(elapsed * 1.2 + i) * 0.22;
      const blink = Math.sin(elapsed * 4.5 + i) > 0;
      sat.beaconMat.color.setHex(blink ? 0xf59e0b : 0x78350f);

      const d1 = returnedP1 ? Infinity : ship1.position.distanceTo(sat.group.position);
      const d2 = playerCount === 2 && !returnedP2 ? ship2.position.distanceTo(sat.group.position) : Infinity;
      // Resolve both pilots together. Keep progress above 1 for this frame so
      // the first to finish wins even when both cross the threshold in one tick.
      sat.p1Progress = Math.max(0, sat.p1Progress + (d1 < 11.5 ? delta : -delta / 2));
      sat.p2Progress = Math.max(0, sat.p2Progress + (d2 < 11.5 ? delta : -delta / 2));
      if (Math.max(sat.p1Progress, sat.p2Progress) >= 1) {
        const lead = sat.p1Progress - sat.p2Progress;
        const firstWins = Math.abs(lead) > 1e-6 ? lead > 0
          : Math.abs(d1 - d2) > 1e-6 ? d1 < d2 : i % 2 === 0;
        sat.needsRescue = false;
        sat.p1Progress = sat.p2Progress = 0;
        sat.respawnTimer = 11;
        sat.beaconMat.color.setHex(0x10b981);
        if (firstWins) {
          this.state.satellitesP1++;
          this.state.scoreP1 += 150;
          eventP1 = 'Satellite rescued! +150';
        } else {
          this.state.satellitesP2++;
          this.state.scoreP2 += 150;
          eventP2 = 'Satellite rescued! +150';
        }
        soundManager.playSatelliteRescue();
      }
      if (d1 < 11.5) this.state.rescuingProgressP1 = Math.max(this.state.rescuingProgressP1, sat.p1Progress);
      if (d2 < 11.5) this.state.rescuingProgressP2 = Math.max(this.state.rescuingProgressP2, sat.p2Progress);
    }

    // 4. Space Debris Avoidance (friendly shield bounce, no violence)
    for (let i = 0; i < debris.length; i++) {
      const d = debris[i];
      const hitDist = d.hitRadius + 2.2;

      if (!returnedP1 && ship1.shieldCooldown <= 0) {
        _tmpVec.copy(ship1.position).sub(d.mesh.position);
        const dist = _tmpVec.length();
        if (dist < hitDist && dist > 0.001) {
          _tmpVec.divideScalar(dist);
          ship1.position.addScaledVector(_tmpVec, hitDist - dist + 1.4);
          ship1.speed = ship1.speed * 0.55;
          ship1.shieldCooldown = 2.2;
          this.state.debrisHitsP1 += 1;
          this.state.scoreP1 = Math.max(0, this.state.scoreP1 - 25);
          soundManager.playShieldBump();
          eventP1 = 'Shield Bump! -25';
        }
      }

      if (playerCount === 2 && !returnedP2 && ship2.shieldCooldown <= 0) {
        _tmpVec2.copy(ship2.position).sub(d.mesh.position);
        const dist = _tmpVec2.length();
        if (dist < hitDist && dist > 0.001) {
          _tmpVec2.divideScalar(dist);
          ship2.position.addScaledVector(_tmpVec2, hitDist - dist + 1.4);
          ship2.speed = ship2.speed * 0.55;
          ship2.shieldCooldown = 2.2;
          this.state.debrisHitsP2 += 1;
          this.state.scoreP2 = Math.max(0, this.state.scoreP2 - 25);
          soundManager.playShieldBump();
          eventP2 = 'Shield Bump! -25';
        }
      }
    }

    this.previousP1.copy(ship1.position);
    if (playerCount === 2) this.previousP2.copy(ship2.position);

    return { eventP1, eventP2 };
  }

  public dispose() {
    this.disposables.forEach((d) => d.dispose());
  }
}
