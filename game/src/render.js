// Gridfall Tactics — all rendering. The battlefield, every unit sprite, and the whole UI
// are drawn in code on one canvas: painterly terrain tiles, distinct silhouettes per
// class, range overlays that tint rather than hide the board, telegraphed intent arrows,
// the initiative ribbon, and the damage-forecast popup.

import { COLS, ROWS, TERRAIN } from './data.js';
import { terrainAt, unitAt, forecastAttack, initiativeOrder, manhattan, key } from './board.js';
import { intentTarget } from './ai.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;
export const TILE = 62;
export const BOARD_X = 26;
export const BOARD_Y = 92;
export const PANEL_X = 800;

export const tileCenter = (x, y) => [BOARD_X + x * TILE + TILE / 2, BOARD_Y + y * TILE + TILE / 2];
export const tileRect = (x, y) => [BOARD_X + x * TILE, BOARD_Y + y * TILE, TILE, TILE];

// Deterministic per-tile hash so speckles and trees never swim between frames.
function hash(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) >>> 0;
  h = (h ^ (h >> 13)) * 1274126177 >>> 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function panel(ctx, x, y, w, h, fill = 'rgba(24,20,32,0.92)') {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;
  rr(ctx, x, y, w, h, 14);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(232,182,76,0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  rr(ctx, x + 4, y + 4, w - 8, h - 8, 11);
  ctx.strokeStyle = 'rgba(232,182,76,0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function text(ctx, str, x, y, { size = 15, color = '#f3ead8', bold = false, align = 'left', font = 'Georgia, serif', alpha = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `${bold ? 'bold ' : ''}${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.restore();
}

function wrapText(ctx, str, x, y, maxW, lineH, opts = {}) {
  const words = str.split(' ');
  let line = '', cy = y;
  for (const word of words) {
    const trial = line ? line + ' ' + word : word;
    ctx.font = `${opts.bold ? 'bold ' : ''}${opts.size || 15}px ${opts.font || 'Georgia, serif'}`;
    if (ctx.measureText(trial).width > maxW && line) {
      text(ctx, line, x, cy, opts);
      line = word; cy += lineH;
    } else line = trial;
  }
  if (line) text(ctx, line, x, cy, opts);
  return cy + lineH;
}

// ---------------------------------------------------------------- terrain painting

const TILE_BASE = {
  '.': ['#7fae56', '#74a24e'], ',': ['#8cbb62', '#7fb257'], F: ['#5d8f47', '#54853f'],
  H: ['#a8a06b', '#9c945f'], '~': ['#3d7ea6', '#357293'], R: ['#9a958a', '#8d887d'],
  '=': ['#b3a284', '#a69577'],
};

function paintTile(ctx, grid, x, y, t) {
  const [px, py] = tileRect(x, y);
  const ch = grid[y][x];
  const [c1, c2] = TILE_BASE[ch];
  const checker = (x + y) % 2 === 0;
  const grad = ctx.createLinearGradient(px, py, px + TILE, py + TILE);
  grad.addColorStop(0, checker ? c1 : c2);
  grad.addColorStop(1, checker ? c2 : c1);
  ctx.fillStyle = grad;
  ctx.fillRect(px, py, TILE, TILE);

  if (ch === '~') {
    ctx.save();
    ctx.beginPath(); ctx.rect(px, py, TILE, TILE); ctx.clip();
    ctx.strokeStyle = 'rgba(210,240,255,0.5)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const wy = py + 12 + i * 20 + Math.sin(t * 1.6 + x * 1.3 + i * 2) * 2.5;
      ctx.beginPath();
      for (let s = 0; s <= 4; s++) {
        const wx = px + 4 + s * 14;
        const yy = wy + Math.sin(t * 2.2 + s * 1.4 + y) * 2;
        s === 0 ? ctx.moveTo(wx, yy) : ctx.lineTo(wx, yy);
      }
      ctx.stroke();
    }
    // sandy banks where water meets land
    ctx.fillStyle = 'rgba(222,205,160,0.85)';
    const land = (nx, ny) => nx >= 0 && ny >= 0 && nx < COLS && ny < ROWS && grid[ny][nx] !== '~';
    if (land(x - 1, y)) ctx.fillRect(px, py, 5, TILE);
    if (land(x + 1, y)) ctx.fillRect(px + TILE - 5, py, 5, TILE);
    if (land(x, y - 1)) ctx.fillRect(px, py, TILE, 5);
    if (land(x, y + 1)) ctx.fillRect(px, py + TILE - 5, TILE, 5);
    ctx.restore();
    return;
  }

  // grass speckle + blades
  for (let i = 0; i < 14; i++) {
    const sx = px + 4 + hash(x, y, i) * (TILE - 8);
    const sy = py + 4 + hash(x, y, i + 40) * (TILE - 8);
    ctx.fillStyle = hash(x, y, i + 80) > 0.5 ? 'rgba(255,255,220,0.10)' : 'rgba(20,50,20,0.13)';
    ctx.fillRect(sx, sy, 3, 2);
  }
  if (ch === '.' || ch === ',' || ch === 'F') {
    ctx.strokeStyle = 'rgba(46,92,38,0.55)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 5; i++) {
      const bx = px + 8 + hash(x, y, i + 120) * (TILE - 16);
      const by = py + TILE - 6 - hash(x, y, i + 160) * 14;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + 1.5, by - 6, bx + 3.5, by - 9);
      ctx.stroke();
    }
    if (ch === ',' && hash(x, y, 7) > 0.45) {
      for (let i = 0; i < 4; i++) {
        const fx = px + 10 + hash(x, y, i + 200) * (TILE - 20);
        const fy = py + 10 + hash(x, y, i + 240) * (TILE - 20);
        ctx.fillStyle = ['#f6d365', '#f2a7c3', '#ffffff'][i % 3];
        ctx.beginPath(); ctx.arc(fx, fy, 2.4, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  if (ch === '=') {
    ctx.fillStyle = 'rgba(90,76,55,0.35)';
    for (let i = 0; i < 4; i++) {
      const sx = px + 6 + hash(x, y, i + 300) * (TILE - 18);
      const sy = py + 6 + hash(x, y, i + 340) * (TILE - 16);
      rr(ctx, sx, sy, 12, 8, 3); ctx.fill();
    }
  }

  if (ch === 'H') {
    ctx.save();
    ctx.strokeStyle = 'rgba(96,84,48,0.65)';
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(px + TILE / 2, py + TILE + 6, 16 + i * 13, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
    ctx.fillStyle = '#8d8574';
    const rx = px + 10 + hash(x, y, 3) * 30, ry = py + 12 + hash(x, y, 4) * 10;
    ctx.beginPath();
    ctx.moveTo(rx, ry + 8); ctx.lineTo(rx + 5, ry); ctx.lineTo(rx + 13, ry + 3); ctx.lineTo(rx + 14, ry + 9);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,250,230,0.35)';
    ctx.beginPath();
    ctx.moveTo(rx + 5, ry); ctx.lineTo(rx + 13, ry + 3); ctx.lineTo(rx + 8, ry + 6);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  if (ch === 'R') {
    ctx.save();
    ctx.fillStyle = 'rgba(70,66,60,0.5)';
    for (let i = 0; i < 3; i++) {
      const sx = px + 6 + hash(x, y, i + 400) * (TILE - 20);
      const sy = py + 8 + hash(x, y, i + 440) * (TILE - 22);
      rr(ctx, sx, sy, 14, 10, 2); ctx.fill();
    }
    // a broken pillar with a capital, casting a long shadow
    const cxp = px + 16 + hash(x, y, 9) * 26;
    ctx.fillStyle = 'rgba(30,28,24,0.28)';
    ctx.beginPath();
    ctx.ellipse(cxp + 9, py + TILE - 9, 13, 4, 0, 0, Math.PI * 2); ctx.fill();
    const pg = ctx.createLinearGradient(cxp - 6, 0, cxp + 6, 0);
    pg.addColorStop(0, '#c9c2b2'); pg.addColorStop(0.55, '#a89f8d'); pg.addColorStop(1, '#7e7666');
    ctx.fillStyle = pg;
    const ph = 24 + hash(x, y, 11) * 14;
    ctx.fillRect(cxp - 5, py + TILE - 10 - ph, 10, ph);
    ctx.fillRect(cxp - 8, py + TILE - 14 - ph, 16, 5);
    ctx.strokeStyle = 'rgba(80,74,62,0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cxp - 2, py + TILE - 10 - ph); ctx.lineTo(cxp - 2, py + TILE - 10); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cxp + 2, py + TILE - 10 - ph); ctx.lineTo(cxp + 2, py + TILE - 10); ctx.stroke();
    ctx.restore();
  }

  if (ch === 'F') {
    const trees = [[0.30, 0.62, 1.0], [0.68, 0.5, 0.82], [0.5, 0.82, 0.9]];
    for (const [fx, fy, s] of trees) {
      const tx = px + fx * TILE + (hash(x, y, fx * 100) - 0.5) * 6;
      const ty = py + fy * TILE;
      ctx.fillStyle = 'rgba(18,40,18,0.35)';
      ctx.beginPath(); ctx.ellipse(tx + 5, ty + 3, 13 * s, 4.5 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5a4030';
      ctx.fillRect(tx - 2, ty - 8 * s, 4, 9 * s);
      const layers = [[15, 0], [11.5, -11], [7.5, -21]];
      layers.forEach(([w, dy], i) => {
        const g = ctx.createLinearGradient(tx - w * s, 0, tx + w * s, 0);
        g.addColorStop(0, ['#2e5d33', '#35703c', '#3f8147'][i]);
        g.addColorStop(0.5, ['#3f7d45', '#478c4f', '#55a05e'][i]);
        g.addColorStop(1, ['#26502c', '#2c6034', '#35703c'][i]);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(tx - w * s, ty - 6 * s + dy * s);
        ctx.lineTo(tx, ty - 6 * s + (dy - 15) * s);
        ctx.lineTo(tx + w * s, ty - 6 * s + dy * s);
        ctx.closePath(); ctx.fill();
      });
    }
  }
}

// ---------------------------------------------------------------- unit sprites

function limb(ctx, x1, y1, x2, y2, w, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}

// One code-drawn figure per class, ~46px tall at scale 1, feet at (cx, cy).
export function drawUnitSprite(ctx, unit, cx, cy, scale = 1, t = 0, opts = {}) {
  const bob = opts.still ? 0 : Math.sin(t * 2.4 + unit.id * 1.7) * 1.1;
  const f = unit.facing || 1;
  ctx.save();
  ctx.translate(cx, cy + bob);
  ctx.scale(scale * f, scale);
  if (opts.dim) ctx.globalAlpha = 0.55;
  const C = unit.color, A = unit.accent;
  const skin = unit.side === 'foe' ? '#c9a189' : '#f0c8a0';
  const dark = '#2b2438';

  // soft contact shadow (un-flipped ellipse reads fine either way)
  ctx.fillStyle = 'rgba(15,20,12,0.38)';
  ctx.beginPath(); ctx.ellipse(0, 2 - bob, 17, 5.5, 0, 0, Math.PI * 2); ctx.fill();

  const robe = (top, bottom, wTop, wBot, color) => {
    const g = ctx.createLinearGradient(-wBot, top, wBot, bottom);
    g.addColorStop(0, color); g.addColorStop(1, A);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-wTop, top); ctx.lineTo(wTop, top);
    ctx.lineTo(wBot, bottom); ctx.quadraticCurveTo(0, bottom + 3, -wBot, bottom);
    ctx.closePath(); ctx.fill();
  };
  const head = (y, r = 8) => {
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(0, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.arc(3.2, y - 0.5, 1.5, 0, Math.PI * 2); ctx.fill();
  };

  switch (unit.cls) {
    case 'knight': {
      limb(ctx, -5, -12, -6, 0, 6, '#5a5f6e'); limb(ctx, 5, -12, 7, 0, 6, '#4c515e');
      robe(-34, -8, 11, 12.5, '#c8ccd6');                       // plate cuirass
      ctx.fillStyle = C; ctx.fillRect(-11, -20, 22, 4);        // gold belt
      ctx.fillStyle = A; ctx.beginPath(); ctx.arc(0, -27, 4.5, 0, Math.PI * 2); ctx.fill();
      head(-41);
      ctx.fillStyle = '#aeb4c2';                                // helm dome
      ctx.beginPath(); ctx.arc(0, -42, 8.6, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#c23b3b';                                // plume
      ctx.beginPath();
      ctx.moveTo(-2, -50); ctx.quadraticCurveTo(-14, -52, -16, -42);
      ctx.quadraticCurveTo(-8, -45, -2, -44); ctx.closePath(); ctx.fill();
      // heater shield on the front arm
      const sg = ctx.createLinearGradient(8, -34, 22, -10);
      sg.addColorStop(0, '#e8b64c'); sg.addColorStop(1, '#9a6b24');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(9, -34); ctx.lineTo(21, -34); ctx.lineTo(21, -18);
      ctx.quadraticCurveTo(21, -9, 15, -6); ctx.quadraticCurveTo(9, -9, 9, -18);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#6e4c16'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = '#7a2e2e';
      ctx.fillRect(13.6, -32, 2.8, 18); ctx.fillRect(10.5, -27, 9, 2.8);
      limb(ctx, -10, -30, -17, -20, 5.5, '#8d93a3');            // sword arm
      limb(ctx, -17, -20, -24, -34, 3.4, '#dfe6f2');            // blade
      limb(ctx, -19.5, -24, -14.5, -27.5, 3, '#8a5a1d');        // crossguard
      break;
    }
    case 'archer': {
      limb(ctx, -4, -13, -6, 0, 5.5, '#4a3b2a'); limb(ctx, 4, -13, 6, 0, 5.5, '#3e3122');
      robe(-33, -9, 9.5, 11.5, C);
      ctx.fillStyle = A; ctx.fillRect(-9.5, -21, 19, 3.6);
      head(-40, 7.6);
      ctx.fillStyle = A;                                        // hood
      ctx.beginPath();
      ctx.moveTo(-9, -34); ctx.quadraticCurveTo(-10, -50, 1, -50);
      ctx.quadraticCurveTo(10, -48, 8.5, -36); ctx.quadraticCurveTo(4, -44, -2, -44);
      ctx.quadraticCurveTo(-7, -43, -9, -34); ctx.closePath(); ctx.fill();
      limb(ctx, 8, -29, 16, -26, 5, C);                         // bow arm
      ctx.strokeStyle = '#6e4a26'; ctx.lineWidth = 3;           // bow stave
      ctx.beginPath(); ctx.arc(13, -27, 15, -1.25, 1.25); ctx.stroke();
      ctx.strokeStyle = 'rgba(240,240,230,0.85)'; ctx.lineWidth = 1.1;
      const bx = 13 + Math.cos(1.25) * 15, by = -27 + Math.sin(1.25) * 15;
      ctx.beginPath(); ctx.moveTo(bx, -27 - (by + 27)); ctx.lineTo(9, -27); ctx.lineTo(bx, by); ctx.stroke();
      limb(ctx, -8, -29, -13, -18, 5, C);
      ctx.fillStyle = '#7a5a34';                                // quiver
      ctx.save(); ctx.translate(-9, -34); ctx.rotate(0.5); ctx.fillRect(-3, 0, 6, 14); ctx.restore();
      break;
    }
    case 'mage': {
      robe(-34, 0, 10, 15, C);
      ctx.fillStyle = 'rgba(255,220,130,0.9)';
      for (const [sx, sy] of [[-6, -14], [5, -22], [0, -7]]) {
        ctx.beginPath(); ctx.arc(sx, sy, 1.7, 0, Math.PI * 2); ctx.fill();
      }
      head(-41, 7.6);
      ctx.fillStyle = '#e8e2f2';                                // beard
      ctx.beginPath();
      ctx.moveTo(-5, -37); ctx.quadraticCurveTo(0, -24, 5, -37);
      ctx.quadraticCurveTo(0, -33, -5, -37); ctx.closePath(); ctx.fill();
      ctx.fillStyle = A;                                        // pointed hat
      ctx.beginPath();
      ctx.moveTo(-11, -45); ctx.quadraticCurveTo(-2, -66, 7, -63);
      ctx.quadraticCurveTo(4, -54, 10, -45); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, -45, 12.5, 3.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffd76a';
      ctx.beginPath(); ctx.arc(7, -63, 2.6, 0, Math.PI * 2); ctx.fill();
      limb(ctx, 9, -28, 15, -22, 5, C);
      limb(ctx, 15, -2, 15, -44, 3.4, '#6e4a26');               // staff
      const orb = ctx.createRadialGradient(15, -49, 1, 15, -49, 8);
      orb.addColorStop(0, '#fff3c4'); orb.addColorStop(0.5, '#ffb84c'); orb.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = orb;
      ctx.beginPath(); ctx.arc(15, -49, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffdf8a';
      ctx.beginPath(); ctx.arc(15, -49, 3.6, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'cleric': {
      robe(-34, 0, 10, 14.5, '#f6efdc');
      ctx.fillStyle = C; ctx.fillRect(-10, -22, 20, 4);
      ctx.fillStyle = '#c9a227';
      ctx.fillRect(-1.6, -32, 3.2, 12); ctx.fillRect(-5, -28.5, 10, 3.2);
      head(-41, 7.6);
      ctx.fillStyle = '#4a3220';                                // hair
      ctx.beginPath(); ctx.arc(-1, -43, 8.2, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
      ctx.fillRect(-9, -44, 4.5, 15);
      ctx.strokeStyle = 'rgba(255,214,90,0.95)'; ctx.lineWidth = 2.2; // halo
      ctx.beginPath(); ctx.ellipse(0, -53, 8, 2.8, 0, 0, Math.PI * 2); ctx.stroke();
      limb(ctx, 9, -28, 15, -20, 5, '#efe4c8');
      limb(ctx, 15, -20, 18, -34, 3, '#8a6a34');                 // mace haft
      ctx.fillStyle = '#d9b64c';
      ctx.beginPath(); ctx.arc(18.5, -37, 5.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff0b8';
      ctx.beginPath(); ctx.arc(16.8, -39, 1.8, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'scout': {
      limb(ctx, -4, -14, -8, 0, 5.5, '#33424a'); limb(ctx, 4, -14, 8, -1, 5.5, '#2a383f');
      robe(-33, -10, 9, 11, C);
      ctx.fillStyle = '#e2543e';                                // scarf tails
      ctx.beginPath();
      ctx.moveTo(-3, -36); ctx.quadraticCurveTo(-17, -34, -19, -24);
      ctx.quadraticCurveTo(-11, -27, -4, -29); ctx.closePath(); ctx.fill();
      head(-40, 7.6);
      ctx.fillStyle = A;
      ctx.beginPath();
      ctx.moveTo(-9, -35); ctx.quadraticCurveTo(-9, -49, 2, -49);
      ctx.quadraticCurveTo(10, -47, 8.5, -37); ctx.quadraticCurveTo(3, -43, -3, -43);
      ctx.quadraticCurveTo(-8, -42, -9, -35); ctx.closePath(); ctx.fill();
      limb(ctx, 8, -28, 15, -21, 5, C);
      limb(ctx, 15, -21, 21, -27, 2.8, '#dfe6f2');               // dagger
      limb(ctx, -8, -28, -14, -20, 5, C);
      limb(ctx, -14, -20, -19, -13, 2.8, '#dfe6f2');
      break;
    }
    case 'brute': {
      ctx.scale(1.18, 1.18);
      limb(ctx, -6, -12, -8, 0, 7.5, '#4a3a34'); limb(ctx, 6, -12, 8, 0, 7.5, '#40322c');
      robe(-36, -9, 14, 15.5, C);
      ctx.fillStyle = '#3a2c26'; ctx.fillRect(-14, -20, 28, 5);
      ctx.fillStyle = '#d9d2c2';
      for (const sx of [-8, 0, 8]) { ctx.beginPath(); ctx.arc(sx, -17.5, 2.2, 0, Math.PI * 2); ctx.fill(); }
      head(-43, 8.6);
      ctx.fillStyle = '#e8e0cc';                                // horns
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * 7, -47); ctx.quadraticCurveTo(s * 16, -50, s * 17, -58);
        ctx.quadraticCurveTo(s * 11, -52, s * 6, -52); ctx.closePath(); ctx.fill();
      }
      limb(ctx, 12, -30, 20, -22, 7, C);
      limb(ctx, 20, -8, 23, -40, 4, '#6e4a26');                  // axe haft
      ctx.fillStyle = '#c8ccd6';                                // axe head
      ctx.beginPath();
      ctx.moveTo(23, -42); ctx.quadraticCurveTo(36, -40, 34, -27);
      ctx.quadraticCurveTo(28, -31, 23, -30); ctx.closePath(); ctx.fill();
      limb(ctx, -12, -30, -18, -18, 7, C);
      break;
    }
    case 'cultist': {
      robe(-35, 0, 10.5, 15, C);
      ctx.fillStyle = '#241a33';
      ctx.beginPath();
      ctx.moveTo(-6, -30); ctx.lineTo(6, -30); ctx.lineTo(9, -2); ctx.lineTo(-9, -2);
      ctx.closePath(); ctx.fill();
      head(-42, 7.6);
      ctx.fillStyle = A;                                        // deep hood
      ctx.beginPath();
      ctx.moveTo(-10, -34); ctx.quadraticCurveTo(-11, -54, 0, -55);
      ctx.quadraticCurveTo(11, -54, 10, -34); ctx.quadraticCurveTo(5, -46, 0, -46);
      ctx.quadraticCurveTo(-5, -46, -10, -34); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e8e2f2';                                // pale mask
      ctx.beginPath(); ctx.ellipse(1.5, -42, 5.4, 6.8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#241a33';
      ctx.beginPath(); ctx.arc(3.6, -43.5, 1.4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(-0.6, -43.5, 1.4, 0, Math.PI * 2); ctx.fill();
      limb(ctx, 9, -27, 15, -20, 5, C);
      const orb = ctx.createRadialGradient(17, -24, 1, 17, -24, 8);
      orb.addColorStop(0, '#e6d4ff'); orb.addColorStop(0.5, '#9a6ce0'); orb.addColorStop(1, 'rgba(120,70,220,0)');
      ctx.fillStyle = orb;
      ctx.beginPath(); ctx.arc(17, -24, 8, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'crossbow': {
      limb(ctx, -4, -13, -6, 0, 5.5, '#46382a'); limb(ctx, 4, -13, 7, 0, 5.5, '#3c2f22');
      robe(-33, -9, 10, 12, C);
      ctx.fillStyle = '#5e4630';
      for (let i = 0; i < 3; i++) ctx.fillRect(-10, -30 + i * 6, 20, 3); // leather bands
      head(-40, 7.6);
      ctx.fillStyle = '#6e5638';                                // kettle helm
      ctx.beginPath(); ctx.arc(0, -42, 8.4, Math.PI, 0); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, -42, 11.5, 2.8, 0, 0, Math.PI * 2); ctx.fill();
      limb(ctx, 8, -28, 15, -25, 5, C);
      limb(ctx, 6, -25, 24, -25, 3.6, '#6e4a26');                // crossbow stock
      ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(21, -25, 9, -1.35, 1.35); ctx.stroke();
      ctx.strokeStyle = 'rgba(240,240,230,0.8)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(23, -33.5); ctx.lineTo(15, -25); ctx.lineTo(23, -16.5); ctx.stroke();
      break;
    }
    case 'shaman': {
      robe(-34, 0, 10, 14.5, C);
      ctx.fillStyle = '#f2e3c8';                                // bone charms
      for (const [sx, sy] of [[-6, -18], [0, -13], [6, -18]]) {
        ctx.beginPath(); ctx.arc(sx, sy, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      head(-41, 7.6);
      ctx.fillStyle = '#e8e0cc';                                // antler headdress
      for (const s of [-1, 1]) {
        ctx.strokeStyle = '#e8e0cc'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(s * 5, -47); ctx.quadraticCurveTo(s * 13, -54, s * 14, -63); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 10, -53); ctx.lineTo(s * 16, -57); ctx.stroke();
      }
      ctx.fillStyle = A;
      ctx.beginPath(); ctx.arc(0, -45, 8.6, Math.PI, 0); ctx.fill();
      limb(ctx, 9, -28, 15, -22, 5, C);
      limb(ctx, 15, -2, 15, -42, 3.2, '#5a4030');
      ctx.fillStyle = '#e8e0cc';                                // skull totem
      ctx.beginPath(); ctx.arc(15, -47, 5.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3a2c20';
      ctx.beginPath(); ctx.arc(13.4, -48, 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(16.8, -48, 1.5, 0, Math.PI * 2); ctx.fill();
      const glow = ctx.createRadialGradient(15, -47, 2, 15, -47, 13);
      glow.addColorStop(0, 'rgba(140,255,170,0.35)'); glow.addColorStop(1, 'rgba(140,255,170,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(15, -47, 13, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'warlord': {
      ctx.scale(1.28, 1.28);
      limb(ctx, -6, -12, -8, 0, 7.5, '#33262b'); limb(ctx, 6, -12, 8, 0, 7.5, '#2b1f24');
      robe(-37, -9, 14.5, 16, '#4a3540');
      ctx.fillStyle = C; ctx.fillRect(-14.5, -21, 29, 5);
      ctx.fillStyle = '#1e1512';                                // ash-black cape
      ctx.beginPath();
      ctx.moveTo(-12, -36); ctx.quadraticCurveTo(-24, -20, -20, 0);
      ctx.lineTo(-12, 0); ctx.closePath(); ctx.fill();
      head(-44, 8.6);
      ctx.fillStyle = '#2b2b33';                                // horned crown-helm
      ctx.beginPath(); ctx.arc(0, -45, 9.2, Math.PI, 0); ctx.fill();
      ctx.fillRect(-9.2, -46, 18.4, 4);
      ctx.fillStyle = '#e23c3c';
      ctx.beginPath(); ctx.arc(0, -44, 2.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d8d2c4';
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * 8, -48); ctx.quadraticCurveTo(s * 18, -50, s * 20, -60);
        ctx.quadraticCurveTo(s * 13, -54, s * 7, -54); ctx.closePath(); ctx.fill();
      }
      limb(ctx, 13, -31, 20, -23, 7, '#4a3540');
      limb(ctx, 20, -23, 30, -42, 4.2, '#dfe6f2');               // greatsword
      limb(ctx, 17, -27, 24, -20, 3.4, '#8a5a1d');
      ctx.fillStyle = 'rgba(255,90,50,0.5)';                    // ember edge
      limb(ctx, 21, -24, 30.5, -42, 1.6, 'rgba(255,110,60,0.75)');
      break;
    }
    default:
      robe(-34, 0, 10, 14, C);
      head(-41);
  }

  if (unit.flash > 0) {
    ctx.globalAlpha = Math.min(0.75, unit.flash);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(0, -26, 17, 27, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function drawHpBar(ctx, unit, cx, cy) {
  const w = 44, h = 6, x = cx - w / 2, y = cy + 7;
  ctx.fillStyle = 'rgba(12,10,18,0.78)';
  rr(ctx, x - 1.5, y - 1.5, w + 3, h + 3, 3.5); ctx.fill();
  const frac = Math.max(0, unit.hp / unit.maxHp);
  const grad = ctx.createLinearGradient(x, 0, x + w, 0);
  if (unit.side === 'hero') { grad.addColorStop(0, '#57d977'); grad.addColorStop(1, '#2ea84f'); }
  else { grad.addColorStop(0, '#f0644e'); grad.addColorStop(1, '#c23b2e'); }
  ctx.fillStyle = grad;
  if (frac > 0) { rr(ctx, x, y, Math.max(4, w * frac), h, 3); ctx.fill(); }
  if (unit.shield > 0) {
    ctx.fillStyle = '#7fd4ff';
    rr(ctx, x, y - 4.5, Math.min(w, unit.shield * 3.4), 3, 1.5); ctx.fill();
  }
  text(ctx, `${unit.hp}`, cx, y + h / 2 + 0.5, { size: 10.5, bold: true, align: 'center', color: '#ffffff', font: 'Verdana, sans-serif' });
}

function statusPips(ctx, unit, cx, cy) {
  const pips = [];
  if (unit.poison > 0) pips.push(['☠', '#9be15d']);
  if (unit.stun > 0) pips.push(['✦', '#ffd76a']);
  if (unit.shield > 0) pips.push(['⛨', '#7fd4ff']);
  pips.forEach(([glyph, color], i) => {
    const x = cx + 20 + i * 15, y = cy - 52;
    ctx.fillStyle = 'rgba(16,13,24,0.88)';
    ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 1.4; ctx.stroke();
    text(ctx, glyph, x, y + 0.5, { size: 10, align: 'center', color, font: 'Verdana, sans-serif' });
  });
}

// ---------------------------------------------------------------- board scene

function drawBoard(ctx, s, t) {
  // wooden frame with gold corner studs
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 26; ctx.shadowOffsetY = 8;
  rr(ctx, BOARD_X - 12, BOARD_Y - 12, COLS * TILE + 24, ROWS * TILE + 24, 16);
  const frame = ctx.createLinearGradient(0, BOARD_Y - 12, 0, BOARD_Y + ROWS * TILE + 12);
  frame.addColorStop(0, '#5a4030'); frame.addColorStop(0.5, '#46301f'); frame.addColorStop(1, '#38261a');
  ctx.fillStyle = frame; ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(232,182,76,0.65)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#e8b64c';
  for (const [cx, cy] of [[BOARD_X - 12, BOARD_Y - 12], [BOARD_X + COLS * TILE + 12, BOARD_Y - 12],
    [BOARD_X - 12, BOARD_Y + ROWS * TILE + 12], [BOARD_X + COLS * TILE + 12, BOARD_Y + ROWS * TILE + 12]]) {
    ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  ctx.save();
  rr(ctx, BOARD_X, BOARD_Y, COLS * TILE, ROWS * TILE, 8);
  ctx.clip();
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) paintTile(ctx, s.grid, x, y, t);

  // warm light pooling from the upper left, cool shade at the edges
  const light = ctx.createRadialGradient(BOARD_X + 180, BOARD_Y + 90, 60, BOARD_X + 380, BOARD_Y + 280, 760);
  light.addColorStop(0, 'rgba(255,236,180,0.16)');
  light.addColorStop(0.6, 'rgba(255,236,180,0)');
  light.addColorStop(1, 'rgba(16,20,44,0.20)');
  ctx.fillStyle = light;
  ctx.fillRect(BOARD_X, BOARD_Y, COLS * TILE, ROWS * TILE);

  // grid lines, soft enough to read as a board without hiding the painting
  ctx.strokeStyle = 'rgba(30,36,22,0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 1; x < COLS; x++) { ctx.moveTo(BOARD_X + x * TILE, BOARD_Y); ctx.lineTo(BOARD_X + x * TILE, BOARD_Y + ROWS * TILE); }
  for (let y = 1; y < ROWS; y++) { ctx.moveTo(BOARD_X, BOARD_Y + y * TILE); ctx.lineTo(BOARD_X + COLS * TILE, BOARD_Y + y * TILE); }
  ctx.stroke();

  drawOverlays(ctx, s, t);
  drawIntents(ctx, s, t);

  // units, back rows first so front figures overlap correctly
  const sorted = s.units.filter((u) => !u.dead).slice().sort((a, b) => a.py - b.py);
  for (const u of sorted) {
    const [cx, cy] = tileCenter(u.px, u.py);
    const feetY = cy + TILE / 2 - 7;
    // team ring under the figure
    ctx.save();
    ctx.strokeStyle = u.side === 'hero' ? 'rgba(110,220,140,0.95)' : 'rgba(255,96,80,0.95)';
    ctx.lineWidth = 2.6;
    if (u.acted && u.side === 'hero' && s.phase === 'player') ctx.globalAlpha = 0.35;
    ctx.beginPath(); ctx.ellipse(cx, feetY + 2, 21, 8, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    if (s.selected === u) {
      const pulse = 1 + Math.sin(t * 5) * 0.06;
      ctx.save();
      ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 3;
      ctx.shadowColor = 'rgba(255,200,60,0.9)'; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.ellipse(cx, feetY + 2, 25 * pulse, 10 * pulse, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      // bouncing marker chevron
      const my = feetY - 74 + Math.sin(t * 5) * 3;
      ctx.fillStyle = '#ffd76a';
      ctx.beginPath();
      ctx.moveTo(cx - 8, my); ctx.lineTo(cx + 8, my); ctx.lineTo(cx, my + 10);
      ctx.closePath(); ctx.fill();
    }
    drawUnitSprite(ctx, u, cx, feetY, 1, t, { dim: u.acted && u.side === 'hero' && s.phase === 'player' });
    drawHpBar(ctx, u, cx, feetY);
    statusPips(ctx, u, cx, feetY);
    if (u.acted && u.side === 'hero' && s.phase === 'player') {
      ctx.fillStyle = 'rgba(20,26,20,0.85)';
      ctx.beginPath(); ctx.arc(cx - 21, feetY - 50, 8.5, 0, Math.PI * 2); ctx.fill();
      text(ctx, '✓', cx - 21, feetY - 49.5, { size: 11, bold: true, align: 'center', color: '#8fe3a8', font: 'Verdana, sans-serif' });
    }
  }

  drawEffects(ctx, s, t);
  ctx.restore();
}

function tileTint(ctx, x, y, fill, stroke) {
  const [px, py] = tileRect(x, y);
  ctx.fillStyle = fill;
  ctx.fillRect(px + 1.5, py + 1.5, TILE - 3, TILE - 3);
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(px + 2.5, py + 2.5, TILE - 5, TILE - 5);
  }
}

function drawOverlays(ctx, s, t) {
  const pulse = 0.5 + Math.sin(t * 4.5) * 0.14;

  // movement range: blue tint + cost pips on the fringe
  if (s.mode === 'move' && s.moveTiles) {
    for (const node of s.moveTiles.values()) {
      if (s.selected && node.x === s.selected.x && node.y === s.selected.y) continue;
      tileTint(ctx, node.x, node.y, `rgba(70,140,255,${0.30 * pulse + 0.12})`, 'rgba(150,200,255,0.55)');
    }
    // attack reach from every reachable tile, as a red dotted fringe
    if (s.threatTiles) {
      ctx.fillStyle = 'rgba(255,80,60,0.85)';
      for (const [x, y] of s.threatTiles) {
        if (s.moveTiles.has(key(x, y))) continue;
        const [cx, cy] = tileCenter(x, y);
        ctx.beginPath(); ctx.arc(cx, cy, 3.2, 0, Math.PI * 2); ctx.fill();
      }
    }
    // path preview to the hovered tile
    if (s.hover && s.moveTiles.has(key(s.hover.x, s.hover.y))) {
      const node = s.moveTiles.get(key(s.hover.x, s.hover.y));
      ctx.save();
      ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 4;
      ctx.beginPath();
      node.path.forEach(([x, y], i) => {
        const [cx, cy] = tileCenter(x, y);
        i === 0 ? ctx.moveTo(cx, cy) : ctx.lineTo(cx, cy);
      });
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#fff6d8';
      for (const [x, y] of node.path.slice(1)) {
        const [cx, cy] = tileCenter(x, y);
        ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      tileTint(ctx, s.hover.x, s.hover.y, 'rgba(255,233,168,0.30)', '#ffe9a8');
    }
  }

  // attack / ability targeting: red (or green for Mend) range wash
  if ((s.mode === 'target' || s.mode === 'ability' || s.mode === 'aoe') && s.attackTiles) {
    const heal = s.mode === 'ability' && s.selected && s.selected.cls === 'cleric';
    for (const [x, y] of s.attackTiles) {
      tileTint(ctx, x, y,
        heal ? `rgba(90,220,140,${0.26 * pulse + 0.10})` : `rgba(255,70,50,${0.26 * pulse + 0.10})`,
        heal ? 'rgba(150,255,190,0.6)' : 'rgba(255,150,130,0.6)');
    }
    // targetable units get corner brackets; the hovered one gets the forecast
    for (const u of s.units) {
      if (u.dead || !s.targetable || !s.targetable.has(u.id)) continue;
      const [cx, cy] = tileCenter(u.x, u.y);
      const r = 27, len = 11;
      ctx.strokeStyle = s.hoverUnit === u ? '#ffffff' : (heal ? '#8fe3a8' : '#ffb0a0');
      ctx.lineWidth = s.hoverUnit === u ? 3.4 : 2.4;
      ctx.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        ctx.moveTo(cx + sx * r, cy + sy * r - sy * len);
        ctx.lineTo(cx + sx * r, cy + sy * r);
        ctx.lineTo(cx + sx * r - sx * len, cy + sy * r);
      }
      ctx.stroke();
    }
    // Emberfall cross preview
    if (s.mode === 'aoe' && s.hover) {
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = s.hover.x + dx, y = s.hover.y + dy;
        if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
        tileTint(ctx, x, y, dx === 0 && dy === 0 ? 'rgba(255,140,40,0.55)' : 'rgba(255,170,60,0.38)', '#ffc46b');
      }
    }
  }

  // keyboard cursor / mouse hover frame
  const focus = s.hover || s.cursor;
  if (focus && s.phase === 'player' && !s.help) {
    const [px, py] = tileRect(focus.x, focus.y);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(px + 2, py + 2, TILE - 4, TILE - 4);
  }
}

// Dashed arrows from each foe to the hero it means to hit, with an intent badge.
// This is the heart of the game: the enemy plan is on the table, beat it.
function drawIntents(ctx, s, t) {
  if (s.phase !== 'player' || s.screen !== 'battle') return;
  for (const foe of s.units) {
    if (foe.dead || foe.side !== 'foe' || !foe.intent) continue;
    const target = intentTarget(s.units, foe);
    const [fx, fy] = tileCenter(foe.x, foe.y);
    if (foe.stun > 0) {
      badge(ctx, fx, fy - TILE / 2 + 2, '✦', '#ffd76a');
      continue;
    }
    if (!target) {
      badge(ctx, fx, fy - TILE / 2 + 2, '➤', 'rgba(255,190,150,0.95)');
      continue;
    }
    const [tx, ty] = tileCenter(target.x, target.y);
    const dx = tx - fx, dy = ty - fy;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist, uy = dy / dist;
    const sx = fx + ux * 26, sy = fy - 18 + uy * 20;
    const ex = tx - ux * 30, ey = ty - 18 - uy * 22;
    ctx.save();
    ctx.strokeStyle = foe.intent.type === 'heal' ? 'rgba(120,255,170,0.85)' : 'rgba(255,84,64,0.88)';
    ctx.lineWidth = 2.6;
    ctx.setLineDash([7, 6]);
    ctx.lineDashOffset = -t * 26;
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 3;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo((sx + ex) / 2, Math.min(sy, ey) - 26 - dist * 0.08, ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = ctx.strokeStyle;
    const ang = Math.atan2(ey - (Math.min(sy, ey) - 26 - dist * 0.08), ex - (sx + ex) / 2);
    ctx.beginPath();
    ctx.moveTo(ex + Math.cos(ang) * 9, ey + Math.sin(ang) * 9);
    ctx.lineTo(ex + Math.cos(ang + 2.55) * 9, ey + Math.sin(ang + 2.55) * 9);
    ctx.lineTo(ex + Math.cos(ang - 2.55) * 9, ey + Math.sin(ang - 2.55) * 9);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    const glyph = foe.intent.type === 'heal' ? '✚' : foe.intent.type === 'poison' ? '☠' : '⚔';
    const col = foe.intent.type === 'heal' ? '#7dffb0' : foe.intent.type === 'poison' ? '#9be15d' : '#ff7a66';
    badge(ctx, fx, fy - TILE / 2 + 2, glyph, col);
  }
}

function badge(ctx, x, y, glyph, color) {
  ctx.save();
  ctx.fillStyle = 'rgba(18,14,26,0.92)';
  ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = 1.8; ctx.stroke();
  text(ctx, glyph, x, y + 0.5, { size: 12, bold: true, align: 'center', color, font: 'Verdana, sans-serif' });
  ctx.restore();
}

function drawEffects(ctx, s, t) {
  for (const p of s.particles) {
    const [cx, cy] = tileCenter(p.x, p.y);
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(cx + p.ox, cy + p.oy - p.t * p.rise, p.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (const pr of s.projectiles) {
    const [ax, ay] = tileCenter(pr.x0, pr.y0);
    const [bx, by] = tileCenter(pr.x1, pr.y1);
    const k = Math.min(1, pr.t / pr.dur);
    const x = ax + (bx - ax) * k;
    const y = ay - 34 + (by - ay) * k - Math.sin(k * Math.PI) * 46;
    ctx.save();
    if (pr.kind === 'arrow') {
      const ang = Math.atan2((by - 34 - Math.sin(Math.min(1, k + 0.05) * Math.PI) * 46) - y, bx - x);
      ctx.translate(x, y); ctx.rotate(ang);
      ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(-11, 0); ctx.lineTo(9, 0); ctx.stroke();
      ctx.fillStyle = '#dfe6f2';
      ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(6, -3.4); ctx.lineTo(6, 3.4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#c23b3b';
      ctx.beginPath(); ctx.moveTo(-11, 0); ctx.lineTo(-16, -4); ctx.lineTo(-14, 0); ctx.lineTo(-16, 4); ctx.closePath(); ctx.fill();
    } else {
      const g = ctx.createRadialGradient(x, y, 1, x, y, 15);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.4, pr.color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  for (const f of s.floaters) {
    const [cx, cy] = tileCenter(f.x, f.y);
    const rise = f.t * 42;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - Math.max(0, f.t - 0.65) / 0.45);
    ctx.font = `bold ${f.size || 21}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = 'rgba(14,10,20,0.9)';
    const yy = cy - 52 - rise;
    ctx.strokeText(f.text, cx, yy);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, cx, yy);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- top ribbon + panel

function drawTopBar(ctx, s, t) {
  panel(ctx, 14, 12, VIEW_W - 28, 64, 'rgba(22,18,32,0.94)');
  text(ctx, 'GRIDFALL', 34, 36, { size: 25, bold: true, color: '#ffd76a' });
  text(ctx, 'TACTICS', 34, 58, { size: 12.5, color: '#cbbd97', font: 'Verdana, sans-serif' });
  text(ctx, s.mission ? s.mission.name : '', 176, 32, { size: 16.5, bold: true, color: '#f3ead8' });
  text(ctx, `Round ${s.round} · ${s.phase === 'player' ? 'Your move — red arrows show enemy intent' : s.phase === 'enemy' ? 'Enemy phase' : '…'}`, 176, 55, { size: 13.5, color: '#b9ac8d', font: 'Verdana, sans-serif' });

  // initiative ribbon: every living unit in speed order
  const order = initiativeOrder(s.units);
  const chipW = 47, gap = 5;
  const totalW = order.length * (chipW + gap) - gap;
  let cx = VIEW_W - 30 - totalW;
  text(ctx, 'TURN ORDER', cx + totalW, 22, { size: 10.5, bold: true, align: 'right', color: '#9a8c6a', font: 'Verdana, sans-serif' });
  for (const u of order) {
    const active = s.selected === u || s.acting === u;
    ctx.save();
    rr(ctx, cx, 30, chipW, 38, 8);
    ctx.fillStyle = u.side === 'hero' ? 'rgba(46,92,58,0.95)' : 'rgba(96,40,36,0.95)';
    if (u.acted && u.side === 'hero') ctx.fillStyle = 'rgba(52,52,58,0.9)';
    ctx.fill();
    ctx.strokeStyle = active ? '#ffd76a' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = active ? 2.6 : 1.2;
    ctx.stroke();
    ctx.beginPath(); rr(ctx, cx, 30, chipW, 38, 8); ctx.clip();
    drawUnitSprite(ctx, u, cx + chipW / 2, 74, 0.52, t, { still: true });
    ctx.restore();
    // hp sliver
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(cx + 4, 63, chipW - 8, 3.4);
    ctx.fillStyle = u.side === 'hero' ? '#57d977' : '#f0644e';
    ctx.fillRect(cx + 4, 63, (chipW - 8) * Math.max(0, u.hp / u.maxHp), 3.4);
    if (u.acted && u.side === 'hero') text(ctx, '✓', cx + chipW - 8, 38, { size: 12, bold: true, align: 'center', color: '#8fe3a8', font: 'Verdana, sans-serif' });
    cx += chipW + gap;
  }
}

function button(ctx, s, id, x, y, w, h, label, { enabled = true, primary = false, sub = '' } = {}) {
  const hovered = s.mouse && s.mouse.x >= x && s.mouse.x <= x + w && s.mouse.y >= y && s.mouse.y <= y + h;
  ctx.save();
  rr(ctx, x, y, w, h, 10);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  if (!enabled) { g.addColorStop(0, '#3a3644'); g.addColorStop(1, '#2c2936'); }
  else if (primary) { g.addColorStop(0, hovered ? '#f2c65c' : '#e0aa3e'); g.addColorStop(1, hovered ? '#c98f2a' : '#b57f22'); }
  else { g.addColorStop(0, hovered ? '#4a425e' : '#3c3550'); g.addColorStop(1, hovered ? '#382f4a' : '#2e2840'); }
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = primary ? 'rgba(255,231,168,0.9)' : 'rgba(232,182,76,0.45)';
  ctx.lineWidth = 1.4; ctx.stroke();
  text(ctx, label, x + w / 2, y + h / 2 - (sub ? 8 : 0), {
    size: 16, bold: true, align: 'center',
    color: !enabled ? '#8a8496' : primary ? '#2e1f08' : '#f3ead8', font: 'Verdana, sans-serif',
  });
  if (sub) text(ctx, sub, x + w / 2, y + h / 2 + 12, { size: 11.5, align: 'center', color: primary ? '#5a4010' : '#b9ac8d', font: 'Verdana, sans-serif' });
  ctx.restore();
  if (enabled) s.buttons.push({ id, x, y, w, h });
}

function drawPanel(ctx, s, t) {
  const x = PANEL_X, w = VIEW_W - PANEL_X - 22;
  panel(ctx, x, BOARD_Y - 12, w, ROWS * TILE + 24);
  let cy = BOARD_Y + 8;

  text(ctx, 'OBJECTIVE', x + 18, cy, { size: 11, bold: true, color: '#9a8c6a', font: 'Verdana, sans-serif' });
  cy += 17;
  cy = wrapText(ctx, s.mission.objective, x + 18, cy, w - 36, 19, { size: 14.5, color: '#f3ead8' });
  const foesLeft = s.units.filter((u) => u.side === 'foe' && !u.dead).length;
  const heroesLeft = s.units.filter((u) => u.side === 'hero' && !u.dead).length;
  text(ctx, `Lantern Company ${heroesLeft}  ·  Ashen Court ${foesLeft}`, x + 18, cy + 2, { size: 13, color: '#cbbd97', font: 'Verdana, sans-serif' });
  cy += 30;
  ctx.strokeStyle = 'rgba(232,182,76,0.3)';
  ctx.beginPath(); ctx.moveTo(x + 18, cy); ctx.lineTo(x + w - 18, cy); ctx.stroke();
  cy += 14;

  const u = s.selected || s.hoverUnit || s.inspect;
  if (u) {
    // portrait disc + name block
    ctx.save();
    ctx.beginPath(); ctx.arc(x + 52, cy + 34, 34, 0, Math.PI * 2);
    const pg = ctx.createRadialGradient(x + 40, cy + 14, 6, x + 52, cy + 34, 40);
    pg.addColorStop(0, u.side === 'hero' ? '#3d5a44' : '#5a3436');
    pg.addColorStop(1, '#1d1828');
    ctx.fillStyle = pg; ctx.fill();
    ctx.clip();
    drawUnitSprite(ctx, u, x + 52, cy + 74, 1.06, t, { still: true });
    ctx.restore();
    ctx.strokeStyle = u.side === 'hero' ? '#57d977' : '#f0644e';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(x + 52, cy + 34, 34, 0, Math.PI * 2); ctx.stroke();

    text(ctx, u.name, x + 100, cy + 12, { size: 21, bold: true, color: '#ffffff' });
    text(ctx, u.side === 'hero' ? `${u.title} of the Lantern Company` : u.title, x + 100, cy + 34, { size: 13.5, color: '#cbbd97', font: 'Verdana, sans-serif' });
    // hp bar with numbers
    const bw = w - 118;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    rr(ctx, x + 100, cy + 46, bw, 13, 6); ctx.fill();
    const frac = Math.max(0, u.hp / u.maxHp);
    const hg = ctx.createLinearGradient(x + 100, 0, x + 100 + bw, 0);
    hg.addColorStop(0, u.side === 'hero' ? '#57d977' : '#f0644e');
    hg.addColorStop(1, u.side === 'hero' ? '#2ea84f' : '#c23b2e');
    ctx.fillStyle = hg;
    if (frac > 0) { rr(ctx, x + 100, cy + 46, Math.max(8, bw * frac), 13, 6); ctx.fill(); }
    text(ctx, `HP ${u.hp}/${u.maxHp}${u.shield ? `  +${u.shield} shield` : ''}`, x + 100 + bw / 2, cy + 53, { size: 12, bold: true, align: 'center', color: '#ffffff', font: 'Verdana, sans-serif' });
    cy += 78;

    const stats = [
      ['⚔ ATK', u.atk], ['⛨ DEF', u.def], ['➤ MOVE', u.move],
      ['◎ RANGE', u.range[0] === u.range[1] ? u.range[0] : `${u.range[0]}–${u.range[1]}`],
    ];
    stats.forEach(([label, val], i) => {
      const sx = x + 18 + i * ((w - 36) / 4);
      rr(ctx, sx, cy, (w - 36) / 4 - 6, 40, 8);
      ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.stroke();
      text(ctx, label, sx + ((w - 36) / 4 - 6) / 2, cy + 12, { size: 10.5, bold: true, align: 'center', color: '#9a8c6a', font: 'Verdana, sans-serif' });
      text(ctx, `${val}`, sx + ((w - 36) / 4 - 6) / 2, cy + 29, { size: 17, bold: true, align: 'center', color: '#ffffff', font: 'Verdana, sans-serif' });
    });
    cy += 50;

    const status = [];
    if (u.poison > 0) status.push(`☠ Poisoned (${u.poison} turns)`);
    if (u.stun > 0) status.push('✦ Stunned — skips next turn');
    if (u.shield > 0) status.push(`⛨ Shield ${u.shield}`);
    if (u.cooldown > 0) status.push(`◷ Ability ready in ${u.cooldown}`);
    if (status.length) {
      text(ctx, status.join('   '), x + 18, cy + 6, { size: 13, color: '#ffd76a', font: 'Verdana, sans-serif' });
      cy += 24;
    }
    cy = wrapText(ctx, u.blurb, x + 18, cy + 8, w - 36, 18, { size: 13.5, color: '#b9ac8d' });
    cy += 6;

    if (u.side === 'foe' && u.intent && s.phase === 'player') {
      const target = intentTarget(s.units, u);
      const what = u.stun > 0 ? 'Stunned — it will not act.'
        : !target ? 'Intent: advancing toward your line.'
        : u.intent.type === 'heal' ? `Intent: mend ${target.name}.`
        : u.intent.type === 'poison' ? `Intent: poison ${target.name}.`
        : `Intent: strike ${target.name}.`;
      rr(ctx, x + 18, cy, w - 36, 30, 8);
      ctx.fillStyle = 'rgba(160,50,40,0.28)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,110,90,0.55)'; ctx.stroke();
      text(ctx, `⚠ ${what}`, x + 30, cy + 16, { size: 14, bold: true, color: '#ffb0a0', font: 'Verdana, sans-serif' });
      cy += 40;
    }
  } else {
    cy = wrapText(ctx, 'Select a hero to move. Blue tiles are movement, red dots are where they could strike from, and dashed red arrows are the enemy plan for this round — break it.', x + 18, cy + 6, w - 36, 20, { size: 14.5, color: '#d8cdb2' });
    cy += 8;
  }

  // hovered terrain readout
  if (s.hover && s.grid) {
    const terr = terrainAt(s.grid, s.hover.x, s.hover.y);
    cy = wrapText(ctx, `${terr.name} — ${terr.blurb}`, x + 18, cy + 8, w - 36, 17, { size: 12.5, color: '#9fc98f', font: 'Verdana, sans-serif' });
    cy += 8;
  }

  // action buttons for the selected hero
  const sel = s.selected;
  if (sel && s.phase === 'player' && (s.mode === 'action' || s.mode === 'target' || s.mode === 'ability' || s.mode === 'aoe')) {
    const bw = (w - 44) / 2;
    button(ctx, s, 'attack', x + 18, cy, bw, 46, '⚔ Attack', { sub: s.mode === 'target' ? 'pick a target' : 'Space', primary: s.mode === 'target' });
    const canAbility = sel.cooldown === 0;
    button(ctx, s, 'ability', x + 26 + bw, cy, bw, 46, `✦ ${sel.ability.name}`, {
      enabled: canAbility, sub: canAbility ? 'Q' : `ready in ${sel.cooldown}`, primary: s.mode === 'ability' || s.mode === 'aoe',
    });
    cy += 54;
    cy = wrapText(ctx, sel.ability.desc, x + 18, cy + 4, w - 36, 17, { size: 12.5, color: '#b9ac8d', font: 'Verdana, sans-serif' });
    cy += 4;
    button(ctx, s, 'wait', x + 18, cy, bw, 40, 'Wait', { sub: 'W' });
    button(ctx, s, 'undo', x + 26 + bw, cy, bw, 40, '↩ Undo move', { enabled: !!s.undoState, sub: 'U' });
    cy += 50;
  }

  // contextual hint when no action buttons are up, so the panel always teaches
  if (!(sel && s.phase === 'player' && ['action', 'target', 'ability', 'aoe'].includes(s.mode))) {
    const hint = s.phase === 'enemy'
      ? 'The Ashen Court is moving. Watch who they hunt — that is the plan you must break next round.'
      : sel && s.mode === 'move'
        ? `Click a blue tile to move ${sel.name}, or click ${sel.name} to stay and act. Red dots are strike reach; the golden line is the path. Then: Attack (Space) or ${sel.ability.name} (Q).`
        : 'Click a hero to give orders. Dashed red arrows are the enemy plan — move the target, stun the attacker, or kill it first.';
    rr(ctx, x + 18, cy, w - 36, 64, 10);
    ctx.fillStyle = 'rgba(232,182,76,0.10)'; ctx.fill();
    ctx.strokeStyle = 'rgba(232,182,76,0.35)'; ctx.stroke();
    wrapText(ctx, hint, x + 32, cy + 18, w - 64, 19, { size: 13.5, color: '#e8dcc0', font: 'Verdana, sans-serif' });
    cy += 76;
  }

  // combat log
  const logTop = BOARD_Y + ROWS * TILE - 118;
  if (cy < logTop) cy = logTop;
  ctx.strokeStyle = 'rgba(232,182,76,0.3)';
  ctx.beginPath(); ctx.moveTo(x + 18, cy); ctx.lineTo(x + w - 18, cy); ctx.stroke();
  text(ctx, 'BATTLE LOG', x + 18, cy + 14, { size: 10.5, bold: true, color: '#9a8c6a', font: 'Verdana, sans-serif' });
  const logLinesFit = Math.max(1, Math.min(3, Math.floor((BOARD_Y + ROWS * TILE - 56 - (cy + 30)) / 16.5) + 1));
  s.log.slice(-logLinesFit).forEach((line, i, arr) => {
    text(ctx, line, x + 18, cy + 30 + i * 16.5, {
      size: 13, font: 'Verdana, sans-serif',
      color: i === arr.length - 1 ? '#f3ead8' : 'rgba(200,188,160,0.65)',
    });
  });

  // end turn + help row pinned to the panel foot
  const by = BOARD_Y + ROWS * TILE - 34;
  const remaining = s.units.filter((u) => u.side === 'hero' && !u.dead && !u.acted).length;
  button(ctx, s, 'endturn', x + 18, by - 14, w - 128, 48,
    s.phase === 'player' ? `End Turn  ▸` : 'Enemy phase…',
    { enabled: s.phase === 'player', primary: s.phase === 'player' && remaining === 0, sub: s.phase === 'player' ? (remaining ? `${remaining} hero${remaining > 1 ? 'es' : ''} still to act · E` : 'all heroes acted · E') : '' });
  button(ctx, s, 'help', x + w - 100, by - 14, 82, 48, '? Help', { sub: 'H' });
}

// Damage forecast popup beside the hovered target — the "preview before you commit" card.
function drawForecast(ctx, s) {
  if (!s.selected || !s.hoverUnit || s.hoverUnit.side === s.selected.side) return;
  if (s.mode !== 'target' && s.mode !== 'ability' && s.mode !== 'aoe') return;
  const atk = s.selected, def = s.hoverUnit;
  const fc = forecastAttack(s.grid, s.units, atk, atk.x, atk.y, def);
  const [tx, ty] = tileCenter(def.x, def.y);
  const w = 252, h = fc.counter ? 148 : 122;
  let x = tx + 44, y = ty - h - 26;
  if (x + w > PANEL_X - 16) x = tx - w - 44;
  if (y < BOARD_Y) y = ty + 40;
  panel(ctx, x, y, w, h, 'rgba(26,18,30,0.96)');
  text(ctx, `${atk.name}  ⚔  ${def.name}`, x + 16, y + 22, { size: 16, bold: true, color: '#ffffff' });
  const hpAfter = Math.max(0, def.hp - fc.hpLoss);
  text(ctx, `Damage ${fc.dmg}`, x + 16, y + 48, { size: 19, bold: true, color: '#ffb0a0', font: 'Verdana, sans-serif' });
  text(ctx, `HP ${def.hp} → ${hpAfter}${fc.shielded ? `  (shield −${fc.shielded})` : ''}`, x + w - 16, y + 48, { size: 14, align: 'right', color: '#f3ead8', font: 'Verdana, sans-serif' });
  // hp swing bar
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  rr(ctx, x + 16, y + 62, w - 32, 10, 5); ctx.fill();
  ctx.fillStyle = '#c23b2e';
  rr(ctx, x + 16, y + 62, (w - 32) * Math.max(0, def.hp / def.maxHp), 10, 5); ctx.fill();
  ctx.fillStyle = '#57d977';
  if (hpAfter > 0) { rr(ctx, x + 16, y + 62, (w - 32) * (hpAfter / def.maxHp), 10, 5); ctx.fill(); }
  let ly = y + 88;
  if (fc.notes.length) {
    text(ctx, fc.notes.join(' · '), x + 16, ly, { size: 12.5, color: '#cbbd97', font: 'Verdana, sans-serif' });
    ly += 20;
  }
  if (fc.kills) text(ctx, '☠ Lethal blow', x + 16, ly, { size: 14.5, bold: true, color: '#ffd76a', font: 'Verdana, sans-serif' });
  else if (fc.counter) {
    text(ctx, `Counter: ${fc.counter.dmg} damage back${fc.counter.kills ? ' — and it would kill!' : ''}`, x + 16, ly, { size: 13.5, color: '#ff9a8a', font: 'Verdana, sans-serif' });
  } else text(ctx, 'No counterattack', x + 16, ly, { size: 13.5, color: '#8fe3a8', font: 'Verdana, sans-serif' });
  if (s.mode === 'ability' && atk.cls === 'archer') text(ctx, '+ poison 3/turn ×2', x + w - 16, y + 88, { size: 12.5, align: 'right', color: '#9be15d', font: 'Verdana, sans-serif' });
  if (s.mode === 'ability' && atk.cls === 'scout') text(ctx, '+ stun', x + w - 16, y + 88, { size: 12.5, align: 'right', color: '#ffd76a', font: 'Verdana, sans-serif' });
}

function drawBanner(ctx, s) {
  if (!s.banner || s.banner.t > 1.6) return;
  const k = s.banner.t;
  const alpha = k < 0.18 ? k / 0.18 : k > 1.25 ? Math.max(0, (1.6 - k) / 0.35) : 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  const cx = BOARD_X + (COLS * TILE) / 2, cy = BOARD_Y + (ROWS * TILE) / 2 - 30;
  const grad = ctx.createLinearGradient(cx - 330, 0, cx + 330, 0);
  grad.addColorStop(0, 'rgba(20,16,30,0)');
  grad.addColorStop(0.18, 'rgba(20,16,30,0.88)');
  grad.addColorStop(0.82, 'rgba(20,16,30,0.88)');
  grad.addColorStop(1, 'rgba(20,16,30,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(cx - 330, cy - 52, 660, 104);
  ctx.fillStyle = s.banner.color || '#ffd76a';
  ctx.fillRect(cx - 240, cy - 52, 480, 2);
  ctx.fillRect(cx - 240, cy + 50, 480, 2);
  text(ctx, s.banner.text, cx, cy - 14, { size: 40, bold: true, align: 'center', color: s.banner.color || '#ffd76a' });
  if (s.banner.sub) text(ctx, s.banner.sub, cx, cy + 24, { size: 16, align: 'center', color: '#e8dcc0', font: 'Verdana, sans-serif' });
  ctx.restore();
}

// ---------------------------------------------------------------- full-screen states

function backdrop(ctx, s, t, dim = 0.55) {
  // a painted battlefield behind menus: reuse the live board, darkened
  ctx.fillStyle = '#14101e';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  if (s.grid) {
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.translate(196, 6); // centre the board behind menus (it normally sits left of the panel)
    drawBoard(ctx, { ...s, selected: null, mode: 'idle', phase: 'menu', hover: null, help: true }, t);
    ctx.restore();
  }
  ctx.fillStyle = `rgba(10,8,18,${dim})`;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const vg = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, 240, VIEW_W / 2, VIEW_H / 2, 780);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

function drawTitle(ctx, s, t) {
  backdrop(ctx, s, t, 0.42);
  const cx = VIEW_W / 2;
  // lantern glow behind the title
  const glow = ctx.createRadialGradient(cx, 215, 20, cx, 215, 420);
  glow.addColorStop(0, 'rgba(255,190,80,0.30)');
  glow.addColorStop(1, 'rgba(255,190,80,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, VIEW_W, 560);

  text(ctx, '✦  THE LANTERN COMPANY PRESENTS  ✦', cx, 118, { size: 15, bold: true, align: 'center', color: '#cbbd97', font: 'Verdana, sans-serif' });
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur = 18; ctx.shadowOffsetY = 5;
  text(ctx, 'GRIDFALL', cx, 196, { size: 104, bold: true, align: 'center', color: '#ffd76a' });
  ctx.restore();
  text(ctx, 'T A C T I C S', cx, 258, { size: 34, bold: true, align: 'center', color: '#f3ead8' });
  ctx.fillStyle = '#e8b64c';
  ctx.fillRect(cx - 210, 284, 420, 2.5);
  text(ctx, 'Five heroes. Three battlefields. Every enemy plan drawn on the map —', cx, 314, { size: 18, align: 'center', color: '#e8dcc0' });
  text(ctx, 'read the red arrows, then break them.', cx, 340, { size: 18, align: 'center', color: '#e8dcc0' });

  // the company, lined up
  const heroes = s.units.filter((u) => u.side === 'hero');
  heroes.forEach((u, i) => {
    const hx = cx - 264 + i * 132;
    ctx.fillStyle = 'rgba(16,13,24,0.72)';
    ctx.beginPath(); ctx.ellipse(hx, 472, 52, 13, 0, 0, Math.PI * 2); ctx.fill();
    drawUnitSprite(ctx, u, hx, 470, 1.55, t + i * 0.4);
    text(ctx, u.name, hx, 498, { size: 17, bold: true, align: 'center', color: '#ffffff' });
    text(ctx, u.title, hx, 519, { size: 13, align: 'center', color: '#cbbd97', font: 'Verdana, sans-serif' });
  });

  button(ctx, s, 'start', cx - 150, 556, 300, 58, '⚔  Begin the Campaign', { primary: true, sub: 'Enter' });
  button(ctx, s, 'help', cx - 150, 628, 300, 44, 'How to Play', { sub: 'H' });
  text(ctx, 'Mouse + keyboard · sound on for the full effect (M mutes)', cx, 698, { size: 13, align: 'center', color: 'rgba(220,208,180,0.75)', font: 'Verdana, sans-serif' });
}

function drawIntro(ctx, s, t) {
  backdrop(ctx, s, t, 0.5);
  const w = 680, h = 380, x = (VIEW_W - w) / 2, y = (VIEW_H - h) / 2 - 16;
  panel(ctx, x, y, w, h, 'rgba(24,20,34,0.97)');
  text(ctx, s.mission.name, VIEW_W / 2, y + 52, { size: 31, bold: true, align: 'center', color: '#ffd76a' });
  ctx.fillStyle = '#e8b64c';
  ctx.fillRect(VIEW_W / 2 - 150, y + 78, 300, 2);
  wrapText(ctx, s.mission.intro, x + 56, y + 116, w - 112, 27, { size: 18, color: '#f3ead8' });
  rr(ctx, x + 56, y + 216, w - 112, 46, 10);
  ctx.fillStyle = 'rgba(232,182,76,0.14)'; ctx.fill();
  ctx.strokeStyle = 'rgba(232,182,76,0.5)'; ctx.stroke();
  text(ctx, `Objective: ${s.mission.objective}`, VIEW_W / 2, y + 240, { size: 16.5, bold: true, align: 'center', color: '#ffe9a8' });
  button(ctx, s, 'deploy', VIEW_W / 2 - 140, y + h - 84, 280, 54, 'Deploy  ▸', { primary: true, sub: 'Enter' });
}

function drawSummary(ctx, s, t) {
  backdrop(ctx, s, t, 0.52);
  const w = 760, h = 500, x = (VIEW_W - w) / 2, y = (VIEW_H - h) / 2;
  panel(ctx, x, y, w, h, 'rgba(24,20,34,0.97)');
  text(ctx, '✦  VICTORY  ✦', VIEW_W / 2, y + 54, { size: 44, bold: true, align: 'center', color: '#ffd76a' });
  text(ctx, `${s.mission.name} — cleared in ${s.round} rounds`, VIEW_W / 2, y + 94, { size: 17, align: 'center', color: '#e8dcc0' });

  const rows = [
    ['Foes defeated', s.stats.kills], ['Damage dealt', s.stats.dealt],
    ['Damage taken', s.stats.taken], ['Heroes standing', `${s.units.filter((u) => u.side === 'hero' && !u.dead).length} / 5`],
  ];
  rows.forEach(([label, val], i) => {
    const rx = x + 70 + (i % 2) * 330, ry = y + 138 + Math.floor(i / 2) * 58;
    rr(ctx, rx, ry, 290, 48, 10);
    ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.stroke();
    text(ctx, label, rx + 18, ry + 25, { size: 14.5, color: '#cbbd97', font: 'Verdana, sans-serif' });
    text(ctx, `${val}`, rx + 272, ry + 25, { size: 21, bold: true, align: 'right', color: '#ffffff', font: 'Verdana, sans-serif' });
  });

  text(ctx, 'The Company rests, mends, and chooses a blessing for the road ahead:', VIEW_W / 2, y + 288, { size: 16.5, align: 'center', color: '#f3ead8' });
  s.blessings.forEach((b, i) => {
    const bx = x + 44 + i * 232, by = y + 316;
    const hovered = s.mouse && s.mouse.x >= bx && s.mouse.x <= bx + 216 && s.mouse.y >= by && s.mouse.y <= by + 118;
    rr(ctx, bx, by, 216, 118, 12);
    const g = ctx.createLinearGradient(0, by, 0, by + 118);
    g.addColorStop(0, hovered ? '#4a3a5e' : '#372d4a');
    g.addColorStop(1, hovered ? '#37294a' : '#2a2138');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = hovered ? '#ffd76a' : 'rgba(232,182,76,0.55)';
    ctx.lineWidth = hovered ? 2.4 : 1.5; ctx.stroke();
    text(ctx, ['❤', '⚔', '➤'][i], bx + 108, by + 30, { size: 26, align: 'center', color: '#ffd76a', font: 'Verdana, sans-serif' });
    text(ctx, b.name.replace('Blessing of ', '').replace('the ', ''), bx + 108, by + 60, { size: 17, bold: true, align: 'center', color: '#ffffff' });
    wrapText(ctx, b.desc, bx + 108, by + 84, 184, 17, { size: 12.5, color: '#cbbd97', font: 'Verdana, sans-serif', align: 'center' });
    s.buttons.push({ id: 'blessing-' + i, x: bx, y: by, w: 216, h: 118 });
  });
  text(ctx, 'Click a blessing, or press 1 · 2 · 3', VIEW_W / 2, y + h - 26, { size: 13, align: 'center', color: '#9a8c6a', font: 'Verdana, sans-serif' });
}

function drawEnd(ctx, s, t) {
  backdrop(ctx, s, t, 0.58);
  const won = s.screen === 'campaign';
  const w = 700, h = 430, x = (VIEW_W - w) / 2, y = (VIEW_H - h) / 2;
  panel(ctx, x, y, w, h, 'rgba(24,20,34,0.97)');
  text(ctx, won ? '✦  THE VALLEY IS FREE  ✦' : 'THE LANTERN GOES OUT', VIEW_W / 2, y + 66, {
    size: won ? 40 : 38, bold: true, align: 'center', color: won ? '#ffd76a' : '#ff8a76',
  });
  const lines = won
    ? ['Vex falls, and the ash lifts from the valley like a held breath released.',
       'Five lanterns still burn on the throne hill. The Company marches home.']
    : ['The Ashen Court keeps the valley — this time.',
       'Read the red arrows, use the forest and the hills, and try again.'];
  lines.forEach((line, i) => text(ctx, line, VIEW_W / 2, y + 118 + i * 28, { size: 17.5, align: 'center', color: '#f3ead8' }));

  const rows = [
    ['Missions cleared', won ? '3 / 3' : `${s.missionIndex} / 3`],
    ['Foes defeated', s.stats.kills],
    ['Damage dealt', s.stats.dealt],
    ['Damage taken', s.stats.taken],
  ];
  rows.forEach(([label, val], i) => {
    const rx = x + 70 + (i % 2) * 300, ry = y + 196 + Math.floor(i / 2) * 56;
    rr(ctx, rx, ry, 260, 46, 10);
    ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.stroke();
    text(ctx, label, rx + 16, ry + 24, { size: 14, color: '#cbbd97', font: 'Verdana, sans-serif' });
    text(ctx, `${val}`, rx + 244, ry + 24, { size: 20, bold: true, align: 'right', color: '#ffffff', font: 'Verdana, sans-serif' });
  });

  if (won) {
    const heroes = s.units.filter((u) => u.side === 'hero');
    heroes.forEach((u, i) => {
      if (!u.dead) drawUnitSprite(ctx, u, VIEW_W / 2 - 176 + i * 88, y + h - 96, 0.95, t + i * 0.3);
    });
  }
  button(ctx, s, 'restart', VIEW_W / 2 - 150, y + h - 72, 300, 52, won ? 'Play Again' : 'Try Again', { primary: true, sub: 'Enter' });
}

function drawHelp(ctx, s) {
  ctx.fillStyle = 'rgba(8,6,14,0.72)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const w = 860, h = 600, x = (VIEW_W - w) / 2, y = (VIEW_H - h) / 2;
  panel(ctx, x, y, w, h, 'rgba(24,20,34,0.98)');
  text(ctx, 'How to Play', VIEW_W / 2, y + 46, { size: 34, bold: true, align: 'center', color: '#ffd76a' });

  const left = [
    ['Your turn', 'Click a hero (or Tab / 1–5). Blue tiles are movement — forest and hills cost 2, rivers cannot be crossed. Red dots show where they could strike from. Click a tile to move; U undoes the move.'],
    ['Attacking', 'After moving, Attack (Space) or the hero\'s ability (Q). Hover a target for the exact damage forecast, including cover, flanking (+2 beside an ally), high ground (+1) and the counterattack. Damage is deterministic — the forecast is the truth.'],
    ['Enemy intent', 'Dashed red arrows are the enemy plan: who each foe will strike, poison (☠) or mend (✚) on their turn. Move the target, stun the attacker, or kill it first — the arrows update live.'],
  ];
  const right = [
    ['Terrain', 'Forest −2 damage taken · Ruins −1 · Hill −1 taken, +1 dealt, +1 range for bows and spells. Positioning is armour.'],
    ['The Company', 'Bram shields the line · Wren poisons from range 2–3 · Ilsa\'s Emberfall burns a cross · Noor mends 10 HP and cleanses · Kip moves 6 and stuns.'],
    ['Winning', 'Rout every foe across three missions. Between missions the Company heals and picks a blessing. If all five fall, the lantern goes out.'],
  ];
  const column = (items, cx) => {
    let cy = y + 92;
    for (const [head, body] of items) {
      text(ctx, head, cx, cy, { size: 17, bold: true, color: '#ffe9a8' });
      cy = wrapText(ctx, body, cx, cy + 24, 368, 20, { size: 14, color: '#e8dcc0', font: 'Verdana, sans-serif' });
      cy += 18;
    }
  };
  column(left, x + 44);
  column(right, x + 452);

  text(ctx, 'Keys:  Tab cycle hero · Arrows/WASD cursor · Enter confirm · Space attack · Q ability · W wait · U undo · E end turn · H help · M mute · Esc cancel',
    VIEW_W / 2, y + h - 66, { size: 13.5, align: 'center', color: '#cbbd97', font: 'Verdana, sans-serif' });
  button(ctx, s, 'closehelp', VIEW_W / 2 - 110, y + h - 52, 220, 40, 'Close', { primary: true, sub: 'Esc / H' });
}

// ---------------------------------------------------------------- entry point

export function drawScene(ctx, s, t) {
  s.buttons = [];
  // page backdrop: deep indigo with a faint starfield of embers
  const bg = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  bg.addColorStop(0, '#1d1830');
  bg.addColorStop(0.55, '#171226');
  bg.addColorStop(1, '#100c1c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.fillStyle = 'rgba(255,205,120,0.5)';
  for (let i = 0; i < 46; i++) {
    const ex = hash(i, 3, 1) * VIEW_W;
    const ey = (hash(i, 7, 2) * VIEW_H + t * (4 + hash(i, 9, 3) * 9)) % VIEW_H;
    ctx.globalAlpha = 0.10 + hash(i, 5, 4) * 0.30;
    ctx.beginPath(); ctx.arc(ex, ey, 1.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.save();
  if (s.shake > 0) {
    const m = s.shake * 7;
    ctx.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m);
  }

  if (s.screen === 'title') drawTitle(ctx, s, t);
  else if (s.screen === 'intro') { drawTopBar(ctx, s, t); drawIntro(ctx, s, t); }
  else if (s.screen === 'summary') drawSummary(ctx, s, t);
  else if (s.screen === 'campaign' || s.screen === 'defeat') drawEnd(ctx, s, t);
  else {
    drawBoard(ctx, s, t);
    drawTopBar(ctx, s, t);
    drawPanel(ctx, s, t);
    drawForecast(ctx, s);
    drawBanner(ctx, s);
  }
  ctx.restore();

  if (s.help) drawHelp(ctx, s);
}

export { TERRAIN, unitAt, manhattan };
