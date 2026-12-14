// Gridfall Tactics — enemy planning. Every foe telegraphs its intent during the player
// phase: the same planner that runs the enemy turn is run ahead of time to draw the
// dashed intent arrows, so what you see is genuinely what will happen if nothing changes.

import {
  movementRange, forecastAttack, canHitFrom, terrainAt, manhattan, living, key,
} from './board.js';

// Score how attractive a hero is as a target: finishable and fragile heroes first,
// healers and mages are worth extra attention, distance breaks ties.
function targetScore(foe, hero, dmg) {
  let score = dmg * 2;
  if (dmg >= hero.hp + hero.shield) score += 60;          // a kill is a kill
  score += (hero.maxHp - hero.hp) * 0.6;                  // press the wounded
  if (hero.cls === 'cleric') score += 9;                  // silence the healer
  if (hero.cls === 'mage') score += 7;
  if (hero.cls === 'archer') score += 4;
  if (hero.cls === 'knight') score -= 5;                   // Bram is a bad trade
  score -= manhattan(foe.x, foe.y, hero.x, hero.y) * 0.4;
  return score;
}

// Plan one foe's whole turn: where it moves and what it does when it gets there.
// Shamans mend the most wounded ally in reach before they think about attacking,
// and poison a healthy hero when no kill is on the table.
export function planFoeTurn(grid, units, foe) {
  if (foe.dead || foe.stun > 0) return { path: [[foe.x, foe.y]], dest: [foe.x, foe.y], action: null };
  const heroes = living(units, 'hero');
  const reach = movementRange(grid, units, foe);
  let best = null;

  const consider = (plan, score) => {
    if (!best || score > best.score) best = { ...plan, score };
  };

  for (const node of reach.values()) {
    const coverBonus = terrainAt(grid, node.x, node.y).cover * 1.5;
    const highBonus = terrainAt(grid, node.x, node.y).high ? 2 : 0;

    if (foe.ai === 'shaman') {
      for (const ally of living(units, 'foe')) {
        if (ally === foe || ally.hp >= ally.maxHp - 3) continue;
        const d = manhattan(node.x, node.y, ally.x, ally.y);
        if (d >= 1 && d <= 2) {
          consider(
            { path: node.path, dest: [node.x, node.y], action: { type: 'heal', target: ally } },
            40 + (ally.maxHp - ally.hp) + coverBonus,
          );
        }
      }
    }

    for (const hero of heroes) {
      if (!canHitFrom(grid, foe, node.x, node.y, hero)) continue;
      const fc = forecastAttack(grid, units, foe, node.x, node.y, hero);
      let score = targetScore(foe, hero, fc.dmg) + coverBonus + highBonus;
      // Ranged foes dislike ending their turn next to Bram's sword.
      if (foe.range[1] >= 2 && heroes.some((h) => h.range[1] === 1 && manhattan(node.x, node.y, h.x, h.y) === 1)) score -= 6;
      // Melee foes prefer not to eat a flanking counter sandwich.
      if (fc.counter) score -= fc.counter.dmg * 0.8;
      const action = foe.ai === 'shaman' && hero.poison === 0 && !fc.kills
        ? { type: 'poison', target: hero }
        : { type: 'attack', target: hero };
      consider({ path: node.path, dest: [node.x, node.y], action }, score);
    }
  }

  if (best && best.action) return best;

  // No attack reachable: advance toward the nearest hero, preferring cover on the way.
  let advance = null;
  for (const node of reach.values()) {
    const nearest = Math.min(...heroes.map((h) => manhattan(node.x, node.y, h.x, h.y)));
    const score = -nearest * 3 + terrainAt(grid, node.x, node.y).cover * 2 - node.cost * 0.1;
    if (!advance || score > advance.score) advance = { path: node.path, dest: [node.x, node.y], action: null, score };
  }
  return advance || { path: [[foe.x, foe.y]], dest: [foe.x, foe.y], action: null };
}

// Refresh every living foe's telegraphed intent for display during the player phase.
export function refreshIntents(grid, units) {
  for (const foe of living(units, 'foe')) {
    const plan = planFoeTurn(grid, units, foe);
    foe.intent = plan.action
      ? { type: plan.action.type, targetId: plan.action.target.id, dest: plan.dest }
      : { type: 'advance', targetId: null, dest: plan.dest };
  }
}

export function intentTarget(units, foe) {
  if (!foe.intent || foe.intent.targetId == null) return null;
  return units.find((u) => u.id === foe.intent.targetId && !u.dead) || null;
}

export { key };
