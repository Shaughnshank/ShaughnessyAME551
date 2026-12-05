const { test, expect } = require('@playwright/test');
const { makeSong } = require('./song');

test('music: add a song, play it, seek; the crowd gets excited in the loud part', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');

  // The panel is hidden until asked for
  await expect(page.locator('#music')).toBeHidden();
  await page.getByRole('button', { name: 'Music' }).click();
  await expect(page.locator('#music')).toBeVisible();

  await page.locator('#music input[type=file]').setInputFiles({ name: 'Test Song.wav', mimeType: 'audio/wav', buffer: makeSong() });
  await expect(page.locator('#music .song')).toHaveText(/Test Song/);
  await page.getByPlaceholder('Search your songs').fill('nothing like this');
  await expect(page.locator('#music .song')).toHaveCount(0);
  await page.getByPlaceholder('Search your songs').fill('test');
  await page.locator('#music .song span', { hasText: 'Test Song' }).click();

  // Soft section
  await expect.poll(() => page.evaluate(() => __game.media.currentTime), { timeout: 20000 }).toBeGreaterThan(6);
  const soft = await page.evaluate(() => __game.mood.excite);

  // Pause / resume
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const pausedAt = await page.evaluate(() => __game.media.currentTime);
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => __game.media.currentTime)).toBeCloseTo(pausedAt, 1);
  await page.getByRole('button', { name: 'Play', exact: true }).click();

  // +10s jumps into the loud section
  await page.getByRole('button', { name: '+10s' }).click();
  await expect.poll(() => page.evaluate(() => __game.media.currentTime)).toBeGreaterThan(14);
  await page.evaluate(() => { __game.media.currentTime = 8.2; __game.media.play(); }); // back to the start of the loud part (the song may have ended)
  await expect.poll(() => page.evaluate(() => __game.media.currentTime), { timeout: 20000 }).toBeGreaterThan(15);
  const loud = await page.evaluate(() => ({ excite: __game.mood.excite, bpm: __game.mood.bpm }));
  console.log('excite soft', soft.toFixed(2), 'loud', loud.excite.toFixed(2), 'bpm', loud.bpm.toFixed(0));
  expect(soft).toBeLessThan(0.3);
  expect(loud.excite).toBeGreaterThan(soft + 0.25);

  // Panel hides again
  await page.getByRole('button', { name: 'Close music panel' }).click();
  await expect(page.locator('#music')).toBeHidden();
  expect(errors).toEqual([]);
});
