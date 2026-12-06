// The band (drummer, singer, bassist) and the crowd surfers follow the music: tempo measured from the song
const { test, expect } = require('@playwright/test');
const { makeSong } = require('./song');

test('band: plays in time with the measured tempo while a song plays, idles when it stops; crowd surfers only in the loud part', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.route('**/songs/songs.json', (route) => route.fulfill({ json: [] }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Music' }).click();
  await page.locator('#music input[type=file]').setInputFiles({ name: 'Test Song.wav', mimeType: 'audio/wav', buffer: makeSong() });

  // Nothing playing: the band idles
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => __game.band.play)).toBeLessThan(0.05);

  await page.locator('#music .song span', { hasText: 'Test Song' }).click();
  // Soft intro (first 8s): the band plays, nobody crowd surfs
  await expect.poll(() => page.evaluate(() => __game.media.currentTime), { timeout: 20000 }).toBeGreaterThan(5);
  expect(await page.evaluate(() => __game.band.play)).toBeGreaterThan(0.9);
  expect(await page.evaluate(() => __game.surfers.some((s) => s.outer.visible))).toBe(false);

  // Loud part: drums at 150 bpm. The tracker measures it, and the beat clock follows.
  await expect.poll(() => page.evaluate(() => __game.tempo.bpm), { timeout: 20000 }).toBeGreaterThan(146);
  const bpm = await page.evaluate(() => ({ tracked: __game.tempo.bpm, clock: __game.mood.bpm, worklet: !!__game.tempo.node }));
  expect(bpm.worklet).toBe(true);
  expect(bpm.tracked).toBeLessThan(154);
  expect(bpm.clock).toBeCloseTo(bpm.tracked, 1);

  // Drum sticks move: the snare stick goes up and down
  const stickHeights = [];
  for (let i = 0; i < 8; i++) {
    stickHeights.push(await page.evaluate(() => {
      const s = __game.drumHands.snare.stick, v = s.position.clone().add(new __game.THREE.Vector3(0, 0.34, 0).applyQuaternion(s.quaternion));
      return v.y;
    }));
    await page.waitForTimeout(90);
  }
  expect(Math.max(...stickHeights) - Math.min(...stickHeights)).toBeGreaterThan(0.05);

  // Crowd surfers go up while it's loud
  await expect.poll(() => page.evaluate(() => __game.surfers.some((s) => s.outer.visible && s.outer.position.y > 1.5)), { timeout: 12000 }).toBe(true);
  const surfer = await page.evaluate(() => __game.surfers.find((s) => s.outer.visible).outer.position.y);
  expect(surfer).toBeGreaterThan(1.5); // over the crowd's heads

  // Paused: the band settles back to idle, and the surfers come down
  await page.evaluate(() => __game.media.pause());
  await expect.poll(() => page.evaluate(() => __game.band.play), { timeout: 10000 }).toBeLessThan(0.1);
  await expect.poll(() => page.evaluate(() => __game.surfers.some((s) => s.outer.visible)), { timeout: 10000 }).toBe(false);
  expect(errors).toEqual([]);
});
