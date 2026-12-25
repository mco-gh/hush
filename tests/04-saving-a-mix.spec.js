const { test, expect } = require('@playwright/test');
const { openApp, button, mix, sound, expectNow } = require('./helpers');

test('a saved mix can be played, deleted and brought back', async ({ page }) => {
  await openApp(page);
  await button(page, 'Clear all sounds').click();
  await sound(page, 'Rain').click();
  await sound(page, 'Fan').click();
  await button(page, 'Save this mix').click();
  await page.getByLabel('Name').fill('Attic');
  await button(page, 'Save').click();
  await expect(page.getByText('Saved “Attic”.')).toBeVisible();
  await expectNow(page, 'Attic', 'Rain, Fan');

  await button(page, '😴\u2002Sleep').click();
  await mix(page, 'Beach house').click();
  await page.reload();
  await button(page, '⭐\u2002My mixes').click();
  await mix(page, 'Attic').click();
  await expectNow(page, 'Attic', 'Rain, Fan');

  await button(page, 'Delete Attic').click();
  await expect(mix(page, 'Attic')).toHaveCount(0);
  await button(page, 'Undo').click();
  await expect(mix(page, 'Attic')).toBeVisible();
  await page.reload();
  await expect(mix(page, 'Attic')).toBeVisible();
  await button(page, 'Delete Attic').click();
  await expect(mix(page, 'Attic')).toHaveCount(0);
  await page.reload();
  await expect(button(page, '😴\u2002Sleep')).toBeVisible();
  await expect(mix(page, 'Attic')).toHaveCount(0);
});
