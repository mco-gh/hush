const { test, expect } = require('@playwright/test');
const { openApp, button, expectSound, expectSilence } = require('./helpers');

// Ten in the evening, UTC, on a clock the test moves by hand.
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: Date.UTC(2026, 0, 15, 21, 59) });
  await page.clock.pauseAt(Date.UTC(2026, 0, 15, 22));
  await openApp(page);
});

test('the timer counts down, waits while paused, and stops the sound', async ({ page }) => {
  await button(page, 'Timer').click();
  await button(page, '15 min').click();
  await expect(page.getByText('Timer set. It starts when you press play.')).toBeVisible();
  await button(page, 'Play').click();
  await expectSound(page);
  await expect(button(page, 'Timer: 15:00 left')).toBeVisible();
  await page.clock.fastForward('05:00');
  await expect(button(page, 'Timer: 10:00 left')).toBeVisible();

  await button(page, 'Pause').click();
  await page.clock.fastForward('30:00');
  await button(page, 'Play').click();
  await expect(button(page, 'Timer: 10:00 left')).toBeVisible();
  await page.clock.fastForward('09:55');
  await expect(button(page, 'Timer: 0:05 left')).toBeVisible();
  await page.clock.fastForward('00:06');
  await expect(page.getByText('Time’s up.')).toBeVisible();
  await expect(button(page, 'Play')).toBeVisible();
  await page.clock.fastForward('00:02');
  await expectSilence(page);
  await expect(button(page, 'Timer: 15:00')).toBeVisible(); // ready for tomorrow night
});

test('it can stop at a time of day', async ({ page }) => {
  await button(page, 'Play').click();
  await button(page, 'Timer').click();
  await page.getByLabel('Stop at').fill('06:30');
  await page.getByRole('dialog', { name: 'Timer' }).getByRole('button', { name: 'Set' }).last().click();
  await expect(page.getByText(/^Stopping at 6:30\sAM\.$/)).toBeVisible();
  await expect(button(page, 'Timer: 8:30:00 left')).toBeVisible();
  await page.clock.fastForward('08:30:01');
  await expect(page.getByText('Time’s up.')).toBeVisible();
});
