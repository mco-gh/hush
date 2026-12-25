const { expect } = require('@playwright/test');
const { listen, loudness } = require('./listen');

async function openApp(page) {
  await listen(page);
  await page.goto('/');
}

const button = (page, name) => page.getByRole('button', { name, exact: true });

/** A ready-made mix, or one of your own: mix(page, 'Rainy night'). */
const mix = (page, name) => page.getByRole('button', { name: new RegExp(`^${name} `) });

/** One of the sounds to layer, by its name. */
const sound = (page, name) => page.getByRole('listitem').filter({ has: page.getByText(name, { exact: true }) }).getByRole('button').last();

const expectSound = (page) => expect.poll(() => loudness(page), { message: 'the app should be heard' }).toBeGreaterThan(0.005);
const expectSilence = (page) => expect.poll(() => loudness(page), { message: 'the app should be silent' }).toBeLessThan(0.0005);

/** What the player at the bottom says: expectPlaying(page, 'Rainy night', 'Rain, Brown noise'). */
async function expectNow(page, name, sounds) {
  const player = page.getByRole('region', { name: 'Player' });
  await expect(player.getByText(name, { exact: true })).toBeVisible();
  await expect(player.getByText(sounds, { exact: true })).toBeVisible();
}

module.exports = { openApp, button, mix, sound, expectSound, expectSilence, expectNow };
