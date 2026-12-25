const { test, expect } = require('@playwright/test');
const { openApp, button, mix, expectSound, expectSilence, expectNow } = require('./helpers');

test('one tap plays a ready-made mix, another stops it', async ({ page }) => {
  await openApp(page);
  await mix(page, 'Beach house').click();
  await expectNow(page, 'Beach house', 'Ocean waves, Brown noise');
  await expect(button(page, 'Pause')).toBeVisible();
  await expect(page).toHaveTitle('Beach house · Hush');
  await expectSound(page);

  await mix(page, 'Beach house').click();
  await expect(button(page, 'Play')).toBeVisible();
  await expectSilence(page);

  await button(page, '🎯\u2002Focus').click();
  await mix(page, 'Deep work').click();
  await expectNow(page, 'Deep work', 'Brown noise');
  await expectSound(page);
  await page.keyboard.press('Escape');
  await page.getByRole('heading', { name: 'What do you need?' }).click();
  await page.keyboard.press('Space'); // pauses from the keyboard
  await expect(button(page, 'Play')).toBeVisible();
});

test('the last mix and volume are ready next time', async ({ page }) => {
  await openApp(page);
  await mix(page, 'Beach house').click();
  await page.getByRole('slider', { name: 'Main volume' }).fill('0');
  await expectSilence(page);
  await page.reload();
  await expectNow(page, 'Beach house', 'Ocean waves, Brown noise');
  await expect(page.getByRole('slider', { name: 'Main volume' })).toHaveValue('0');
  await expect(button(page, 'Play')).toBeVisible(); // but it never starts by itself
});
