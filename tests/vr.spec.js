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

test('Quest 3: VR starts as him; A/X toggles spectating; left stick walks, right stick snap-turns', async ({ page }) => {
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

  // A: spectate from center stage, near the front
  await pressA(page);
  await expect.poll(async () => (await state(page)).playing).toBe(false);
  await expect.poll(async () => (await state(page)).rig.z).toBeCloseTo(-52.8, 1);

  // A again: back into his body
  await pressA(page);
  await expect.poll(async () => (await state(page)).playing).toBe(true);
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

  // A again: back to spectating from the start spot
  await pressA(page);
  await expect.poll(async () => (await state(page)).playing).toBe(false);
  expect((await state(page)).rig.z).toBeCloseTo(-52.8, 1);
  expect(errors).toEqual([]);
});

test('Quest 3: B opens the music panel in front of you; pointing at a song and pulling the trigger plays it', async ({ page }) => {
  test.setTimeout(180000);
  const { makeSong } = require('./song');
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.route('**/songs/songs.json', (route) => route.fulfill({ json: [] })); // ignore the project's real songs/
  await page.goto('/');
  await page.locator('#music input[type=file]').setInputFiles({ name: 'Test Song.wav', mimeType: 'audio/wav', buffer: makeSong() });
  await page.getByRole('button', { name: 'ENTER VR' }).click();
  await headInBody(page);

  // B: the panel opens about 0.9m in front of the headset, facing it
  await page.evaluate(() => __xrDevice.controllers.right.updateButtonValue('b-button', 1));
  await page.waitForTimeout(400);
  await page.evaluate(() => __xrDevice.controllers.right.updateButtonValue('b-button', 0));
  await expect.poll(() => page.evaluate(() => __game.vrPanel.mesh.visible)).toBe(true);
  const distance = await page.evaluate(() => {
    const { rig, camera, vrPanel } = __game;
    rig.updateMatrixWorld();
    return camera.position.clone().applyMatrix4(rig.matrixWorld).distanceTo(vrPanel.mesh.position);
  });
  expect(distance).toBeGreaterThan(0.7);
  expect(distance).toBeLessThan(1.1);

  // Aim the right controller from the headset at the first song row, then pull the trigger
  await page.evaluate(() => {
    const { rig, camera, vrPanel } = __game;
    const THREE_V = camera.position.constructor, THREE_Q = camera.quaternion.constructor;
    vrPanel.draw();
    const { W, H, PW, PH } = vrPanel.size;
    const row = vrPanel.buttons.find((b) => b.y === vrPanel.listY);       // first song in the list
    const u = (row.x + row.w / 2) / W, v = 1 - (row.y + row.h / 2) / H;
    const target = vrPanel.mesh.localToWorld(new THREE_V((u - 0.5) * PW, (v - 0.5) * PH, 0));
    rig.updateMatrixWorld();
    const local = rig.worldToLocal(target.clone());
    const from = camera.position.clone();
    const dir = local.sub(from).normalize();
    const q = new THREE_Q().setFromUnitVectors(new THREE_V(0, 0, -1), dir);
    const c = __xrDevice.controllers.right;
    c.position.set(from.x, from.y, from.z);
    c.quaternion.set(q.x, q.y, q.z, q.w);
  });
  await page.waitForTimeout(600);
  await page.evaluate(() => __xrDevice.controllers.right.updateButtonValue('trigger', 1));
  await page.waitForTimeout(400);
  await page.evaluate(() => __xrDevice.controllers.right.updateButtonValue('trigger', 0));
  await expect.poll(() => page.evaluate(() => __game.music.current && __game.music.current.name), { timeout: 15000 }).toBe('Test Song');
  await expect.poll(() => page.evaluate(() => __game.media.currentTime), { timeout: 20000 }).toBeGreaterThan(0.5);
  expect(errors).toEqual([]);
});
