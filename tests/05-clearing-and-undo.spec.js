const { test, expect } = require('@playwright/test');
const { openApp, button, mix, expectSound, expectSilence, expectNow } = require('./helpers');

test('clearing stops everything, and Undo picks it up again', async ({ page }) => {
  await openApp(page);
  await mix(page, 'Beach house').click();
  await expectSound(page);
  await button(page, 'Clear all sounds').click();
  await expectNow(page, 'Nothing chosen', 'Pick a mix or a sound');
  await expect(button(page, 'Play')).toBeDisabled();
  await expectSilence(page);

  await button(page, 'Undo').click();
  await expectNow(page, 'Beach house', 'Ocean waves, Brown noise');
  await expect(button(page, 'Pause')).toBeVisible();
  await expectSound(page);
});
