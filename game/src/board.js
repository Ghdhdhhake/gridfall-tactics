// Gridfall Tactics — board rules: units, terrain-aware movement (Dijkstra over tile costs),
// attack ranges, and the deterministic damage forecast the UI previews before you commit.

import { COLS, ROWS, TERRAIN, HEROES, FOES } from './data.js';

let nextId = 1;

export function makeHero(spec, x, y, bonuses) {
  return {
    id: nextId++, side: 'hero', cls: spec.cls, name: spec.name, title: spec.title,
    x, y, px: x, py: y, facing: 1,
    maxHp: spec.hp + bonuses.hp, hp: spec.hp + bonuses.hp,
    atk: spec.atk + bonuses.atk, def: spec.def, move: spec.move + bonuses.move,
    range: spec.range.slice(), speed: spec.speed,
    color: spec.color, accent: spec.accent, ability: spec.ability, blurb: spec.blurb,
    acted: false, moved: false, shield: 0, poison: 0, stun: 0, cooldown: 0, dead: false, flash: 0,
  };
}

export function makeFoe(kind, x, y, round) {
  const spec = FOES[kind];
  const tough = round > 1 ? 2 : 0; // later missions field hardier foes
  return {
    id: nextId++, side: 'foe', cls: spec.cls, name: spec.title, title: spec.title, kind,
    x, y, px: x, py: y, facing: -1,
    maxHp: spec.hp + tough, hp: spec.hp + tough,
    atk: spec.atk, def: spec.def, move: spec.move,
    range: spec.range.slice(), speed: spec.speed,
    color: spec.color, accent: spec.accent, ai: spec.ai, blurb: spec.blurb,
    acted: false, moved: false, shield: 0, poison: 0, stun: 0, cooldown: 0, dead: false, flash: 0,
    intent: null,
  };
}

export function buildMission(index, bonuses, carriedHp) {
  const { MISSIONS } = missionData;
  const m = MISSIONS[index];
  const grid = m.map.map((row) => row.split(''));
  const units = [];
  for (const [hi, x, y] of m.heroes) {
    const u = makeHero(HEROES[hi], x, y, bonuses);
    if (carriedHp && carriedHp[u.name] != null) u.hp = Math.max(1, Math.min(u.maxHp, carriedHp[u.name]));
    units.push(u);
  }
  for (const [kind, x, y] of m.foes) units.push(makeFoe(kind, x, y, index + 1));
  return { mission: m, grid, units };
}

// Late binding so data.js stays dependency-free.
import * as missionData from './data.js';

export const inBounds = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
export const tileAt = (grid, x, y) => grid[y][x];
export const terrainAt = (grid, x, y) => TERRAIN[grid[y][x]];
export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);
export const key = (x, y) => x + ',' + y;

export function unitAt(units, x, y) {
  return units.find((u) => !u.dead && u.x === x && u.y === y) || null;
}

export function living(units, side) {
  return units.filter((u) => !u.dead && (!side || u.side === side));
}

// Dijkstra flood from the unit's tile. Allies may be passed through but not stopped on;
// enemies block entirely; water is impassable. Returns Map key -> {x, y, cost, path}.
export function movementRange(grid, units, unit) {
  const start = key(unit.x, unit.y);
  const best = new Map([[start, { x: unit.x, y: unit.y, cost: 0, path: [[unit.x, unit.y]] }]]);
  const queue = [best.get(start)];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!inBounds(nx, ny)) continue;
      const step = terrainAt(grid, nx, ny).cost;
      if (!isFinite(step)) continue;
      const occupant = unitAt(units, nx, ny);
      if (occupant && occupant.side !== unit.side) continue; // enemies block the path
      const cost = cur.cost + step;
      if (cost > unit.move) continue;
      const k = key(nx, ny);
      if (best.has(k) && best.get(k).cost <= cost) continue;
      const node = { x: nx, y: ny, cost, path: [...cur.path, [nx, ny]] };
      best.set(k, node);
      queue.push(node);
    }
  }
  // Tiles occupied by allies are pass-through only, never a destination.
  for (const [k, node] of [...best]) {
    const occupant = unitAt(units, node.x, node.y);
    if (occupant && occupant !== unit) best.delete(k);
  }
  return best;
}

// Effective [min, max] range from a tile: hills extend bows and spells by one.
export function rangeFrom(grid, unit, x, y) {
  const [lo, hi] = unit.range;
  const bonus = terrainAt(grid, x, y).high && hi >= 2 ? 1 : 0;
  return [lo, hi + bonus];
}

export function tilesInRange(grid, unit, x, y) {
  const [lo, hi] = rangeFrom(grid, unit, x, y);
  const out = [];
  for (let ty = 0; ty < ROWS; ty++) {
    for (let tx = 0; tx < COLS; tx++) {
      const d = manhattan(x, y, tx, ty);
      if (d >= lo && d <= hi) out.push([tx, ty]);
    }
  }
  return out;
}

export function canHitFrom(grid, attacker, ax, ay, target) {
  const [lo, hi] = rangeFrom(grid, attacker, ax, ay);
  const d = manhattan(ax, ay, target.x, target.y);
  return d >= lo && d <= hi;
}

// Flanking: another living ally of the attacker stands beside the target.
export function isFlanked(units, attacker, target) {
  return units.some((u) =>
    !u.dead && u !== attacker && u.side === attacker.side &&
    manhattan(u.x, u.y, target.x, target.y) === 1);
}

// The full deterministic forecast: base damage, terrain and flank modifiers, shield
// absorption, whether it kills, and the counterattack the defender would answer with.
export function forecastAttack(grid, units, attacker, ax, ay, target, opts = {}) {
  const notes = [];
  let dmg = attacker.atk;
  if (terrainAt(grid, ax, ay).high) { dmg += 1; notes.push('High ground +1'); }
  if (isFlanked(units, attacker, target)) { dmg += 2; notes.push('Flanking +2'); }
  const cover = terrainAt(grid, target.x, target.y).cover;
  if (cover) { dmg -= cover; notes.push(`Cover −${cover}`); }
  dmg -= target.def;
  if (target.def) notes.push(`Armour −${target.def}`);
  dmg = Math.max(1, dmg);
  if (opts.half) dmg = Math.max(1, Math.floor(dmg / 2));
  const shielded = Math.min(target.shield, dmg);
  const hpLoss = dmg - shielded;
  const kills = hpLoss >= target.hp;

  let counter = null;
  if (!kills && !opts.noCounter && target.side !== attacker.side) {
    const [lo, hi] = rangeFrom(grid, target, target.x, target.y);
    const d = manhattan(target.x, target.y, ax, ay);
    if (d >= lo && d <= hi && target.stun === 0) {
      const back = forecastAttack(grid, units, target, target.x, target.y, { ...attacker, x: ax, y: ay }, { half: true, noCounter: true });
      counter = { dmg: back.dmg, kills: back.kills };
    }
  }
  return { dmg, hpLoss, shielded, kills, notes, counter };
}

// Apply damage through shield first. Returns {hpLoss, died}.
export function applyDamage(target, dmg) {
  const absorbed = Math.min(target.shield, dmg);
  target.shield -= absorbed;
  const hpLoss = dmg - absorbed;
  target.hp -= hpLoss;
  target.flash = 1;
  if (target.hp <= 0) { target.hp = 0; target.dead = true; }
  return { hpLoss, absorbed, died: target.dead };
}

// Initiative order for the turn ribbon: fastest first, heroes win ties.
export function initiativeOrder(units) {
  return living(units).slice().sort((a, b) =>
    b.speed - a.speed || (a.side === b.side ? a.id - b.id : a.side === 'hero' ? -1 : 1));
}
