// Plays the mix. Each sound is its own worklet node with its own volume, then:
//   sounds → timer fade → play/pause fade → main volume → limiter → speakers
import { BY_ID } from './catalog.js';

// Ears judge loudness by ratio, so square the slider to make it feel even.
const gainFor = (volume) => (volume / 100) ** 2;
const BOOST = 3; // sounds are made quiet, to leave room for mixing; the limiter catches the peaks
const FADE = 0.6;

let ctx = null;
let ready = null;
let timerFade, playFade, main;
let mainVolume = 60;
let wanted = false;      // whether it should be playing
let sleepTimer = 0;
const live = new Map();  // id → { node, gain }
let mix = {};            // id → volume

// Each glide starts from wherever the last one had got to, so nothing has to read the current
// value (which Firefox gets wrong) and nothing clicks.
const glide = (param, to, seconds) => {
  param.cancelScheduledValues(ctx.currentTime);
  param.setTargetAtTime(to, ctx.currentTime, seconds / 4);
};

function open() {
  if (ready) return ready;
  // Play even with an iPhone's silent switch on.
  if (navigator.audioSession) navigator.audioSession.type = 'playback';
  ctx = new AudioContext({ latencyHint: 'playback' });
  timerFade = new GainNode(ctx);
  playFade = new GainNode(ctx, { gain: 0 });
  main = new GainNode(ctx, { gain: gainFor(mainVolume) * BOOST });
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -4, knee: 3, ratio: 20, attack: 0.002, release: 0.2 });
  timerFade.connect(playFade).connect(main).connect(limiter).connect(ctx.destination);
  // A phone call can interrupt the sound; pick it up again afterwards.
  ctx.addEventListener('statechange', () => { if (wanted && ctx.state === 'interrupted') setTimeout(() => wanted && ctx.resume().catch(() => {}), 500); });
  document.addEventListener('visibilitychange', () => { if (wanted && !document.hidden && ctx.state !== 'running') ctx.resume().catch(() => {}); });
  ready = ctx.audioWorklet.addModule('./sounds.worklet.js').catch((error) => { ready = null; ctx.close(); ctx = null; throw error; });
  return ready;
}

/** Match what's playing to the mix. fresh: everything is silent, so drop old sounds at once. */
function sync(fresh = false) {
  for (const [id, { node, gain }] of live) {
    if (id in mix) continue;
    live.delete(id);
    if (!fresh) glide(gain.gain, 0, FADE);
    const drop = () => { node.port.postMessage('stop'); node.disconnect(); gain.disconnect(); };
    if (fresh) drop(); else setTimeout(drop, FADE * 1000 + 200);
  }
  for (const [id, volume] of Object.entries(mix)) {
    const have = live.get(id);
    if (have) { glide(have.gain.gain, gainFor(volume), 0.08); continue; }
    const node = new AudioWorkletNode(ctx, 'hush-sound', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { id } });
    const gain = new GainNode(ctx, { gain: 0 });
    node.connect(gain).connect(timerFade);
    live.set(id, { node, gain });
    glide(gain.gain, gainFor(volume), FADE);
  }
}

export function setMix(next) {
  mix = Object.fromEntries(Object.entries(next).filter(([id]) => BY_ID.has(id)));
  if (wanted && ctx) ready?.then(() => wanted && sync());
}

export function setMain(volume) {
  mainVolume = volume;
  if (ctx) glide(main.gain, gainFor(volume) * BOOST, 0.05);
}

export async function play() {
  wanted = true;
  clearTimeout(sleepTimer);
  const opening = open(), fresh = ctx.state === 'suspended';
  ctx.resume().catch(() => {}); // must happen during the tap itself
  hold(true);
  await opening;
  if (!wanted) return;
  sync(fresh);
  glide(playFade.gain, 1, FADE);
}

export function pause() {
  wanted = false;
  hold(false);
  if (!ctx) return;
  glide(playFade.gain, 0, FADE);
  clearTimeout(sleepTimer);
  // Suspending stops all the work, so a paused mix uses no battery.
  sleepTimer = setTimeout(() => { if (!wanted) ctx.suspend(); }, FADE * 1000 + 250);
}

/** Fade to silence, reaching it `left` seconds from now; null for never. The fade runs on the
    audio clock, so it's on time even when the browser has slowed the page down. */
export function endIn(left, fade) {
  if (!ctx) return;
  const { gain } = timerFade, now = ctx.currentTime;
  const level = (toGo) => Math.min(1, toGo / fade) ** 2; // squared, so it sounds even
  glide(gain, left === null ? 1 : level(left), 0.4);
  if (left === null) return;
  const steps = 40, start = Math.max(0, left - fade), step = (left - start) / steps;
  for (let i = 1; i <= steps; i++) gain.setTargetAtTime(level(left - start - i * step), now + 0.4 + start + (i - 1) * step, step / 2);
}

// ---- Lock-screen controls ----
// Browsers only offer media controls, and phones only keep a locked page playing, for an
// <audio> element, so a silent one plays alongside.
let silent = null;
let held = false;
function silence() {
  const rate = 8000, length = rate * 20, data = new DataView(new ArrayBuffer(44 + length));
  const text = (at, s) => [...s].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); data.setUint32(4, 36 + length, true); text(8, 'WAVEfmt '); data.setUint32(16, 16, true);
  data.setUint16(20, 1, true); data.setUint16(22, 1, true); data.setUint32(24, rate, true); data.setUint32(28, rate, true);
  data.setUint16(32, 1, true); data.setUint16(34, 8, true); text(36, 'data'); data.setUint32(40, length, true);
  new Uint8Array(data.buffer, 44).fill(128);
  return URL.createObjectURL(new Blob([data], { type: 'audio/wav' }));
}
function hold(on) {
  if (on && !silent) {
    silent = new Audio(silence());
    silent.loop = true;
    // Paused by something other than us, such as headphones coming out.
    silent.addEventListener('pause', () => { if (held) onOutside?.('pause'); });
  }
  held = on;
  if (on) silent.play().catch(() => {});
  else silent?.pause();
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = on ? 'playing' : 'paused';
}

let onOutside = null;
/** fn('play' | 'pause') is called for lock-screen buttons, media keys and the like. */
export function controls(fn) {
  onOutside = fn;
  if (!('mediaSession' in navigator)) return;
  for (const action of ['play', 'pause', 'stop']) {
    try { navigator.mediaSession.setActionHandler(action, () => fn(action === 'play' ? 'play' : 'pause')); } catch {}
  }
}
export function describe(title, detail) {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title, artist: detail, album: 'Hush', artwork: [{ src: './icons/icon-512.png', sizes: '512x512', type: 'image/png' }] });
}
