const { test, expect } = require('@playwright/test');
const { openApp, button, sound, expectSound, expectSilence, expectNow } = require('./helpers');

test('sounds can be layered, each with its own volume', async ({ page }) => {
  await openApp(page);
  await button(page, 'Clear all sounds').click();
  await button(page, '🏠\u2002Everyday').click(); // only one kind of sound
  await expect(sound(page, 'Rain')).toBeHidden();
  await sound(page, 'Fan').click();
  await expectNow(page, 'Nursery fan', 'Fan'); // happens to be a ready-made mix
  await expectSound(page);

  await button(page, 'All').click();
  await sound(page, 'Rain').click();
  await expectNow(page, 'Your mix', 'Fan, Rain');
  await page.getByRole('slider', { name: 'Rain volume' }).fill('90');
  await sound(page, 'Fan').click(); // off again
  await expectNow(page, 'Your mix', 'Rain');
  await expect(sound(page, 'Fan')).toHaveAttribute('aria-pressed', 'false');

  await page.reload();
  await expect(page.getByRole('slider', { name: 'Rain volume' })).toHaveValue('90');
  await button(page, 'Play').click();
  await expectSound(page);
  await sound(page, 'Rain').click(); // turning the last one off stops playing
  await expect(button(page, 'Play')).toBeDisabled();
  await expectSilence(page);
});

test('eight sounds is the most', async ({ page }) => {
  await openApp(page);
  await button(page, 'Clear all sounds').click();
  const tiles = page.getByRole('listitem').filter({ has: page.getByRole('slider', { includeHidden: true }) });
  for (let i = 0; i < 9; i++) await tiles.nth(i).getByRole('button').click();
  await expect(page.getByText('That’s the most you can mix: 8 sounds. Turn one off first.')).toBeVisible();
  await expect(tiles.nth(8).getByRole('button')).toHaveAttribute('aria-pressed', 'false');
});
