// Guitar view: the depth-based cutout, checked with a synthetic depth image (no headset depth in tests)
const { test, expect } = require('@playwright/test');

// Render one frame with a fake depth texture where every pixel's real-world surface is `distance` meters from the eye
// (or, with `square`, only a small patch in the middle of the view is that close and everything else is 3m away),
// looking down by `pitch` radians, with the cutout tinted pink. Returns the fraction of pink pixels in each third of
// the screen (top, middle, bottom), plus the overall fraction as a fourth value.
async function pinkBands(page, { distance, pitch, square = false, expand = null }) {
  return page.evaluate(async ({ distance, pitch, square, expand }) => {
    const { renderer, camera, guitarView, depthArrayTexture, renderGuitarCutout, THREE } = __game;
    renderer.setAnimationLoop(null); // render by hand so the frame stays put
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const near = 0.1, far = 1000;
    const windowDepth = (dist) => ((((far + near) - (2 * far * near) / dist) / (far - near)) + 1) / 2;
    const data = new Float32Array(16 * 16 * 2).fill(windowDepth(square ? 3 : distance)); // both eye layers
    if (square) {
      for (let layer = 0; layer < 2; layer++) {
        for (let y = 7; y < 9; y++) for (let x = 7; x < 9; x++) data[layer * 256 + y * 16 + x] = windowDepth(distance);
      }
    }
    if (expand !== null) guitarView.expand = expand;
    const fake = new THREE.DataArrayTexture(data, 16, 16, 2);
    fake.format = THREE.RedFormat;
    fake.type = THREE.FloatType;
    fake.needsUpdate = true;
    renderer.initTexture(fake);
    renderer.properties.get(depthArrayTexture).__webglTexture = renderer.properties.get(fake).__webglTexture;

    camera.position.set(0, 4, -50);
    camera.rotation.set(-pitch, Math.PI, 0, 'YXZ'); // facing +z (out to the crowd), tilted down
    camera.updateMatrixWorld(true);
    guitarView.showArea = true;
    renderer.render(__game.human.parent, camera);
    renderGuitarCutout([camera], size.x, size.y);

    const gl = renderer.getContext();
    const px = new Uint8Array(size.x * size.y * 4);
    gl.readPixels(0, 0, size.x, size.y, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const bands = [0, 0, 0], counts = [0, 0, 0];
    for (let y = 0; y < size.y; y += 4) {
      for (let x = 0; x < size.x; x += 4) {
        const i = (y * size.x + x) * 4, band = 2 - Math.min(2, Math.floor((y / size.y) * 3)); // readPixels is bottom-up
        counts[band]++;
        if (px[i] > 240 && px[i + 1] > 40 && px[i + 1] < 90 && px[i + 2] > 180) bands[band]++;
      }
    }
    return [...bands.map((b, i) => b / counts[i]), (bands[0] + bands[1] + bands[2]) / (counts[0] + counts[1] + counts[2])];
  }, { distance, pitch, square, expand });
}

test('cutout appears where real surfaces sit in the guitar box, and nowhere else', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  await page.waitForTimeout(1500);

  // Looking well down at things half a meter away (a guitar): the lower part of the view is cut out
  const down = await pinkBands(page, { distance: 0.5, pitch: 1.0 });
  console.log('looking down, 0.5m:', down.map((f) => f.toFixed(2)).join(' / '));
  // The middle of the view is in the box. The very bottom looks almost straight down, behind your eye line (under your
  // chin), and the top edge is barely below eye level, so both are cut out less.
  expect(down[1]).toBeGreaterThan(0.9);
  expect(down[2]).toBeLessThan(down[1]);

  // Looking straight ahead at the same distance: nothing is low enough to be a guitar, so no cutout
  const ahead = await pinkBands(page, { distance: 0.5, pitch: 0 });
  console.log('looking ahead, 0.5m:', ahead.map((f) => f.toFixed(2)).join(' / '));
  expect(ahead[0] + ahead[1]).toBe(0);

  // Looking down at something 3m away (the floor, a wall): too far, no cutout
  const far = await pinkBands(page, { distance: 3, pitch: 1.0 });
  console.log('looking down, 3m:', far.map((f) => f.toFixed(2)).join(' / '));
  expect(far[0] + far[1] + far[2]).toBe(0);
  expect(errors).toEqual([]);
});

test('reach and height can be tuned, and the setting is remembered', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(1500);
  const before = await pinkBands(page, { distance: 0.5, pitch: 1.0 });

  // Pull the reach in to 20cm: a surface ~27cm out (the middle of this view) is no longer cut out
  await page.evaluate(() => __game.setGuitarFit(0, -0.4));
  expect(await page.evaluate(() => __game.guitarView.box.forward[1])).toBeCloseTo(0.2, 2);
  const shorter = await pinkBands(page, { distance: 0.5, pitch: 1.0 });
  console.log('middle third cut out, reach 0.40 -> 0.20:', before[1].toFixed(2), '->', shorter[1].toFixed(2));
  expect(shorter[1]).toBeLessThan(before[1] - 0.5);

  // Lower the box 10cm
  await page.evaluate(() => __game.setGuitarFit(0.1, 0));
  expect(await page.evaluate(() => __game.guitarView.box.down)).toEqual([0.15, 0.85]);

  // Remembered after a reload
  await page.reload();
  expect(await page.evaluate(() => ({ reach: __game.guitarView.box.forward[1], down: __game.guitarView.box.down }))).toEqual({ reach: 0.2, down: [0.15, 0.85] });
});

test('the cutout grows a little around what it catches, so thin edges (neck, rim) are not clipped', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(1500);
  // A small patch of "guitar" 0.45m away, everything else far behind it
  const tight = await pinkBands(page, { distance: 0.45, pitch: 1.0, square: true, expand: 0 });
  const grown = await pinkBands(page, { distance: 0.45, pitch: 1.0, square: true, expand: 0.04 });
  console.log('share of view cut out, no growth vs 4cm growth:', tight[3].toFixed(3), grown[3].toFixed(3));
  expect(tight[3]).toBeGreaterThan(0);
  expect(grown[3]).toBeGreaterThan(tight[3] * 1.3);
  expect(grown[3]).toBeLessThan(tight[3] * 4); // slight, not a flood
});
