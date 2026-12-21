import { expect, test } from './fixtures';

test('ride fullscreen in 3D, change the camera and return to the same paused ride', async ({ page }, info) => {
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(button('3D terrain')).toBeEnabled();
  await button('Enter fullscreen').click();
  const scene = page.getByRole('img', { name: '3D terrain map' });
  await expect(scene).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('.ride-layout')).toHaveClass(/immersive/);
  const pixels = () => scene.evaluate((el: HTMLCanvasElement) => {
    const { width, height } = el;
    const rgba = el.getContext('2d')!.getImageData(0, 0, width, height).data;
    const tones = new Set<number>();
    let checksum = 0;
    for (let i = 0; i < rgba.length; i += 100) {
      tones.add(rgba[i]);
      checksum += rgba[i] + rgba[i + 1];
    }
    return { tones: tones.size, checksum };
  });
  const start = await pixels();
  expect(start.tones).toBeGreaterThan(30);
  await button('Zoom in').click();
  await expect.poll(async () => (await pixels()).checksum).not.toBe(start.checksum);
  await page.mouse.move(500, 300);
  await page.mouse.down();
  await page.mouse.move(660, 350, { steps: 4 });
  await page.mouse.up();
  await button('Follow rider').click();
  await expect(button('Follow rider')).toHaveAttribute('aria-pressed', 'false');
  await button('Reset camera').click();
  await expect(button('Follow rider')).toHaveAttribute('aria-pressed', 'true');
  await button('Start ride').click();
  await expect(page.locator('.flight-power strong')).not.toHaveText('0');
  await expect(page.locator('.flight')).toContainText('00:02');
  await page.screenshot({ path: info.outputPath('terrain.png') });
  await button('Pause').click();
  await page.keyboard.press('f');
  await expect(button('Enter fullscreen')).toBeInViewport();
  await expect(button('Resume')).toBeInViewport();
  await expect(button('Terrain')).toHaveAttribute('aria-pressed', 'true');
});

test('retry unavailable online elevation on a famous road without losing the route', async ({ page }) => {
  let available = false;
  await page.goto('/');
  const png = await page.evaluate(() => {
    const el = document.createElement('canvas');
    el.width = el.height = 256;
    const ctx = el.getContext('2d')!;
    ctx.fillStyle = 'rgb(128,70,0)';
    ctx.fillRect(0, 0, 256, 256);
    return el.toDataURL().split(',')[1];
  });
  await page.route('https://dem.example.test/**', route => route.fulfill({
    status: available ? 200 : 503, headers: { 'Access-Control-Allow-Origin': '*' },
    contentType: 'image/png', body: Buffer.from(png, 'base64'),
  }));
  await page.getByRole('button', { name: /^Col du Tourmalet/ }).click();
  await expect(page.getByRole('button', { name: 'Road · Col du Tourmalet' })).toBeVisible();
  await page.getByRole('button', { name: '3D terrain' }).click();
  const retry = page.getByRole('button', { name: '3D terrain unavailable · Retry' });
  await expect(retry).toBeVisible();
  available = true;
  await retry.click();
  await expect(page.getByRole('img', { name: '3D terrain map' })).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('button', { name: 'Road · Col du Tourmalet' })).toBeVisible();
});

test('French phone view uses the full viewport without native fullscreen', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => { Object.defineProperty(Element.prototype, 'requestFullscreen', { value: undefined }); });
  await page.goto('/');
  await page.getByLabel('Language').selectOption('fr');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Passer en plein écran').click();
  await button('Démarrer').click();
  await expect(page.locator('canvas.terrain-scene')).toHaveAttribute('data-ready', 'true');
  await expect(button('Pause')).toBeInViewport();
  await page.screenshot({ path: info.outputPath('phone.png') });
  await button('Quitter le plein écran').click();
  await expect(page.locator('.immersive')).toHaveCount(0);
});
