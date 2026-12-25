const { test, expect } = require('@playwright/test');
const { openApp, button, mix } = require('./helpers');

test('mixes and sounds change language while playing on', async ({ page }) => {
  await openApp(page);
  await mix(page, 'Rainy night').click();
  await button(page, 'Settings').click();
  await page.getByLabel('Language').selectOption('Français');
  await button(page, 'Terminé').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await expect(page).toHaveTitle('Nuit de pluie · Hush');
  await page.reload();
  await expect(button(page, '😴\u2002Dormir')).toBeVisible();
  await expect(page.getByRole('slider', { name: /Pluie/ })).toBeVisible();
});
