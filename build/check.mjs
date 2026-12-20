// Renders every sound without a browser and reports on it: loudness (LUFS, as in BS.1770),
// peaks, bad samples, and how much of one CPU core it needs. The last line is the TRIM
// table for sounds.worklet.js, aiming every sound at the same loudness.
//
//   node build/check.mjs [--wav DIR] [--seconds 60] [sound …]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import vm from 'node:vm';

const TARGET = -24,
  // High, thin or sudden sounds feel louder than they measure, so these sit a little lower.
  SOFTER = { crickets: 8, blue: 7, white: 3, grey: 2, clock: 5, birds: 2, chimes: 2, pulsar: 2, musicbox: 2, purr: 3, thunder: 2 },
  RATE = 48000, BLOCK = 128;
const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1]; };
const wav = option('--wav');
const seconds = Number(option('--seconds') ?? 60);

const world = vm.createContext({ AudioWorkletProcessor: class {}, registerProcessor() {}, sampleRate: RATE });
const code = readFileSync(new URL('../sounds.worklet.js', import.meta.url), 'utf8');
const { SOUNDS, TRIM, toolkit } = vm.runInContext(`${code}\n;({ SOUNDS, TRIM, toolkit })`, world);

const biquad = (b0, b1, b2, a1, a2) => { let x1 = 0, x2 = 0, y1 = 0, y2 = 0; return (x) => { const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; }; };
const weigh = () => { const a = biquad(1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585), b = biquad(1, -2, 1, -1.99004745483398, 0.99007225036621); return (x) => b(a(x)); };

function loudness(L, R) {
  const kl = weigh(), kr = weigh(), hop = RATE * 0.1, parts = [];
  for (let i = 0; i + hop <= L.length; i += hop) { let sum = 0; for (let j = i; j < i + hop; j++) sum += kl(L[j]) ** 2 + kr(R[j]) ** 2; parts.push(sum / hop); }
  const blocks = parts.slice(3).map((_, i) => (parts[i] + parts[i + 1] + parts[i + 2] + parts[i + 3]) / 4);
  const db = (p) => -0.691 + 10 * Math.log10(p), mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  const heard = blocks.filter((p) => db(p) > -70), gate = db(mean(heard)) - 10;
  return db(mean(heard.filter((p) => db(p) > gate)));
}

function save(file, L, R, gain) {
  const data = Buffer.alloc(44 + L.length * 4);
  data.write('RIFF', 0); data.writeUInt32LE(36 + L.length * 4, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(2, 22);
  data.writeUInt32LE(RATE, 24); data.writeUInt32LE(RATE * 4, 28); data.writeUInt16LE(4, 32); data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(L.length * 4, 40);
  for (let i = 0; i < L.length; i++) for (const [c, s] of [L, R].entries()) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s[i] * gain)) * 32767), 44 + i * 4 + c * 2);
  writeFileSync(file, data);
}

const trims = {};
let bad = 0;
for (const id of args.length ? args : Object.keys(SOUNDS)) {
  const length = Math.ceil((seconds * RATE) / BLOCK) * BLOCK, L = new Float32Array(length), R = new Float32Array(length);
  const fill = SOUNDS[id](toolkit(RATE, 12345)), start = performance.now();
  for (let i = 0; i < length; i += BLOCK) fill(L.subarray(i, i + BLOCK), R.subarray(i, i + BLOCK), BLOCK);
  const cpu = ((performance.now() - start) / 1000 / seconds) * 100;
  let peak = 0, nan = 0, dc = 0;
  for (let i = 0; i < length; i++) { if (!Number.isFinite(L[i] + R[i])) nan++; peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); dc += L[i]; }
  const lufs = loudness(L, R);
  trims[id] = Number((10 ** ((TARGET - (SOFTER[id] ?? 0) - lufs) / 20)).toPrecision(3));
  const now = TRIM[id] ?? 1, peakNow = 20 * Math.log10(peak * now);
  const warn = [nan && `${nan} bad samples`, peakNow > 0 && 'clips', Math.abs(dc / length) * now > 0.01 && 'off centre', cpu > 8 && 'slow'].filter(Boolean).join(', ');
  if (warn) bad++;
  console.log(`${id.padEnd(10)} ${(lufs + 20 * Math.log10(now)).toFixed(1).padStart(6)} LUFS  peak ${peakNow.toFixed(1).padStart(6)} dB  cpu ${cpu.toFixed(1).padStart(4)}%  ${warn}`);
  if (wav) { mkdirSync(wav, { recursive: true }); save(`${wav}/${id}.wav`, L, R, trims[id]); }
}
console.log(`\nconst TRIM = ${JSON.stringify(trims).replace(/"/g, '').replace(/([:,])/g, '$1 ').replace('{', '{ ').replace('}', ' }')};`);
process.exitCode = bad ? 1 : 0;
