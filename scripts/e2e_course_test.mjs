import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.ORBIT_PLAYWRIGHT || 'playwright');

// Run against Vite development mode. Instrumentation only reads the current
// ship pose to pilot the virtual sticks. Scoring and movement run in the game.
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.ORBIT_CHROMIUM,
  args: process.env.ORBIT_D3D11 === '1' ? ['--use-angle=d3d11', '--enable-gpu'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
const errors = [];
const posts = [];
await page.route('https://qmszdgytrkdysjoneshs.supabase.co/**', async (route) => {
  if (route.request().method() === 'POST') posts.push(route.request().postDataJSON());
  await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
});
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
  if (message.text().startsWith('[LAP]')) console.log(message.text());
});

const BUTTON = { cross: 0, circle: 1, triangle: 3, options: 9, up: 12, down: 13, left: 14, right: 15 };
const WAKE_CONTROLLER = 1;

async function press(slot, button, hold = 0) {
  const sample = await page.evaluate(({ slot, button }) => {
    window.orbitPads[slot].buttons[button] = { pressed: true, value: 1 };
    return window.orbitPolls;
  }, { slot, button: BUTTON[button] });
  await page.waitForFunction((before) => window.orbitPolls > before + 1, sample);
  if (hold) await page.waitForTimeout(hold);
  const release = await page.evaluate(({ slot, button }) => {
    window.orbitPads[slot].buttons[button] = { pressed: false, value: 0 };
    return window.orbitPolls;
  }, { slot, button: BUTTON[button] });
  await page.waitForFunction((before) => window.orbitPolls > before + 1, release);
}

async function focusByPad(target, slot = 0) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const step = await target.evaluate((element) => {
      if (element === document.activeElement) return 'done';
      const scope = element.closest('[data-menu-scope]');
      const items = [...scope.querySelectorAll('button:not(:disabled):not([data-native-only]), select, [data-menu-item]')];
      const start = items.indexOf(document.activeElement);
      if (start < 0) return 'down';
      const goal = items.indexOf(element);
      const locations = items.map((item) => {
        const { left, right, top, bottom } = item.getBoundingClientRect();
        return [(left + right) / 2, (top + bottom) / 2];
      });
      const choices = [['down', 1, 1], ['up', 1, -1], ['right', 0, 1], ['left', 0, -1]];
      const queue = [{ index: start, first: null }];
      const visited = new Set([start]);
      for (const { index, first } of queue) {
        for (const [direction, axis, sign] of choices) {
          if (axis === 0 && (items[index].tagName === 'SELECT' || items[index].hasAttribute('data-menu-volume'))) continue;
          let next = (index + sign + items.length) % items.length;
          let best = Infinity;
          locations.forEach((point, candidate) => {
            const forward = (point[axis] - locations[index][axis]) * sign;
            const lateral = Math.abs(point[1 - axis] - locations[index][1 - axis]);
            if (forward >= 4 && forward + lateral * 2.5 < best) {
              best = forward + lateral * 2.5;
              next = candidate;
            }
          });
          if (next === goal) return first || direction;
          if (!visited.has(next)) {
            visited.add(next);
            queue.push({ index: next, first: first || direction });
          }
        }
      }
      return 'unreachable';
    });
    if (step === 'done') return;
    assert.notEqual(step, 'unreachable', 'Controller focus target must be reachable');
    await press(slot, step);
  }
  throw new Error('Controller focus did not reach its target');
}

async function select(testId, slot = 0) {
  await focusByPad(page.getByTestId(testId), slot);
  await press(slot, 'cross');
}

async function fly(laps, split) {
  await page.evaluate(({ laps, split }) => {
    window.orbitFlyLimit = [laps * 12, split ? laps * 12 : 0];
    window.orbitProgress = [[], []];
    window.orbitReturns = [0, 0];
  }, { laps, split });
  await page.waitForFunction(({ laps, split }) => {
    const [first, second] = window.orbitProgress;
    return first.length >= laps * 12 && (!split || second.length >= laps * 12);
  }, { laps, split }, { timeout: 145_000, polling: 250 });

  const { time, progress, returns, fps } = await page.evaluate(() => ({
    time: 90 - window.orbitEngine.timeRemaining,
    progress: window.orbitProgress,
    returns: window.orbitReturns,
    fps: window.orbitEngine.currentFps,
  }));
  for (const slot of split ? [0, 1] : [0]) {
    const sequence = ['Orion', 'Ursa Major', 'Polaris', 'Cassiopeia', 'Andromeda', 'Sirius', 'Pegasus', 'Cygnus', 'Vega', 'Scorpius', 'Leo', 'Altair'];
    assert.deepEqual(progress[slot].map(({ ring }) => ring), Array.from({ length: laps }, () => sequence).flat());
    assert.equal(returns[slot], 0, 'Normal steering should complete the course without a forced return');
  }
  assert(time < 90);
  console.log(`[PASS] ${split ? 'Split' : 'Solo'} ${laps} lap(s) in ${time.toFixed(1)}s, no checkpoint returns, ${fps} FPS at finish`);
}

try {
  await page.addInitScript(() => {
    localStorage.setItem('orbit.graphics', 'low');
    const now = performance.now.bind(performance);
    window.orbitClockOffset = 0;
    performance.now = () => now() + window.orbitClockOffset;
    window.orbitPolls = 0;
    window.orbitPads = [0, 1].map((index) => ({
      id: 'Wireless Controller (Vendor: 054c Product: 09cc)',
      index, connected: index === 1, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    }));
    window.orbitFlyLimit = [0, 0];
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => {
        window.orbitPolls++;
        window.orbitPilot?.();
        return window.orbitPads;
      },
    });
  });
  await page.goto(process.env.ORBIT_URL || 'http://127.0.0.1:3000');
  await page.getByTestId('select-2p-btn').waitFor();
  await page.evaluate(async () => {
    // Vite may append a timestamp after edits. Instrument the module used by the page.
    const resource = performance.getEntriesByType('resource').find(entry => new URL(entry.name).pathname === '/src/game/GameEngine.ts');
    const { GameEngine } = await import(resource?.name ?? '/src/game/GameEngine.ts');
    const originalStart = GameEngine.prototype.startGame;
    GameEngine.prototype.startGame = function (...args) {
      window.orbitEngine = this;
      window.orbitFlyLimit = [0, 0];
      window.orbitProgress = [[], []];
      window.orbitReturns = [0, 0];
      return originalStart.apply(this, args);
    };
    const previous = [{}, {}];
    const clamp = (value) => Math.min(1, Math.max(-1, value));
    const axis = (value) => value === 0 ? 0 : Math.sign(value) * (0.11 + Math.abs(value) * 0.89);
    window.orbitPilot = () => {
      const engine = window.orbitEngine;
      if (!engine || engine.mode !== 'mission' || engine.paused) return;
      [engine.ship1, engine.ship2].forEach((ship, slot) => {
        const pad = window.orbitPads[slot];
        const limit = window.orbitFlyLimit[slot];
        if (!limit) return;
        const cleared = engine.missions.state[slot ? 'ringsP2' : 'ringsP1'];
        const next = engine.missions.getNextRing(slot + 1);
        if (cleared > 0 && cleared > window.orbitProgress[slot].length) {
          console.log(`[LAP] P${slot + 1} cleared ${previous[slot].ring} (${cleared}) at ${(90 - engine.timeRemaining).toFixed(1)}s / ${engine.currentFps} FPS`);
          window.orbitProgress[slot].push({ ring: previous[slot].ring });
        }
        const event = engine[slot ? 'eventP2' : 'eventP1'];
        if (event?.includes('returned to ring') && event !== previous[slot].event) {
          console.log(`[LAP] P${slot + 1} returned to ${next.name}`);
          window.orbitReturns[slot]++;
        }
        previous[slot] = { ring: next.name, event };
        const target = next.position.clone().sub(ship.position)
          .applyQuaternion(ship.quaternion.clone().invert());
        const yaw = Math.atan2(target.x, -target.z);
        const pitch = -Math.atan2(target.y, Math.hypot(target.x, target.z));
        const steering = Math.max(Math.abs(yaw), Math.abs(pitch));
        const speed = steering > 0.45 ? 18 : 25;
        const stop = cleared >= limit;
        pad.axes[0] = stop ? 0 : axis(clamp(yaw * 2.6 + ship.yawRate * 0.15));
        pad.axes[1] = stop ? 0 : axis(clamp(pitch * 2.6 + ship.pitchRate * 0.15));
        pad.buttons[6].value = stop ? 1 : Math.max(0, Math.min(1, (ship.speed - speed - 2) * 0.15));
        pad.buttons[7].value = stop ? 0 : Math.max(0, Math.min(0.8, (speed - ship.speed) * 0.15));
      });
    };
  });

  await focusByPad(page.getByLabel('Graphics quality'), WAKE_CONTROLLER);
  await press(WAKE_CONTROLLER, 'right');
  assert.equal(await page.getByLabel('Graphics quality').inputValue(), 'medium');
  await press(WAKE_CONTROLLER, 'left');
  await select('select-1p-btn', WAKE_CONTROLLER);
  await page.evaluate(() => { window.orbitPads[0].connected = true; });
  await select('start-mission-btn');
  await page.getByTestId('launch-match').waitFor();
  assert.equal(await page.getByTestId('edit-pilot-2').count(), 0);
  await select('edit-pilot-1');
  await press(0, 'cross', 350);
  assert.equal(await page.getByLabel('Pilot name').inputValue(), 'A', 'Held Cross must type one character');
  await focusByPad(page.getByRole('button', { name: 'Save name' }));
  await press(0, 'cross');
  await select('launch-match');
  await page.getByTestId('hud-p1').waitFor();
  assert.match(await page.getByTestId('hud-p1').textContent(), /A\s*DRAGON-1/);
  assert.match(await page.getByTestId('hud-p1').textContent(), /Orion/);

  // Switch into cockpit view partway through a complete circuit.
  const soloFlight = fly(2, false);
  await page.waitForFunction(() => window.orbitEngine.missions.state.ringsP1 >= 5, null, { timeout: 100_000 });
  await press(0, 'triangle');
  assert.equal(await page.getByTestId('p1-camera-mode').textContent(), 'Cockpit');
  await soloFlight;
  await press(0, 'options');
  await page.getByTestId('pause-menu').waitFor();
  assert.match(await page.getByTestId('pause-menu').textContent(), /A\s*PAUSED/);
  await select('pause-audio-btn');
  await page.getByTestId('audio-settings').waitFor();
  await press(0, 'right');
  assert.equal(await page.getByLabel('Soundtrack').inputValue(), 'pulse');
  const mix = page.getByRole('button', { name: 'Music + ring chimes' });
  await focusByPad(mix);
  await press(0, 'cross');
  assert.equal(await page.getByLabel('Flight effects').inputValue(), '0');
  assert.equal(await page.getByLabel('Ring chimes').inputValue(), '85');
  await press(0, 'circle');
  await select('pause-controls-btn');
  await press(0, 'circle');
  await focusByPad(page.getByTestId('volume-slider'));
  await press(0, 'left');
  assert.equal(await page.getByTestId('volume-value').textContent(), '70%');
  await select('pause-restart-btn');
  await press(0, 'circle');
  await select('pause-exit-btn');
  await select('confirm-exit-yes');

  await select('select-2p-btn');
  await select('start-mission-btn');
  assert(await page.getByTestId('launch-match').isDisabled());
  await select('edit-pilot-1');
  await press(0, 'cross');
  await focusByPad(page.getByRole('button', { name: 'Save name' }));
  await press(0, 'cross');
  assert(await page.getByTestId('launch-match').isDisabled());
  await press(1, 'cross');
  await page.getByRole('heading', { name: 'Player 2 name' }).waitFor();
  await press(1, 'right');
  await press(1, 'cross');
  assert.equal(await page.getByLabel('Pilot name').inputValue(), 'B');
  await focusByPad(page.getByRole('button', { name: 'Save name' }), 1);
  await press(1, 'cross');
  await select('launch-match');
  await page.getByTestId('hud-p2').waitFor();
  assert.match(await page.getByTestId('hud-p2').textContent(), /B\s*ORION-2/);
  await press(1, 'triangle');
  assert.equal(await page.getByTestId('p2-camera-mode').textContent(), 'Cockpit');
  await fly(2, true);
  await page.evaluate(() => { window.orbitClockOffset = 91_000; });
  await page.getByTestId('winner-announcement').waitFor();
  const results = await page.getByTestId('winner-announcement').textContent();
  await page.getByRole('status').filter({hasText:'posted.'}).waitFor();
  assert.deepEqual(posts.map(p => [p.seat, p.nickname]).sort(), [[1,'A'], [2,'B']]);
  assert(posts.every(p => p.mode === 'split' && p.score > 0 && p.match_id === posts[0].match_id));
  assert.match(results, /A · DRAGON-1/);
  assert.match(results, /B · ORION-2/);
  const winner = await page.evaluate(() => window.orbitEngine.winner);
  const expectedHeadline = winner === 1 ? 'A wins!' : winner === 2 ? 'B wins!' : 'A and B tie!';
  assert.equal(await page.getByTestId('winner-announcement').getByRole('heading', { level: 2 }).textContent(), expectedHeadline);
  await select('quick-rematch');
  await page.getByTestId('launch-match').waitFor();
  assert(await page.getByTestId('launch-match').isDisabled());
  for (const slot of [0, 1]) {
    assert.match(await page.getByTestId('edit-pilot-' + (slot + 1)).textContent(), /Add name/);
    await select('edit-pilot-' + (slot + 1));
    await press(slot, 'cross');
    await focusByPad(page.getByRole('button', { name: 'Save name' }), slot);
    await press(slot, 'cross');
  }
  await select('launch-match');
  await page.getByTestId('hud-p2').waitFor();
  assert.equal(await page.getByTestId('p2-score').textContent(), '0');

  await page.evaluate(() => { window.orbitPads[1].connected = false; });
  await page.getByTestId('missing-controller-warning').waitFor();
  await page.evaluate(() => { window.orbitPads[1].connected = true; });
  await page.getByTestId('missing-controller-warning').waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
  console.log('[PASS] Controller-only setup, names, settings, pause, exit, results, rematch and reconnection');
} finally {
  await browser.close();
}
