import { test, expect } from './fixtures';

test('browse 50 structured sessions and adjust the target in fullscreen without changing FTP', async ({ page }, info) => {
  await page.goto('/');
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
  await button(/^Workout ·/).click();
  const plans = page.locator('.plan-row');
  await expect(plans).toHaveCount(50);
  await page.getByLabel('Workout zone').selectOption('FTP tests');
  await expect(plans).toHaveCount(2);
  await button(/^20-minute FTP test/).click();
  await page.getByText('Interval details', { exact: true }).click();
  await expect(page.locator('.plan-detail details')).toContainText('Free ride');
  await page.getByLabel('Workout zone').selectOption('Recovery');
  await page.getByLabel('Workout duration').selectOption({ label: 'Up to 30 min' });
  await page.getByLabel('Sort workouts').selectOption({ label: 'TSS ↓' });
  await expect(plans).toHaveCount(3);
  await expect(plans.first()).toContainText('Recovery spin');
  await button(/^Recovery spin/).click();
  await page.getByLabel('Sort workouts').selectOption({ label: 'Difficulty ↑' });
  await expect(plans.first()).toContainText('Leg loosener');
  await page.screenshot({ path: info.outputPath('library.png') });
  await button('Start ride').click();
  await expect(page.locator('.live-strip')).toContainText('99 W');
  await button('Enter fullscreen').click();
  await button('Increase intensity').click();
  await expect(button('Reset intensity')).toContainText('105%');
  await expect(page.locator('.live-strip')).toContainText('104 W');
  await button('Pause').click();
  await button('Reset intensity').click();
  await button('Resume').click();
  await expect(page.locator('.live-strip')).toContainText('99 W');
  await button('Exit fullscreen').click();
  await expect(button('Decrease intensity')).toBeInViewport();
});

test('customize a preset on the timeline and reopen the saved version', async ({ page }, info) => {
  await page.goto('/');
  const setup = page.getByRole('complementary', { name: 'Ride setup' });
  const click = (name: string | RegExp) => setup.getByRole('button', { name }).click();
  await click(/^Workout ·/);
  await click(/^Sweet Spot 3×10/);
  await click('Customize');
  await setup.getByLabel('Workout name').fill('Short climbs');
  const blocks = setup.locator('.block-plot button');
  await expect(blocks).toHaveCount(8);
  const target = setup.getByLabel('Target', { exact: true });
  const rect = (await blocks.nth(1).boundingBox())!;
  await page.mouse.move(rect.x + rect.width / 2, rect.y + 75);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + 50, { steps: 4 });
  await page.mouse.up();
  expect(Number(await target.inputValue())).toBeGreaterThan(90);
  await target.fill('95');
  await click('Duplicate step');
  await click('Move later');
  await setup.getByLabel('Seconds').fill('120');
  await expect(blocks).toHaveCount(9);
  await page.screenshot({ path: info.outputPath('builder.png') });
  await click('Save workout');
  await expect(setup.getByRole('button', { name: /^Short climbs/ })).toContainText('1:02:00 · 9 steps');
  await page.reload();
  await click(/^Workout ·/);
  await setup.getByLabel('Workout zone').selectOption('Mine');
  await click(/^Short climbs/);
  await click('Edit workout');
  await blocks.nth(3).click();
  await expect(target).toHaveValue('95');
  await expect(setup.getByLabel('Seconds')).toHaveValue('120');
});

test('drop MRC and ERG together and preserve the selection on invalid input', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Workout ·/ }).click();
  const target = page.locator('.drop-plans');
  const data = await page.evaluateHandle(() => {
    const files = new DataTransfer();
    for (const [name, units, value] of [['Tempo ride.MRC', 'PERCENT', '80'], ['ERG ride.erg', 'WATTS', '195']]) {
      const file = '[COURSE HEADER]\nMINUTES ' + units + '\n[END COURSE HEADER]\n[COURSE DATA]\n0 ' + value +
        '\n5 ' + value + '\n[END COURSE DATA]';
      files.items.add(new File([file], name, { type: 'text/plain' }));
    }
    return files;
  });
  await target.dispatchEvent('dragover', { dataTransfer: data });
  await target.dispatchEvent('drop', { dataTransfer: data });
  await data.dispose();
  await expect(page.locator('.plan-row')).toHaveCount(52);
  await expect(page.getByRole('button', { name: 'Workout · Tempo ride' })).toBeVisible();
  await page.getByRole('button', { name: /^ERG ride/ }).click();
  await page.getByLabel('Workout file').setInputFiles({
    name: 'broken.erg', mimeType: 'text/plain', buffer: Buffer.from('not a workout'),
  });
  await expect(page.getByRole('alert')).toContainText('Invalid workout data');
  await expect(page.locator('.plan-row')).toHaveCount(52);
  await page.getByRole('button', { name: 'Start ride' }).click();
  await expect(page.locator('.live-strip')).toContainText('195 W');
});
