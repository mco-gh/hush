const { test, expect } = require('@playwright/test');
const { openApp, button, mix, expectSound } = require('./helpers');

test.use({ serviceWorkers: 'allow' });

test('after one visit it opens and plays without a network', async ({ page, context }) => {
  await openApp(page);
  await page.evaluate(() => navigator.serviceWorker.ready); // the offline copy is saved
  await context.setOffline(true);
  await page.reload();
  await mix(page, 'Beach house').click();
  await expectSound(page);
  await button(page, 'Settings').click(); // a language never used before works too
  await page.getByLabel('Language').selectOption('Français');
  await expect(button(page, 'Terminé')).toBeVisible();
});
