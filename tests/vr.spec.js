// VR play mode on an emulated Meta Quest 3 (IWER: Meta's Immersive Web Emulation Runtime)
const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ path: require.resolve('iwer/build/iwer.min.js') });
  await page.addInitScript(() => {
    const device = new IWER.XRDevice(IWER.metaQuest3);
    device.installRuntime({ forceInstall: true });
    window.__xrDevice = device;
  });
});

// Where the headset is in the world, and which way the character faces
const state = (page) => page.evaluate(() => {
  const { play, human, rig, camera } = __game;
  rig.updateMatrixWorld();
  const head = camera.position.clone().applyMatrix4(rig.matrixWorld);
  return {
    playing: play.active, heading: play.heading,
    head: { x: head.x, y: head.y, z: head.z },
    body: { x: human.position.x, y: human.position.y, z: human.position.z },
    rig: { x: rig.position.x, z: rig.position.z },
  };
});
const pressA = async (page) => {
  await page.evaluate(() => __xrDevice.controllers.right.updateButtonValue('a-button', 1));
  await page.waitForTimeout(400);
  await page.evaluate(() => __xrDevice.controllers.right.updateButtonValue('a-button', 0));
  await page.waitForTimeout(400);
};

const headInBody = (page) => expect.poll(async () => {
  const s = await state(page);
  return Math.hypot(s.head.x - s.body.x, s.head.z - s.body.z);
}, { timeout: 20000 }).toBeLessThan(0.2);

test('Quest 3: VR starts as him (no spectator mode); left stick walks, right stick snap-turns', async ({ page }) => {
  test.setTimeout(180000); // stereo rendering of the stadium is slow on software WebGL
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.getByRole('button', { name: 'ENTER VR' }).click();

  // Default: you are the character. The headset ends up in his head, facing the crowd.
  await expect.poll(async () => (await state(page)).playing, { timeout: 20000 }).toBe(true);
  await headInBody(page);
  expect(Math.abs((await state(page)).heading)).toBeLessThan(0.2); // facing +z, toward the crowd
  // His arms and hands are gone: you see your real ones
  expect(await page.evaluate(() => [__game.human.userData.armL, __game.human.userData.armR].some((a) => a.visible))).toBe(false);

  // Leave the lobby (Play on the start menu) to get into the stadium
  await expect.poll(() => page.evaluate(() => __game.lobby.active), { timeout: 15000 }).toBe(true);
  await page.evaluate(() => __game.vrPanel.startShow());
  await expect.poll(() => page.evaluate(() => __game.lobby.active)).toBe(false);

  // A (which used to switch to spectating) does nothing: you stay him
  await pressA(page);
  expect((await state(page)).playing).toBe(true);
  await headInBody(page);
  const start = await state(page);

  // Left stick forward: he walks toward the crowd...
  await page.evaluate(() => __xrDevice.controllers.left.updateAxes('thumbstick', 0, -1));
  await expect.poll(async () => (await state(page)).body.z, { timeout: 30000 }).toBeGreaterThan(start.body.z + 0.5);
  // ...and stops at the front edge of the stage (z = -51, minus his radius)
  await expect.poll(async () => (await state(page)).body.z, { timeout: 45000 }).toBeGreaterThan(-51.7);
  await page.waitForTimeout(1500);
  expect((await state(page)).body.z).toBeLessThanOrEqual(-51.3);
  await page.evaluate(() => __xrDevice.controllers.left.updateAxes('thumbstick', 0, 0));

  // Right stick flick: one 30 degree turn to the right, without moving the head
  const before = await state(page);
  await page.evaluate(() => __xrDevice.controllers.right.updateAxes('thumbstick', 1, 0));
  await page.waitForTimeout(600);
  await page.evaluate(() => __xrDevice.controllers.right.updateAxes('thumbstick', 0, 0));
  await page.waitForTimeout(600);
  const after = await state(page);
  expect(after.heading - before.heading).toBeCloseTo(-Math.PI / 6, 1);
  expect(Math.hypot(after.head.x - before.head.x, after.head.z - before.head.z)).toBeLessThan(0.05);

  expect(errors).toEqual([]);
});

// Point the right hand (pinch) or right controller (trigger) from the headset at a button on one of the in-headset UI
// surfaces (__game.vrPanel, stageMonitor or fxConsole), picked by `which(button, surface, arg)` (run in the page), and
// press it. `hold` is how long the pinch/trigger is held, in ms.
async function pressOn(page, surface, which, { hand = false, hold = 400, arg = null } = {}) {
  await page.evaluate(({ surface, whichSrc, hand, arg }) => {
    const { rig, camera } = __game, s = __game[surface];
    const THREE_V = camera.position.constructor, THREE_Q = camera.quaternion.constructor;
    s.draw();
    const { W, H } = s.size, { width: PW, height: PH } = s.mesh.geometry.parameters;
    const pick = new Function(`return ${whichSrc}`)();
    const b = s.buttons.find((x) => pick(x, s, arg));
    const u = (b.x + b.w / 2) / W, v = 1 - (b.y + b.h / 2) / H;
    s.mesh.updateWorldMatrix(true, false);
    const target = s.mesh.localToWorld(new THREE_V((u - 0.5) * PW, (v - 0.5) * PH, 0));
    rig.updateMatrixWorld();
    const from = camera.position.clone();
    const dir = rig.worldToLocal(target.clone()).sub(from).normalize();
    const q = new THREE_Q().setFromUnitVectors(new THREE_V(0, 0, -1), dir);
    const input = hand ? __xrDevice.hands.right : __xrDevice.controllers.right;
    input.position.set(from.x, from.y, from.z);
    input.quaternion.set(q.x, q.y, q.z, q.w);
  }, { surface, whichSrc: which.toString(), hand, arg });
  await page.waitForTimeout(600);
  const set = (value) => page.evaluate(({ hand, value }) => (hand
    ? __xrDevice.hands.right.updatePinchValue(value)
    : __xrDevice.controllers.right.updateButtonValue('trigger', value)), { hand, value });
  await set(1);
  await page.waitForTimeout(hold);
  await set(0);
  await page.waitForTimeout(400);
}
const byLabel = (b, s, label) => b.label === label;
// Move the right hand so its index fingertip sits on an effects console button, then take it away
async function touchConsoleButton(page, label) {
  const home = await page.evaluate((label) => {
    const { fxConsole, rig, renderer } = __game, V = rig.position.constructor;
    const cap = fxConsole.caps.find((c) => c.label === label);
    const target = rig.worldToLocal(fxConsole.top.localToWorld(cap.center.clone().setZ(0.015)));
    const device = __xrDevice.hands.right, home = { x: device.position.x, y: device.position.y, z: device.position.z };
    // the right hand's fingertip (the tracked hand nearest the emulated right hand), in the rig's space
    const tips = [0, 1].map((i) => renderer.xr.getHand(i).joints['index-finger-tip']).filter((j) => j && j.visible);
    const tip = tips.map((j) => rig.worldToLocal(j.getWorldPosition(new V())))
      .sort((a, b) => a.distanceTo(new V(home.x, home.y, home.z)) - b.distanceTo(new V(home.x, home.y, home.z)))[0];
    device.position.set(home.x + target.x - tip.x, home.y + target.y - tip.y, home.z + target.z - tip.z);
    return home;
  }, label);
  await page.waitForTimeout(600);
  await page.evaluate((home) => __xrDevice.hands.right.position.set(home.x, home.y, home.z), home);
  await page.waitForTimeout(600);
}
const pressPanelButton = (page, which) => pressOn(page, 'vrPanel', which);
const pressMonitorButton = (page, label) => pressOn(page, 'stageMonitor', byLabel, { arg: label });
const pressB = async (page) => {
  await page.evaluate(() => __xrDevice.controllers.right.updateButtonValue('b-button', 1));
  await page.waitForTimeout(400);
  await page.evaluate(() => __xrDevice.controllers.right.updateButtonValue('b-button', 0));
  await page.waitForTimeout(400);
};

test('Quest 3: entering VR puts you in the lobby with the start menu; choose a song, guitar view, Play drops you into the stadium with the song playing; the stage monitor plays, pauses and skips', async ({ page }) => {
  test.setTimeout(180000);
  const { makeSong } = require('./song');
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.route('**/songs/songs.json', (route) => route.fulfill({ json: [] })); // ignore the project's real songs/
  await page.goto('/');
  for (const name of ['First Song.wav', 'Second Song.wav']) {
    await page.locator('#music input[type=file]').setInputFiles({ name, mimeType: 'audio/wav', buffer: makeSong() });
  }
  await page.getByRole('button', { name: 'ENTER VR' }).click();
  await headInBody(page);

  // You arrive in the lobby: the stadium is hidden and the start menu is about 0.9m in front of you, nothing playing
  await expect.poll(() => page.evaluate(() => __game.vrPanel.mesh.visible && __game.vrPanel.mode), { timeout: 15000 }).toBe('start');
  expect(await page.evaluate(() => ({ lobby: __game.lobby.active, crowdShown: __game.vrPanel.mesh.parent.children.filter((c) => c.isInstancedMesh && c.visible).length }))).toEqual({ lobby: true, crowdShown: 0 });
  // walking is off in the lobby
  const before = await state(page);
  await page.evaluate(() => __xrDevice.controllers.left.updateAxes('thumbstick', 0, -1));
  await page.waitForTimeout(1500);
  await page.evaluate(() => __xrDevice.controllers.left.updateAxes('thumbstick', 0, 0));
  expect(Math.abs((await state(page)).body.z - before.body.z)).toBeLessThan(0.05);
  const distance = await page.evaluate(() => {
    const { rig, camera, vrPanel } = __game;
    rig.updateMatrixWorld();
    return camera.position.clone().applyMatrix4(rig.matrixWorld).distanceTo(vrPanel.mesh.position);
  });
  expect(distance).toBeGreaterThan(0.7);
  expect(distance).toBeLessThan(1.1);
  expect(await page.evaluate(() => __game.media.paused)).toBe(true);

  // Choose the second song: it's selected, not played
  await pressPanelButton(page, (b, panel) => b.y === panel.startListY + 64);
  expect(await page.evaluate(() => __game.vrPanel.selected && __game.vrPanel.selected.name)).toBe('Second Song');
  expect(await page.evaluate(() => __game.media.paused)).toBe(true);

  // Guitar view toggles
  const guitarButton = (b, panel) => b.y === 690 && b.x === 40;
  await pressPanelButton(page, guitarButton);
  expect(await page.evaluate(() => __game.guitarView.enabled)).toBe(false);
  await pressPanelButton(page, guitarButton);
  expect(await page.evaluate(() => __game.guitarView.enabled)).toBe(true);

  // Play: the chosen song starts from the beginning and the menu gets out of the way
  await pressPanelButton(page, (b, panel) => b.y === 690 && b.x === 504);
  await expect.poll(() => page.evaluate(() => __game.music.current && __game.music.current.name), { timeout: 15000 }).toBe('Second Song');
  await expect.poll(() => page.evaluate(() => __game.media.currentTime), { timeout: 20000 }).toBeGreaterThan(0.5);
  expect(await page.evaluate(() => __game.vrPanel.mesh.visible)).toBe(false);
  // ...and you're in the stadium: lobby gone, crowd back
  expect(await page.evaluate(() => ({ lobby: __game.lobby.active, crowdShown: __game.vrPanel.mesh.parent.children.filter((c) => c.isInstancedMesh && c.visible).length > 0 }))).toEqual({ lobby: false, crowdShown: true });

  // The stage monitor at the front edge of the stage: progress, Play/Pause, Next (a random other song)
  expect(await page.evaluate(() => __game.stageMonitor.group.visible)).toBe(true);
  await pressMonitorButton(page, 'Pause');
  await expect.poll(() => page.evaluate(() => __game.media.paused)).toBe(true);
  await pressMonitorButton(page, 'Play');
  await expect.poll(() => page.evaluate(() => __game.media.paused)).toBe(false);
  await pressMonitorButton(page, 'Next song');
  await expect.poll(() => page.evaluate(() => __game.music.current && __game.music.current.name), { timeout: 15000 }).toBe('First Song');
  await pressMonitorButton(page, 'Next song');
  await expect.poll(() => page.evaluate(() => __game.music.current && __game.music.current.name), { timeout: 15000 }).toBe('Second Song');

  // B no longer opens anything (the old pop-up music panel is gone)
  await pressB(page);
  expect(await page.evaluate(() => __game.vrPanel.mesh.visible)).toBe(false);
  expect(errors).toEqual([]);
});

test('Quest 3, hands only (no controllers): point and pinch the start menu and stage monitor; touch the effects console buttons', async ({ page }) => {
  test.setTimeout(180000);
  const { makeSong } = require('./song');
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.route('**/songs/songs.json', (route) => route.fulfill({ json: [] }));
  await page.goto('/');
  for (const name of ['First Song.wav', 'Second Song.wav']) {
    await page.locator('#music input[type=file]').setInputFiles({ name, mimeType: 'audio/wav', buffer: makeSong() });
  }
  await page.evaluate(() => { __xrDevice.primaryInputMode = 'hand'; }); // controllers put down: tracked hands
  await page.getByRole('button', { name: 'ENTER VR' }).click();
  await headInBody(page);
  await expect.poll(() => page.evaluate(() => __game.vrPanel.mesh.visible && __game.vrPanel.mode), { timeout: 15000 }).toBe('start');

  // Start menu: pinch Play
  await pressOn(page, 'vrPanel', byLabel, { hand: true, arg: 'Play' });
  await expect.poll(() => page.evaluate(() => __game.lobby.active)).toBe(false);
  await expect.poll(() => page.evaluate(() => __game.media.currentTime), { timeout: 20000 }).toBeGreaterThan(0.3);

  // The effects console stands at your right hand: about half a meter to your right, below your eyes
  const where = await page.evaluate(() => {
    const { rig, camera, fxConsole, play } = __game;
    rig.updateMatrixWorld();
    const head = camera.getWorldPosition(new __game.THREE.Vector3()), c = fxConsole.mesh.getWorldPosition(new __game.THREE.Vector3());
    const sin = Math.sin(play.heading), cos = Math.cos(play.heading);
    const dx = c.x - head.x, dz = c.z - head.z;
    return { right: -cos * dx + sin * dz, forward: sin * dx + cos * dz, below: head.y - c.y };
  });
  expect(where.right).toBeGreaterThan(0.35);
  expect(where.right).toBeLessThan(0.7);
  expect(where.forward).toBeGreaterThan(0);
  expect(where.below).toBeGreaterThan(0.4);

  // The console's buttons aren't pointable: pinching at them from afar does nothing
  await pressOn(page, 'fxConsole', byLabel, { hand: true, arg: 'PYRO' });
  expect(await page.evaluate(() => __game.fx.pyroCount)).toBe(0);
  // Touching PYRO with a fingertip fires the flame cannons, once per touch
  await touchConsoleButton(page, 'PYRO');
  expect(await page.evaluate(() => __game.fx.pyroCount)).toBe(1);
  expect(await page.evaluate(() => __game.fx.flames.alive + __game.fx.flames.active)).toBeGreaterThan(0);
  await touchConsoleButton(page, 'FIREWORKS');
  expect(await page.evaluate(() => __game.fx.fireworkCount)).toBe(1);
  await expect.poll(() => page.evaluate(() => __game.fx.sky.alive), { timeout: 15000 }).toBeGreaterThan(200); // a shell burst

  // Stage monitor by point and pinch: Pause, Play. Pointing shows the ray and cursor.
  await pressOn(page, 'stageMonitor', byLabel, { hand: true, arg: 'Pause' });
  await expect.poll(() => page.evaluate(() => __game.media.paused)).toBe(true);
  await pressOn(page, 'stageMonitor', byLabel, { hand: true, arg: 'Play' });
  await expect.poll(() => page.evaluate(() => __game.media.paused)).toBe(false);
  expect(await page.evaluate(() => __game.pointers.some((p) => p.cursor.visible))).toBe(true);
  // Holding a pinch (like holding a pick) presses nothing
  const song = await page.evaluate(() => __game.music.current.name);
  await pressOn(page, 'stageMonitor', byLabel, { hand: true, arg: 'Next song', hold: 1700 });
  expect(await page.evaluate(() => __game.music.current.name)).toBe(song);
  expect(await page.evaluate(() => __game.vrPanel.mesh.visible)).toBe(false); // no pop-ups during the show
  expect(errors).toEqual([]);
});
