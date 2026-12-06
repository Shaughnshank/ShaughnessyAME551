const { test, expect } = require('@playwright/test');
const { makeSong } = require('./song');

test('music: add a song, play it, seek; the crowd gets excited in the loud part', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.route('**/songs/songs.json', (route) => route.fulfill({ json: [] })); // ignore the project's real songs/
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
  const softCrowd = await page.evaluate(() => __game.crowdNoise.level);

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
  const loud = await page.evaluate(() => ({ excite: __game.mood.excite, bpm: __game.mood.bpm, crowd: __game.crowdNoise.level }));
  console.log('excite soft', soft.toFixed(2), 'loud', loud.excite.toFixed(2), 'bpm', loud.bpm.toFixed(0), '| crowd noise soft', softCrowd.toFixed(3), 'loud', loud.crowd.toFixed(3));
  // the cheer loop's intensity follows the same mood: lower in the soft part, much higher in the loud part
  expect(loud.crowd).toBeGreaterThan(softCrowd * 1.5);

  // Crowd samples: all three loaded. Starting a song cheers it in and schedules the loop (resuming after a pause or an
  // ended song doesn't); the song's end plays the end cheer and fades the loop
  expect(await page.evaluate(() => Object.keys(__game.crowdNoise.buffers).sort())).toEqual(['end', 'loop', 'start']);
  await page.locator('#music .song span', { hasText: 'Test Song' }).click();
  await expect.poll(() => page.evaluate(() => __game.media.currentTime), { timeout: 20000 }).toBeGreaterThan(0.3);
  expect(await page.evaluate(() => ({ event: __game.crowdNoise.lastEvent, loop: !!__game.crowdNoise.loop }))).toEqual({ event: 'start', loop: true });
  await page.evaluate(() => { __game.media.currentTime = __game.media.duration - 0.5; });
  await expect.poll(() => page.evaluate(() => __game.crowdNoise.lastEvent), { timeout: 15000 }).toBe('end');
  expect(await page.evaluate(() => __game.crowdNoise.loop)).toBe(null);
  expect(soft).toBeLessThan(0.3);
  expect(loud.excite).toBeGreaterThan(soft + 0.25);

  // Panel hides again
  await page.getByRole('button', { name: 'Close music panel' }).click();
  await expect(page.locator('#music')).toBeHidden();
  expect(errors).toEqual([]);
});

test.describe('small window (like the Quest browser)', () => {
  test.use({ viewport: { width: 800, height: 450 } });

  test('panel fits on screen and explains problems instead of doing nothing', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/songs/songs.json', (route) => route.fulfill({ json: [] })); // ignore the project's real songs/
    await page.goto('/');
    await page.getByRole('button', { name: 'Music' }).click();

    // Every control is inside the window, not cut off below it
    for (const name of ['-10s', 'Play', '+10s', 'Close music panel']) {
      const box = await page.getByRole('button', { name, exact: true }).boundingBox();
      expect(box.y + box.height).toBeLessThanOrEqual(450);
    }
    const panel = await page.locator('#music').boundingBox();
    expect(panel.y + panel.height).toBeLessThanOrEqual(450);

    // Play with no songs says why
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('No songs yet');

    // A file the browser can't decode says so
    await page.locator('#music input[type=file]').setInputFiles({ name: 'Broken.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('not really audio') });
    await page.locator('#music .song span', { hasText: 'Broken' }).click();
    await expect(page.getByRole('status')).toContainText("Couldn't play");
    expect(errors).toEqual([]);
  });
});

test('songs in the project songs/ folder show up and play, and cannot be removed from the page', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Stand-in for a song committed to songs/ (and listed by `npm run songs`)
  await page.route('**/songs/songs.json', (route) => route.fulfill({ json: ['Band Song.wav'] }));
  await page.route('**/songs/Band%20Song.wav', (route) => route.fulfill({ body: makeSong(), contentType: 'audio/wav' }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Music' }).click();
  const row = page.locator('#music .song', { hasText: 'Band Song' });
  await expect(row).toBeVisible();
  await expect(row.getByRole('button', { name: /Remove/ })).toHaveCount(0);
  await row.click();
  await expect.poll(() => page.evaluate(() => __game.media.currentTime), { timeout: 20000 }).toBeGreaterThan(1);
  expect(errors).toEqual([]);
});
