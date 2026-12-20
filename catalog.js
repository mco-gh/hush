// What's on offer: the sounds (made in sounds.worklet.js) and the ready-made mixes.
// Volumes are 0 to 100. Never change an id: saved mixes refer to them.

export const KINDS = [
  ['nature', '🌿 Nature'],
  ['noise', '🌈 Noise colors'],
  ['science', '🔭 Science'],
  ['everyday', '🏠 Everyday'],
  ['music', '🎵 Music'],
];

const sound = (kind, id, icon, name, blurb) => ({ kind, id, icon, name, blurb });
export const SOUNDS = [
  sound('nature', 'rain', '🌧️', 'Rain', 'Steady, all around you'),
  sound('nature', 'roof', '⛺', 'Rain on a tent', 'Fat drops overhead'),
  sound('nature', 'thunder', '⛈️', 'Thunderstorm', 'Rain, with far-off rumbles'),
  sound('nature', 'ocean', '🌊', 'Ocean waves', 'Swell, break, retreat'),
  sound('nature', 'stream', '🏞️', 'Stream', 'Thousands of tiny bubbles'),
  sound('nature', 'waterfall', '💦', 'Waterfall', 'A deep, full rush'),
  sound('nature', 'wind', '🍃', 'Wind', 'Gusts that come and go'),
  sound('nature', 'birds', '🐦', 'Birdsong', 'A wood in the morning'),
  sound('nature', 'crickets', '🦗', 'Crickets', 'A warm summer night'),
  sound('nature', 'frogs', '🐸', 'Frog pond', 'Ribbits and peeps'),
  sound('nature', 'campfire', '🔥', 'Campfire', 'Low roar, crackles and pops'),
  sound('nature', 'whales', '🐋', 'Whale song', 'Long calls in deep water'),

  sound('noise', 'white', '⚪', 'White noise', 'Every pitch equally: a hiss'),
  sound('noise', 'pink', '🩷', 'Pink noise', 'Softer, like steady rain'),
  sound('noise', 'brown', '🟤', 'Brown noise', 'Deep, like a distant roar'),
  sound('noise', 'green', '🟢', 'Green noise', 'Just the middle pitches'),
  sound('noise', 'grey', '🔘', 'Gray noise', 'Evened out for human ears'),
  sound('noise', 'blue', '🔵', 'Blue noise', 'Light and airy, all treble'),

  sound('science', 'delta', '🌑', 'Delta beats', '2.5 Hz, for headphones'),
  sound('science', 'alpha', '🌓', 'Alpha beats', '10 Hz, for headphones'),
  sound('science', 'beta', '🌕', 'Beta beats', '18 Hz, for headphones'),
  sound('science', 'shepard', '🌀', 'Endless fall', 'An illusion: it never lands'),
  sound('science', 'pulsar', '📡', 'Pulsar', 'A star that spins in 0.71 s'),
  sound('science', 'sun', '☀️', 'The Sun’s hum', 'Real notes, 42,000× faster'),

  sound('everyday', 'fan', '🌬️', 'Fan', 'A box fan in the window'),
  sound('everyday', 'plane', '✈️', 'Airplane cabin', 'Cruising at night'),
  sound('everyday', 'train', '🚂', 'Sleeper train', 'Ta-dum, ta-dum'),
  sound('everyday', 'dryer', '🧺', 'Tumble dryer', 'A warm, lazy thump'),
  sound('everyday', 'cafe', '☕', 'Café', 'Murmurs you can’t make out'),
  sound('everyday', 'clock', '🕰️', 'Clock', 'Tick, tock'),
  sound('everyday', 'purr', '🐈', 'Purring cat', 'In and out, on your lap'),
  sound('everyday', 'womb', '💗', 'Heartbeat', 'As heard from the womb'),

  sound('music', 'pads', '🌌', 'Drifting pads', 'Slow, warm chords'),
  sound('music', 'piano', '🎹', 'Night piano', 'A quiet, wandering tune'),
  sound('music', 'bowls', '🔔', 'Singing bowls', 'Long, shimmering rings'),
  sound('music', 'chimes', '🎐', 'Wind chimes', 'Rung by a breeze'),
  sound('music', 'musicbox', '🎠', 'Music box', 'A lullaby that changes'),
  sound('music', 'kalimba', '🎶', 'Kalimba', 'Soft thumb-piano plucks'),
  sound('music', 'choir', '🕯️', 'Distant choir', 'Oohs and aahs, far away'),
  sound('music', 'drone', '🪷', 'Deep drone', 'One chord, always shifting'),
];
export const BY_ID = new Map(SOUNDS.map((s) => [s.id, s]));

export const PURPOSES = [
  {
    id: 'sleep', label: '😴 Sleep',
    note: 'Steady, low sounds with no surprises. Set a timer and it fades out gently once you’ve drifted off.',
    mixes: [
      { icon: '🌧️', name: 'Rainy night', sounds: { rain: 60, brown: 35 } },
      { icon: '🌊', name: 'Beach house', sounds: { ocean: 65, brown: 25 } },
      { icon: '🛌', name: 'Night train', sounds: { train: 55, rain: 30 } },
      { icon: '✈️', name: 'Red-eye', sounds: { plane: 60, pink: 25 } },
      { icon: '🏕️', name: 'Summer camp', sounds: { crickets: 45, campfire: 40, wind: 25 } },
      { icon: '🌌', name: 'Drift off', sounds: { pads: 45, brown: 45, ocean: 30 } },
    ],
  },
  {
    id: 'focus', label: '🎯 Focus',
    note: 'Enough sound to cover distractions, but nothing that asks for your attention. No words, no catchy tunes.',
    mixes: [
      { icon: '🟤', name: 'Deep work', sounds: { brown: 65 } },
      { icon: '☕', name: 'Corner table', sounds: { cafe: 60, rain: 30 } },
      { icon: '📚', name: 'Library fan', sounds: { fan: 50, clock: 20 } },
      { icon: '🌓', name: 'In the groove', sounds: { beta: 40, pink: 40 } },
      { icon: '⛺', name: 'Tent office', sounds: { roof: 55, green: 30 } },
      { icon: '🛰️', name: 'Mission control', sounds: { sun: 40, plane: 40, pulsar: 20 } },
    ],
  },
  {
    id: 'relax', label: '🍃 Relax',
    note: 'Something nicer to listen to than your to-do list. Sit back and let it wander.',
    mixes: [
      { icon: '🌲', name: 'Forest walk', sounds: { birds: 50, stream: 45, wind: 25 } },
      { icon: '🔥', name: 'By the fire', sounds: { campfire: 60, piano: 40 } },
      { icon: '🐈', name: 'Lap cat', sounds: { purr: 50, roof: 40 } },
      { icon: '🏡', name: 'Back porch', sounds: { chimes: 40, wind: 35, birds: 30 } },
      { icon: '🐸', name: 'Pond at dusk', sounds: { frogs: 45, crickets: 35, kalimba: 30 } },
      { icon: '⛈️', name: 'Storm watching', sounds: { thunder: 65, pads: 25 } },
    ],
  },
  {
    id: 'meditate', label: '🧘 Meditate',
    note: 'Slow sounds with plenty of space around them. A timer works well here too.',
    mixes: [
      { icon: '🔔', name: 'Temple', sounds: { bowls: 55, drone: 35 } },
      { icon: '🐋', name: 'Deep water', sounds: { whales: 50, pads: 30 } },
      { icon: '🕯️', name: 'Candlelight', sounds: { choir: 45, stream: 25 } },
      { icon: '🌓', name: 'Still mind', sounds: { alpha: 40, bowls: 30, brown: 25 } },
      { icon: '🌀', name: 'Letting go', sounds: { shepard: 40, ocean: 35 } },
      { icon: '☀️', name: 'Sun salutation', sounds: { sun: 45, chimes: 30 } },
    ],
  },
  {
    id: 'baby', label: '🍼 Soothe a baby',
    note: 'Keep it quiet, about as loud as a soft conversation. Put it across the room, not in the crib, and turn it off once they’re asleep.',
    mixes: [
      { icon: '💗', name: 'Before birth', sounds: { womb: 60 } },
      { icon: '🤫', name: 'Shhh', sounds: { pink: 50, womb: 35 } },
      { icon: '🧺', name: 'Laundry day', sounds: { dryer: 55 } },
      { icon: '🎠', name: 'Lullaby', sounds: { musicbox: 40, rain: 35 } },
      { icon: '🌬️', name: 'Nursery fan', sounds: { fan: 50 } },
      { icon: '🌊', name: 'Little waves', sounds: { ocean: 50, musicbox: 20 } },
    ],
  },
  {
    id: 'block', label: '🧱 Block noise',
    note: 'Wide, even sound to hide voices, traffic and snoring. Turn it up only until the noise stops bothering you.',
    mixes: [
      { icon: '🗣️', name: 'Chatty neighbors', sounds: { pink: 60, green: 45 } },
      { icon: '🚦', name: 'Street traffic', sounds: { brown: 65, rain: 40 } },
      { icon: '😤', name: 'Snoring partner', sounds: { brown: 60, fan: 45 } },
      { icon: '💦', name: 'Wall of water', sounds: { waterfall: 65, stream: 30 } },
      { icon: '⚪', name: 'Classic', sounds: { white: 55 } },
      { icon: '🏢', name: 'Open office', sounds: { grey: 50, pink: 35 } },
    ],
  },
];
