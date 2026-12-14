// Gridfall Tactics — game state, turn flow, input, and animation.
// The Lantern Company (five heroes) fights the Ashen Court across three missions.
// Enemy intent is planned with the real AI and drawn on the board before it happens.

import { COLS, ROWS, MISSIONS, BLESSINGS } from './data.js';
import {
  buildMission, movementRange, tilesInRange, canHitFrom, forecastAttack, applyDamage,
  unitAt, living, initiativeOrder, manhattan, key, terrainAt,
} from './board.js';
import { planFoeTurn, refreshIntents } from './ai.js';
import { drawScene, VIEW_W, VIEW_H, TILE, BOARD_X, BOARD_Y } from './render.js';
import { ensureAudio, startPad, sfx, toggleMute } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const s = {
  screen: 'title', grid: null, units: [], mission: null, missionIndex: 0,
  round: 1, phase: 'player', mode: 'idle',
  selected: null, acting: null, inspect: null, hoverUnit: null,
  moveTiles: null, threatTiles: null, attackTiles: null, targetable: null,
  hover: null, cursor: { x: 1, y: 4 }, mouse: null,
  log: [], floaters: [], particles: [], projectiles: [],
  banner: null, shake: 0, help: false, buttons: [],
  undoState: null, busy: 0, bonuses: { hp: 0, atk: 0, move: 0 },
  stats: { kills: 0, dealt: 0, taken: 0 }, blessings: BLESSINGS, frozenT: null,
};

// ---------------------------------------------------------------- small helpers

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const heroes = () => living(s.units, 'hero');
const foes = () => living(s.units, 'foe');

function log(line) {
  s.log.push(line);
  if (s.log.length > 30) s.log.shift();
}

function floater(unit, text, color, size = 21) {
  s.floaters.push({ x: unit.x, y: unit.y, text, color, size, t: 0 });
}

function burst(unit, color, n = 16, rise = 34) {
  for (let i = 0; i < n; i++) {
    s.particles.push({
      x: unit.x, y: unit.y,
      ox: (Math.random() - 0.5) * 44, oy: -8 - Math.random() * 34,
      r: 2 + Math.random() * 3.4, color, t: 0, life: 0.55 + Math.random() * 0.5, rise,
    });
  }
}

function banner(text, sub, color) {
  s.banner = { text, sub, color, t: 0 };
}

// Promise-based tween driven by the render loop, timed by the wall clock so a
// sparse frame (tab switch, headless test) still lands the animation on schedule.
const tweens = [];
function tween(dur, fn) {
  return new Promise((resolve) => tweens.push({ start: performance.now(), dur, fn, resolve }));
}

async function animatePath(unit, path) {
  for (let i = 1; i < path.length; i++) {
    const [x0, y0] = path[i - 1];
    const [x1, y1] = path[i];
    unit.facing = x1 > x0 ? 1 : x1 < x0 ? -1 : unit.facing;
    sfx.step();
    await tween(0.16, (k) => {
      unit.px = x0 + (x1 - x0) * k;
      unit.py = y0 + (y1 - y0) * k - Math.sin(k * Math.PI) * 0.10;
    });
    unit.px = x1; unit.py = y1;
  }
  unit.x = path[path.length - 1][0];
  unit.y = path[path.length - 1][1];
  unit.px = unit.x; unit.py = unit.y;
}

async function lunge(unit, target) {
  const dx = Math.sign(target.x - unit.x) * 0.34;
  const dy = Math.sign(target.y - unit.y) * 0.34;
  unit.facing = target.x >= unit.x ? 1 : -1;
  await tween(0.13, (k) => { unit.px = unit.x + dx * k; unit.py = unit.y + dy * k; });
  await tween(0.18, (k) => { unit.px = unit.x + dx * (1 - k); unit.py = unit.y + dy * (1 - k); });
  unit.px = unit.x; unit.py = unit.y;
}

async function shootProjectile(from, to, kind, color) {
  const pr = { x0: from.x, y0: from.y, x1: to.x, y1: to.y, kind, color, t: 0, dur: 0.34 };
  s.projectiles.push(pr);
  await tween(0.34, (k) => { pr.t = k * pr.dur; });
  s.projectiles = s.projectiles.filter((p) => p !== pr);
}

// ---------------------------------------------------------------- campaign flow

function loadMission(index, carriedHp = null) {
  const built = buildMission(index, s.bonuses, carriedHp);
  s.missionIndex = index;
  s.mission = built.mission;
  s.grid = built.grid;
  s.units = built.units;
  s.round = 1;
  s.phase = 'player';
  s.mode = 'idle';
  s.selected = null; s.acting = null; s.inspect = null; s.undoState = null;
  s.floaters = []; s.particles = []; s.projectiles = [];
  s.log = [];
  refreshIntents(s.grid, s.units);
}

function startCampaign() {
  s.bonuses = { hp: 0, atk: 0, move: 0 };
  s.stats = { kills: 0, dealt: 0, taken: 0 };
  loadMission(0);
  s.screen = 'intro';
}

function beginBattle() {
  s.screen = 'battle';
  s.phase = 'player';
  banner(s.mission.name.split('—')[1]?.trim() || 'Battle', 'Your move — red arrows are the enemy plan', '#ffd76a');
  log(`${s.mission.name} begins.`);
  refreshIntents(s.grid, s.units);
  sfx.turn();
}

function checkBattleEnd() {
  if (foes().length === 0) {
    s.selected = null; s.mode = 'idle';
    if (s.missionIndex >= MISSIONS.length - 1) {
      s.screen = 'campaign';
      sfx.victory();
    } else {
      s.screen = 'summary';
      sfx.victory();
    }
    return true;
  }
  if (heroes().length === 0) {
    s.screen = 'defeat';
    sfx.defeat();
    return true;
  }
  return false;
}

function applyBlessing(index) {
  const b = BLESSINGS[index];
  if (b.id === 'vigor') s.bonuses.hp += 4;
  if (b.id === 'edge') s.bonuses.atk += 1;
  if (b.id === 'wind') s.bonuses.move += 1;
  // The Company rests: survivors mend, the fallen are relit at half strength.
  const carried = {};
  for (const u of s.units.filter((x) => x.side === 'hero')) {
    carried[u.name] = u.dead ? Math.ceil(u.maxHp / 2) : Math.min(u.maxHp + (b.id === 'vigor' ? 4 : 0), u.hp + 12 + (b.id === 'vigor' ? 8 : 0));
  }
  loadMission(s.missionIndex + 1, carried);
  s.screen = 'intro';
  sfx.heal();
}

// ---------------------------------------------------------------- hero actions

function computeThreat(unit, moveTiles) {
  const set = new Set();
  for (const node of moveTiles.values()) {
    for (const [x, y] of tilesInRange(s.grid, unit, node.x, node.y)) set.add(key(x, y));
  }
  return [...set].map((k) => k.split(',').map(Number));
}

function selectUnit(unit) {
  s.selected = unit;
  s.inspect = unit;
  s.undoState = null;
  s.mode = 'move';
  s.moveTiles = movementRange(s.grid, s.units, unit);
  s.threatTiles = computeThreat(unit, s.moveTiles);
  s.attackTiles = null; s.targetable = null;
  s.cursor = { x: unit.x, y: unit.y };
  sfx.select();
}

function deselect() {
  s.selected = null;
  s.mode = 'idle';
  s.moveTiles = null; s.threatTiles = null; s.attackTiles = null; s.targetable = null;
  s.undoState = null;
}

function enterTargetMode(kind) {
  const u = s.selected;
  if (!u) return;
  s.mode = kind;
  s.attackTiles = tilesInRange(s.grid, u, u.x, u.y);
  s.targetable = new Set();
  if (kind === 'ability' && u.cls === 'cleric') {
    // Mend reaches allies within 2, including Noor herself.
    s.attackTiles = [];
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (manhattan(u.x, u.y, x, y) <= 2) s.attackTiles.push([x, y]);
    }
    for (const ally of heroes()) if (manhattan(u.x, u.y, ally.x, ally.y) <= 2) s.targetable.add(ally.id);
  } else if (kind === 'aoe') {
    for (const foe of foes()) if (canHitFrom(s.grid, u, u.x, u.y, foe)) s.targetable.add(foe.id);
  } else {
    for (const foe of foes()) if (canHitFrom(s.grid, u, u.x, u.y, foe)) s.targetable.add(foe.id);
  }
}

function afterMove() {
  const u = s.selected;
  const targets = foes().filter((f) => canHitFrom(s.grid, u, u.x, u.y, f));
  if (targets.length) enterTargetMode('target');
  else { s.mode = 'action'; s.attackTiles = null; s.targetable = null; }
  refreshIntents(s.grid, s.units);
}

async function heroMoveTo(node) {
  const u = s.selected;
  s.busy++;
  s.undoState = { unit: u, x: u.x, y: u.y };
  s.mode = 'anim';
  await animatePath(u, node.path);
  u.moved = true;
  s.busy--;
  afterMove();
}

async function undoMove() {
  if (!s.undoState || s.busy) return;
  const { unit, x, y } = s.undoState;
  unit.x = x; unit.y = y; unit.px = x; unit.py = y;
  unit.moved = false;
  log(`${unit.name} steps back.`);
  selectUnit(unit);
}

function dealDamage(attacker, target, dmg, label) {
  const res = applyDamage(target, dmg);
  if (attacker && attacker.side === 'hero') s.stats.dealt += res.hpLoss;
  if (target.side === 'hero') s.stats.taken += res.hpLoss;
  floater(target, res.absorbed && res.hpLoss === 0 ? 'BLOCKED' : `−${res.hpLoss}`, target.side === 'hero' ? '#ff9a8a' : '#ffe9a8', res.hpLoss >= 10 ? 26 : 21);
  burst(target, target.side === 'hero' ? '#ff8a76' : '#ffd76a', 14);
  if (res.died) {
    floater(target, '☠', '#ffffff', 26);
    burst(target, '#cbbd97', 26, 22);
    sfx.death();
    if (target.side === 'foe') s.stats.kills++;
    log(`${target.name} falls${label ? ` to ${label}` : ''}.`);
  }
  return res;
}

// One strike, with animation, forecast-true damage, and a counterattack when earned.
async function resolveStrike(attacker, target, opts = {}) {
  const fc = forecastAttack(s.grid, s.units, attacker, attacker.x, attacker.y, target);
  const ranged = manhattan(attacker.x, attacker.y, target.x, target.y) > 1;
  if (ranged) {
    sfx.bow();
    await shootProjectile(attacker, target, attacker.cls === 'mage' || attacker.cls === 'cultist' ? 'orb' : 'arrow', '#c9a0ff');
  } else {
    sfx.sword();
    await lunge(attacker, target);
  }
  s.shake = Math.max(s.shake, fc.dmg >= 10 ? 0.7 : 0.35);
  const res = dealDamage(attacker, target, fc.dmg);
  sfx.hurt();
  log(`${attacker.name} hits ${target.name} for ${fc.dmg}${fc.notes.length ? ` (${fc.notes.join(', ')})` : ''}.`);
  if (opts.poison && !res.died) {
    target.poison = 2;
    floater(target, '☠ POISONED', '#9be15d', 17);
    sfx.poison();
    log(`${target.name} is poisoned.`);
  }
  if (opts.stun && !res.died) {
    target.stun = 1;
    floater(target, '✦ STUNNED', '#ffd76a', 17);
    sfx.stun();
    log(`${target.name} is stunned and will skip a turn.`);
  }
  await wait(240);
  if (!res.died && fc.counter && !opts.noCounter) {
    const back = forecastAttack(s.grid, s.units, target, target.x, target.y, attacker, { half: true, noCounter: true });
    log(`${target.name} counters for ${back.dmg}.`);
    if (manhattan(target.x, target.y, attacker.x, attacker.y) > 1) {
      await shootProjectile(target, attacker, 'arrow', '#ffb0a0');
    } else await lunge(target, attacker);
    dealDamage(target, attacker, back.dmg);
    sfx.hurt();
    await wait(220);
  }
}

async function heroAct(action, target, tile) {
  const u = s.selected;
  if (!u || s.busy) return;
  s.busy++;
  s.mode = 'anim';
  s.undoState = null;
  try {
    if (action === 'attack') {
      await resolveStrike(u, target);
    } else if (action === 'ability') {
      if (u.cls === 'knight') {
        sfx.shield();
        for (const ally of heroes()) {
          if (manhattan(u.x, u.y, ally.x, ally.y) <= 1) {
            ally.shield = Math.max(ally.shield, 6);
            floater(ally, '⛨ +6', '#7fd4ff', 18);
            burst(ally, '#7fd4ff', 10, 26);
          }
        }
        log('Bram raises the Shield Wall.');
        await wait(420);
      } else if (u.cls === 'cleric') {
        sfx.heal();
        await shootProjectile(u, target, 'orb', '#8fe3a8');
        const healed = Math.min(10, target.maxHp - target.hp);
        target.hp += healed;
        target.poison = 0;
        floater(target, `+${healed}`, '#8fe3a8', 22);
        burst(target, '#8fe3a8', 18, 40);
        log(`Noor mends ${target.name} for ${healed}.`);
        await wait(300);
      } else if (u.cls === 'archer') {
        await resolveStrike(u, target, { poison: true });
      } else if (u.cls === 'scout') {
        await resolveStrike(u, target, { stun: true });
        u.cooldown = 2;
      } else if (u.cls === 'mage') {
        // Emberfall: full damage on the chosen tile, half on the cross around it.
        sfx.fire();
        const ghost = { x: tile[0], y: tile[1] };
        await shootProjectile(u, ghost, 'orb', '#ffb84c');
        s.shake = 0.9;
        const cells = [[0, 0, false], [1, 0, true], [-1, 0, true], [0, 1, true], [0, -1, true]];
        for (const [dx, dy, half] of cells) {
          const victim = unitAt(s.units, tile[0] + dx, tile[1] + dy);
          burst({ x: tile[0] + dx, y: tile[1] + dy }, '#ff9a4c', half ? 12 : 24, 46);
          if (victim && victim.side === 'foe') {
            const fc = forecastAttack(s.grid, s.units, u, u.x, u.y, victim, { half, noCounter: true });
            dealDamage(u, victim, fc.dmg, 'Emberfall');
          }
        }
        log('Ilsa calls down Emberfall.');
        u.cooldown = 2;
        await wait(380);
      }
    } else if (action === 'wait') {
      log(`${u.name} holds position.`);
    }
  } finally {
    s.busy--;
  }
  u.acted = true;
  deselect();
  if (checkBattleEnd()) return;
  refreshIntents(s.grid, s.units);
  maybeAutoEndTurn();
}

function maybeAutoEndTurn() {
  if (s.screen !== 'battle' || s.phase !== 'player') return;
  if (heroes().every((u) => u.acted)) {
    setTimeout(() => {
      if (s.screen === 'battle' && s.phase === 'player' && !s.busy) endPlayerTurn();
    }, 650);
  }
}

// ---------------------------------------------------------------- enemy phase

async function tickPoison(units) {
  for (const u of units) {
    if (u.dead || u.poison <= 0) continue;
    u.poison--;
    floater(u, '☠ −3', '#9be15d', 18);
    burst(u, '#9be15d', 10, 20);
    sfx.poison();
    const res = applyDamage(u, 3);
    if (u.side === 'hero') s.stats.taken += res.hpLoss;
    log(`Poison bites ${u.name} for 3.`);
    if (res.died) {
      floater(u, '☠', '#ffffff', 26);
      if (u.side === 'foe') s.stats.kills++;
      log(`${u.name} succumbs to poison.`);
      sfx.death();
    }
    await wait(340);
  }
}

async function endPlayerTurn() {
  if (s.phase !== 'player' || s.busy) return;
  deselect();
  s.phase = 'enemy';
  s.mode = 'idle';
  banner('ENEMY PHASE', 'The Ashen Court moves', '#ff8a76');
  sfx.enemyTurn();
  await wait(950);
  await tickPoison(foes());
  if (checkBattleEnd()) return;

  for (const foe of initiativeOrder(s.units).filter((u) => u.side === 'foe')) {
    if (foe.dead || s.screen !== 'battle') continue;
    if (foe.stun > 0) {
      foe.stun = 0;
      floater(foe, '✦ STUNNED', '#ffd76a', 17);
      log(`${foe.name} is stunned and cannot act.`);
      await wait(520);
      continue;
    }
    s.acting = foe;
    const plan = planFoeTurn(s.grid, s.units, foe);
    if (plan.path.length > 1) await animatePath(foe, plan.path);
    if (plan.action && !plan.action.target.dead) {
      const target = plan.action.target;
      if (plan.action.type === 'attack') {
        await resolveStrike(foe, target);
      } else if (plan.action.type === 'poison') {
        sfx.magic();
        await shootProjectile(foe, target, 'orb', '#9be15d');
        target.poison = 2;
        floater(target, '☠ POISONED', '#9be15d', 17);
        log(`Cinder Shaman poisons ${target.name}.`);
        await wait(320);
      } else if (plan.action.type === 'heal') {
        sfx.heal();
        await shootProjectile(foe, target, 'orb', '#8fe3a8');
        const healed = Math.min(8, target.maxHp - target.hp);
        target.hp += healed;
        floater(target, `+${healed}`, '#8fe3a8', 20);
        burst(target, '#8fe3a8', 14, 36);
        log(`Cinder Shaman mends ${target.name} for ${healed}.`);
        await wait(320);
      }
    } else {
      await wait(180);
    }
    s.acting = null;
    if (checkBattleEnd()) return;
    await wait(140);
  }

  // New round: heroes refresh, shields fade, cooldowns tick, poison bites.
  s.round++;
  s.phase = 'player';
  for (const u of heroes()) {
    u.acted = false; u.moved = false; u.shield = 0;
    if (u.cooldown > 0) u.cooldown--;
  }
  banner(`ROUND ${s.round}`, 'Your move — read the red arrows', '#ffd76a');
  sfx.turn();
  await wait(700);
  await tickPoison(heroes());
  if (checkBattleEnd()) return;
  refreshIntents(s.grid, s.units);
  const first = heroes().find((u) => !u.acted);
  if (first) s.inspect = first;
}

// ---------------------------------------------------------------- input

function canvasPos(evt) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (evt.clientX - rect.left) * (VIEW_W / rect.width),
    y: (evt.clientY - rect.top) * (VIEW_H / rect.height),
  };
}

function tileFromPos(p) {
  const x = Math.floor((p.x - BOARD_X) / TILE);
  const y = Math.floor((p.y - BOARD_Y) / TILE);
  return x >= 0 && y >= 0 && x < COLS && y < ROWS ? { x, y } : null;
}

function pressButton(id) {
  ensureAudio(); startPad();
  if (id === 'help') { s.help = true; return; }
  if (id === 'closehelp') { s.help = false; return; }
  if (s.help) return;
  if (id === 'start') startCampaign();
  else if (id === 'deploy') beginBattle();
  else if (id === 'restart') { startCampaign(); }
  else if (id.startsWith('blessing-')) applyBlessing(Number(id.split('-')[1]));
  else if (id === 'endturn') endPlayerTurn();
  else if (id === 'undo') undoMove();
  else if (id === 'wait') heroAct('wait');
  else if (id === 'attack') enterTargetMode('target');
  else if (id === 'ability') {
    const u = s.selected;
    if (!u || u.cooldown > 0) { sfx.denied(); return; }
    if (u.cls === 'knight') heroAct('ability');
    else if (u.cls === 'mage') enterTargetMode('aoe');
    else enterTargetMode('ability');
  }
}

function boardClick(tile) {
  if (s.screen !== 'battle' || s.phase !== 'player' || s.busy || s.help) return;
  const clicked = unitAt(s.units, tile.x, tile.y);
  s.inspect = clicked || s.inspect;

  if (s.mode === 'move' && s.selected) {
    if (clicked && clicked.side === 'hero' && clicked !== s.selected && !clicked.acted) { selectUnit(clicked); return; }
    if (clicked === s.selected) { afterMove(); return; } // stay put, choose an action
    const node = s.moveTiles.get(key(tile.x, tile.y));
    if (node) { heroMoveTo(node); return; }
    sfx.denied();
    return;
  }

  if (s.mode === 'target' || s.mode === 'ability') {
    if (clicked && s.targetable.has(clicked.id)) {
      heroAct(s.mode === 'target' ? 'attack' : 'ability', clicked);
      return;
    }
    if (clicked && clicked.side === 'hero' && clicked !== s.selected && !clicked.acted && !s.selected.moved) { selectUnit(clicked); return; }
    s.mode = 'action'; s.attackTiles = null; s.targetable = null;
    return;
  }

  if (s.mode === 'aoe') {
    const inRange = s.attackTiles.some(([x, y]) => x === tile.x && y === tile.y);
    if (inRange) { heroAct('ability', null, [tile.x, tile.y]); return; }
    s.mode = 'action'; s.attackTiles = null; s.targetable = null;
    return;
  }

  if (s.mode === 'action' && s.selected) {
    if (clicked && clicked.side === 'foe' && canHitFrom(s.grid, s.selected, s.selected.x, s.selected.y, clicked)) {
      heroAct('attack', clicked);
      return;
    }
    return;
  }

  // idle: pick a hero
  if (clicked && clicked.side === 'hero') {
    if (!clicked.acted) selectUnit(clicked);
    else { s.inspect = clicked; sfx.denied(); }
  }
}

canvas.addEventListener('mousemove', (evt) => {
  s.mouse = canvasPos(evt);
  s.hover = tileFromPos(s.mouse);
  if (s.hover) {
    s.cursor = { ...s.hover };
    s.hoverUnit = unitAt(s.units, s.hover.x, s.hover.y);
    if (s.hoverUnit && s.screen === 'battle' && !s.selected) s.inspect = s.hoverUnit;
  } else s.hoverUnit = null;
});

canvas.addEventListener('click', (evt) => {
  ensureAudio(); startPad();
  const p = canvasPos(evt);
  s.mouse = p;
  const btn = [...s.buttons].reverse().find((b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
  if (btn) { pressButton(btn.id); return; }
  const tile = tileFromPos(p);
  if (tile) boardClick(tile);
});

function cycleHero(dir = 1) {
  const ready = heroes().filter((u) => !u.acted);
  if (!ready.length) return;
  const idx = ready.indexOf(s.selected);
  selectUnit(ready[(idx + dir + ready.length) % ready.length]);
}

window.addEventListener('keydown', (evt) => {
  const k = evt.key.toLowerCase();
  ensureAudio(); startPad();
  if (k === 'm') { toggleMute(); return; }
  if (k === 'h') { s.help = !s.help; return; }
  if (s.help) { if (k === 'escape') s.help = false; return; }
  if (k === 'enter' || k === ' ') {
    if (s.screen === 'title') { startCampaign(); evt.preventDefault(); return; }
    if (s.screen === 'intro') { beginBattle(); evt.preventDefault(); return; }
    if (s.screen === 'campaign' || s.screen === 'defeat') { startCampaign(); evt.preventDefault(); return; }
  }
  if (s.screen === 'summary' && ['1', '2', '3'].includes(k)) { applyBlessing(Number(k) - 1); return; }
  if (s.screen !== 'battle' || s.phase !== 'player' || s.busy) return;

  const moves = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
  if (moves[k] && !(k === 'w' && s.mode === 'action')) {
    const [dx, dy] = moves[k];
    s.cursor = {
      x: Math.max(0, Math.min(COLS - 1, s.cursor.x + dx)),
      y: Math.max(0, Math.min(ROWS - 1, s.cursor.y + dy)),
    };
    s.hover = { ...s.cursor };
    s.hoverUnit = unitAt(s.units, s.cursor.x, s.cursor.y);
    evt.preventDefault();
    return;
  }
  if (k === 'tab') { cycleHero(evt.shiftKey ? -1 : 1); evt.preventDefault(); }
  else if (['1', '2', '3', '4', '5'].includes(k)) {
    const u = heroes()[Number(k) - 1];
    if (u && !u.acted) selectUnit(u);
  }
  else if (k === 'enter') boardClick({ ...s.cursor });
  else if (k === ' ') { if (s.selected && s.mode !== 'move') enterTargetMode('target'); evt.preventDefault(); }
  else if (k === 'q') pressButton('ability');
  else if (k === 'w' && s.mode === 'action') heroAct('wait');
  else if (k === 'u') undoMove();
  else if (k === 'e') endPlayerTurn();
  else if (k === 'escape') {
    if (s.mode === 'target' || s.mode === 'ability' || s.mode === 'aoe') {
      s.mode = 'action'; s.attackTiles = null; s.targetable = null;
    } else if (s.selected && !s.selected.moved) deselect();
  }
});

// ---------------------------------------------------------------- screenshot staging
// ?shot=1..4 stages a real mid-game state for the entry screenshots and freezes the
// clock so the render is stable. These are ordinary game states reached by setting up
// the board the same way play does — nothing is drawn that the game cannot draw.

function place(unit, x, y, hp) {
  unit.x = x; unit.y = y; unit.px = x; unit.py = y;
  if (hp != null) unit.hp = hp;
}

function stageShot(n) {
  s.frozenT = 2.35;
  const byName = (name) => s.units.find((u) => u.name === name);
  const foeAt = (i) => s.units.filter((u) => u.side === 'foe')[i];

  if (n === 1) {
    // Cover: mission 2 mid-battle, Wren's movement + threat fringe, intent arrows live.
    loadMission(1);
    s.screen = 'battle'; s.round = 3;
    place(byName('Bram'), 4, 5, 24); byName('Bram').shield = 6;
    place(byName('Wren'), 3, 4, 17);
    place(byName('Ilsa'), 5, 6, 15);
    place(byName('Noor'), 4, 7, 20);
    place(byName('Kip'), 6, 5, 14); byName('Kip').acted = true;
    place(foeAt(0), 5, 3, 15); foeAt(0).poison = 2;
    place(foeAt(1), 7, 4, 20);
    place(foeAt(2), 6, 2, 12);
    place(foeAt(3), 10, 2, 17);
    place(foeAt(4), 7, 1, 18);
    place(foeAt(5), 3, 2, 16);
    place(foeAt(6), 1, 2, 11);
    s.stats = { kills: 2, dealt: 41, taken: 19 };
    log('Kip hamstrings the Husk Brute — stunned.');
    log('Wren poisons the brute from the pines.');
    log('Bram raises the Shield Wall.');
    refreshIntents(s.grid, s.units);
    selectUnit(byName('Wren'));
    s.hover = { x: 4, y: 3 };
    s.hoverUnit = null;
    s.mouse = { x: BOARD_X + 4.5 * TILE, y: BOARD_Y + 3.5 * TILE };
    s.floaters.push({ x: 5, y: 3, text: '☠ −3', color: '#9be15d', size: 18, t: 0.25 });
  } else if (n === 2) {
    // Mission 3: Ilsa lining up Emberfall on the Warlord's court, forecast open.
    loadMission(2);
    s.screen = 'battle'; s.round = 4;
    place(byName('Bram'), 6, 4, 21); byName('Bram').shield = 4;
    place(byName('Wren'), 5, 2, 16);
    place(byName('Ilsa'), 7, 3, 14);
    place(byName('Noor'), 5, 5, 19);
    place(byName('Kip'), 7, 5, 12); byName('Kip').acted = true;
    place(foeAt(0), 9, 3, 31);
    place(foeAt(1), 8, 4, 18);
    place(foeAt(2), 10, 5, 24);
    place(foeAt(3), 8, 2, 13);
    place(foeAt(4), 11, 2, 17);
    place(foeAt(5), 10, 1, 15);
    place(foeAt(6), 8, 6, 16);
    place(foeAt(7), 9, 7, 12);
    s.stats = { kills: 5, dealt: 88, taken: 37 };
    log('Kip stuns the Ash Cultist.');
    log('Vex strikes Bram for 5 (shield −4).');
    log('Noor mends Kip for 10.');
    refreshIntents(s.grid, s.units);
    selectUnit(byName('Ilsa'));
    s.selected.moved = true;
    enterTargetMode('aoe');
    s.hover = { x: 9, y: 3 };
    s.hoverUnit = foeAt(0);
    s.mouse = { x: BOARD_X + 9.5 * TILE, y: BOARD_Y + 3.5 * TILE };
  } else if (n === 3) {
    // Mission 1, enemy phase resolving: banner, a brute mid-swing, damage flying.
    loadMission(0);
    s.screen = 'battle'; s.round = 2; s.phase = 'enemy';
    place(byName('Bram'), 6, 4, 19);
    place(byName('Wren'), 4, 2, 20);
    place(byName('Ilsa'), 4, 6, 18);
    place(byName('Noor'), 3, 5, 22);
    place(byName('Kip'), 7, 5, 15);
    place(foeAt(0), 7, 4, 17);
    place(foeAt(1), 9, 6, 24);
    place(foeAt(2), 9, 3, 13);
    place(foeAt(3), 10, 5, 17);
    place(foeAt(4), 9, 1, 16);
    for (const u of heroes()) u.acted = true;
    s.acting = foeAt(0);
    foeAt(0).px = 7 - 0.3;
    banner('ENEMY PHASE', 'The Ashen Court moves', '#ff8a76');
    s.banner.t = 0.55;
    s.floaters.push({ x: 6, y: 4, text: '−7', color: '#ff9a8a', size: 26, t: 0.3 });
    s.floaters.push({ x: 7, y: 5, text: '☠ POISONED', color: '#9be15d', size: 16, t: 0.45 });
    burst(byName('Bram'), '#ff8a76', 16);
    for (const p of s.particles) p.t = 0.18;
    s.stats = { kills: 1, dealt: 23, taken: 14 };
    log('Wren hits Ash Cultist for 6 (Cover −2).');
    log('Husk Brute hits Bram for 7.');
    s.inspect = byName('Bram');
    s.mouse = { x: 0, y: 0 };
  } else if (n === 4) {
    // Victory summary with blessing choice, mission 2 board behind.
    loadMission(1);
    s.round = 6;
    place(byName('Bram'), 5, 3, 18);
    place(byName('Wren'), 4, 4, 15);
    place(byName('Ilsa'), 6, 4, 12);
    place(byName('Noor'), 5, 5, 20);
    place(byName('Kip'), 7, 3, 9);
    for (const f of foes()) f.dead = true;
    s.stats = { kills: 12, dealt: 131, taken: 58 };
    s.screen = 'summary';
    s.mouse = { x: 0, y: 0 };
  }
}

// ---------------------------------------------------------------- boot + loop

loadMission(0);
const shotParam = new URLSearchParams(location.search).get('shot');
if (shotParam) stageShot(Number(shotParam));

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = s.frozenT != null ? s.frozenT : now / 1000;

  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    const k = Math.min(1, (now - tw.start) / (tw.dur * 1000));
    tw.fn(k * k * (3 - 2 * k));
    if (k >= 1) { tweens.splice(i, 1); tw.resolve(); }
  }
  if (s.frozenT == null) {
    for (const f of s.floaters) f.t += dt;
    s.floaters = s.floaters.filter((f) => f.t < 1.15);
    for (const p of s.particles) p.t += dt;
    s.particles = s.particles.filter((p) => p.t < p.life);
    if (s.banner) s.banner.t += dt;
    s.shake = Math.max(0, s.shake - dt * 2.4);
    for (const u of s.units) u.flash = Math.max(0, u.flash - dt * 3.2);
  }

  drawScene(ctx, s, t);
  if (!window.__shotReady) window.__shotReady = true;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Exposed for automated play-testing in a headless browser.
window.__game = { state: s, startCampaign, beginBattle, selectUnit, boardClick, endPlayerTurn, pressButton };
