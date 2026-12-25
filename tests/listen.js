// Listens to what the app sends to the speakers, so a test can tell sound from
// silence. The browser itself is muted.
async function listen(page) {
  await page.addInitScript(() => {
    window.heard = [];
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...rest) {
      if (to instanceof AudioDestinationNode && this.context instanceof AudioContext) {
        const tap = new AnalyserNode(this.context, { fftSize: 8192 });
        connect.call(this, tap);
        // Browsers stop updating a tap that leads nowhere, so lead it on, silently.
        const nothing = new GainNode(this.context, { gain: 0 });
        connect.call(tap, nothing);
        connect.call(nothing, to);
        window.heard.push(tap);
      }
      return connect.call(this, to, ...rest);
    };
  });
}

/** The loudest moment of the last fifth of a second: 0 is silence, 1 the loudest possible. */
const loudness = (page) => page.evaluate(() => Math.max(0, ...window.heard.map((tap) => {
  if (tap.context.state !== 'running') return 0;
  const wave = new Float32Array(tap.fftSize);
  tap.getFloatTimeDomainData(wave);
  return wave.reduce((most, x) => Math.max(most, Math.abs(x)), 0);
})));

module.exports = { listen, loudness };
