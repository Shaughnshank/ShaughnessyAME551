// Guitar view: the depth-based cutout, checked with synthetic depth images (there's no headset depth in tests)
const { test, expect } = require('@playwright/test');

// Render the stadium plus the cutout `frames` times with a fake depth image, looking down by `pitch` radians, with the
// cutout tinted pink. Depth: every pixel's real surface is `distance` meters from the eye, or with `square` only a
// small patch in the middle of the view is that close and the rest is 3m away. `depths` (one per frame) overrides
// `distance` frame by frame. `hands` = { strum: [x,y,z], fret: [x,y,z] } relative to the eye, for the hand-tracking
// volume. Returns { bands: share of fully-pink pixels in the top/middle/bottom thirds, mask: average mask value,
// center: mask value in the middle of the view }.
async function renderCutout(page, { distance = 0.5, depths = null, pitch = 1.0, square = false, expand = null, frames = 15, hands = null, fresh = true }) {
  return page.evaluate(async (o) => {
    const { renderer, camera, guitarView, depthArrayTexture, renderGuitarCutout, lastGuitarMask, THREE } = __game;
    renderer.setAnimationLoop(null); // render by hand so the frame stays put
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const near = 0.1, far = 1000;
    const windowDepth = (dist) => ((((far + near) - (2 * far * near) / dist) / (far - near)) + 1) / 2;
    const fake = new THREE.DataArrayTexture(new Float32Array(16 * 16 * 2), 16, 16, 2);
    fake.format = THREE.RedFormat;
    fake.type = THREE.FloatType;
    const setDepth = (dist) => {
      fake.image.data.fill(windowDepth(o.square ? 3 : dist));
      if (o.square) {
        for (let layer = 0; layer < 2; layer++) {
          for (let y = 7; y < 9; y++) for (let x = 7; x < 9; x++) fake.image.data[layer * 256 + y * 16 + x] = windowDepth(dist);
        }
      }
      fake.needsUpdate = true;
      renderer.initTexture(fake);
      renderer.properties.get(depthArrayTexture).__webglTexture = renderer.properties.get(fake).__webglTexture;
    };
    if (o.expand !== null) guitarView.expand = o.expand;

    camera.position.set(0, 4, -50);
    camera.rotation.set(-o.pitch, Math.PI, 0, 'YXZ'); // facing +z (out to the crowd), tilted down
    camera.updateMatrixWorld(true);
    const eye = new THREE.Vector3(0, 4, -50);
    guitarView.hands.valid = !!o.hands;
    if (o.hands) {
      guitarView.hands.strum.set(...o.hands.strum).add(eye);
      guitarView.hands.fret.set(...o.hands.fret).add(eye);
    }
    guitarView.showArea = true;
    if (o.fresh) { // start from an empty mask
      renderer.setRenderTarget(lastGuitarMask());
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      renderer.setRenderTarget(null);
    }
    for (let i = 0; i < o.frames; i++) {
      setDepth(o.depths ? o.depths[i] : o.distance);
      renderer.render(__game.human.parent, camera);
      renderGuitarCutout([camera], size.x, size.x, size.y);
    }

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
    const rt = lastGuitarMask(), m = new Uint8Array(rt.width * rt.height * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, m);
    let sum = 0;
    for (let i = 0; i < m.length; i += 4) sum += m[i] / 255;
    const c = (Math.floor(rt.height / 2) * rt.width + Math.floor(rt.width / 2)) * 4;
    return { bands: bands.map((b, i) => b / counts[i]), mask: sum / (m.length / 4), center: m[c] / 255 };
  }, { distance, depths, pitch, square, expand, frames, hands, fresh });
}
const fmt = (r) => `${r.bands.map((f) => f.toFixed(2)).join(' / ')}, mask ${r.mask.toFixed(3)}`;

test.beforeEach(async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.errors = errors;
  await page.goto('/');
  await page.waitForTimeout(1500);
});
test.afterEach(async ({ page }) => expect(page.errors).toEqual([]));

test('box: the cutout appears where real surfaces sit in the guitar box, and nowhere else', async ({ page }) => {
  // Looking well down at things half a meter away (a guitar): the middle of the view is cut out. The very bottom
  // looks almost straight down, behind your eye line (under your chin), so it's cut out less.
  const down = await renderCutout(page, { distance: 0.5, pitch: 1.0 });
  console.log('looking down, 0.5m:', fmt(down));
  expect(down.bands[1]).toBeGreaterThan(0.9);
  expect(down.bands[2]).toBeLessThan(down.bands[1]);

  // Looking straight ahead at the same distance: too far out in front to be a held guitar
  const ahead = await renderCutout(page, { distance: 0.5, pitch: 0 });
  console.log('looking ahead, 0.5m:', fmt(ahead));
  expect(ahead.mask).toBeLessThan(0.01);

  // Looking down at something 3m away (the floor, a wall): too far, no cutout
  const far = await renderCutout(page, { distance: 3, pitch: 1.0 });
  console.log('looking down, 3m:', fmt(far));
  expect(far.mask).toBeLessThan(0.01);
});

test('box: reach and height can be tuned, and the setting is remembered', async ({ page }) => {
  const before = await renderCutout(page, { distance: 0.5, pitch: 1.0 });
  // Pull the reach in to 20cm: a surface ~27cm out (the middle of this view) is no longer cut out
  await page.evaluate(() => __game.setGuitarFit(0, -0.4));
  expect(await page.evaluate(() => __game.guitarView.box.forward[1])).toBeCloseTo(0.2, 2);
  const shorter = await renderCutout(page, { distance: 0.5, pitch: 1.0 });
  console.log('middle third cut out, reach 0.40 -> 0.20:', before.bands[1].toFixed(2), '->', shorter.bands[1].toFixed(2));
  expect(shorter.bands[1]).toBeLessThan(before.bands[1] - 0.5);

  await page.evaluate(() => __game.setGuitarFit(0.1, 0)); // 10cm lower
  expect(await page.evaluate(() => __game.guitarView.box.down)).toEqual([0.15, 0.85]);
  await page.reload();
  expect(await page.evaluate(() => ({ reach: __game.guitarView.box.forward[1], down: __game.guitarView.box.down }))).toEqual({ reach: 0.2, down: [0.15, 0.85] });
});

test('soft edges: the cutout fades out a little way around what it catches', async ({ page }) => {
  // A small patch of "guitar" 0.45m away, everything else far behind it
  const tight = await renderCutout(page, { distance: 0.45, square: true, expand: 0 });
  const grown = await renderCutout(page, { distance: 0.45, square: true, expand: 0.04 });
  console.log('average mask, no growth vs 4cm growth:', tight.mask.toFixed(4), grown.mask.toFixed(4));
  expect(tight.mask).toBeGreaterThan(0);
  expect(grown.mask).toBeGreaterThan(tight.mask * 1.3);
  expect(grown.mask).toBeLessThan(tight.mask * 4); // slight, not a flood
});

test('steady outline: one-frame depth glitches are smoothed out instead of flickering', async ({ page }) => {
  // The mask eases in rather than snapping on
  const first = await renderCutout(page, { distance: 0.5, frames: 1 });
  const settled = await renderCutout(page, { distance: 0.5, frames: 15 });
  console.log('mask at view center after 1 frame / 15 frames:', first.center.toFixed(2), settled.center.toFixed(2));
  expect(first.center).toBeLessThan(0.9);
  expect(settled.center).toBeGreaterThan(0.95);

  // Depth readings that flip in/out of the box every frame: the center stays partly cut out instead of blinking
  const flips = Array.from({ length: 20 }, (_, i) => (i % 2 ? 3 : 0.5));
  const seen = [];
  for (let n = 0; n < 4; n++) {
    const r = await renderCutout(page, { depths: flips.slice(n * 5, n * 5 + 5), frames: 5, fresh: n === 0 });
    seen.push(r.center);
  }
  console.log('mask at view center while the depth flickers:', seen.map((v) => v.toFixed(2)).join(' '));
  for (const v of seen.slice(1)) { expect(v).toBeGreaterThan(0.2); expect(v).toBeLessThan(0.98); }
});

test('hands: with both hands tracked, the cutout follows a guitar shape between them instead of the box', async ({ page }) => {
  // Looking down at a surface ~0.45m away. Hands placed so the guitar axis runs across the middle of the view:
  // strumming hand just in front of you, fretting hand out to the left (positions relative to the eye, facing +z).
  const playing = { strum: [0.0, -0.4, 0.25], fret: [0.45, -0.3, 0.3] };
  const onGuitar = await renderCutout(page, { distance: 0.45, hands: playing });
  console.log('hands over the guitar:', fmt(onGuitar));
  expect(onGuitar.center).toBeGreaterThan(0.95);

  // Same depth, but the hands (so the guitar) are 1.5m off to the side: nothing in view is guitar, even though the
  // box alone would have cut the middle out
  const elsewhere = await renderCutout(page, { distance: 0.45, hands: { strum: [-1.5, -0.4, 0.3], fret: [-1.9, -0.3, 0.3] } });
  const boxOnly = await renderCutout(page, { distance: 0.45 });
  console.log('hands elsewhere:', fmt(elsewhere), '| box only:', fmt(boxOnly));
  expect(elsewhere.mask).toBeLessThan(0.01);
  expect(boxOnly.center).toBeGreaterThan(0.95);
});
