// Gridfall Tactics — synthesized sound. No audio files: every effect is a few oscillators
// and filtered noise, and a slow two-oscillator pad hums underneath the battle.

let ctx = null;
let muted = false;
let padNodes = null;

export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch { ctx = null; }
  return ctx;
}

export function toggleMute() {
  muted = !muted;
  if (padNodes) padNodes.gain.gain.value = muted ? 0 : 0.035;
  return muted;
}
export const isMuted = () => muted;

function tone(freq, dur, { type = 'sine', vol = 0.16, slide = 0, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noise(dur, { vol = 0.14, freq = 1200, delay = 0, q = 0.8 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start(t0);
}

export const sfx = {
  select: () => tone(660, 0.09, { type: 'triangle', vol: 0.08 }),
  step: () => noise(0.07, { vol: 0.05, freq: 500 }),
  sword: () => { noise(0.16, { vol: 0.16, freq: 2600, q: 2 }); tone(190, 0.14, { type: 'square', vol: 0.06, slide: -90 }); },
  bow: () => { noise(0.2, { vol: 0.1, freq: 3400, q: 3 }); tone(880, 0.18, { type: 'sine', vol: 0.05, slide: -420 }); },
  fire: () => { noise(0.45, { vol: 0.2, freq: 700, q: 0.5 }); tone(120, 0.4, { type: 'sawtooth', vol: 0.07, slide: -60 }); },
  magic: () => { tone(523, 0.22, { type: 'triangle', vol: 0.1 }); tone(784, 0.28, { type: 'triangle', vol: 0.09, delay: 0.07 }); },
  heal: () => { tone(587, 0.3, { type: 'sine', vol: 0.1 }); tone(880, 0.4, { type: 'sine', vol: 0.09, delay: 0.1 }); tone(1175, 0.45, { type: 'sine', vol: 0.06, delay: 0.2 }); },
  shield: () => tone(330, 0.25, { type: 'triangle', vol: 0.12, slide: 160 }),
  hurt: () => tone(160, 0.16, { type: 'square', vol: 0.08, slide: -70 }),
  poison: () => tone(420, 0.3, { type: 'sine', vol: 0.08, slide: -260 }),
  stun: () => { tone(980, 0.12, { type: 'square', vol: 0.06 }); tone(740, 0.16, { type: 'square', vol: 0.06, delay: 0.1 }); },
  death: () => { tone(220, 0.5, { type: 'triangle', vol: 0.13, slide: -160 }); noise(0.3, { vol: 0.08, freq: 400 }); },
  denied: () => tone(180, 0.14, { type: 'square', vol: 0.07 }),
  turn: () => { tone(440, 0.16, { type: 'triangle', vol: 0.09 }); tone(587, 0.22, { type: 'triangle', vol: 0.09, delay: 0.1 }); },
  enemyTurn: () => { tone(233, 0.3, { type: 'sawtooth', vol: 0.06 }); tone(220, 0.36, { type: 'sawtooth', vol: 0.06, delay: 0.14 }); },
  victory: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.42, { type: 'triangle', vol: 0.12, delay: i * 0.13 })),
  defeat: () => [392, 330, 262, 196].forEach((f, i) => tone(f, 0.5, { type: 'triangle', vol: 0.11, delay: i * 0.17 })),
};

// A quiet D-minor pad: two detuned triangles through a slow filter sweep.
export function startPad() {
  if (!ctx || padNodes) return;
  const gain = ctx.createGain();
  gain.gain.value = muted ? 0 : 0.035;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 620;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 240;
  lfo.connect(lfoGain).connect(filter.frequency);
  const oscs = [146.83, 220, 293.66].map((f, i) => {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    o.detune.value = i * 4 - 4;
    o.connect(filter);
    o.start();
    return o;
  });
  filter.connect(gain).connect(ctx.destination);
  lfo.start();
  padNodes = { gain, oscs, lfo };
}
