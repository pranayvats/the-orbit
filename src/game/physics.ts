import * as THREE from 'three';
import type { CameraMode, PlayerInput } from './types';
import {
  EARTH_RADIUS,
  ORBIT_MAX_RADIUS,
  ORBIT_MIN_RADIUS,
} from './world';

export interface ShipPhysics {
  id: 1 | 2;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  velocity: THREE.Vector3;
  speed: number;
  maxSpeed: number;
  pitchRate: number;
  yawRate: number;
  rollRate: number;
  cameraMode: CameraMode;
  camPos: THREE.Vector3;
  camQuat: THREE.Quaternion;
  camInitialized: boolean;
  lookYaw: number;
  lookPitch: number;
  boostRemaining: number;
  shieldCooldown: number;
}

// Pre-allocated scratch objects (zero GC per frame)
const _qPitch = new THREE.Quaternion();
const _qYaw = new THREE.Quaternion();
const _qRoll = new THREE.Quaternion();
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);
const _forward = new THREE.Vector3();
const _radial = new THREE.Vector3();
const _desiredCamPos = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _upVec = new THREE.Vector3();
const _offsetVec = new THREE.Vector3();
const _lookQuat = new THREE.Quaternion();
const _lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _matLook = new THREE.Matrix4();
const _targetCamQuat = new THREE.Quaternion();

export function createShipPhysics(
  id: 1 | 2,
  spawnPos: THREE.Vector3,
  spawnLookAt: THREE.Vector3,
): ShipPhysics {
  const m = new THREE.Matrix4().lookAt(spawnPos, spawnLookAt, new THREE.Vector3(0, 1, 0));
  const quat = new THREE.Quaternion().setFromRotationMatrix(m);

  return {
    id,
    position: spawnPos.clone(),
    quaternion: quat,
    velocity: new THREE.Vector3(),
    speed: 14,
    maxSpeed: 54,
    pitchRate: 0,
    yawRate: 0,
    rollRate: 0,
    cameraMode: 'third-person',
    camPos: spawnPos.clone().add(new THREE.Vector3(0, 4, 14)),
    camQuat: quat.clone(),
    camInitialized: false,
    lookYaw: 0,
    lookPitch: 0,
    boostRemaining: 0,
    shieldCooldown: 0,
  };
}

export function resetShipPhysics(
  ship: ShipPhysics,
  spawnPos: THREE.Vector3,
  spawnLookAt: THREE.Vector3,
) {
  const m = new THREE.Matrix4().lookAt(spawnPos, spawnLookAt, new THREE.Vector3(0, 1, 0));
  ship.position.copy(spawnPos);
  ship.quaternion.setFromRotationMatrix(m);
  ship.velocity.set(0, 0, 0);
  ship.speed = 14;
  ship.pitchRate = 0;
  ship.yawRate = 0;
  ship.rollRate = 0;
  ship.lookYaw = 0;
  ship.lookPitch = 0;
  ship.boostRemaining = 0;
  ship.shieldCooldown = 0;
  ship.camInitialized = false;
}

export function updateShipPhysics(
  ship: ShipPhysics,
  input: PlayerInput,
  delta: number,
): void {
  const dt = Math.min(delta, 0.05);

  if (ship.boostRemaining > 0) {
    ship.boostRemaining = Math.max(0, ship.boostRemaining - dt);
  }
  if (ship.shieldCooldown > 0) {
    ship.shieldCooldown = Math.max(0, ship.shieldCooldown - dt);
  }

  // Smoothly damped angular rates (pitch, yaw, roll)
  // Wider steering authority: stronger pitch/yaw turns and faster response,
  // while retaining smooth damping so the ship remains easy to control.
  const targetPitchRate = -input.pitch * 2.35;
  const targetYawRate = -input.yaw * 2.5;
  // Yaw must not accumulate roll. Only bank on explicit L1/R1 or Q/E input.
  const targetRollRate = -input.roll * 2.6;

  const rotLambda = 13;
  ship.pitchRate = THREE.MathUtils.damp(ship.pitchRate, targetPitchRate, rotLambda, dt);
  ship.yawRate = THREE.MathUtils.damp(ship.yawRate, targetYawRate, rotLambda, dt);
  ship.rollRate = THREE.MathUtils.damp(ship.rollRate, targetRollRate, rotLambda, dt);

  _qYaw.setFromAxisAngle(_axisY, ship.yawRate * dt);
  _qPitch.setFromAxisAngle(_axisX, ship.pitchRate * dt);
  _qRoll.setFromAxisAngle(_axisZ, ship.rollRate * dt);

  ship.quaternion.multiply(_qYaw).multiply(_qPitch).multiply(_qRoll).normalize();

  // Forward acceleration and braking
  const activeMaxSpeed = ship.boostRemaining > 0 ? ship.maxSpeed * 1.12 : ship.maxSpeed;
  const cruiseFloor = 12;

  if (input.brake > 0.02) {
    ship.boostRemaining = 0;
    ship.speed -= input.brake * 44 * dt;
  } else if (input.throttle > 0.02) {
    ship.speed += input.throttle * 34 * dt;
  } else {
    // Gentle drift back toward comfortable cruise speed when no throttle/brake
    ship.speed = THREE.MathUtils.damp(ship.speed, cruiseFloor, 0.85, dt);
  }

  if (ship.boostRemaining > 0) {
    // A checkpoint adds a gentle acceleration instead of instantly forcing top speed.
    // Braking remains effective during the boost.
    if (input.brake <= 0.02) ship.speed += 5 * dt;
  }

  ship.speed = THREE.MathUtils.clamp(ship.speed, 0, activeMaxSpeed);

  // Move along ship's forward (-Z) vector
  _forward.set(0, 0, -1).applyQuaternion(ship.quaternion);
  ship.velocity.copy(_forward).multiplyScalar(ship.speed);
  ship.position.addScaledVector(ship.velocity, dt);

  // Spherical Low-Earth Orbit corridor cushion so kids never clip into Earth or get lost
  const distFromEarthCenter = ship.position.length();
  if (distFromEarthCenter < ORBIT_MIN_RADIUS) {
    _radial.copy(ship.position).normalize();
    ship.position.copy(_radial).multiplyScalar(ORBIT_MIN_RADIUS);
    // Gently pitch upward away from atmosphere
    _qPitch.setFromAxisAngle(_axisX, 0.65 * dt);
    ship.quaternion.multiply(_qPitch).normalize();
  } else if (distFromEarthCenter > ORBIT_MAX_RADIUS) {
    _radial.copy(ship.position).normalize();
    ship.position.copy(_radial).multiplyScalar(ORBIT_MAX_RADIUS);
  }

  // Right-stick camera look smoothing
  const targetLookYaw = -input.lookX * 1.15;
  const targetLookPitch = -input.lookY * 0.65;
  ship.lookYaw = THREE.MathUtils.damp(ship.lookYaw, targetLookYaw, 10, dt);
  ship.lookPitch = THREE.MathUtils.damp(ship.lookPitch, targetLookPitch, 10, dt);
}

export function getShipAltitudeKm(ship: ShipPhysics): number {
  const unitsAboveSurface = Math.max(0, ship.position.length() - EARTH_RADIUS);
  // Map orbital playfield (~18..125 units) to realistic ISS LEO altitudes (~350..490 km)
  return Math.round(330 + unitsAboveSurface * 1.35);
}

export function updatePlayerCamera(
  ship: ShipPhysics,
  camera: THREE.PerspectiveCamera,
  cockpitWorldAnchor: THREE.Object3D,
  delta: number,
): void {
  const dt = Math.min(delta, 0.05);

  // Dynamic subtle FOV widening when accelerating fast
  const speedRatio = THREE.MathUtils.clamp(ship.speed / ship.maxSpeed, 0, 1.3);
  const targetFov = ship.cameraMode === 'cockpit' ? 74 + speedRatio * 8 : 64 + speedRatio * 10;
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
    camera.updateProjectionMatrix();
  }

  if (ship.cameraMode === 'cockpit') {
    cockpitWorldAnchor.getWorldPosition(_desiredCamPos);
    camera.position.copy(_desiredCamPos);

    _lookEuler.set(ship.lookPitch, ship.lookYaw, 0, 'YXZ');
    _lookQuat.setFromEuler(_lookEuler);
    camera.quaternion.copy(ship.quaternion).multiply(_lookQuat);
    ship.camPos.copy(camera.position);
    ship.camQuat.copy(camera.quaternion);
    ship.camInitialized = true;
    return;
  }

  // Third-person chase camera with smooth exponential damping & right-stick look orbit
  _lookEuler.set(ship.lookPitch * 0.85, ship.lookYaw * 1.35, 0, 'YXZ');
  _lookQuat.setFromEuler(_lookEuler);

  _offsetVec.set(0, 3.75, 12.4).applyQuaternion(_lookQuat).applyQuaternion(ship.quaternion);
  _desiredCamPos.copy(ship.position).add(_offsetVec);

  _lookTarget.set(0, 0.55, -14).applyQuaternion(_lookQuat).applyQuaternion(ship.quaternion).add(ship.position);
  _upVec.set(0, 1, 0).applyQuaternion(ship.quaternion);

  _matLook.lookAt(_desiredCamPos, _lookTarget, _upVec);
  _targetCamQuat.setFromRotationMatrix(_matLook);

  if (!ship.camInitialized || ship.camPos.distanceToSquared(ship.position) < 36) {
    ship.camPos.copy(_desiredCamPos);
    ship.camQuat.copy(_targetCamQuat);
    ship.camInitialized = true;
  } else {
    const posAlpha = 1 - Math.exp(-14 * dt);
    const rotAlpha = 1 - Math.exp(-13 * dt);
    ship.camPos.lerp(_desiredCamPos, posAlpha);
    ship.camQuat.slerp(_targetCamQuat, rotAlpha);
  }

  camera.position.copy(ship.camPos);
  camera.quaternion.copy(ship.camQuat);
}
