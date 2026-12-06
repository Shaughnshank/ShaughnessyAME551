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

// Point the right controller from the headset at the panel button picked by `which` (run in the page), and pull the trigger
async function pressPanelButton(page, which) {
  await page.evaluate((whichSrc) => {
    const { rig, camera, vrPanel } = __game;
    const THREE_V = camera.position.constructor, THREE_Q = camera.quaternion.constructor;
    vrPanel.draw();
    const { W, H, PW, PH } = vrPanel.size;
    const pick = new Function(`return ${whichSrc}`)();
    const b = vrPanel.buttons.find((x) => pick(x, vrPanel));
    const u = (b.x + b.w / 2) / W, v = 1 - (b.y + b.h / 2) / H;
    const target = vrPanel.mesh.localToWorld(new THREE_V((u - 0.5) * PW, (v - 0.5) * PH, 0));
    rig.updateMatrixWorld();
    const from = camera.position.clone();
    const dir = rig.worldToLocal(target.clone()).sub(from).normalize();
    const q = new THREE_Q().setFromUnitVectors(new THREE_V(0, 0, -1), dir);
    const c = __xrDevice.controllers.right;
    c.position.set(from.x, from.y, from.z);
    c.quaternion.set(q.x, q.y, q.z, q.w);
  }, which.toString());
  await page.waitForTimeout(600);
  await page.evaluate(() => __xrDevice.controllers.right.updateButtonValue('trigger', 1));
  await page.waitForTimeout(400);
  await page.evaluate(() => __xrDevice.controllers.right.updateButtonValue('trigger', 0));
  await page.waitForTimeout(400);
}
// Same for the stage monitor's buttons, picked by label
async function pressMonitorButton(page, label) {
  await page.evaluate((label) => {
    const { rig, camera, stageMonitor } = __game;
    const THREE_V = camera.position.constructor, THREE_Q = camera.quaternion.constructor;
    stageMonitor.draw();
    const { W, H } = stageMonitor.size, { width: PW, height: PH } = stageMonitor.mesh.geometry.parameters;
    const b = stageMonitor.buttons.find((x) => x.label === label);
    const u = (b.x + b.w / 2) / W, v = 1 - (b.y + b.h / 2) / H;
    stageMonitor.mesh.updateMatrixWorld();
    const target = stageMonitor.mesh.localToWorld(new THREE_V((u - 0.5) * PW, (v - 0.5) * PH, 0));
    rig.updateMatrixWorld();
    const from = camera.position.clone();
    const dir = rig.worldToLocal(target.clone()).sub(from).normalize();
    const q = new THREE_Q().setFromUnitVectors(new THREE_V(0, 0, -1), dir);
    const c = __xrDevice.controllers.right;
    c.position.set(from.x, from.y, from.z);
    c.quaternion.set(q.x, q.y, q.z, q.w);
  }, label);
  await page.waitForTimeout(600);
  await page.evaluate(() => __xrDevice.controllers.right.updateButtonValue('trigger', 1));
  await page.waitForTimeout(400);
  await page.evaluate(() => __xrDevice.controllers.right.updateButtonValue('trigger', 0));
  await page.waitForTimeout(400);
}
const pressB = async (page) => {
  await page.evaluate(() => __xrDevice.controllers.right.updateButtonValue('b-button', 1));
  await page.waitForTimeout(400);
  await page.evaluate(() => __xrDevice.controllers.right.updateButtonValue('b-button', 0));
  await page.waitForTimeout(400);
};

test('Quest 3: entering VR puts you in the lobby with the start menu; choose a song, guitar view, Play drops you into the stadium with the song playing; B then opens the music controls', async ({ page }) => {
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

  // B: the music controls, where picking another song plays it right away
  await pressB(page);
  await expect.poll(() => page.evaluate(() => __game.vrPanel.mesh.visible && __game.vrPanel.mode)).toBe('music');
  await pressPanelButton(page, (b, panel) => b.y === panel.listY); // First Song
  await expect.poll(() => page.evaluate(() => __game.music.current && __game.music.current.name), { timeout: 15000 }).toBe('First Song');
  expect(errors).toEqual([]);
});
