import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.ORBIT_PLAYWRIGHT || 'playwright');

async function run() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.ORBIT_CHROMIUM,
    args: process.env.ORBIT_D3D11 === '1' ? ['--use-angle=d3d11', '--enable-gpu'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--enable-unsafe-swiftshader'],
  });

  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.route('https://qmszdgytrkdysjoneshs.supabase.co/**', (route) => route.fulfill({ json: [] }));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.addInitScript(() => {
      const now = performance.now.bind(performance);
      window.orbitClockOffset = 0;
      performance.now = () => now() + window.orbitClockOffset;
      window.__mockGamepads = [null, null];
      Object.defineProperty(navigator, 'getGamepads', {
        configurable: true,
        value: () => window.__mockGamepads,
      });
    });

    await page.goto(process.env.ORBIT_URL || 'http://127.0.0.1:3000', { waitUntil: 'networkidle' });

    // -------------------------------------------------------------------------
    // PART A: SINGLE-PLAYER FULL-SCREEN MODE (No Player 2 HUD, No Split-Screen)
    // -------------------------------------------------------------------------
    await page.getByTestId('select-1p-btn').click();
    assert.equal(
      await page.getByTestId('missing-controller-warning').count(),
      0,
      '1P menu must NOT show missing 2nd controller warning',
    );
    async function enterPilot(seat, name) {
      await page.getByTestId('edit-pilot-' + seat).click();
      const input = page.getByLabel('Pilot name');
      assert.equal(await input.inputValue(), '');
      await input.fill(name);
      await page.getByRole('button', {name:'Save name'}).click();
    }
    await page.getByTestId('start-mission-btn').click();
    assert(await page.getByTestId('launch-match').isDisabled());
    await enterPilot(1, 'Solo');
    await page.getByTestId('launch-match').click();
    await page.waitForSelector('[data-testid="hud-p1"]');

    assert.equal(await page.getByTestId('hud-p2').count(), 0, '1P mode must NOT render Player 2 HUD');
    assert.equal(await page.getByTestId('split-screen-divider').count(), 0, '1P mode must NOT render split-screen divider');
    assert.equal(await page.getByTestId('missing-controller-warning').count(), 0, '1P mode must NOT show missing 2nd controller warning');

    const canvas1P = await page.locator('[data-testid="webgl-viewport"] canvas').boundingBox();
    assert.ok(canvas1P && canvas1P.width === 1280 && canvas1P.height === 720, 'WebGL canvas must fill 1P viewport');

    // Verify 1P ship moves & switches camera independently
    await page.keyboard.down('ShiftLeft');
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="p1-speed"]')?.textContent || '0') > 210);
    await page.keyboard.up('ShiftLeft');

    await page.keyboard.press('KeyR');
    await page.waitForFunction(() => document.querySelector('[data-testid="p1-camera-mode"]')?.textContent === 'Cockpit');
    await page.keyboard.press('KeyR');
    await page.waitForFunction(() => document.querySelector('[data-testid="p1-camera-mode"]')?.textContent === '3rd Person');

    // Verify 1P Pause via Escape -> Exit confirmation NO -> YES -> Back to Main Menu
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="pause-menu"]');
    await page.getByTestId('pause-exit-btn').click();
    await page.waitForSelector('[data-testid="exit-confirm-dialog"]');
    const confirmText = await page.getByTestId('exit-confirm-dialog').textContent();
    assert.ok(confirmText?.includes('Are you sure you want to leave this match?'));

    // Click NO -> returns to Pause Menu
    await page.getByTestId('confirm-exit-no').click();
    await page.waitForSelector('[data-testid="pause-resume-btn"]');

    // Click Exit -> YES -> returns cleanly to Main Menu
    await page.getByTestId('pause-exit-btn').click();
    await page.waitForSelector('[data-testid="confirm-exit-yes"]');
    await page.getByTestId('confirm-exit-yes').click();
    await page.waitForSelector('[data-testid="select-2p-btn"]');
    console.log('[PASS] 1P full-screen mode, camera toggle, pause exit confirmation (NO/YES), return to menu');

    // -------------------------------------------------------------------------
    // PART B: MODE SWITCHING TO TWO-PLAYER SPLIT-SCREEN & CONTROLLERS
    // -------------------------------------------------------------------------
    await page.getByTestId('select-2p-btn').click();
    const warningMenu = await page.getByTestId('missing-controller-warning').textContent();
    assert.ok(warningMenu && warningMenu.length > 10, '2P menu must show missing 2nd controller warning');

    await page.getByTestId('start-flight-test-btn').click();
    await page.getByTestId('launch-match').click();
    await page.waitForSelector('[data-testid="hud-p1"]');
    await page.waitForSelector('[data-testid="hud-p2"]');
    await page.waitForSelector('[data-testid="split-screen-divider"]');

    // Verify WebGL canvas spans full split-screen viewport
    const canvasBox = await page.locator('[data-testid="webgl-viewport"] canvas').boundingBox();
    assert.ok(canvasBox && canvasBox.width === 1280 && canvasBox.height === 720, 'WebGL canvas must fill split-screen viewport');

    // Independent keyboard control: hold ShiftLeft until P1 speed rises significantly while P2 stays near cruise
    await page.keyboard.down('ShiftLeft');
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="p1-speed"]')?.textContent || '0') > 210);
    await page.keyboard.up('ShiftLeft');

    const p1SpeedAfterBoost = Number(await page.getByTestId('p1-speed').textContent());
    const p2SpeedWhileIdle = Number(await page.getByTestId('p2-speed').textContent());
    assert.ok(
      p1SpeedAfterBoost > p2SpeedWhileIdle + 40,
      `Expected P1 speed (${p1SpeedAfterBoost}) > P2 speed (${p2SpeedWhileIdle}) after P1 ShiftLeft`,
    );

    // P1 camera toggle via KeyR while P2 stays 3rd Person
    await page.keyboard.press('KeyR');
    await page.waitForFunction(() => document.querySelector('[data-testid="p1-camera-mode"]')?.textContent === 'Cockpit');
    assert.equal(await page.getByTestId('p2-camera-mode').textContent(), '3rd Person');

    // P2 independent keyboard boost with ShiftRight + camera toggle with KeyM
    await page.keyboard.down('ShiftRight');
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="p2-speed"]')?.textContent || '0') > 210);
    await page.keyboard.up('ShiftRight');
    await page.keyboard.press('KeyM');
    await page.waitForFunction(() => document.querySelector('[data-testid="p2-camera-mode"]')?.textContent === 'Cockpit');

    // DualShock 4 detection for Index 0 (P1) and Index 1 (P2) via Gamepad API
    await page.evaluate(() => {
      const makeButtons = () => Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
      window.__mockGamepads = [
        {
          index: 0,
          id: 'DualShock 4 Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)',
          connected: true,
          axes: [0, 0, 0, 0],
          buttons: makeButtons(),
        },
        null,
      ];
    });
    await page.waitForFunction(() => document.querySelector('[data-testid="p1-controller-status"]')?.textContent === 'DualShock 4 · Slot 1');
    assert.ok(await page.getByTestId('missing-controller-warning').isVisible(), 'Warning must still show when slot 2 is empty');

    // Verify Gamepad 0 R2 accelerates ONLY P1 and NOT P2
    const p2SpeedBeforePad0 = Number(await page.getByTestId('p2-speed').textContent());
    await page.evaluate(() => {
      window.__mockGamepads[0].buttons[7] = { pressed: true, value: 1.0 }; // R2
    });
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="p1-speed"]')?.textContent || '0') > 240);
    const p2SpeedDuringPad0 = Number(await page.getByTestId('p2-speed').textContent());
    assert.ok(p2SpeedDuringPad0 <= p2SpeedBeforePad0 + 5, `Pad 0 must NOT accelerate P2 (${p2SpeedDuringPad0} vs ${p2SpeedBeforePad0})`);

    // Connect 2nd DualShock 4 at index 1 -> warning disappears and Pad 1 R2 accelerates ONLY P2
    await page.evaluate(() => {
      window.__mockGamepads[0].buttons[7] = { pressed: false, value: 0 };
      const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
      buttons[7] = { pressed: true, value: 1.0 };
      window.__mockGamepads[1] = {
        index: 1,
        id: 'DualShock 4 Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)',
        connected: true,
        axes: [0, 0, 0, 0],
        buttons,
      };
    });
    await page.waitForFunction(() => document.querySelector('[data-testid="p2-controller-status"]')?.textContent === 'DualShock 4 · Slot 2');
    assert.equal(await page.getByTestId('missing-controller-warning').count(), 0, 'Warning should disappear when 2nd controller connects');
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="p2-speed"]')?.textContent || '0') > 240);
    await page.evaluate(() => {
      window.__mockGamepads[1].buttons[7] = { pressed: false, value: 0 };
    });
    console.log('[PASS] 2P split-screen layout, independent cameras, and strict DS4 index 0/1 isolation');

    // -------------------------------------------------------------------------
    // PART C: 90-SECOND RESCUE MATCH, OPTIONS PAUSE (P1 & P2), VOLUME, & RESTART
    // -------------------------------------------------------------------------
    await page.getByTestId('switch-to-mission-btn').click();
    await enterPilot(1, 'Blue');
    assert(await page.getByTestId('launch-match').isDisabled());
    await enterPilot(2, 'Gold');
    await page.getByTestId('launch-match').click();
    await page.waitForFunction(() => {
      const t = document.querySelector('[data-testid="flight-timer"]')?.textContent || '';
      return t === '01:30' || t === '01:29';
    });
    // Wait until timer ticks down at least 1s so we can verify pause freeze and Restart Match reset
    await page.waitForFunction(() => {
      const t = document.querySelector('[data-testid="flight-timer"]')?.textContent || '';
      return t === '01:28' || t === '01:27';
    }, { timeout: 10000 });

    // Hold Options (buttons[9]) on Controller 0 across multiple frames -> must pause ONCE and stay paused
    await page.evaluate(() => {
      window.__mockGamepads[0].buttons[9] = { pressed: true, value: 1 };
    });
    await page.waitForSelector('[data-testid="pause-menu"]');
    await page.waitForTimeout(450);
    assert.equal(await page.getByTestId('pause-menu').count(), 1, 'Holding Options must NOT flicker/unpause');
    const pausedTime1 = await page.getByTestId('flight-timer').textContent();
    await page.waitForTimeout(1100);
    const pausedTime2 = await page.getByTestId('flight-timer').textContent();
    assert.equal(pausedTime1, pausedTime2, 'Match timer must stay frozen while paused');

    // Release Options on Controller 0
    await page.evaluate(() => {
      window.__mockGamepads[0].buttons[9] = { pressed: false, value: 0 };
    });

    // Check Controls subview & Back
    await page.getByTestId('pause-controls-btn').click();
    await page.waitForSelector('[data-testid="pause-controls-view"]');
    await page.getByTestId('controls-back-btn').click();
    await page.waitForSelector('[data-testid="pause-volume-row"]');

    // Check Volume adjustment (mouse buttons + range slider + controller D-Pad)
    assert.equal(await page.getByTestId('volume-value').textContent(), '75%');
    await page.getByTestId('volume-down-btn').click();
    assert.equal(await page.getByTestId('volume-value').textContent(), '65%');
    await page.getByTestId('volume-up-btn').click();
    assert.equal(await page.getByTestId('volume-value').textContent(), '75%');

    // Adjust slider directly to 85% and back to 75%
    await page.getByTestId('volume-slider').fill('85');
    assert.equal(await page.getByTestId('volume-value').textContent(), '85%');
    await page.getByTestId('volume-slider').fill('75');
    assert.equal(await page.getByTestId('volume-value').textContent(), '75%');

    // Focus Resume (idx 0), then Controller D-Pad Down -> Volume (idx 1), then D-Pad Left -> 70%
    await page.getByTestId('pause-resume-btn').focus();
    await page.evaluate(() => {
      window.__mockGamepads[0].buttons[13] = { pressed: true, value: 1 }; // D-Pad Down
    });
    await page.waitForFunction(() =>
      document.activeElement?.getAttribute('data-testid') === 'volume-slider',
    );
    await page.evaluate(() => {
      window.__mockGamepads[0].buttons[13] = { pressed: false, value: 0 };
      window.__mockGamepads[0].buttons[14] = { pressed: true, value: 1 }; // D-Pad Left
    });
    await page.waitForFunction(() => document.querySelector('[data-testid="volume-value"]')?.textContent === '70%');
    await page.evaluate(() => {
      window.__mockGamepads[0].buttons[14] = { pressed: false, value: 0 };
    });

    // Press Options on Controller 1 -> resumes gameplay cleanly
    await page.waitForTimeout(220);
    await page.evaluate(() => {
      window.__mockGamepads[1].buttons[9] = { pressed: true, value: 1 };
    });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="pause-menu"]').length === 0);
    await page.evaluate(() => {
      window.__mockGamepads[1].buttons[9] = { pressed: false, value: 0 };
    });

    // Pause again with Escape, verify volume persisted at 70%, then Restart Match
    await page.waitForTimeout(220);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="pause-menu"]');
    assert.equal(await page.getByTestId('volume-value').textContent(), '70%', 'Volume must persist while game stays open');

    await page.getByTestId('pause-restart-btn').click();
    await page.getByTestId('confirm-restart-yes').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="pause-menu"]').length === 0);
    const restartedTimer = await page.getByTestId('flight-timer').textContent();
    assert.ok(restartedTimer === '01:30' || restartedTimer === '01:29', `Expected timer reset near 01:30, got ${restartedTimer}`);
    assert.equal(await page.getByTestId('p1-score').textContent(), '0');
    assert.equal(await page.getByTestId('p2-score').textContent(), '0');

    console.log('[PASS] Options pause/resume on P1 & P2, timer freeze, Controls subview, Volume 0-100%, and Restart Match');

    await page.getByTestId('launch-countdown').waitFor({ state: 'hidden' });
    await page.evaluate(() => { window.orbitClockOffset = 88_000; });
    await page.waitForFunction(() => ['00:01', '00:02'].includes(document.querySelector('[data-testid="flight-timer"]')?.textContent));
    await page.evaluate(() => { window.orbitClockOffset = 91_000; });
    await page.getByTestId('winner-announcement').waitFor();
    console.log('[PASS] 90-second match clock reaches the final seconds and shows results on expiry');

    assert.equal(errors.length, 0, `Unexpected browser errors: ${errors.join('; ')}`);
    console.log('=== PLAYWRIGHT FULL E2E TEST PASSED ===');
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
