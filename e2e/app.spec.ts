import { expect, test } from './fixtures';

test('phone settings persist and device pairing stays separate from the compatibility guide', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/devices');
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await page.getByLabel('Language').selectOption('fr');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.getByText('Aucun appareil connecté')).toBeVisible();
  await expect(page.getByPlaceholder('Marque ou modèle…')).toHaveCount(0);
  await page.getByRole('button', { name: 'Connecter mes appareils' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: /^Capteur de puissance/ })).toBeVisible();
  await dialog.getByRole('button', { name: 'Terminé' }).click();
  await page.getByRole('link', { name: 'Compatibilité des appareils' }).click();
  await expect(page).toHaveURL(/\/compatibility$/);
  await page.getByPlaceholder('Marque ou modèle…').fill('kickr');
  await expect(page.getByText(/KICKR/i).first()).toBeVisible();
  await expect(page.getByRole('navigation')).toBeInViewport();
  expect(await page.locator('header.appbar').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('filter suggested segments by country and road, then load the course', async ({ page }) => {
  await page.goto('/segments');
  await expect(page.getByRole('heading', { name: 'Suggested segments' })).toBeVisible();
  await page.getByRole('button', { name: /^France/ }).click();
  await expect(page.getByRole('button', { name: /^Maas Sprint/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^Sprint$/i }).click();
  await page.getByRole('button', { name: /Lakeside kilometre/ }).click();
  await expect(page.getByRole('heading', { name: 'Lakeside kilometre' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to results' }).click();
  await page.getByRole('button', { name: /^Netherlands/ }).click();
  await page.getByRole('button', { name: /^Maas Sprint/ }).click();
  await page.getByRole('link', { name: /Ride route/ }).first().click();
  await expect(page.getByRole('button', { name: /^Maas Sprint/ }).first()).toHaveAttribute('aria-pressed', 'true');
});

test('import a GPX, see street tiles without WebGL, reopen it from Saved and switch to local trace', async ({ page }) => {
  await page.addInitScript(() => {
    const context = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      return type.includes('webgl') ? null : Reflect.apply(context, this, [type, ...args]);
    } as typeof context;
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Add route' }).click();
  await page.getByLabel('GPX file', { exact: true }).setInputFiles({
    name: 'river.gpx', mimeType: 'application/gpx+xml',
    buffer: Buffer.from('<gpx><trk><name>River Road</name><trkseg><trkpt lat="47" lon="4"><ele>200</ele></trkpt>' +
      '<trkpt lat="47.01" lon="4"><ele>240</ele></trkpt></trkseg></trk></gpx>'),
  });
  const streets = page.getByRole('button', { name: 'Streets' });
  await expect(streets).toHaveAttribute('aria-pressed', 'true');
  const tile = page.locator('img[src^="https://tiles.example.test/"]').first();
  await expect(tile).toBeVisible();
  await expect(tile).toHaveJSProperty('naturalWidth', 1);
  await page.reload();
  await page.getByRole('button', { name: /^My routes/ }).click();
  await page.getByRole('button', { name: /^River Road/ }).click();
  await expect(streets).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Trace', exact: true }).click();
  await expect(tile).toHaveCount(0);
});

test('switch to the street map and recover after losing the network', async ({ page, context }) => {
  await page.goto('/');
  const streets = page.getByRole('button', { name: 'Streets' });
  const tile = () => page.waitForResponse(r => r.url().startsWith('https://tiles.example.test/') && r.ok());
  await Promise.all([tile(), streets.click()]);
  await expect(streets).toHaveAttribute('aria-pressed', 'true');
  await context.setOffline(true);
  const retry = page.getByRole('button', { name: 'Street map unavailable · Retry' });
  await expect(retry).toBeVisible();
  await expect(page.getByRole('img', { name: 'Course map' })).toBeVisible();
  await context.setOffline(false);
  await Promise.all([tile(), retry.click()]);
  await expect(streets).toHaveAttribute('aria-pressed', 'true');
  await expect(retry).toHaveCount(0);
});

test('ride with demo power, pause, save, preview and inspect recorded telemetry', async ({ page }) => {
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(button('Start ride')).toBeEnabled();
  await button('Start ride').click();
  // The physics ticker runs in its own worker, independent of the page clock.
  await expect(page.locator('.hud')).toContainText(/elapsed 00:0[4-9]/, { timeout: 10000 });
  await page.getByRole('link', { name: 'Activities', exact: true }).click();
  await page.getByRole('link', { name: 'Ride', exact: true }).click();
  await button('Resume').click();
  await expect(page.locator('.hud')).toContainText(/elapsed 00:0[6-9]/, { timeout: 10000 });
  await button('Finish & save').click();
  await expect(page.getByText('Ride saved', { exact: true })).toBeVisible();
  await page.goto('/activities');
  await page.getByRole('button', { name: /^Preview / }).click();
  const preview = page.getByRole('dialog');
  await expect(preview.getByRole('img', { name: 'Route trace' })).toBeVisible();
  await preview.getByRole('link', { name: 'View activity' }).click();
  const graphs = page.getByRole('region', { name: 'Telemetry' });
  await expect(graphs.getByRole('img', { name: /Power over the ride/i })).toBeVisible();
  const distance = graphs.getByRole('button', { name: 'Distance', exact: true });
  await distance.click();
  await expect(distance).toHaveAttribute('aria-pressed', 'true');
  const slider = graphs.getByRole('slider');
  await slider.press('Home');
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuenow', '1');
});
