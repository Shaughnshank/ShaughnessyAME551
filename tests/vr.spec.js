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
