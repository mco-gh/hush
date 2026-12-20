import { SOUNDS, BY_ID, KINDS, PURPOSES } from './catalog.js';
import { languagePicker, locale, startLanguage, t } from './i18n.js';
import * as player from './player.js';

const $ = (id) => document.getElementById(id);
const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(`hush:${key}`)) ?? fallback; } catch { return fallback; } };
const save = (key, value) => { try { localStorage.setItem(`hush:${key}`, JSON.stringify(value)); } catch {} };
const make = (tag, props = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k.includes('-')) el.setAttribute(k, v); else el[k] = v;
  el.append(...children);
  return el;
};

// ---- Language ----
startLanguage('hush:lang');

// ---- State ----
const known = (sounds) => Object.fromEntries(Object.entries(sounds ?? {}).filter(([id, v]) => BY_ID.has(id) && Number.isFinite(v)));
let mix = known(load('mix', PURPOSES[0].mixes[0].sounds)); // id → volume
let mine = load('mine', []);                               // [{ name, sounds }]
let purpose = load('purpose', 'sleep');
let kind = load('kind', 'all');
let volume = load('volume', 60);
let fade = load('fade', 60);
let timer = load('timer', null);  // null, { minutes } or { until: 'HH:MM' }
let playing = false;
let endAt = 0;                    // while playing with a timer
let left = null;                  // ms left when paused part-way
const levels = load('levels', {}); // the last volume used for each sound

const MOST = 8; // sounds at once, so a phone can keep up
// A wider gap after the emoji, as rounded fonts have narrow spaces.
const spaced = (label) => label.replace(' ', '\u2002');
const fillSlider = (input) => input.style.setProperty('--fill', `${input.value}%`);

// ---- Toast ----
let toastTimer = 0;
function toast(text, undo = null) {
  $('toast-text').textContent = text;
  $('toast-undo').hidden = !undo;
  $('toast-undo').onclick = () => { undo(); $('toast').classList.remove('show'); };
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), undo ? 7000 : 4000);
}

// ---- Mixes ----
const same = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((id) => a[id] === b[id]);
const allMixes = () => [...mine.map((m) => ({ icon: '⭐', ...m })), ...PURPOSES.flatMap((p) => p.mixes)];
const names = (sounds) => Object.keys(sounds).map((id) => BY_ID.get(id).name).join(', ');
const current = () => allMixes().find((m) => same(m.sounds, mix));

function renderPurposes() {
  const chips = [...PURPOSES.map((p) => [p.id, p.label]), ...(mine.length ? [['mine', `⭐ ${t('purpose.mine')}`]] : [])];
  if (!chips.some(([id]) => id === purpose)) purpose = 'sleep';
  $('purposes').replaceChildren(...chips.map(([id, label]) => make('button', { type: 'button', textContent: spaced(label), 'data-id': id, 'aria-pressed': id === purpose })));
  document.body.dataset.purpose = purpose;
  const p = PURPOSES.find((x) => x.id === purpose);
  $('note').textContent = p ? p.note : t('note.mine');
  const list = p ? p.mixes : mine;
  $('mixes').replaceChildren(...list.map((m, i) => {
    const li = make('li', { className: 'mix' }, make('button', { type: 'button', className: 'mix-btn', 'data-index': i },
      make('span', { className: 'mix-icon', textContent: m.icon ?? BY_ID.get(Object.keys(m.sounds)[0])?.icon ?? '⭐', 'aria-hidden': 'true' }),
      make('span', { className: 'mix-text' }, make('strong', { textContent: m.name }), make('span', { textContent: names(known(m.sounds)) }))));
    if (!p) li.append(make('button', { type: 'button', className: 'mix-delete', textContent: '×', title: t('delete'), 'aria-label': t('delete.mix', { name: m.name }), 'data-index': i }));
    return li;
  }));
  markMix();
}
function markMix() {
  const list = PURPOSES.find((x) => x.id === purpose)?.mixes ?? mine;
  for (const b of document.querySelectorAll('.mix-btn')) b.setAttribute('aria-pressed', same(known(list[b.dataset.index].sounds), mix));
}
// Pressed buttons are updated in place, so the keyboard focus stays where it was.
$('purposes').addEventListener('click', (e) => {
  const id = e.target.closest('button')?.dataset.id;
  if (!id) return;
  purpose = id;
  save('purpose', purpose);
  renderPurposes();
  $('purposes').querySelector(`[data-id="${id}"]`).focus();
});
$('mixes').addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  const index = Number(button.dataset.index);
  if (button.classList.contains('mix-delete')) {
    const [gone] = mine.splice(index, 1);
    const refresh = () => { save('mine', mine); renderPurposes(); renderNow(); };
    refresh();
    $('purposes').querySelector('[aria-pressed="true"]').focus();
    return toast(t('deleted', { name: gone.name }), () => { mine.splice(index, 0, gone); purpose = 'mine'; refresh(); });
  }
  const list = PURPOSES.find((x) => x.id === purpose)?.mixes ?? mine;
  if (playing && same(known(list[index].sounds), mix)) return stop();
  setMix(known(list[index].sounds));
  start();
});

function setMix(next) {
  mix = { ...next };
  mixChanged();
  for (const li of $('sounds').children) renderTile(li);
}
function mixChanged() {
  save('mix', mix);
  player.setMix(mix);
  markMix();
  renderNow();
}

// ---- Sounds ----
for (const s of SOUNDS) {
  const slider = make('input', { type: 'range', min: 1, max: 100, step: 1 });
  $('sounds').append(make('li', { className: 'sound', 'data-id': s.id, 'data-kind': s.kind },
    make('button', { type: 'button', className: 'sound-btn' },
      make('span', { className: 'sound-icon', textContent: s.icon, 'aria-hidden': 'true' }),
      make('strong'),
      make('span', { className: 'blurb' })),
    slider));
}
function nameTiles() {
  for (const li of $('sounds').children) {
    const { name, blurb } = BY_ID.get(li.dataset.id);
    li.querySelector('strong').textContent = name;
    li.querySelector('.blurb').textContent = blurb;
    li.querySelector('input').setAttribute('aria-label', t('sound.volume', { name }));
  }
}
function renderTile(li) {
  const { id } = li.dataset, on = id in mix, slider = li.querySelector('input');
  li.classList.toggle('on', on);
  li.querySelector('button').setAttribute('aria-pressed', on);
  slider.hidden = !on;
  slider.value = mix[id] ?? levels[id] ?? 50;
  fillSlider(slider);
}
$('sounds').addEventListener('click', (e) => {
  const li = e.target.closest('button')?.parentElement;
  if (!li) return;
  const { id } = li.dataset;
  if (!(id in mix) && Object.keys(mix).length >= MOST) return toast(t('own.most', { n: MOST }));
  if (id in mix) delete mix[id]; else mix[id] = levels[id] ?? 50;
  renderTile(li);
  mixChanged();
  if (id in mix) start(); else if (!Object.keys(mix).length) stop();
});
$('sounds').addEventListener('input', (e) => {
  const { id } = e.target.closest('li').dataset;
  mix[id] = levels[id] = Number(e.target.value);
  fillSlider(e.target);
  save('levels', levels);
  mixChanged();
});

function renderKinds() {
  if (!$('kinds').children.length) $('kinds').append(...[['all'], ...KINDS].map(([id]) => make('button', { type: 'button', 'data-id': id })));
  [['all'], ...KINDS].forEach(([id, icon], i) => { $('kinds').children[i].textContent = spaced(`${icon ? `${icon} ` : ''}${t(`kind.${id}`)}`); });
  if (kind !== 'all' && !KINDS.some(([id]) => id === kind)) kind = 'all';
  for (const b of $('kinds').children) b.setAttribute('aria-pressed', b.dataset.id === kind);
  for (const li of $('sounds').children) li.hidden = kind !== 'all' && li.dataset.kind !== kind;
}
$('kinds').addEventListener('click', (e) => {
  const id = e.target.closest('button')?.dataset.id;
  if (!id) return;
  kind = id;
  save('kind', kind);
  renderKinds();
});

// ---- Play and pause ----
function renderNow() {
  const empty = !Object.keys(mix).length, name = empty ? t('now.empty') : current()?.name ?? t('now.yours');
  $('now-name').textContent = name;
  $('now-sounds').textContent = empty ? t('now.pick') : names(mix);
  $('go').disabled = $('save').disabled = $('clear').disabled = empty;
  $('go').setAttribute('aria-label', t(playing ? 'pause' : 'play'));
  document.body.classList.toggle('playing', playing);
  document.title = playing ? `${name} · Hush` : t('title');
  if (!empty) player.describe(name, names(mix));
}

async function start() {
  if (playing || !Object.keys(mix).length) return;
  playing = true;
  startTimer();
  renderNow();
  try {
    await player.play();
    syncFade();
  } catch (error) {
    console.error(error);
    stop();
    toast(t('play.failed'));
  }
}
function stop() {
  if (!playing) return;
  playing = false;
  // Keep what's left of a countdown. A clock time doesn't move.
  left = timer?.minutes ? Math.max(0, endAt - Date.now()) : null;
  player.pause();
  renderNow();
  renderTimer();
}
$('go').addEventListener('click', () => (playing ? stop() : start()));
player.controls((what) => (what === 'play' ? start() : stop()));

$('volume').value = volume;
fillSlider($('volume'));
player.setMain(volume);
$('volume').addEventListener('input', (e) => {
  volume = Number(e.target.value);
  fillSlider(e.target);
  player.setMain(volume);
  save('volume', volume);
});
$('clear').addEventListener('click', () => {
  const was = mix, wasPlaying = playing;
  stop();
  setMix({});
  toast(t('cleared'), () => { setMix(was); if (wasPlaying) start(); });
});

// ---- Timer ----
const PRESETS = [null, 15, 30, 45, 60, 90, 120, 480]; // minutes
const clockTime = (time) => new Date(time).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
function nextTime(hhmm) {
  const [h, m] = hhmm.split(':').map(Number), d = new Date();
  d.setHours(h, m, 0, 0);
  if (d <= Date.now()) d.setDate(d.getDate() + 1);
  return d.getTime();
}
const spell = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, two = (x) => String(x).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
};

function startTimer() {
  if (!timer) endAt = 0;
  else if (timer.until) endAt = nextTime(timer.until);
  else endAt = Date.now() + (left || timer.minutes * 60000);
  left = null;
  renderTimer();
}
function syncFade() {
  if (!playing) return;
  if (!endAt) return player.endIn(null);
  // A short timer gets a short fade.
  const most = timer.minutes ? timer.minutes * 30 : Infinity;
  player.endIn(Math.max(0, endAt - Date.now()) / 1000, Math.min(fade, most));
}
function setTimer(next) {
  timer = next;
  left = null;
  save('timer', timer);
  if (playing) { startTimer(); syncFade(); } else { endAt = 0; renderTimer(); }
  toast(!timer ? t('timer.isOff') : timer.until || playing ? t('timer.stopping', { time: clockTime(timer.until ? nextTime(timer.until) : endAt) }) : t('timer.ready'));
}
function renderTimer() {
  const text = !timer ? t('timer') : timer.until ? (playing ? spell(endAt - Date.now()) : t('timer.untilTime', { time: clockTime(nextTime(timer.until)) })) : spell(playing ? endAt - Date.now() : left ?? timer.minutes * 60000);
  $('timer-text').textContent = text;
  $('timer-btn').classList.toggle('on', !!timer);
  $('timer-btn').setAttribute('aria-label', timer ? t(playing ? 'timer.left' : 'timer.label', { text }) : t('timer'));
}
function renderTimerDialog() {
  for (const b of $('presets').children) b.textContent = t(`timer.${b.dataset.minutes || 'off'}`);
  for (const b of $('presets').children) b.setAttribute('aria-pressed', timer ? b.dataset.minutes === String(timer.minutes) : b.dataset.minutes === '');
  $('custom').value = timer?.minutes && !PRESETS.includes(timer.minutes) ? timer.minutes : '';
  if (timer?.until) $('until').value = timer.until;
  $('timer-help').textContent = timer && playing ? t('timer.stopping', { time: clockTime(endAt) }) : timer?.until ? t('timer.willStop', { time: clockTime(nextTime(timer.until)) }) : t('timer.help');
  $('fade').value = fade;
}
$('presets').append(...PRESETS.map((minutes) => make('button', { type: 'button', 'data-minutes': minutes ?? '' })));
$('presets').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  setTimer(b.dataset.minutes ? { minutes: Number(b.dataset.minutes) } : null);
  $('timer').close();
});
$('custom-form').addEventListener('submit', (e) => { e.preventDefault(); setTimer({ minutes: Math.round(Number($('custom').value)) }); $('timer').close(); });
$('until-form').addEventListener('submit', (e) => { e.preventDefault(); setTimer({ until: $('until').value }); $('timer').close(); });
$('fade').addEventListener('change', (e) => { fade = Number(e.target.value); save('fade', fade); syncFade(); });

function tick() {
  if (!playing || !endAt) return;
  if (Date.now() >= endAt) {
    stop();
    left = null; // ready to go again tomorrow night
    renderTimer();
    toast(t('timer.up'));
  } else renderTimer();
}
setInterval(tick, 1000);
// The audio clock stops if the computer sleeps, so line the fade up again on waking.
document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); syncFade(); } });

// ---- Saving ----
$('save').addEventListener('click', () => {
  $('mix-name').value = current()?.name ?? '';
  $('save-dialog').showModal();
  $('mix-name').select();
});
$('save-form').addEventListener('submit', () => {
  const name = $('mix-name').value.trim() || t('save.default'), at = mine.findIndex((m) => m.name === name), entry = { name, sounds: { ...mix } };
  if (at < 0) mine.unshift(entry); else mine[at] = entry;
  purpose = 'mine';
  save('mine', mine);
  save('purpose', purpose);
  renderPurposes();
  renderNow();
  toast(t('saved', { name }));
});

// ---- Dialogs and keys ----
for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => { if (b.dataset.open === 'timer') renderTimerDialog(); $(b.dataset.open).showModal(); });
for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', () => b.closest('dialog').close());
if (!('closedBy' in HTMLDialogElement.prototype)) {
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('click', (e) => {
      if (e.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
    });
  }
}
document.addEventListener('keydown', (e) => {
  if (e.key !== ' ' || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (e.target.closest('button, a, input:not([type="range"]), select')) return;
  e.preventDefault();
  if (!e.repeat) $('go').click();
});

// ---- Appearance ----
const schemeMeta = document.querySelector('meta[name="color-scheme"]');
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function syncScheme() {
  const value = ['light', 'dark'].includes(schemeMeta.content) ? schemeMeta.content : 'light dark';
  for (const input of document.querySelectorAll('input[name="scheme"]')) input.checked = input.value === value;
  $('scheme-system').textContent = t(darkQuery.matches ? 'scheme.systemDark' : 'scheme.systemLight');
}
$('scheme').addEventListener('change', (e) => { schemeMeta.content = e.target.value; save('scheme', e.target.value); syncScheme(); });
darkQuery.addEventListener('change', syncScheme);

// ---- Install ----
// iPhone and iPad: Safari has no install API, so show how to do it by hand.
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (ios && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches) $('install-tip').hidden = false;
let installEvent = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; $('install').hidden = false; });
$('install').addEventListener('click', async () => {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice;
  installEvent = null;
  $('install').hidden = true;
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

// ---- Go ----
function renderText() {
  syncScheme();
  renderPurposes();
  renderKinds();
  nameTiles();
  renderNow();
  renderTimer();
}
languagePicker($('lang'), renderText);
for (const li of $('sounds').children) renderTile(li);
player.setMix(mix);
renderText();
requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('preload')));
