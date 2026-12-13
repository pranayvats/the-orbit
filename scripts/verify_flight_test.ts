import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FESTIVAL_CHECKPOINTS } from '../src/game/festivalCourse';
import { ISS_POSITION, ORBIT_MAX_RADIUS, ORBIT_MIN_RADIUS } from '../src/game/world';
import { InputManager, type GamepadLike } from '../src/game/input';
import { MissionManager, RING_RETURN_DISTANCE, RING_RETURN_OFFSET } from '../src/game/missions';
import {
  createShipPhysics,
  updatePlayerCamera,
  updateShipPhysics,
} from '../src/game/physics';
import { soundManager } from '../src/game/sound';
import { shouldAutoPauseForVisibility } from '../src/game/GameEngine';

function makePad(
  index: number,
  id: string,
  opts: {
    lx?: number;
    ly?: number;
    rx?: number;
    ry?: number;
    l1?: boolean;
    r1?: boolean;
    l2?: number;
    r2?: number;
    triangle?: boolean;
    options?: boolean;
    dpadUp?: boolean;
    dpadDown?: boolean;
    dpadLeft?: boolean;
    dpadRight?: boolean;
    cross?: boolean;
  } = {},
): GamepadLike {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  if (opts.cross) buttons[0] = { pressed: true, value: 1 };
  if (opts.triangle) buttons[3] = { pressed: true, value: 1 };
  if (opts.l1) buttons[4] = { pressed: true, value: 1 };
  if (opts.r1) buttons[5] = { pressed: true, value: 1 };
  if (opts.l2 !== undefined) buttons[6] = { pressed: opts.l2 > 0.1, value: opts.l2 };
  if (opts.r2 !== undefined) buttons[7] = { pressed: opts.r2 > 0.1, value: opts.r2 };
  if (opts.options) buttons[9] = { pressed: true, value: 1 };
  if (opts.dpadUp) buttons[12] = { pressed: true, value: 1 };
  if (opts.dpadDown) buttons[13] = { pressed: true, value: 1 };
  if (opts.dpadLeft) buttons[14] = { pressed: true, value: 1 };
  if (opts.dpadRight) buttons[15] = { pressed: true, value: 1 };
  return {
    index,
    id,
    connected: true,
    axes: [opts.lx ?? 0, opts.ly ?? 0, opts.rx ?? 0, opts.ry ?? 0],
    buttons,
  };
}

console.log('=== MILESTONE 1: TWO-PLAYER FLIGHT TEST VERIFICATION ===');

// 0. A hidden browser tab pauses active matches, but not menus or finished games.
{
  assert.equal(shouldAutoPauseForVisibility(true, 'mission', false), true);
  assert.equal(shouldAutoPauseForVisibility(true, 'flight-test', false), true);
  assert.equal(shouldAutoPauseForVisibility(false, 'mission', false), false);
  assert.equal(shouldAutoPauseForVisibility(true, 'menu', false), false);
  assert.equal(shouldAutoPauseForVisibility(true, 'results', false), false);
  assert.equal(shouldAutoPauseForVisibility(true, 'mission', true), false);
  console.log('[PASS] Hidden-tab auto-pause only affects active, unpaused gameplay');
}

// 1. Test missing 2nd controller warning (0 controllers and 1 controller)
{
  const input = new InputManager();
  const none = input.poll([null, null]);
  assert.equal(none.missingSecondController, true);
  assert.ok(none.controllerWarning && none.controllerWarning.length > 0);
  assert.equal(none.p1Controller.connected, false);
  assert.equal(none.p2Controller.connected, false);

  const onePad = makePad(0, 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)');
  const onlyOne = input.poll([onePad, null]);
  assert.equal(onlyOne.p1Controller.connected, true);
  assert.equal(onlyOne.p1Controller.isDualShock, true);
  assert.equal(onlyOne.p2Controller.connected, false);
  assert.equal(onlyOne.missingSecondController, true);
  assert.ok(onlyOne.controllerWarning?.includes('Controller 2 not connected'));
  console.log('[PASS] Missing 2nd controller detection & DualShock 4 identification');
}

// 2. Test strict controller index isolation (index 0 -> P1 only, index 1 -> P2 only)
{
  const input = new InputManager();
  const pad0 = makePad(0, 'DualShock 4 Wireless Controller (054c:09cc)', {
    lx: 0.9,
    ly: -0.6,
    r2: 1.0,
    r1: true,
    triangle: true,
  });

  // Only controller 0 active -> P2 must receive ZERO inputs
  const res1 = input.poll([pad0, null]);
  assert.ok(res1.p1.yaw > 0.5, 'P1 yaw should respond to pad 0');
  assert.ok(res1.p1.pitch < -0.3, 'P1 pitch should respond to pad 0');
  assert.equal(res1.p1.throttle, 1.0, 'P1 R2 throttle should respond to pad 0');
  assert.equal(res1.p1.roll, 1, 'P1 R1 roll should respond to pad 0');
  assert.equal(res1.p1.switchCameraPressed, true, 'P1 Triangle should toggle P1 camera');

  assert.equal(res1.p2.yaw, 0, 'P2 yaw must NOT respond to pad 0');
  assert.equal(res1.p2.pitch, 0, 'P2 pitch must NOT respond to pad 0');
  assert.equal(res1.p2.throttle, 0, 'P2 throttle must NOT respond to pad 0');
  assert.equal(res1.p2.roll, 0, 'P2 roll must NOT respond to pad 0');
  assert.equal(res1.p2.switchCameraPressed, false, 'P2 camera must NOT respond to pad 0');

  // Now controller 1 active with opposite inputs -> P1 must remain isolated
  const pad1 = makePad(1, 'Sony Interactive Entertainment Wireless Controller', {
    lx: -0.85,
    l2: 0.9,
    l1: true,
    triangle: true,
    rx: 0.75,
  });
  const res2 = input.poll([null, pad1]);
  assert.equal(res2.missingSecondController, false);
  assert.equal(res2.p1.yaw, 0, 'P1 must NOT respond to pad 1');
  assert.equal(res2.p1.throttle, 0, 'P1 must NOT respond to pad 1');
  assert.equal(res2.p1.switchCameraPressed, false, 'P1 camera must NOT respond to pad 1');

  assert.ok(res2.p2.yaw < -0.5, 'P2 yaw should respond to pad 1');
  assert.equal(res2.p2.brake, 0.9, 'P2 L2 brake should respond to pad 1');
  assert.equal(res2.p2.roll, -1, 'P2 L1 roll should respond to pad 1');
  assert.ok(res2.p2.lookX > 0.4, 'P2 right stick lookX should respond to pad 1');
  assert.equal(res2.p2.switchCameraPressed, true, 'P2 Triangle should toggle P2 camera');
  console.log('[PASS] Controller index 0 -> P1 only & index 1 -> P2 only isolation');
}

// 3. Test keyboard backup independence (W/F/A/D + L-Shift vs Arrows + R-Shift)
{
  const input = new InputManager();
  input.setSyntheticKey('KeyW', true);
  input.setSyntheticKey('KeyD', true);
  input.setSyntheticKey('ShiftLeft', true);

  const kbP1 = input.poll([null, null]);
  assert.equal(kbP1.p1.pitch, -1);
  assert.equal(kbP1.p1.yaw, 1);
  assert.equal(kbP1.p1.throttle, 1);
  assert.equal(kbP1.p2.pitch, 0);
  assert.equal(kbP1.p2.yaw, 0);
  assert.equal(kbP1.p2.throttle, 0);

  input.clearAllKeys();
  input.setSyntheticKey('ArrowUp', true);
  input.setSyntheticKey('ArrowLeft', true);
  input.setSyntheticKey('ShiftRight', true);

  const kbP2 = input.poll([null, null]);
  assert.equal(kbP2.p1.pitch, 0);
  assert.equal(kbP2.p1.yaw, 0);
  assert.equal(kbP2.p1.throttle, 0);
  assert.equal(kbP2.p2.pitch, -1);
  assert.equal(kbP2.p2.yaw, -1);
  assert.equal(kbP2.p2.throttle, 1);
  input.clearAllKeys();
  input.setSyntheticKey('KeyS', true);
  input.setSyntheticKey('ShiftLeft', true);
  const keyboardBrake = input.poll([null, null]).p1;
  assert.equal(keyboardBrake.brake, 1);
  assert.equal(keyboardBrake.pitch, 0);
  assert.equal(keyboardBrake.throttle, 0);

  input.clearAllKeys();
  input.setSyntheticKey('KeyF', true);
  assert.equal(input.poll([null, null]).p1.pitch, 1);
  input.clearAllKeys();

  const controllerBrake = input.poll([makePad(0, 'DualShock 4', { l2: 1, r2: 1 }), null]).p1;
  assert.equal(controllerBrake.brake, 1);
  assert.equal(controllerBrake.pitch, 0);
  assert.equal(controllerBrake.throttle, 0);
  const ship = createShipPhysics(1, new THREE.Vector3(0, 274, 16), new THREE.Vector3(0, 274, -70));
  ship.boostRemaining = 0.9;
  const startingSpeed = ship.speed;
  const startingHeading = ship.quaternion.clone();
  updateShipPhysics(ship, controllerBrake, 1 / 60);
  assert(ship.speed < startingSpeed, 'Brake must slow the ship during a checkpoint boost');
  assert(ship.quaternion.angleTo(startingHeading) < 1e-6, 'Brake alone must preserve heading');

  console.log('[PASS] Keyboard backup isolation (W/F/A/D + L-Shift vs Arrows + R-Shift)');
}

// 4. Test independent spacecraft physics & independent split-screen cameras
{
  const issTarget = new THREE.Vector3(0, 274, -70);
  const ship1 = createShipPhysics(1, new THREE.Vector3(-14, 272, 20), issTarget);
  const ship2 = createShipPhysics(2, new THREE.Vector3(14, 272, 20), issTarget);

  const cam1 = new THREE.PerspectiveCamera(64, 0.88, 0.25, 2600);
  const cam2 = new THREE.PerspectiveCamera(64, 0.88, 0.25, 2600);

  const anchor1 = new THREE.Object3D();
  anchor1.position.set(0, 0.52, -0.55);
  const ship1Group = new THREE.Group();
  ship1Group.add(anchor1);

  const anchor2 = new THREE.Object3D();
  anchor2.position.set(0, 0.52, -0.55);
  const ship2Group = new THREE.Group();
  ship2Group.add(anchor2);

  const input = new InputManager();
  const pad0 = makePad(0, 'DualShock 4', { lx: -0.8, r2: 1.0 });
  const pad1 = makePad(1, 'DualShock 4', { lx: 0.8, l2: 1.0, triangle: true });

  for (let frame = 0; frame < 30; frame++) {
    const sampled = input.poll([pad0, pad1]);
    if (sampled.p1.switchCameraPressed) {
      ship1.cameraMode = ship1.cameraMode === 'third-person' ? 'cockpit' : 'third-person';
    }
    if (sampled.p2.switchCameraPressed) {
      ship2.cameraMode = ship2.cameraMode === 'third-person' ? 'cockpit' : 'third-person';
    }

    updateShipPhysics(ship1, sampled.p1, 1 / 60);
    updateShipPhysics(ship2, sampled.p2, 1 / 60);

    ship1Group.position.copy(ship1.position);
    ship1Group.quaternion.copy(ship1.quaternion);
    ship1Group.updateMatrixWorld(true);

    ship2Group.position.copy(ship2.position);
    ship2Group.quaternion.copy(ship2.quaternion);
    ship2Group.updateMatrixWorld(true);

    updatePlayerCamera(ship1, cam1, anchor1, 1 / 60);
    updatePlayerCamera(ship2, cam2, anchor2, 1 / 60);
  }

  // P1 accelerated, P2 braked
  assert.ok(ship1.speed > 25, `Expected P1 speed > 25, got ${ship1.speed}`);
  assert.ok(ship2.speed < 5, `Expected P2 speed < 5, got ${ship2.speed}`);
  assert.notDeepEqual(
    ship1.position.toArray().map((n) => Math.round(n)),
    ship2.position.toArray().map((n) => Math.round(n)),
  );
  assert.equal(ship1.cameraMode, 'third-person');
  assert.equal(ship2.cameraMode, 'cockpit');
  assert.ok(cam1.position.distanceTo(cam2.position) > 15, 'Split-screen cameras must track separate positions');
  console.log('[PASS] Independent 6-DOF spacecraft movement, speed divergence, and split-screen camera modes');
}

// 5. Test Options (buttons[9]) on Controller 0 OR Controller 1 pauses once per press & Escape pauses
{
  const input = new InputManager();
  const pad0Opt = makePad(0, 'DualShock 4', { options: true });
  const pad1Opt = makePad(1, 'DualShock 4', { options: true });
  const pad0Idle = makePad(0, 'DualShock 4');
  const pad1Idle = makePad(1, 'DualShock 4');

  // Holding Options on Controller 0 across multiple frames triggers pausePressed ONLY on first frame
  const f1 = input.poll([pad0Opt, pad1Idle], 1000);
  const f2 = input.poll([pad0Opt, pad1Idle], 1200);
  const f3 = input.poll([pad0Opt, pad1Idle], 1400);
  assert.equal(f1.pausePressed, true, 'Initial Options press on Controller 0 should trigger pause');
  assert.equal(f2.pausePressed, false, 'Holding Options on Controller 0 must NOT repeat-toggle');
  assert.equal(f3.pausePressed, false, 'Holding Options on Controller 0 must NOT repeat-toggle');

  // Release and wait >160ms, then press Options on Controller 1
  input.poll([pad0Idle, pad1Idle], 1450);
  const f4 = input.poll([pad0Idle, pad1Opt], 1700);
  const f5 = input.poll([pad0Idle, pad1Opt], 1950);
  assert.equal(f4.pausePressed, true, 'Options press on Controller 1 should trigger pause');
  assert.equal(f5.pausePressed, false, 'Holding Options on Controller 1 must NOT repeat-toggle');

  // Escape key pause toggle
  input.poll([pad0Idle, pad1Idle], 1980);
  input.requestPauseToggle();
  const esc1 = input.poll([pad0Idle, pad1Idle], 2200);
  const esc2 = input.poll([pad0Idle, pad1Idle], 2400);
  assert.equal(esc1.pausePressed, true, 'Escape should trigger pause once');
  assert.equal(esc2.pausePressed, false, 'Next frame without Escape must not repeat pause');
  console.log('[PASS] Options button (Controller 0 & 1) edge-trigger/debounce and Escape pause');
}

// 6. Test SoundManager volume clamping and persistence (0% - 100%)
{
  assert.equal(soundManager.getVolume(), 75);
  soundManager.setVolume(42);
  assert.equal(soundManager.getVolume(), 42);
  soundManager.setVolume(150);
  assert.equal(soundManager.getVolume(), 100);
  soundManager.setVolume(-20);
  assert.equal(soundManager.getVolume(), 0);
  soundManager.setVolume(75);
  assert.equal(soundManager.getVolume(), 75);
  console.log('[PASS] SoundManager 0%-100% clamping and persistence');
}

// 7. Test MissionManager in 1P mode ignores ship2 completely
{
  const noopCtx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    fillRect: () => {},
    fillText: () => {},
    strokeText: () => {},
    strokeRect: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    stroke: () => {},
    arc: () => {},
    fill: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }),
  };
  (globalThis as Record<string, unknown>).document = {
    createElement: () => ({
      width: 256,
      height: 256,
      getContext: () => noopCtx,
    }),
  };

  const scene = new THREE.Scene();
  const missions = new MissionManager(scene, 1);
  missions.setActive(true, 1);

  const ship1 = createShipPhysics(1, new THREE.Vector3(0, 274, 16), new THREE.Vector3(0, 274, -22));
  // Place ship2 right inside ring 0 (0, 274, -22) and capsule 0 (-18, 274, -4)
  const ship2 = createShipPhysics(2, new THREE.Vector3(0, 274, -22), new THREE.Vector3(0, 274, -70));

  const step = missions.update(0.016, 1.0, ship1, ship2, [], 1);
  assert.equal(step.eventP2, null, '1P mode must produce no P2 mission events');
  assert.equal(missions.state.scoreP2, 0, '1P mode must keep P2 score at 0 even if ship2 overlaps ring');
  assert.equal(missions.state.ringsP2, 0, '1P mode must ignore ship2 rings');
  console.log('[PASS] MissionManager 1P mode ignores Player 2 completely');
}

// 8. Test checkpoint plane-crossing and fair simultaneous capsule pickups
{
  const scene = new THREE.Scene();
  const missions = new MissionManager(scene, 1);
  missions.setActive(true, 2);

  const { position: ringCenter, normal: ringNormal, radius } = missions.getNextRing(1);
  const ship1 = createShipPhysics(
    1,
    ringCenter.clone().addScaledVector(ringNormal, 5),
    ringCenter,
  );
  const ship2 = createShipPhysics(
    2,
    new THREE.Vector3(150, 274, -150),
    ringCenter,
  );

  // Moving close to the ring while staying on the same side must not count.
  missions.update(1 / 60, 1, ship1, ship2, [], 2);
  ship1.position.copy(ringCenter).addScaledVector(ringNormal, 6);
  missions.update(1 / 60, 1.016, ship1, ship2, [], 2);
  assert.equal(missions.state.ringsP1, 0, 'Flying beside a checkpoint must not award it');

  // Crossing the plane outside the physical opening must not count.
  const edgeOffset = new THREE.Vector3(1, 0, 0)
    .addScaledVector(ringNormal, -ringNormal.x)
    .normalize()
    .multiplyScalar(radius + 1);
  ship1.position.copy(ringCenter).addScaledVector(ringNormal, 6).add(edgeOffset);
  missions.update(1 / 60, 1.024, ship1, ship2, [], 2);
  ship1.position.copy(ringCenter).addScaledVector(ringNormal, -6).add(edgeOffset);
  missions.update(1 / 60, 1.032, ship1, ship2, [], 2);
  assert.equal(missions.state.ringsP1, 0, 'Crossing outside the ring opening must not award it');

  // Crossing the plane through the opening must count, even on a fast pass.
  missions.reset(2);
  ship1.position.copy(ringCenter).addScaledVector(ringNormal, 6);
  missions.update(1 / 60, 1.048, ship1, ship2, [], 2);
  ship1.position.copy(ringCenter).addScaledVector(ringNormal, -6);
  missions.update(1 / 60, 1.064, ship1, ship2, [], 2);
  assert.equal(missions.state.ringsP1, 1, 'Crossing the checkpoint plane through the opening must award the ring');
  assert.equal(ship1.boostRemaining, 0.9, 'A ring pass should grant only a short, mild boost');

  // First capsule is at (78, 271, -58). Both ships pass within pickup range,
  // but P2 passes closer and must receive the single capsule.
  const capsule = new THREE.Vector3(78, 271, -58);
  ship1.position.set(capsule.x + 4, capsule.y, capsule.z + 10);
  ship2.position.set(capsule.x, capsule.y, capsule.z + 10);
  missions.update(1 / 60, 1.05, ship1, ship2, [], 2);

  ship1.position.set(capsule.x + 4, capsule.y, capsule.z - 10);
  ship2.position.set(capsule.x, capsule.y, capsule.z - 10);
  missions.update(1 / 60, 1.066, ship1, ship2, [], 2);

  assert.equal(missions.state.capsulesP1, 0, 'Farther ship must not win the capsule');
  assert.equal(missions.state.capsulesP2, 1, 'Closer ship must collect the capsule');
  assert.equal(missions.state.scoreP1, 100, 'P1 scored the checkpoint');
  assert.equal(missions.state.scoreP2, 50, 'P2 scored the capsule');
  missions.dispose();
  console.log('[PASS] Checkpoint plane-crossing and closest-ship capsule pickup fairness');
}


 // 9. Straying too far from the active ring returns the pilot behind that ring.
{
  const scene = new THREE.Scene();
  const missions = new MissionManager(scene, 1);
  missions.setActive(true, 1);
  const ring = missions.getNextRingPosition(1).clone();
  const ship1 = createShipPhysics(
    1,
    ring.clone().addScaledVector(new THREE.Vector3(0, 1, 0), RING_RETURN_DISTANCE + 20),
    ring,
  );
  const ship2 = createShipPhysics(2, new THREE.Vector3(150, 274, -150), ring);
  const result = missions.update(1 / 60, 2, ship1, ship2, [], 1);

  assert.ok(
    Math.abs(ship1.position.distanceTo(ring) - RING_RETURN_OFFSET) < 0.001,
    'Pilot must be placed at the approach offset behind the active ring',
  );
  assert.equal(ship1.boostRemaining, 0, 'Respawning must clear any active boost');
  assert.equal(ship1.speed, 14, 'Return should reset the ship to safe starting speed');
  assert.equal(missions.state.nextRingP1, 0, 'Returning must not advance the checkpoint');
  assert.ok(result.eventP1?.includes('returned to ring'), 'Pilot should receive a return notice');
  missions.dispose();
  console.log('[PASS] Straying beyond checkpoint distance returns pilot behind the active ring');
}

// One pilot's jump must not erase the other pilot's scoring segment.
{
  const missions = new MissionManager(new THREE.Scene(), 2);
  missions.setActive(true, 2);
  const ring = missions.getNextRingPosition(1).clone();
  const normal = ring.clone().sub(missions.getStartingPosition(0)).normalize();
  const a = createShipPhysics(1, ring.clone().addScaledVector(normal, -3), ring);
  const b = createShipPhysics(2, missions.getStartingPosition(1), ring);
  missions.update(1 / 60, 1, a, b, [], 2);
  a.position.addScaledVector(normal, 6);
  b.position.copy(ring).addScaledVector(normal, 24);
  missions.update(1 / 60, 2, a, b, [], 2);
  assert.equal(missions.state.ringsP1, 1);
  assert.equal(missions.state.ringsP2, 0);
  b.position.addScaledVector(normal, 6);
  const retry = missions.update(1 / 60, 3, a, b, [], 2);
  assert.ok(retry.eventP2?.includes('returned to ring'));
  assert.equal(missions.state.ringsP2, 0);
  assert.ok(b.position.distanceTo(ring.clone().addScaledVector(normal, -RING_RETURN_OFFSET)) < 0.001);
  missions.dispose();
}

// 10. Every checkpoint opening, respawn point and straight approach fits in orbit.
{
  const course = FESTIVAL_CHECKPOINTS.map(({ position }) => new THREE.Vector3(...position));
  const names = new Set(FESTIVAL_CHECKPOINTS.map(({ name }) => name));
  assert.equal(names.size, course.length);
  for (const [index, center] of course.entries()) {
    const previous = course[(index + course.length - 1) % course.length];
    const next = course[(index + 1) % course.length];
    const inbound = center.clone().sub(previous).normalize();
    const outbound = next.clone().sub(center).normalize();
    const normal = inbound.clone().add(outbound).normalize();
    const spawn = center.clone().addScaledVector(normal, -RING_RETURN_OFFSET);
    assert(center.length() + 11.2 < ORBIT_MAX_RADIUS, 'Entire checkpoint opening should fit inside the upper flight boundary');
    assert(center.length() - 11.2 > ORBIT_MIN_RADIUS);
    assert(spawn.length() < ORBIT_MAX_RADIUS && spawn.length() > ORBIT_MIN_RADIUS);
    assert(center.distanceTo(next) < RING_RETURN_DISTANCE - 35, 'A pilot following the course should have room to turn');
    assert(inbound.angleTo(outbound) < Math.PI / 3);
    const approach = new THREE.Line3(previous, center);
    const closest = approach.closestPointToPoint(ISS_POSITION, true, new THREE.Vector3());
    assert(closest.distanceTo(ISS_POSITION) > 32, 'Keep approaches outside the ISS truss and solar wings');
  }
  console.log('[PASS] Course geometry clears the ISS and the inner and outer flight boundaries');
}

console.log('=== ALL UNIT & INTEGRATION TESTS PASSED ===');

// The final fraction of a second can belong to either pilot.
for (const [x1, x2, winner] of [[5, 0, 2], [0, 5, 1]]) {
  const missions = new MissionManager(new THREE.Scene(), 1);
  missions.setActive(true, 2);
  const location = new THREE.Vector3(-42, 279, -46);
  const a = createShipPhysics(1, location.clone().addScalar(x1), location);
  const b = createShipPhysics(2, location.clone().addScalar(x2), location);
  for (let i = 0; i < 62; i++) missions.update(1 / 60, i / 60, a, b, [], 2);
  assert.equal(missions.state.satellitesP1, Number(winner === 1));
  assert.equal(missions.state.satellitesP2, Number(winner === 2));
  missions.dispose();
}
{
  const missions = new MissionManager(new THREE.Scene(), 1);
  missions.setActive(true, 1);
  const { position, normal } = missions.getNextRing(1);
  const side = new THREE.Vector3(normal.z, 0, -normal.x).normalize();
  const start = position.clone().addScaledVector(normal, 26).addScaledVector(side, 36);
  const a = createShipPhysics(1, start, position);
  const b = createShipPhysics(2, start, position);
  missions.update(0.05, 0, a, b, [], 1);
  a.position.addScaledVector(normal, 3);
  const result = missions.update(0.05, 0.05, a, b, [], 1);
  assert.ok(!result.eventP1?.includes('returned to ring'));
  assert.equal(missions.state.ringsP1, 0);
  missions.dispose();
}
console.log('[PASS] Simultaneous rescues and lateral detours');
