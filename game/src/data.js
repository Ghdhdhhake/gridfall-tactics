// Gridfall Tactics — static game data: terrain, unit classes, and the three campaign missions.
// Everything here is plain data; rules live in board.js, enemy planning in ai.js.

export const COLS = 12;
export const ROWS = 9;

// Terrain table. `cost` is the movement points spent entering the tile (Infinity = impassable).
// `cover` subtracts from incoming damage; `high` grants the hill bonuses (damage and range).
export const TERRAIN = {
  '.': { name: 'Plains', cost: 1, cover: 0, blurb: 'Open ground. No cover.' },
  ',': { name: 'Meadow', cost: 1, cover: 0, blurb: 'Soft grass. No cover.' },
  'F': { name: 'Pine Forest', cost: 2, cover: 2, blurb: 'Costs 2 to enter. Cover: −2 damage taken.' },
  'H': { name: 'Hill', cost: 2, cover: 1, high: true, blurb: 'Costs 2 to enter. +1 damage, +1 range for bows & spells, −1 damage taken.' },
  '~': { name: 'River', cost: Infinity, cover: 0, blurb: 'Too deep to cross.' },
  'R': { name: 'Ruins', cost: 1, cover: 1, blurb: 'Broken stone. Cover: −1 damage taken.' },
  '=': { name: 'Old Road', cost: 1, cover: 0, blurb: 'Worn stone road. No cover.' },
};

// The five heroes of the Lantern Company. `range` is [min, max] in Manhattan tiles.
export const HEROES = [
  {
    id: 'bram', name: 'Bram', title: 'Knight', cls: 'knight', hp: 30, atk: 9, def: 3, move: 4,
    range: [1, 1], speed: 4, color: '#e8b64c', accent: '#8a5a1d',
    ability: { name: 'Shield Wall', key: 'Q', desc: 'Bram and adjacent allies gain a 6-point shield.' },
    blurb: 'A wall with a sword. Holds the line so others can work.',
  },
  {
    id: 'wren', name: 'Wren', title: 'Archer', cls: 'archer', hp: 20, atk: 8, def: 1, move: 5,
    range: [2, 3], speed: 8, color: '#7ec850', accent: '#2e5d1e',
    ability: { name: 'Venom Arrow', key: 'Q', desc: 'A shot that poisons: 3 damage at the start of the next 2 enemy turns.' },
    blurb: 'Never where the enemy is looking. Deadly from the treeline.',
  },
  {
    id: 'ilsa', name: 'Ilsa', title: 'Mage', cls: 'mage', hp: 18, atk: 10, def: 0, move: 4,
    range: [1, 2], speed: 5, color: '#b07fe8', accent: '#4b2a7a',
    ability: { name: 'Emberfall', key: 'Q', desc: 'Fire falls in a cross: full damage to the target tile, half to its neighbours. 2-turn cooldown.' },
    blurb: 'Carries a small, angry sun in her staff.',
  },
  {
    id: 'noor', name: 'Noor', title: 'Cleric', cls: 'cleric', hp: 22, atk: 6, def: 1, move: 4,
    range: [1, 2], speed: 6, color: '#f2e3b3', accent: '#a8873a',
    ability: { name: 'Mend', key: 'Q', desc: 'Restore 10 HP to an ally within 2 tiles and cleanse poison.' },
    blurb: 'The reason the Company is still five, not fewer.',
  },
  {
    id: 'kip', name: 'Kip', title: 'Scout', cls: 'scout', hp: 21, atk: 7, def: 1, move: 6,
    range: [1, 1], speed: 10, color: '#4cc3c7', accent: '#17565c',
    ability: { name: 'Hamstring', key: 'Q', desc: 'A low cut that stuns: the target skips its next turn. 2-turn cooldown.' },
    blurb: 'Six tiles of bad news, arriving early.',
  },
];

// Enemy kinds fielded by the Ashen Court. `ai` picks a behaviour profile in ai.js.
export const FOES = {
  husk: {
    title: 'Husk Brute', cls: 'brute', hp: 24, atk: 8, def: 2, move: 3, range: [1, 1], speed: 3,
    color: '#c65b4e', accent: '#5c211a', ai: 'brute', blurb: 'Slow, enormous, and very committed.',
  },
  cultist: {
    title: 'Ash Cultist', cls: 'cultist', hp: 16, atk: 7, def: 0, move: 4, range: [1, 2], speed: 6,
    color: '#8e6cc8', accent: '#38224f', ai: 'caster', blurb: 'Whispers at you from two tiles away. It hurts.',
  },
  crossbow: {
    title: 'Crossbowman', cls: 'crossbow', hp: 17, atk: 8, def: 1, move: 4, range: [2, 3], speed: 7,
    color: '#d08a4e', accent: '#5e3a17', ai: 'archer', blurb: 'Prefers a hill, a clear lane, and your cleric.',
  },
  shaman: {
    title: 'Cinder Shaman', cls: 'shaman', hp: 18, atk: 7, def: 1, move: 4, range: [1, 2], speed: 5,
    color: '#e0643c', accent: '#571f0d', ai: 'shaman', blurb: 'Mends its allies and poisons yours.',
  },
  warlord: {
    title: 'Vex, the Ashen Warlord', cls: 'warlord', hp: 44, atk: 11, def: 3, move: 4, range: [1, 1], speed: 6,
    color: '#e23c3c', accent: '#4a0d0d', ai: 'warlord', blurb: 'The reason the valley burns. End him.',
  },
};

// Campaign missions. Map rows are terrain characters; spawns list [kind-or-hero-index, x, y].
export const MISSIONS = [
  {
    name: 'Mission 1 — The Ford at Larkspur',
    objective: 'Rout the Ashen raiders holding the ford.',
    intro: 'Raiders have seized the Larkspur ford. The Lantern Company crosses at dawn — forest cover on the west bank, a hill for Wren, and no way around the river but through them.',
    map: [
      '....FF....H.',
      '..F....~~...',
      '....R.~~..F.',
      '.F....~~....',
      '======~~====',
      '....F.~~..R.',
      '..H...~~....',
      '....F.~~.F..',
      '.F....~~....',
    ],
    heroes: [[0, 1, 4], [1, 0, 3], [2, 1, 6], [3, 0, 5], [4, 2, 4]],
    foes: [['husk', 8, 4], ['husk', 9, 6], ['cultist', 10, 3], ['crossbow', 10, 5], ['cultist', 9, 1]],
  },
  {
    name: 'Mission 2 — Ruins of the Bell Tower',
    objective: 'Clear the ruined chapel grounds. Watch the shaman — it mends and poisons.',
    intro: 'The old bell tower fell a century ago; the Ashen Court raised something in its ruins. Broken stone gives cover, the pines give more, and their shaman keeps the brutes standing.',
    map: [
      '..FF...RR...',
      '.F...R..R.F.',
      '....HH......',
      '..R.HHHH.R..',
      '....HRRH....',
      '.F..RRRR..F.',
      '......HH....',
      '..F.......F.',
      '....,..,....',
    ],
    heroes: [[0, 2, 7], [1, 1, 8], [2, 3, 8], [3, 2, 8], [4, 4, 7]],
    foes: [
      ['husk', 5, 3], ['husk', 7, 4], ['cultist', 6, 1], ['crossbow', 10, 2],
      ['shaman', 6, 0], ['cultist', 3, 2], ['crossbow', 1, 1],
    ],
  },
  {
    name: 'Mission 3 — The Ashen Throne',
    objective: 'Defeat Vex, the Ashen Warlord, and break his court.',
    intro: 'Vex waits on the throne hill above the ash flats, ringed by his court. Take the high ground from him, stun what you cannot kill, and do not let the shamans undo your work.',
    map: [
      'F...~~....F.',
      '..F.~~..H...',
      '....~~.HHH..',
      '.R..~~.HRH..',
      '....==.HHH..',
      '.F..~~......',
      '....~~..R.F.',
      '..H.~~......',
      'F...~~...F..',
    ],
    heroes: [[0, 1, 4], [1, 0, 3], [2, 1, 6], [3, 0, 5], [4, 2, 3]],
    foes: [
      ['warlord', 9, 3], ['husk', 7, 4], ['husk', 10, 5], ['cultist', 8, 1],
      ['crossbow', 11, 2], ['shaman', 10, 1], ['cultist', 7, 6], ['crossbow', 8, 7],
    ],
  },
];

// Between-mission blessings: the player picks one after each victory.
export const BLESSINGS = [
  { id: 'vigor', name: 'Blessing of Vigor', desc: '+4 max HP for the whole Company, and heal 8 now.' },
  { id: 'edge', name: 'Blessing of the Edge', desc: '+1 attack for every hero.' },
  { id: 'wind', name: 'Blessing of the Wind', desc: '+1 movement for every hero.' },
];
