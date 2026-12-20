// Every sound in Hush, worked out live, sample by sample. There are no recordings, so
// nothing ever loops: rain is thousands of random drops, a piano note is a stack of fading
// sine waves, and so on. It runs on the audio thread, so a busy or hidden page can't make
// it stutter.
//
// Each entry in SOUNDS is a function that takes a toolkit and returns fill(L, R, n), which
// adds n samples to a pair of empty buffers. TRIM evens out how loud they are; get new
// values from `node build/check.mjs` after changing a sound.
//
// This file has no imports or exports, as not every browser allows them in a worklet.

const TAU = Math.PI * 2;
const BLOCK = 128;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

/** A waveform worked out once and looked up from then on, which is much faster than Math.sin. */
const table = (fn, size = 8192) => {
  const t = new Float32Array(size + 1);
  for (let i = 0; i <= size; i++) t[i] = fn((TAU * i) / size);
  const scale = size / TAU;
  return (phase) => {
    const x = phase * scale, i = Math.floor(x), m = x - i, at = i & (size - 1);
    return t[at] + (t[at + 1] - t[at]) * m;
  };
};
const sine = table(Math.sin);
const midi = (n) => 440 * 2 ** ((n - 69) / 12);

// ───────────── Toolkit ─────────────
function toolkit(sr, seed) {
  let s = (seed >>> 0) || 1;
  /** 0 to 1 */
  const rnd = () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
  const between = (lo, hi) => lo + (hi - lo) * rnd();
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  /** White noise, -1 to 1 */
  const noise = () => rnd() * 2 - 1;

  /** Pink noise: equal power in every octave (Paul Kellet's filter). */
  const pink = () => {
    let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0;
    return () => {
      const w = noise();
      a = 0.99886 * a + w * 0.0555179;
      b = 0.99332 * b + w * 0.0750759;
      c = 0.969 * c + w * 0.153852;
      d = 0.8665 * d + w * 0.3104856;
      e = 0.55 * e + w * 0.5329522;
      f = -0.7616 * f - w * 0.016898;
      const out = a + b + c + d + e + f + g + w * 0.5362;
      g = w * 0.115926;
      return out * 0.11;
    };
  };

  /** Brown noise: like pink, but twice as steep. Leaks slightly so it can't wander off. */
  const brown = () => {
    const keep = Math.exp((-TAU * 18) / sr);
    let y = 0;
    return () => (y = keep * y + noise() * 0.06);
  };

  /** One-pole low-pass. */
  const soft = (fc) => {
    const k = 1 - Math.exp((-TAU * fc) / sr);
    let y = 0;
    return (x) => (y += k * (x - y));
  };

  /** State-variable filter. run(x) returns the low-pass; .bp and .hp hold the other two. */
  const filter = (fc, q = 0.7) => {
    let z1 = 0, z2 = 0, k = 0, a1 = 0, a2 = 0, a3 = 0;
    const me = {
      lp: 0, bp: 0, hp: 0,
      set(f, res = q) {
        const g = Math.tan((Math.PI * clamp(f, 10, sr * 0.45)) / sr);
        k = 1 / res;
        a1 = 1 / (1 + g * (g + k));
        a2 = g * a1;
        a3 = g * a2;
      },
      run(x) {
        const v3 = x - z2;
        const v1 = a1 * z1 + a2 * v3;
        const v2 = z2 + a2 * z1 + a3 * v3;
        z1 = 2 * v1 - z1;
        z2 = 2 * v2 - z2;
        me.lp = v2;
        me.bp = k * v1;
        me.hp = x - k * v1 - v2;
        return v2;
      },
    };
    me.set(fc, q);
    return me;
  };

  /** A value that wanders smoothly between lo and hi, taking about `period` seconds a move. */
  const drift = (period, lo = 0, hi = 1) => {
    let from = between(lo, hi), to = between(lo, hi), t = rnd(), step = 0;
    const aim = () => { step = 1 / (period * between(0.6, 1.4) * sr); };
    aim();
    return (n) => {
      t += step * n;
      if (t >= 1) { t = 0; from = to; to = between(lo, hi); aim(); }
      return from + (to - from) * (0.5 - 0.5 * Math.cos(Math.PI * t));
    };
  };

  /** Fires at random moments, `rate` times a second on average. Call once per sample. */
  const random = (rate) => {
    let wait = (-Math.log(1 - rnd()) / rate) * sr;
    return (scale = 1) => {
      if (--wait > 0) return false;
      wait = (-Math.log(1 - rnd()) / (rate * scale)) * sr;
      return true;
    };
  };

  /** Runs fn every lo to hi seconds, starting after `first`. Call once per block. */
  const every = (lo, hi, fn, first = between(lo, hi)) => {
    let wait = first * sr;
    return (n) => {
      wait -= n;
      if (wait <= 0) { wait += between(lo, hi) * sr; fn(); }
    };
  };

  /** Runs functions later. Call once per block. */
  const queue = () => {
    let items = [];
    return {
      add(delay, fn) { items.push({ wait: delay * sr, fn }); },
      tick(n) {
        if (!items.length) return;
        const due = [];
        items = items.filter((it) => ((it.wait -= n) <= 0 ? (due.push(it), false) : true));
        for (const it of due) it.fn();
      },
    };
  };

  /** A pool of fading sine waves: struck strings, bells and chimes. */
  const ringing = (max) => {
    const voices = [];
    return {
      add(freq, amp, seconds, pan = 0, attack = 0.002) {
        if (freq > sr * 0.45 || amp < 1e-5) return;
        if (voices.length >= max) {
          // Full: let go of the quietest.
          let q = 0;
          for (let i = 1; i < voices.length; i++) if (voices[i].env < voices[q].env) q = i;
          voices.splice(q, 1);
        }
        const w = (TAU * freq) / sr, phase = rnd() * TAU;
        const angle = ((clamp(pan, -1, 1) + 1) * Math.PI) / 4;
        voices.push({
          c: Math.cos(phase), s: Math.sin(phase), cw: Math.cos(w), sw: Math.sin(w),
          env: amp, fall: Math.exp(-1 / (seconds * sr)), rise: 0, k: 1 - Math.exp(-1 / (attack * sr)),
          l: Math.cos(angle), r: Math.sin(angle),
        });
      },
      fill(L, R, n) {
        for (let v = voices.length - 1; v >= 0; v--) {
          const o = voices[v];
          let { c, s: si, env, rise } = o;
          const { cw, sw, fall, k, l, r } = o;
          for (let i = 0; i < n; i++) {
            const c2 = c * cw - si * sw;
            si = c * sw + si * cw;
            c = c2;
            rise += (1 - rise) * k;
            env *= fall;
            const x = si * env * rise;
            L[i] += x * l;
            R[i] += x * r;
          }
          const fix = 1.5 - 0.5 * (c * c + si * si); // stop rounding errors building up
          o.c = c * fix; o.s = si * fix; o.env = env; o.rise = rise;
          if (env < 2e-5) voices.splice(v, 1);
        }
      },
    };
  };

  /** Short sliding whistles: birds, frogs, bubbles, whales. shape(p) is loudness, p from 0 to 1. */
  const whistles = (max) => {
    const voices = [];
    return {
      add({ from, to = from, seconds, amp, pan = 0, curve = 1, shape = (p) => Math.sin(Math.PI * p), wobble = 0, wobbleRate = 0, buzz = 0, buzzRate = 0, harmonics = 0 }) {
        if (voices.length >= max) return;
        const angle = ((clamp(pan, -1, 1) + 1) * Math.PI) / 4;
        voices.push({ from, to, len: seconds * sr, amp, curve, shape, wobble, wobbleRate, buzz, buzzRate, harmonics, t: 0, phase: 0, env: 0, l: Math.cos(angle), r: Math.sin(angle) });
      },
      fill(L, R, n) {
        for (let v = voices.length - 1; v >= 0; v--) {
          const o = voices[v];
          let target = 0, w = 0;
          for (let i = 0; i < n; i++) {
            // Slow things are worked out every 16 samples; loudness glides between them.
            if ((i & 15) === 0) {
              const p = Math.min(1, o.t / o.len), secs = o.t / sr;
              target = p >= 1 ? 0 : o.shape(p) * o.amp;
              if (o.buzz) target *= 1 - o.buzz * (0.5 + 0.5 * Math.cos(TAU * o.buzzRate * secs));
              const f = o.from * (o.to / o.from) ** (p ** o.curve) * (1 + o.wobble * Math.sin(TAU * o.wobbleRate * secs));
              w = (TAU * f) / sr;
            }
            o.t++;
            o.env += (target - o.env) * 0.05;
            o.phase += w;
            let x = sine(o.phase);
            if (o.harmonics) x += o.harmonics * (sine(2 * o.phase) + 0.5 * sine(3 * o.phase));
            x *= o.env;
            L[i] += x * o.l;
            R[i] += x * o.r;
          }
          if (o.phase > TAU) o.phase %= TAU;
          if (o.t > o.len && o.env < 1e-5) voices.splice(v, 1);
        }
      },
    };
  };

  /** An echoing space: eight delay lines feeding each other. Adds its echo to L and R. */
  const reverb = (seconds, wet, bright = 3500) => {
    const ms = [31.7, 37.1, 41.9, 46.3, 53.9, 61.3, 67.7, 73.1];
    const size = ms.map((m) => Math.round((m / 1000) * sr));
    const lines = size.map((z) => new Float32Array(z));
    const gain = size.map((z) => 10 ** ((-3 * z) / sr / seconds));
    const at = new Int32Array(8), low = new Float64Array(8), out = new Float64Array(8);
    const k = 1 - Math.exp((-TAU * bright) / sr);
    return (L, R, n) => {
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let d = 0; d < 8; d++) {
          low[d] += k * (lines[d][at[d]] - low[d]);
          out[d] = low[d] * gain[d];
          sum += out[d];
        }
        sum *= 0.25;
        const inL = L[i] * 0.35 + 1e-18, inR = R[i] * 0.35 + 1e-18;
        for (let d = 0; d < 8; d++) {
          lines[d][at[d]] = out[d] - sum + (d & 1 ? inR : inL);
          if (++at[d] >= size[d]) at[d] = 0;
        }
        L[i] += wet * (out[0] + out[2] - out[4] + out[6]);
        R[i] += wet * (out[1] + out[3] - out[5] + out[7]);
      }
    };
  };

  return { sr, rnd, between, pick, noise, pink, brown, soft, filter, drift, random, every, queue, ringing, whistles, reverb };
}

// ───────────── Shared building blocks ─────────────

/** The same one-channel recipe on each side, with its own random numbers: wide and natural. */
const wide = (make) => (t) => {
  const left = make(t), right = make(t);
  return (L, R, n) => {
    for (let i = 0; i < n; i++) { L[i] += left(); R[i] += right(); }
  };
};

/** Drops landing: sharp little taps that set off a few resonances. */
function drops(t, { rate, freqs, q, level }) {
  return [0, 1].map(() => freqs.map((f) => {
    const hit = t.random(rate / freqs.length), res = t.filter(f, q);
    return (scale) => {
      res.run(hit(scale) ? t.rnd() ** 3 * t.noise() * level * 60 : 0);
      return res.bp;
    };
  }));
}

function rainfall(t, { hiss, low, high, drop }) {
  const sides = [0, 1].map(() => ({ src: t.pink(), hp: t.filter(low, 0.6), lp: t.filter(high, 0.6) }));
  const taps = drops(t, drop);
  const strength = t.drift(9, 0.75, 1.15);
  return (L, R, n) => {
    const g = strength(n);
    [L, R].forEach((out, c) => {
      const { src, hp, lp } = sides[c], list = taps[c];
      for (let i = 0; i < n; i++) {
        hp.run(src());
        let x = lp.run(hp.hp) * hiss * g;
        for (let d = 0; d < list.length; d++) x += list[d](g);
        out[i] += x;
      }
    });
  };
}

/** A quiet wash of filtered noise to sit behind other sounds. */
function bed(t, { low = 40, high, level, sway = 0.3 }) {
  const sides = [0, 1].map(() => ({ src: t.pink(), hp: t.filter(low, 0.6), lp: t.filter(high, 0.6), g: t.drift(6, level * (1 - sway), level * (1 + sway)) }));
  return (L, R, n) => {
    [L, R].forEach((out, c) => {
      const { src, hp, lp, g } = sides[c], level = g(n);
      for (let i = 0; i < n; i++) { hp.run(src()); out[i] += lp.run(hp.hp) * level; }
    });
  };
}

/** Binaural beats: a slightly different note in each ear, over soft noise. */
const binaural = (carrier, beat) => (t) => {
  let a = 0, b = 0;
  const wash = bed(t, { high: 500, level: 0.22 });
  const wa = (TAU * (carrier - beat / 2)) / t.sr, wb = (TAU * (carrier + beat / 2)) / t.sr;
  return (L, R, n) => {
    wash(L, R, n);
    for (let i = 0; i < n; i++) {
      a += wa; b += wb;
      L[i] += (Math.sin(a) + 0.12 * Math.sin(2 * a)) * 0.2;
      R[i] += (Math.sin(b) + 0.12 * Math.sin(2 * b)) * 0.2;
    }
    a %= TAU; b %= TAU;
  };
};

function heart(t, level) {
  // Two thumps per beat, "lub" lower and longer than "dub".
  let phase = 0, rate = 1.15;
  const pace = t.drift(8, 1.08, 1.24);
  return (n, each) => {
    rate = pace(n);
    for (let i = 0; i < n; i++) {
      phase += rate / t.sr;
      if (phase >= 1) phase -= 1;
      const secs = phase / rate, dub = secs - 0.3;
      let x = Math.exp(-secs * 16) * (1 - Math.exp(-secs * 220)) * Math.sin(TAU * (46 * secs + 1.1 * (1 - Math.exp(-secs * 28))));
      if (dub > 0) x += 0.65 * Math.exp(-dub * 22) * (1 - Math.exp(-dub * 260)) * Math.sin(TAU * (58 * dub + 0.8 * (1 - Math.exp(-dub * 34))));
      each(i, x * level, secs);
    }
  };
}

// All the music shares one key (D major, mostly its five-note scale), so any of it can be
// layered without clashing.
const SCALE = [2, 4, 6, 9, 11]; // D E F♯ A B
const CHORDS = [
  [38, 50, 57, 62, 66, 69], // D
  [35, 47, 54, 59, 62, 69], // B minor 7
  [43, 50, 55, 59, 62, 66], // G major 7
  [33, 45, 52, 57, 62, 64], // A sus
  [40, 47, 55, 59, 62, 66], // E minor 9
  [38, 45, 57, 59, 64, 66], // D 6/9
];
const scaleNotes = (lo, hi) => {
  const out = [];
  for (let n = lo; n <= hi; n++) if (SCALE.includes(n % 12)) out.push(n);
  return out;
};

/** A melody that mostly moves by step and drifts back to the middle. */
function wander(t, lo, hi) {
  const notes = scaleNotes(lo, hi);
  let at = Math.floor(notes.length / 2);
  return () => {
    at += t.pick([-2, -1, -1, 1, 1, 2, t.pick([-3, 3])]);
    if (t.rnd() < 0.25) at += Math.sign(notes.length / 2 - at);
    at = clamp(at, 0, notes.length - 1);
    return notes[at];
  };
}

/** Slow chords held by soft voices; tone(phase) is one voice's waveform. */
function chordVoices(t, { seconds, count, tone, glide, spread = 0.004 }) {
  const voices = [];
  for (let v = 0; v < count; v++) {
    for (const side of [0, 1]) voices.push({ slot: v, side, phase: t.rnd() * TAU, f: 0, amp: 0, goal: 0, next: 0, off: 1 + t.between(-spread, spread) });
  }
  let chord = -1;
  const change = () => {
    let pick;
    do pick = Math.floor(t.rnd() * CHORDS.length); while (pick === chord);
    chord = pick;
    for (const o of voices) o.next = midi(CHORDS[chord][o.slot]) * o.off;
  };
  change();
  const clock = t.every(seconds * 0.85, seconds * 1.15, change, seconds);
  const k = 1 - Math.exp(-BLOCK / (glide * t.sr));
  return (L, R, n) => {
    clock(n);
    for (const o of voices) {
      // A voice fades out, changes note while silent, then fades back in.
      if (o.f !== o.next) { o.goal = 0; if (o.amp < 0.004) o.f = o.next; } else o.goal = 1;
      const start = o.amp;
      o.amp += (o.goal - o.amp) * k;
      const step = (o.amp - start) / n, w = (TAU * o.f) / t.sr, out = o.side ? R : L;
      const level = o.slot === 0 ? 0.9 : 0.75;
      for (let i = 0; i < n; i++) {
        o.phase += w;
        out[i] += tone(o.phase, o.f) * (start + step * i) * level;
      }
      o.phase %= TAU;
    }
  };
}

// ───────────── The sounds ─────────────
const SOUNDS = {
  // ── Nature ──
  rain: (t) => rainfall(t, { hiss: 0.8, low: 500, high: 8000, drop: { rate: 420, freqs: [1300, 2400, 3900, 6100], q: 2.2, level: 0.05 } }),

  roof: (t) => rainfall(t, { hiss: 0.35, low: 180, high: 2600, drop: { rate: 130, freqs: [340, 620, 980, 1700, 2900], q: 5, level: 0.16 } }),

  thunder: (t) => {
    const rain = rainfall(t, { hiss: 0.5, low: 250, high: 4200, drop: { rate: 260, freqs: [900, 1800, 3200], q: 2, level: 0.035 } });
    const src = [t.brown(), t.brown()], lp = [t.filter(120, 0.8), t.filter(120, 0.8)];
    const later = t.queue();
    let push = 0, env = 0, tone = 90, pan = 0;
    const strike = () => {
      const size = t.between(0.5, 1);
      pan = t.between(-0.6, 0.6);
      tone = 140 + 420 * size * t.rnd();
      const claps = 3 + Math.floor(t.rnd() * 5);
      for (let c = 0; c < claps; c++) later.add(t.rnd() ** 1.5 * 5, () => { push = Math.max(push, size * t.between(0.4, 1)); });
    };
    const clock = t.every(11, 30, strike, 2.5);
    const up = 1 - Math.exp(-1 / (0.12 * t.sr)), down = Math.exp(-1 / (2.2 * t.sr)), fade = Math.exp(-1 / (0.5 * t.sr));
    return (L, R, n) => {
      rain(L, R, n);
      clock(n);
      later.tick(n);
      tone += (75 - tone) * (1 - Math.exp(-n / (2.5 * t.sr)));
      lp[0].set(tone); lp[1].set(tone);
      const l = 1 - Math.max(0, pan) * 0.7, r = 1 + Math.min(0, pan) * 0.7;
      for (let i = 0; i < n; i++) {
        push *= fade;
        env = env < push ? env + (push - env) * up : env * down;
        L[i] += lp[0].run(src[0]()) * env * 2.6 * l;
        R[i] += lp[1].run(src[1]()) * env * 2.6 * r;
      }
    };
  },

  ocean: (t) => {
    const deep = bed(t, { low: 30, high: 260, level: 0.5 });
    const waves = [0, 1, 2].map((v) => ({
      p: v / 3 + 0.12, rate: 1 / t.between(8, 12), size: 1, pan: [-0.5, 0.5, 0][v],
      src: t.pink(), hiss: t.pink(), lp: t.filter(400, 0.6), hp: t.filter(2200, 0.6), was: 0, foamWas: 0,
    }));
    return (L, R, n) => {
      deep(L, R, n);
      for (const w of waves) {
        w.p += w.rate * (n / t.sr);
        if (w.p >= 1) { w.p -= 1; w.rate = 1 / t.between(8, 13); w.size = t.between(0.55, 1.1); w.pan = t.between(-0.6, 0.6); }
        // It swells, breaks at 40% of the way through, then runs back down the sand.
        const p = w.p, end = Math.min(1, (1 - p) * 8);
        const env = (p < 0.4 ? (p / 0.4) ** 2.6 : Math.exp(-(p - 0.4) * 6.5)) * w.size * end;
        const foam = (p < 0.36 ? 0 : Math.min(1, (p - 0.36) * 9) * Math.exp(-(p - 0.4) * 4.2)) * w.size * end;
        w.lp.set(220 + 3600 * env * env);
        const l = 0.75 - w.pan * 0.5, r = 0.75 + w.pan * 0.5;
        for (let i = 0; i < n; i++) {
          const m = i / n;
          const a = w.was + (env - w.was) * m, b = w.foamWas + (foam - w.foamWas) * m;
          w.hp.run(w.hiss());
          const x = w.lp.run(w.src()) * a * 1.5 + w.hp.hp * b * 0.38;
          L[i] += x * l;
          R[i] += x * r;
        }
        w.was = env; w.foamWas = foam;
      }
    };
  },

  stream: (t) => {
    // Running water is mostly bubbles: each one rings briefly, rising in pitch as it closes.
    const wash = bed(t, { low: 350, high: 2600, level: 0.16 });
    const bubbles = t.whistles(40), hit = t.random(75);
    const flow = t.drift(2.5, 0.5, 1.5), centre = t.drift(4, 0.8, 1.25);
    const pop = (p) => Math.exp(-5 * p) * (1 - p);
    return (L, R, n) => {
      wash(L, R, n);
      const f = flow(n), c = centre(n);
      for (let i = 0; i < n; i++) {
        if (!hit(f)) continue;
        const from = 380 * 2 ** (t.rnd() * 2.5) * c;
        bubbles.add({ from, to: from * t.between(1.1, 1.7), seconds: t.between(0.03, 0.14) * (700 / from) ** 0.4, amp: t.rnd() ** 2 * 0.32, pan: t.between(-0.8, 0.8), curve: 2, shape: pop });
      }
      bubbles.fill(L, R, n);
    };
  },

  waterfall: (t) => {
    const sides = [0, 1].map(() => ({ p: t.pink(), b: t.brown(), hp: t.filter(90, 0.6), lp: t.filter(5200, 0.5), g: t.drift(3, 0.85, 1.15) }));
    return (L, R, n) => {
      [L, R].forEach((out, c) => {
        const o = sides[c], g = o.g(n);
        for (let i = 0; i < n; i++) { o.hp.run(o.p() + 0.35 * o.b()); out[i] += o.lp.run(o.hp.hp) * g; }
      });
    };
  },

  wind: (t) => {
    const gust = t.drift(4.5, 0.08, 1);
    const sides = [0, 1].map(() => ({ src: t.pink(), lo: t.filter(160, 0.7), mid: t.filter(400, 1.6), howl: t.filter(600, 14), own: t.drift(2.2, 0.6, 1.2), pitch: t.drift(5, 0.85, 1.25) }));
    return (L, R, n) => {
      const g = gust(n);
      [L, R].forEach((out, c) => {
        const o = sides[c], a = g * o.own(n), p = o.pitch(n);
        o.mid.set((220 + 520 * g) * p);
        o.howl.set((380 + 420 * g) * p);
        for (let i = 0; i < n; i++) {
          const x = o.src();
          o.mid.run(x); o.howl.run(x);
          out[i] += o.lo.run(x) * (0.3 + 0.5 * a) + o.mid.bp * a * 1.3 + o.howl.bp * a * a * 0.7;
        }
      });
    };
  },

  birds: (t) => {
    const air = bed(t, { low: 200, high: 1600, level: 0.06 });
    const song = t.whistles(16), later = t.queue(), space = t.reverb(1.4, 0.5, 4500);
    const sing = (delay, note) => later.add(delay, () => song.add(note));
    const birds = [
      // A robin: unhurried, up-and-down phrases.
      [3, 8, (pan) => { let at = 0; for (let i = 0; i < 4 + t.rnd() * 4; i++) { const f = t.between(2000, 3100); sing(at, { from: f, to: f * t.between(0.8, 1.3), seconds: 0.16, amp: 0.2, pan, wobble: 0.03, wobbleRate: 28 }); at += t.between(0.17, 0.3); } }],
      // A chickadee: two clear notes, the second lower.
      [7, 16, (pan) => { const f = t.between(3500, 3900); sing(0, { from: f * 1.02, to: f, seconds: 0.38, amp: 0.13, pan }); sing(0.46, { from: f * 0.85, to: f * 0.84, seconds: 0.45, amp: 0.12, pan }); }],
      // A warbler: a quick trill.
      [6, 14, (pan) => { const f = t.between(3800, 4800); const c = 8 + t.rnd() * 8; for (let i = 0; i < c; i++) sing(i * 0.075, { from: f * 1.12, to: f * 0.9, seconds: 0.055, amp: 0.1 * Math.min(1, (i + 2) / 6), pan }); }],
      // A wood pigeon: low coos.
      [9, 20, (pan) => { const f = t.between(430, 500); [[0, 0.25], [0.35, 0.6], [1.05, 0.5], [1.75, 0.22], [2.05, 0.25]].forEach(([at, d]) => sing(at, { from: f * 0.94, to: f, seconds: d, amp: 0.17, pan, harmonics: 0.08, curve: 0.4 })); }],
      // Something small and far off.
      [2, 6, (pan) => { const f = t.between(4400, 5600); for (let i = 0; i < 1 + t.rnd() * 3; i++) sing(i * 0.13, { from: f, to: f * 0.75, seconds: 0.07, amp: 0.05, pan }); }],
    ].map(([lo, hi, call], i) => { const pan = [-0.6, 0.5, 0.8, -0.2, 0.1][i]; return t.every(lo, hi, () => call(pan), 0.4 + i * 1.3); });
    return (L, R, n) => {
      for (const b of birds) b(n);
      later.tick(n);
      song.fill(L, R, n);
      space(L, R, n);
      air(L, R, n);
    };
  },

  crickets: (t) => {
    const night = bed(t, { low: 150, high: 900, level: 0.07 });
    const list = Array.from({ length: 5 }, (_, i) => ({
      w: (TAU * t.between(3700, 4700)) / t.sr, a: 0, t: t.rnd(), gap: t.between(0.45, 0.85), pulses: 3 + (i % 2), amp: t.between(0.35, 1) * 0.13,
      l: Math.cos((i / 4) * 1.35 + 0.1), r: Math.sin((i / 4) * 1.35 + 0.1), env: 0, rest: t.drift(7, -0.4, 1.4),
    }));
    return (L, R, n) => {
      night(L, R, n);
      for (const o of list) {
        const on = clamp(o.rest(n) * 2, 0, 1);
        for (let i = 0; i < n; i++) {
          o.t += 1 / t.sr;
          if (o.t > o.gap) { o.t -= o.gap; o.gap = clamp(o.gap * t.between(0.97, 1.03), 0.4, 0.95); }
          const beat = o.t / 0.034, which = Math.floor(beat), p = beat - which;
          const goal = which < o.pulses && p < 0.62 ? Math.sin((Math.PI * p) / 0.62) * (0.6 + 0.2 * which) : 0;
          o.env += (goal - o.env) * 0.03;
          o.a += o.w;
          const x = sine(o.a) * o.env * o.amp * on;
          L[i] += x * o.l;
          R[i] += x * o.r;
        }
        o.a %= TAU;
      }
    };
  },

  frogs: (t) => {
    const water = bed(t, { low: 120, high: 800, level: 0.1 });
    const calls = t.whistles(20), later = t.queue(), space = t.reverb(1.1, 0.45, 3000);
    const list = Array.from({ length: 6 }, (_, i) => {
      const pan = -0.8 + i * 0.32, deep = i < 3, f = deep ? t.between(420, 640) : t.between(1900, 2700), amp = t.between(0.5, 1);
      const shape = (p) => Math.min(1, p * 8) * Math.min(1, (1 - p) * 5);
      const call = deep
        ? () => { // "rib-bit"
          calls.add({ from: f * 0.85, to: f, seconds: 0.16, amp: 0.22 * amp, pan, buzz: 0.95, buzzRate: 52, harmonics: 0.45, shape });
          later.add(0.2, () => calls.add({ from: f, to: f * 1.35, seconds: 0.13, amp: 0.26 * amp, pan, buzz: 0.9, buzzRate: 64, harmonics: 0.45, shape }));
        }
        : () => calls.add({ from: f, to: f * 1.14, seconds: 0.11, amp: 0.08 * amp, pan, shape });
      // Each calls in bouts, then rests.
      const mood = t.drift(9, -0.6, 1.4);
      const clock = t.every(deep ? 0.9 : 0.6, deep ? 1.9 : 1.1, () => { if (mood.on) call(); }, i * 0.4);
      let awake = i % 3 === 0 ? 6 * t.sr : 0; // a couple start straight away
      return (n) => { mood.on = mood(n) > 0.35 || awake > 0; awake -= n; clock(n); };
    });
    return (L, R, n) => {
      for (const f of list) f(n);
      later.tick(n);
      calls.fill(L, R, n);
      space(L, R, n);
      water(L, R, n);
    };
  },

  campfire: (t) => {
    const roar = [0, 1].map(() => ({ src: t.brown(), lp: t.filter(210, 0.7), hiss: t.pink(), hp: t.filter(1800, 0.7), g: t.drift(0.35, 0.5, 1.25) }));
    const burst = t.drift(0.8, 0.1, 3), tick = t.random(11), pop = t.random(0.55);
    const cracks = Array.from({ length: 6 }, (_, i) => ({ f: t.filter(900 * 1.5 ** i, 4), hit: 0, pan: 0 }));
    return (L, R, n) => {
      const b = burst(n);
      [L, R].forEach((out, c) => {
        const o = roar[c], g = o.g(n);
        for (let i = 0; i < n; i++) { o.hp.run(o.hiss()); out[i] += o.lp.run(o.src()) * g * 0.75 + o.hp.hp * 0.035 * g; }
      });
      for (let i = 0; i < n; i++) {
        if (tick(b)) { const c = t.pick(cracks); c.hit = t.rnd() ** 2.5 * 5; c.pan = t.between(-0.7, 0.7); }
        if (pop()) { const c = cracks[Math.floor(t.rnd() * 3)]; c.hit = t.between(4, 9); c.pan = t.between(-0.5, 0.5); }
        for (const c of cracks) {
          // A crack is a split-second of noise, not a clean click.
          const x = c.hit > 0.001 ? c.hit * t.noise() : 0;
          c.hit *= 0.988;
          c.f.run(x);
          L[i] += c.f.bp * (0.5 - 0.4 * c.pan);
          R[i] += c.f.bp * (0.5 + 0.4 * c.pan);
        }
      }
    };
  },

  whales: (t) => {
    const sea = bed(t, { low: 30, high: 240, level: 0.32 });
    const song = t.whistles(6), later = t.queue(), space = t.reverb(7, 1.1, 1800);
    const shape = (p) => Math.sin(Math.PI * p) ** 0.8;
    const phrase = () => {
      const pan = t.between(-0.7, 0.7), base = t.between(130, 330);
      let at = 0;
      for (let i = 0; i < 1 + t.rnd() * 3; i++) {
        const seconds = t.between(1.2, 3), from = base * t.between(0.7, 1.5), to = from * t.pick([0.55, 0.7, 1.35, 1.8]);
        later.add(at, () => song.add({ from, to, seconds, amp: 0.2, pan, curve: t.between(0.6, 2), shape, wobble: 0.018, wobbleRate: t.between(3, 6), harmonics: 0.16 }));
        at += seconds + t.between(0.2, 1);
      }
    };
    const clock = t.every(8, 16, phrase, 0.8);
    return (L, R, n) => {
      clock(n);
      later.tick(n);
      song.fill(L, R, n);
      space(L, R, n);
      sea(L, R, n);
    };
  },

  // ── Colors of noise ──
  white: wide((t) => () => t.noise() * 0.3),
  pink: wide((t) => t.pink()),
  brown: wide((t) => { const b = t.brown(); return () => b() * 0.8; }),
  green: wide((t) => { const p = t.pink(), f = t.filter(500, 0.55); return () => { f.run(p()); return f.bp; }; }),
  grey: wide((t) => {
    // Roughly the reverse of the ear's own sensitivity: more bass, and a dip around 3.5 kHz.
    const b = t.brown(), f = t.filter(3500, 0.7);
    return () => { const w = t.noise() * 0.25; f.run(w); return w - f.bp * 0.65 + b() * 0.9; };
  }),
  blue: wide((t) => { const p = t.pink(); let was = 0; return () => { const x = p(), y = x - was; was = x; return y; }; }),

  // ── Science ──
  delta: binaural(midi(50), 2.5),
  alpha: binaural(midi(57), 10),
  beta: binaural(midi(57), 18),

  shepard: (t) => {
    // Nine sine waves an octave apart, all sinking. Each fades in at the top as another
    // fades out at the bottom, so the whole thing seems to fall forever.
    const count = 9, phases = Array.from({ length: count * 2 }, () => t.rnd() * TAU);
    const amps = new Float64Array(count);
    let slide = 0;
    return (L, R, n) => {
      slide += n / t.sr / 26;
      if (slide >= 1) {
        slide -= 1;
        // Each wave has sunk an octave, so it takes over from the one below.
        for (let v = 0; v < count - 1; v++) { phases[v * 2] = phases[v * 2 + 2]; phases[v * 2 + 1] = phases[v * 2 + 3]; amps[v] = amps[v + 1]; }
        amps[count - 1] = 0;
      }
      for (let v = 0; v < count; v++) {
        const oct = v + 1 - slide, f = 27.5 * 2 ** oct;
        const goal = Math.exp(-(((oct - 3.4) / 1.5) ** 2)) * 0.16 * clamp(oct * 2, 0, 1) * clamp((count - oct) * 2, 0, 1);
        const was = amps[v], w = (TAU * f) / t.sr;
        amps[v] = goal;
        let a = phases[v * 2], b = phases[v * 2 + 1];
        for (let i = 0; i < n; i++) {
          a += w; b += w * 1.002;
          const g = was + ((goal - was) * i) / n;
          L[i] += sine(a) * g;
          R[i] += sine(b) * g;
        }
        phases[v * 2] = a % TAU; phases[v * 2 + 1] = b % TAU;
      }
    };
  },

  pulsar: (t) => {
    // PSR B0329+54, one of the brightest pulsars in the sky, turns once every 0.7145 seconds.
    const PERIOD = 0.714520;
    const hiss = bed(t, { low: 300, high: 2400, level: 0.07 });
    const src = [t.pink(), t.pink()], lp = [t.filter(420, 1.2), t.filter(420, 1.2)];
    let secs = 0, power = 1, a = 0;
    return (L, R, n) => {
      hiss(L, R, n);
      for (let i = 0; i < n; i++) {
        secs += 1 / t.sr;
        if (secs >= PERIOD) { secs -= PERIOD; power = t.between(0.45, 1.1); a = 0; }
        // A main pulse with a fainter one on each side, as radio telescopes see it.
        const g = (c, w) => Math.exp(-(((secs - c) / w) ** 2));
        const env = (g(0.1, 0.018) + 0.16 * g(0.058, 0.012) + 0.26 * g(0.15, 0.014)) * power;
        a += (TAU * 62) / t.sr;
        const thump = Math.sin(a) * g(0.11, 0.035) * power * 0.35;
        L[i] += lp[0].run(src[0]()) * env * 1.7 + thump;
        R[i] += lp[1].run(src[1]()) * env * 1.7 + thump;
      }
    };
  },

  sun: (t) => {
    // The Sun rings like a bell, about once every five minutes. These are its real notes
    // (evenly spaced, 135 microhertz apart, strongest near 3,090), sped up 42,000 times.
    const SPEED = 42000e-6, SPACING = 135.1, modes = [];
    for (let n = 15; n <= 27; n++) {
      for (const [l, loud, shift] of [[0, 1, 0], [1, 1.2, -3], [2, 0.6, -9]]) {
        const hz = SPACING * (n + l / 2 + 1.45) + shift;
        const amp = Math.exp(-(((hz - 3090) / 520) ** 2)) * loud * 0.13;
        for (const side of [0, 1]) {
          const w = (TAU * hz * SPEED) / t.sr, p = t.rnd() * TAU;
          modes.push({ side, c: Math.cos(p), s: Math.sin(p), cw: Math.cos(w), sw: Math.sin(w), g: t.drift(7, -amp, amp), was: 0 });
        }
      }
    }
    const glow = bed(t, { low: 30, high: 220, level: 0.2 });
    return (L, R, n) => {
      glow(L, R, n);
      for (const o of modes) {
        const g = o.g(n), out = o.side ? R : L, { cw, sw, was } = o;
        let { c, s } = o;
        for (let i = 0; i < n; i++) {
          const c2 = c * cw - s * sw;
          s = c * sw + s * cw;
          c = c2;
          out[i] += s * (was + ((g - was) * i) / n);
        }
        const fix = 1.5 - 0.5 * (c * c + s * s);
        o.c = c * fix; o.s = s * fix; o.was = g;
      }
    };
  },

  // ── Everyday ──
  fan: (t) => {
    const sides = [0, 1].map(() => ({ src: t.pink(), lp: t.filter(1500, 0.6), body: t.filter(230, 1.4) }));
    let blade = 0, hum = 0;
    return (L, R, n) => {
      for (let i = 0; i < n; i++) {
        blade += (TAU * 23) / t.sr; hum += (TAU * 118) / t.sr;
        const chop = 1 + 0.16 * Math.sin(blade), m = (Math.sin(hum) + 0.4 * Math.sin(2 * hum) + 0.15 * Math.sin(3 * hum)) * 0.035;
        for (let c = 0; c < 2; c++) {
          const o = sides[c], x = o.src();
          o.body.run(x);
          (c ? R : L)[i] += (o.lp.run(x) * 0.7 + o.body.bp * 0.8) * chop + m;
        }
      }
      blade %= TAU; hum %= TAU;
    };
  },

  plane: (t) => {
    const sides = [0, 1].map(() => ({ b: t.brown(), p: t.pink(), lp: t.filter(700, 0.6), g: t.drift(5, 0.9, 1.1) }));
    let a = 0, b = 0;
    return (L, R, n) => {
      const gl = sides[0].g(n), gr = sides[1].g(n);
      for (let i = 0; i < n; i++) {
        a += (TAU * 94) / t.sr; b += (TAU * 94.35) / t.sr; // two engines, not quite in step
        const m = (Math.sin(a) + Math.sin(b) + 0.3 * Math.sin(2 * a) + 0.3 * Math.sin(2 * b)) * 0.04;
        const l = sides[0], r = sides[1], pl = l.p(), pr = r.p();
        L[i] += (l.b() * 0.45 + l.lp.run(pl) * 0.8 + pl * 0.1) * gl + m;
        R[i] += (r.b() * 0.45 + r.lp.run(pr) * 0.8 + pr * 0.1) * gr + m;
      }
      a %= TAU; b %= TAU;
    };
  },

  train: (t) => {
    const roll = [0, 1].map(() => ({ src: t.brown(), lp: t.filter(260, 0.7), air: t.pink(), alp: t.filter(900, 0.6), g: t.drift(2.5, 0.7, 1.2) }));
    const hits = [];
    const thud = t.filter(110, 1.6), clack = t.filter(850, 2.5), ring = t.filter(2100, 6);
    let secs = 0, beat = 1.62, next = 0;
    // Two wheels cross the rail joint, then the next pair: ta-dum … ta-dum.
    const marks = [[0, 1], [0.17, 0.8], [0.62, 0.62], [0.79, 0.5]];
    return (L, R, n) => {
      [L, R].forEach((out, c) => {
        const o = roll[c], g = o.g(n);
        for (let i = 0; i < n; i++) out[i] += o.lp.run(o.src()) * g * 0.7 + o.alp.run(o.air()) * 0.22 * g;
      });
      for (let i = 0; i < n; i++) {
        secs += 1 / t.sr;
        if (next < marks.length && secs >= marks[next][0]) { hits.push(marks[next][1] * t.between(0.8, 1.1)); next++; }
        if (secs >= beat) { secs -= beat; next = 0; beat = t.between(1.56, 1.68); }
        let x = 0;
        for (let h = hits.length - 1; h >= 0; h--) { x += hits[h]; hits[h] *= 0.9975; if (hits[h] < 1e-3) hits.splice(h, 1); }
        x *= t.noise();
        thud.run(x); clack.run(x); ring.run(x);
        const y = thud.bp * 3 + clack.bp * 0.42 + ring.bp * 0.07;
        L[i] += y; R[i] += y * 0.85;
      }
    };
  },

  dryer: (t) => {
    const sides = [0, 1].map(() => ({ b: t.brown(), p: t.pink(), lp: t.filter(520, 0.7) }));
    const thump = t.filter(85, 1.8), flop = t.filter(380, 1.2);
    let drum = 0, hum = 0, hit = 0;
    const falls = t.random(1.7);
    return (L, R, n) => {
      for (let i = 0; i < n; i++) {
        drum += (TAU * 0.83) / t.sr; hum += (TAU * 59.5) / t.sr;
        if (falls(1 + 0.8 * Math.sin(drum))) hit = t.between(0.35, 1);
        hit *= 0.9992;
        const x = hit * t.noise();
        thump.run(x); flop.run(x);
        const load = 1 + 0.22 * Math.sin(drum), y = thump.bp * 1.6 + flop.bp * 0.22 + (Math.sin(hum) + 0.5 * Math.sin(2 * hum)) * 0.07;
        L[i] += (sides[0].b() * 0.35 + sides[0].lp.run(sides[0].p()) * 0.65) * load + y;
        R[i] += (sides[1].b() * 0.35 + sides[1].lp.run(sides[1].p()) * 0.65) * load + y;
      }
      drum %= TAU; hum %= TAU;
    };
  },

  cafe: (t) => {
    // A dozen people murmuring: each is a buzzing voice shaped by a mouth that keeps moving,
    // with rhythm and melody but no words.
    const VOWELS = [[730, 1090], [270, 2290], [530, 1840], [570, 840], [300, 870], [440, 1020], [490, 1350]];
    const people = Array.from({ length: 12 }, (_, i) => {
      const woman = i % 2, base = woman ? t.between(170, 225) : t.between(95, 135), far = t.between(0.35, 1), pan = t.between(-0.9, 0.9);
      return {
        base, size: woman ? 1.15 : 1, level: far, l: 0.6 - pan * 0.4, r: 0.6 + pan * 0.4, phase: t.rnd(), f1: t.filter(500, 5), f2: t.filter(1500, 7),
        a: 500, b: 1500, ga: 500, gb: 1500, env: 0, goal: 0, wait: t.rnd() * t.sr, talk: t.drift(5, -0.7, 1.3), tune: t.drift(0.7, 0.86, 1.2), hush: 0,
      };
    });
    const room = bed(t, { low: 120, high: 1100, level: 0.13 }), space = t.reverb(0.9, 0.55, 2600);
    const dishes = t.ringing(20), tops = t.soft(2600), tops2 = t.soft(2600);
    const clink = t.every(5, 17, () => { const f = t.between(2300, 3800), pan = t.between(-0.8, 0.8); [[1, 1], [2.3, 0.5], [3.1, 0.25]].forEach(([m, a]) => dishes.add(f * m, 0.03 * a, 0.12 / m, pan)); }, 3);
    return (L, R, n) => {
      clink(n);
      for (const o of people) {
        o.wait -= n;
        if (o.wait <= 0) {
          const v = t.pick(VOWELS);
          o.ga = v[0] * o.size; o.gb = v[1] * o.size;
          o.hush = !o.hush && t.rnd() < 0.85;
          o.goal = o.hush ? 0.12 : t.between(0.5, 1);
          o.wait = t.sr * (o.hush ? t.between(0.03, 0.09) : t.between(0.08, 0.22));
        }
        const talking = clamp(o.talk(n) * 2.5, 0, 1), w = (o.base * o.tune(n)) / t.sr;
        o.a += (o.ga - o.a) * 0.06; o.b += (o.gb - o.b) * 0.06;
        o.f1.set(o.a); o.f2.set(o.b);
        for (let i = 0; i < n; i++) {
          o.phase += w;
          if (o.phase >= 1) o.phase -= 1;
          o.env += (o.goal * talking - o.env) * 0.0012;
          const buzz = (1 - o.phase) ** 3 - 0.25 + t.noise() * 0.05;
          o.f1.run(buzz); o.f2.run(buzz);
          const x = (o.f1.bp + 0.45 * o.f2.bp) * o.env * o.level * 0.2;
          L[i] += x * o.l; R[i] += x * o.r;
        }
      }
      for (let i = 0; i < n; i++) { L[i] = tops(L[i]); R[i] = tops2(R[i]); }
      dishes.fill(L, R, n);
      space(L, R, n);
      room(L, R, n);
    };
  },

  clock: (t) => {
    const parts = t.ringing(24), space = t.reverb(0.5, 0.35, 3500), room = bed(t, { high: 300, level: 0.05 });
    let tock = false;
    const beat = t.every(1, 1, () => {
      tock = !tock;
      const m = tock ? 0.8 : 1;
      [[2350, 0.16, 0.012], [3900, 0.07, 0.007], [1180, 0.14, 0.016], [410, 0.2, 0.03]].forEach(([f, a, d]) => parts.add(f * m, a, d, 0, 0.0004));
      // The escapement catches just after.
      later.add(0.035, () => parts.add(1900 * m, 0.05, 0.01, 0, 0.0004));
    }, 0.1);
    const later = t.queue();
    return (L, R, n) => { beat(n); later.tick(n); parts.fill(L, R, n); space(L, R, n); room(L, R, n); };
  },

  purr: (t) => {
    const src = t.pink(), lp = t.filter(380, 0.9), body = t.filter(120, 1.5);
    let p = 0, breath = 0;
    return (L, R, n) => {
      for (let i = 0; i < n; i++) {
        breath += 1 / t.sr / 2.5;
        if (breath >= 1) breath -= 1;
        const out = breath > 0.48, q = out ? (breath - 0.48) / 0.52 : breath / 0.48; // out is louder and lower
        const loud = Math.sin(Math.PI * q) ** 0.45 * (out ? 1 : 0.65);
        p += (out ? 24.5 : 27) / t.sr;
        if (p >= 1) p -= 1;
        const pulse = Math.exp(-p * 7) * (1 - Math.exp(-p * 60));
        const x = src() * (pulse + 0.05) * loud;
        body.run(x);
        const y = lp.run(x) * 1.3 + body.bp * 1.5 + Math.sin(TAU * p * 2) * pulse * 0.1 * loud;
        L[i] += y; R[i] += y;
      }
    };
  },

  womb: (t) => {
    const sides = [0, 1].map(() => ({ b: t.brown(), lp: t.filter(300, 0.7), flow: t.pink(), flp: t.filter(420, 0.8) })), beat = heart(t, 0.75);
    return (L, R, n) => beat(n, (i, thump, secs) => {
      const rush = 0.22 + 0.78 * Math.exp(-(((secs - 0.2) / 0.16) ** 2));
      for (let c = 0; c < 2; c++) { const o = sides[c]; (c ? R : L)[i] += thump + o.lp.run(o.b()) * 0.45 + o.flp.run(o.flow()) * rush * 0.6; }
    });
  },

  // ── Music, made up as it goes ──
  pads: (t) => {
    const tone = table((p) => (Math.sin(p) + 0.32 * Math.sin(2 * p) + 0.13 * Math.sin(3 * p) + 0.05 * Math.sin(5 * p)) * 0.06);
    const chords = chordVoices(t, { seconds: 15, count: 6, tone, glide: 2.2 }), space = t.reverb(6, 0.8, 2600);
    return (L, R, n) => { chords(L, R, n); space(L, R, n); };
  },

  piano: (t) => {
    const strings = t.ringing(110), later = t.queue(), space = t.reverb(3.2, 0.55, 3000), tune = wander(t, 62, 86);
    const play = (note, loud) => {
      const f = midi(note), pan = clamp((note - 64) / 40, -0.6, 0.6), long = 5 * (220 / f) ** 0.45;
      for (let h = 1; h <= 8; h++) strings.add(f * h * Math.sqrt(1 + 0.0004 * h * h), (loud * 0.24) / h ** 1.75, long / h ** 0.75, pan, 0.004);
      strings.add(f * 1.0012, loud * 0.09, long * 1.5, -pan, 0.01); // a second string, barely out of tune
    };
    let chord = 0, beat = 0;
    const clock = t.every(0.78, 0.86, () => {
      const at = beat++ % 8;
      if (at === 0) { chord = Math.floor(t.rnd() * CHORDS.length); play(CHORDS[chord][0] + 12, 0.8); later.add(0.03, () => play(CHORDS[chord][2], 0.5)); }
      else if (at === 4 && t.rnd() < 0.6) play(CHORDS[chord][3], 0.45);
      else if (at === 2 && t.rnd() < 0.5) play(CHORDS[chord][2], 0.4);
      if (t.rnd() < (at % 2 ? 0.25 : 0.55)) later.add(t.between(0, 0.04), () => play(tune(), t.between(0.35, 0.7)));
    }, 0.2);
    return (L, R, n) => { clock(n); later.tick(n); strings.fill(L, R, n); space(L, R, n); };
  },

  musicbox: (t) => {
    const teeth = t.ringing(80), space = t.reverb(2.2, 0.45, 5000), tune = wander(t, 74, 93);
    const play = (note, loud) => { const f = midi(note), pan = (note - 82) / 24; [[1, 1, 1.5], [2, 0.18, 0.8], [5.4, 0.1, 0.16], [8.9, 0.04, 0.07]].forEach(([m, a, d]) => teeth.add(f * m, a * loud * 0.2, d, pan, 0.001)); };
    // A short phrase comes back now and then, the way a lullaby does.
    let phrase = [], at = 0, bar = 0;
    const compose = () => { phrase = Array.from({ length: 12 }, (_, i) => (i % 3 === 0 || t.rnd() < 0.42 ? tune() : 0)); };
    compose();
    const clock = t.every(0.4, 0.4, () => {
      const note = phrase[at];
      if (note) play(note, at % 3 === 0 ? 0.95 : 0.6);
      if (at % 6 === 0) play(t.pick([62, 69, 66, 59]), 0.55);
      if (++at === phrase.length) { at = 0; if (++bar % 3 === 0) compose(); }
    }, 0.2);
    return (L, R, n) => { clock(n); teeth.fill(L, R, n); space(L, R, n); };
  },

  kalimba: (t) => {
    const tines = t.ringing(70), later = t.queue(), space = t.reverb(1.8, 0.4, 3200), tune = wander(t, 57, 81);
    const play = (note, loud) => { const f = midi(note), pan = t.between(-0.4, 0.4); [[1, 1, 1.1], [2, 0.1, 0.5], [5.9, 0.12, 0.06], [0.5, 0.06, 0.2]].forEach(([m, a, d]) => tines.add(f * m, a * loud * 0.26, d, pan, 0.002)); };
    const pattern = [1, 0, 0.5, 0.7, 0, 0.6, 0.4, 0.5];
    let at = 0;
    const clock = t.every(0.31, 0.33, () => {
      const p = pattern[at % 8];
      if (at % 16 === 0) play(t.pick([50, 57, 54, 47]), 0.9);
      if (t.rnd() < p) { const loud = t.between(0.4, 0.85); play(tune(), loud); if (t.rnd() < 0.12) later.add(0.02, () => play(tune(), loud * 0.8)); }
      at++;
    }, 0.1);
    return (L, R, n) => { clock(n); later.tick(n); tines.fill(L, R, n); space(L, R, n); };
  },

  bowls: (t) => {
    const metal = t.ringing(60), space = t.reverb(5, 0.5, 3000);
    const notes = [50, 57, 62, 66, 69];
    let last = 0;
    const strike = () => {
      let note;
      do note = t.pick(notes); while (note === last);
      last = note;
      const f = midi(note), pan = t.between(-0.5, 0.5), loud = t.between(0.6, 1);
      // Each partial is two tones almost in tune; they drift in and out of step, so it shimmers.
      [[1, 1, 15], [2.71, 0.5, 9], [5.15, 0.2, 5], [8.2, 0.07, 2.5]].forEach(([m, a, d]) => {
        const beat = t.between(0.25, 0.7) * m ** 0.5;
        metal.add(f * m - beat, a * loud * 0.13, d, pan - 0.25, 0.035);
        metal.add(f * m + beat, a * loud * 0.12, d * 0.95, pan + 0.25, 0.035);
      });
    };
    const clock = t.every(6, 12, strike, 0.1);
    return (L, R, n) => { clock(n); metal.fill(L, R, n); space(L, R, n); };
  },

  chimes: (t) => {
    const tubes = t.ringing(90), breeze = bed(t, { low: 150, high: 700, level: 0.07, sway: 0.6 }), space = t.reverb(2, 0.35, 5500);
    const notes = [74, 76, 78, 81, 83, 86], gust = t.drift(5, -0.5, 1);
    const hit = t.random(3.2);
    let was = 0, opening = true;
    const ring = (loud) => {
      was = (was + t.pick([1, 1, 2, 5])) % notes.length; // the clapper mostly swings to a neighbor
      const f = midi(notes[was]), pan = -0.6 + was * 0.24;
      [[1, 1, 3.2], [2.756, 0.45, 1.6], [5.404, 0.18, 0.6], [8.933, 0.06, 0.25]].forEach(([m, a, d]) => tubes.add(f * m, a * loud * 0.12, d, pan, 0.001));
    };
    return (L, R, n) => {
      const g = Math.max(0, gust(n));
      if (opening) { opening = false; ring(0.8); }
      for (let i = 0; i < n; i++) if (hit(0.12 + g * 1.4)) ring(t.between(0.2, 0.5) + g * 0.5);
      tubes.fill(L, R, n);
      space(L, R, n);
      breeze(L, R, n);
    };
  },

  choir: (t) => {
    // Buzzing voices through the resonances of an open mouth, slowly turning "ooh" into "aah".
    const saw = (p) => { const x = (p / TAU) % 1; return (1 - x) ** 2 - 0.333; };
    const chords = chordVoices(t, { seconds: 13, count: 6, tone: (p) => saw(p) * 0.13, glide: 1.8, spread: 0.007 });
    const mouth = t.drift(9), mouths = [0, 1].map(() => [t.filter(400, 4), t.filter(900, 5), t.filter(2600, 6)]);
    const space = t.reverb(5.5, 1, 2800);
    return (L, R, n) => {
      chords(L, R, n);
      const m = mouth(n);
      [L, R].forEach((out, c) => {
        const [a, b, d] = mouths[c];
        a.set(340 + 360 * m); b.set(780 + 330 * m);
        for (let i = 0; i < n; i++) { const x = out[i]; a.run(x); b.run(x); d.run(x); out[i] = a.bp + 0.5 * b.bp + 0.07 * d.bp + a.lp * 0.25; }
      });
      space(L, R, n);
    };
  },

  drone: (t) => {
    const parts = [];
    [[38, 1], [45, 0.6], [50, 0.5], [57, 0.22]].forEach(([note, loud]) => {
      for (let h = 1; h <= 7; h++) for (const side of [0, 1]) {
        const w = (TAU * midi(note) * h * (1 + t.between(-0.0012, 0.0012))) / t.sr, p = t.rnd() * TAU, a = (loud * 0.17) / h ** 1.15;
        parts.push({ side, c: Math.cos(p), s: Math.sin(p), cw: Math.cos(w), sw: Math.sin(w), g: t.drift(6, h === 1 ? a * 0.6 : 0, a), was: 0 });
      }
    });
    const space = t.reverb(4, 0.4, 2000);
    return (L, R, n) => {
      for (const o of parts) {
        const g = o.g(n), out = o.side ? R : L, { cw, sw, was } = o;
        let { c, s } = o;
        for (let i = 0; i < n; i++) {
          const c2 = c * cw - s * sw;
          s = c * sw + s * cw;
          c = c2;
          out[i] += s * (was + ((g - was) * i) / n);
        }
        const fix = 1.5 - 0.5 * (c * c + s * s);
        o.c = c * fix; o.s = s * fix; o.was = g;
      }
      space(L, R, n);
    };
  },
};

// How much to turn each sound up or down so they're all about as loud (build/check.mjs).
const TRIM = {
  rain: 0.458, roof: 1.35, thunder: 0.388, ocean: 0.559, stream: 0.875,
  waterfall: 0.339, wind: 0.84, birds: 0.486, crickets: 0.69, frogs: 1.25, campfire: 0.362,
  whales: 0.335, white: 0.127, pink: 0.24, brown: 0.252, green: 0.529, grey: 0.131, blue: 0.118,
  delta: 0.357, alpha: 0.344, beta: 0.345, shepard: 0.317, pulsar: 0.674, sun: 0.312, fan: 0.409,
  plane: 0.345, train: 0.336, dryer: 0.425, cafe: 2.92, clock: 1.13, purr: 0.92, womb: 0.392,
  pads: 0.458, piano: 0.396, musicbox: 0.337, kalimba: 0.508, bowls: 0.577, chimes: 0.43,
  choir: 0.942, drone: 0.364,
};

class HushSound extends AudioWorkletProcessor {
  constructor({ processorOptions: { id } }) {
    super();
    this.fill = SOUNDS[id](toolkit(sampleRate, Math.random() * 4294967295));
    this.trim = TRIM[id] ?? 1;
    this.live = true;
    this.port.onmessage = () => { this.live = false; };
  }

  process(_, [[L, R]]) {
    if (!this.live) return false;
    this.fill(L, R, L.length);
    for (let i = 0; i < L.length; i++) { L[i] *= this.trim; R[i] *= this.trim; }
    return true;
  }
}
registerProcessor('hush-sound', HushSound);
