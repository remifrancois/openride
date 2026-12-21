import { test, expect } from './fixtures';

test('set up devices, pick a country and ride a famous climb with a workout', async ({ page }) => {
  await page.goto('/');
  const setup = page.getByRole('complementary', { name: 'Ride setup' });
  const button = (name: string | RegExp) => setup.getByRole('button', { name });
  await button(/^Devices ·/).click();
  await expect(button(/^Find Bluetooth device/)).toBeVisible();
  await expect(button(/^Find ANT\+ devices/)).toBeVisible();
  await button(/^Road ·/).click();
  await expect(setup.getByRole('region')).toHaveCount(15);
  await setup.getByLabel('Country', { exact: true }).selectOption('FR');
  await expect(setup.locator('.road-card')).toHaveCount(16);
  await setup.getByRole('searchbox').fill('tourmalet');
  await expect(setup.locator('.road-card')).toHaveCount(1);
  await button(/^Col du Tourmalet/).click();
  await expect(button('Road · Col du Tourmalet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Streets' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Bookmark route' }).click();
  await button(/^My routes/).click();
  await expect(button(/^Col du Tourmalet/)).toHaveAttribute('aria-pressed', 'true');
  await button(/^Workout ·/).click();
  await expect(button(/^Sweet Spot 3×10/)).toContainText('1:00:00 · 8 steps');
  await expect(button(/^VO2 Max 5×3/)).toContainText('47:00 · 12 steps');
  await button(/^Ramp FTP test/).click();
  await expect(button('Workout · Ramp FTP test')).toBeVisible();
  await button(/^Recovery spin/).click();
  await expect(button('Workout · Recovery spin')).toBeVisible();
  await page.getByRole('button', { name: 'Start ride' }).click();
  await expect(page.getByText('Warm up', { exact: true })).toBeVisible();
  await expect(page.locator('.live-strip')).toContainText('99 W');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('link', { name: 'Segments' }).click();
  await page.getByRole('searchbox').fill('tourmalet');
  await expect(page.getByRole('heading', { name: 'Col du Tourmalet' }).first()).toBeVisible();
});

test('save custom intervals and alerts, reselect after reload, then import ZWO', async ({ page }) => {
  await page.goto('/');
  const setup = page.getByRole('complementary', { name: 'Ride setup' });
  const click = (name: string | RegExp) => setup.getByRole('button', { name }).click();
  await click(/^Workout ·/);
  await click('New workout');
  await setup.getByLabel('Workout name').fill('Hills at home');
  await setup.getByLabel('Seconds').fill('30');
  await click('Add interval');
  await setup.getByLabel('Unit').last().selectOption('W');
  await setup.getByLabel('Target').last().fill('185');
  await click('Save workout');
  await expect(setup.getByRole('button', { name: /^Hills at home/ })).toContainText('01:00 · 2 steps');
  await setup.getByLabel('Sound', { exact: true }).check();
  await setup.getByLabel('Interval countdown').uncheck();
  await setup.getByLabel('Heart rate alarm above').check();
  await setup.getByLabel('Heart rate threshold').fill('173');
  await page.reload();
  await click(/^Workout ·/);
  await expect(setup.getByLabel('Sound', { exact: true })).toBeChecked();
  await expect(setup.getByLabel('Interval countdown')).not.toBeChecked();
  await expect(setup.getByLabel('Heart rate threshold')).toHaveValue('173');
  await click(/^Hills at home/);
  await expect(setup.getByRole('button', { name: 'Workout · Hills at home' })).toBeVisible();
  await setup.getByLabel('Workout file').setInputFiles({
    name: 'indoor.zwo', mimeType: 'application/xml',
    buffer: Buffer.from('<workout_file><name>Indoor test</name><workout><SteadyState Duration="60" Power="0.75"/></workout></workout_file>'),
  });
  await expect(setup.getByRole('button', { name: 'Workout · Indoor test' })).toBeVisible();
  await click('No workout');
  await expect(setup.getByRole('button', { name: /Workout · Free ride/ })).toBeVisible();
});

test('on a phone the three setup buttons open the corresponding French controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByLabel('Language').selectOption('fr');
  const dialog = page.getByRole('dialog');
  for (const [step, text] of [['Appareils', 'Chercher en Bluetooth'], ['Parcours', 'Routes mythiques'], ['Séance', 'Nouvelle séance']]) {
    const trigger = page.getByRole('button', { name: new RegExp('^' + step + ' ·') });
    await expect(trigger).toBeInViewport();
    await trigger.click();
    await expect(dialog.getByRole('button', { name: new RegExp(text) }).first()).toBeVisible();
    await dialog.getByRole('button', { name: 'Fermer' }).click();
  }
  await expect(page.getByRole('button', { name: 'Démarrer', exact: true })).toBeInViewport();
});
