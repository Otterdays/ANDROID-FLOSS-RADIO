/** Body language: turns what somebody is doing and feeling into how they stand. */
import type { Folk, Village } from './brain';
import { Face, rest, type Pose } from './people';

const ease = (a: number, b: number, k: number) => a + (b - a) * Math.min(1, k);
const LIMBS = ['la', 'ra', 'lo', 'ro', 'le', 're', 'll', 'rl', 'lk', 'rk', 'head', 'nod', 'up', 'low', 'flap', 'lean'] as const;

/** One step of a walk: straight leg down, the other bending as it swings through, arms against the legs. */
function walk(p: Pose, step: number, stride: number) {
  const [s, c] = [Math.sin(step), Math.cos(step)];
  [p.ll, p.rl] = [s * stride, -s * stride];
  // The leg coming forward is the one that bends.
  [p.lk, p.rk] = [Math.max(0, -c) * stride * 1.5, Math.max(0, c) * stride * 1.5];
  [p.la, p.ra] = [-s * stride * 0.85, s * stride * 0.85];
  [p.le, p.re] = [0.15 + Math.max(0, s) * 0.35, 0.15 + Math.max(0, -s) * 0.35];
  p.nod = Math.cos(step * 2) * 0.02;
}

/** Dances, each on the beat. Moves change every sixteen beats. */
function groove(p: Pose, beat: number, who: number, t: number) {
  const left = beat % 2 === 0;
  const s = left ? 1 : -1;
  p.head = s * 0.3;
  switch ((who + Math.floor(beat / 16)) % 5) {
    case 0: // hands in the air
      [p.lo, p.ro, p.le, p.re, p.low, p.ll, p.rl] = [2.5 + s * 0.35, 2.5 - s * 0.35, 0.3, 0.3, left ? 1.6 : 0, 0, 0];
      break;
    case 1: // side step and clap
      [p.la, p.ra, p.lo, p.ro, p.le, p.re] = left ? [-1.2, -1.2, -0.3, -0.3, 0.7, 0.7] : [-0.9, -0.9, 0.7, 0.7, 0.4, 0.4];
      [p.low, p.lk] = [left ? 1.4 : 0, left ? 0 : 0.9];
      break;
    case 2: // high kicks
      if (left) [p.ll, p.rl] = [-1.1, 0.05];
      else [p.ll, p.rl] = [0.05, -1.1];
      [p.lo, p.ro, p.le, p.re, p.up] = [1.35, 1.35, 0.2, 0.2, 1.2];
      break;
    case 3: // the twist
      [p.la, p.ra, p.le, p.re, p.low, p.ll, p.rl] = [-0.5 - s * 0.6, -0.5 + s * 0.6, 1.3, 1.3, 1.8, -s * 0.35, s * 0.35];
      break;
    default: // jumping about
      [p.lo, p.ro, p.le, p.re] = [1.9 + s * 0.8, 1.9 - s * 0.8, 0.5, 0.5];
      p.up = Math.abs(Math.sin(t * 8)) * 2.4;
      [p.lk, p.rk] = [left ? 1.1 : 0, left ? 0 : 1.1];
  }
}

/** How arms are held for what they carry. */
function carry(p: Pose, f: Folk, t: number) {
  const sip = Math.max(0, Math.sin(t * 0.7 + f.seed)) ** 6;
  switch (f.held) {
    case 'gift': case 'book': case 'accordion': [p.la, p.ra, p.lo, p.ro, p.le, p.re] = [-0.55, -0.55, 0.05, 0.05, 0.9, 0.9]; break;
    case 'mug': [p.ra, p.ro, p.re] = [-0.25 - sip * 0.7, 0.06, 1.1 + sip * 0.9]; break;
    case 'lantern': case 'letter': [p.ra, p.ro, p.re] = [-0.25, 0.08, 0.6]; break;
    case 'cane': [p.ra, p.ro, p.re] = [-0.22, 0.08, 0.05]; break; // nearly straight, so the tip reaches the snow
    case 'shovel': [p.ra, p.re] = [-0.4, 0.5]; break;
  }
}

/** Everyone's body as it was a moment ago, because nobody snaps from one position to the next. */
const bodies = new WeakMap<Folk, Pose>();

export function embody(f: Folk, v: Village, dt: number, wind: number): { pose: Pose; face: Face } {
  const { t } = v;
  const p = rest();
  const { beat, music } = v.out;
  const me = f.seed;
  const for_ = t - f.since;
  const glad = f.mood;
  // Breathing shows in the arms and head. Never in the knees: the smallest crouch bends them a lot.
  const breath = Math.sin(t * 1.6 + me);
  p.la = p.ra = breath * 0.03;
  p.lo = p.ro = 0.05 + breath * 0.025;
  p.le = p.re = 0.07;
  p.nod = breath * 0.012;
  p.flap = wind * (0.6 + 0.4 * Math.sin(t * 5 + me)) + Math.min(1, f.speed / 18) * 0.6;
  // Shoulders sink when things go badly
  p.lean = glad < 0 ? -glad * 0.07 : 0;
  if (glad < -0.2) p.nod = 0.08;
  // Shivering
  const cold = f.need.warm < 0.25 && f.speed < 1 ? Math.sin(t * 38 + me) * 0.05 : 0;
  let speed = 13;
  switch (f.doing) {
    case 'walk': {
      const run = Math.max(0, Math.min(1, (f.speed - 11) / 9));
      walk(p, f.step, Math.min(0.68, 0.3 + f.speed * 0.018 + run * 0.1));
      p.lean += run * 0.18 + (f.age === 'old' ? 0.07 : 0);
      if (run > 0) {
        [p.le, p.re] = [p.le + run * 1.1, p.re + run * 1.1];
        [p.lk, p.rk] = [p.lk * (1 + run * 0.4), p.rk * (1 + run * 0.4)];
        p.up = Math.abs(Math.cos(f.step)) * run * 1.2; // both feet off the ground
      }
      if (glad > 0.65 && f.age === 'child') p.up += Math.abs(Math.sin(f.step)) * 1.6; // skipping
      speed = 20;
      break;
    }
    case 'skate': {
      const push = Math.sin(t * 3.1 + me);
      const k = Math.min(1, f.speed / 10);
      [p.ll, p.rl, p.lk, p.rk] = [Math.max(0, push) * 0.8 * k, Math.max(0, -push) * 0.8 * k, Math.max(0, push) * 0.5, Math.max(0, -push) * 0.5];
      [p.la, p.ra, p.lo, p.ro, p.le, p.re, p.low] = [push * 0.6 * k, -push * 0.6 * k, 0.6, 0.6, 0.5, 0.5, 0.5];
      p.lean = 0.16 * k;
      break;
    }
    case 'spin': [p.lo, p.ro, p.le, p.re, p.rl, p.rk] = [1.5, 1.5, 0.4, 0.4, -0.9, 1.5]; break;
    case 'dance': groove(p, beat, me, t); break;
    case 'sing': [p.head, p.nod, p.lo, p.ro] = [Math.sin(t * 1.4) * 0.25, -0.08, 0.14 + Math.sin(t * 2.8) * 0.09, 0.14 + Math.sin(t * 2.8) * 0.09]; break;
    case 'play': { const k = Math.sin(t * 2.6); [p.lean, p.head] = [Math.abs(k) * 0.06, k * 0.3]; break; }
    case 'serve': [p.la, p.ra, p.le, p.re, p.head] = f.job === 'santa' ? [-0.3, 0, 1.2, 0.2, Math.sin(t * 0.7) * 0.3] : [-0.7 + Math.sin(t * 3) * 0.25, -0.7 - Math.sin(t * 3) * 0.25, 0.8, 0.8, Math.sin(t * 0.9) * 0.4]; break;
    case 'build': { const k = Math.sin(t * 4 + me); [p.la, p.ra, p.le, p.re, p.low, p.lean] = [-1.2 + k * 0.35, -1.2 - k * 0.35, 0.5, 0.5, 1.4 + Math.sin(t * 1.1 + me) * 1.4, 0.18]; break; }
    case 'sit': // up on the seat; children's feet swing
      [p.sit, p.up, p.head, p.lk, p.la, p.ra, p.le, p.re] = [true, f.age === 'child' ? 5 : 3, Math.sin(t * 0.6 + me) * 0.4, Math.sin(t * 2 + me) * (f.age === 'child' ? 0.3 : 0.05), -0.45, -0.45, 0.75, 0.75];
      p.rk = f.age === 'child' ? -p.lk : p.lk;
      break;
    case 'warm': { const k = Math.sin(t * 9) * (Math.sin(t * 0.5 + me) > 0 ? 0.16 : 0); [p.la, p.ra, p.lo, p.ro, p.le, p.re, p.lean] = [-1.15, -1.15, -0.08, -0.08, 0.35 + k, 0.35 - k, 0.08]; break; }
    case 'talk':
      if (f.speaks > t) [p.ra, p.ro, p.re, p.la, p.le] = [-0.5 + Math.sin(t * 2.3 + me) * 0.3, 0.3, 1 + Math.sin(t * 4.1) * 0.45, -0.2 + Math.sin(t * 1.7) * 0.2, 0.5 + Math.sin(t * 3.3) * 0.3];
      else p.nod += Math.max(0, Math.sin(t * 4 + me)) * 0.2;
      break;
    case 'scoop': if (for_ < 0.6) [p.la, p.ra, p.nod, p.low, p.lean] = [-1.1, -1.1, 0.4, 4.8, 0.5]; else [p.la, p.ra, p.le, p.re] = [-0.8, -0.8, 1.2 + Math.sin(t * 20) * 0.2, 1.2]; break;
    case 'throw':
      if (for_ < 0.35) [p.ra, p.re, p.la, p.rl, p.low, p.lean] = [1.3, 1.4, -1, 0.5, 1, -0.2];
      else [p.ra, p.re, p.la, p.ll, p.rl, p.lean] = [-1.7, 0, 0.6, -0.5, 0.4, 0.35];
      speed = 24;
      break;
    case 'duck': [p.low, p.lean, p.la, p.ra, p.le, p.re, p.nod] = [5.5, 0.5, -1.9, -1.9, 1.2, 1.2, 0.5]; speed = 24; break;
    case 'down': // sat down hard on the ice
      [p.sit, p.up, p.lk, p.rk] = [true, -4, -1.4, -1.2]; // flat on the ground, legs out in front
      [p.la, p.ra, p.lo, p.ro, p.lean, p.ll, p.rl, p.head] = [0.7, 0.7, 0.4, 0.4, -0.25, -0.15, -0.08, Math.sin(t * 6) * 0.35];
      if (f.stun < 0.6) [p.lean, p.la, p.ra] = [0.5, 0.2, 0.2];
      break;
    case 'shovel': { const k = Math.sin(t * 2.2 + me); [p.ra, p.la, p.re, p.le, p.nod, p.low, p.ll, p.lean] = [-0.5 + k * 0.5, -0.8 + k * 0.4, 0.4 - k * 0.3, 0.7, 0.2, 2.2 - k * 1.8, -0.3, 0.25 - k * 0.2]; break; }
    case 'knock': [p.ra, p.re] = [-1.2, 0.9 + (Math.sin(t * 16) > 0 ? 0.5 : 0)]; break;
    case 'give': [p.la, p.ra, p.le, p.re, p.lean] = [-1.35, -1.35, 0.15, 0.15, 0.15]; break;
    case 'cheer': [p.up, p.lo, p.ro, p.le, p.re] = [Math.abs(Math.sin(t * 6 + me)) * 2.6, 2.5, 2.5, 0.3 + Math.sin(t * 9) * 0.3, 0.3 - Math.sin(t * 9) * 0.3]; break;
    case 'look': {
      const k = Math.floor(t / 4 + me) % 4;
      if (k === 0) p.head = Math.sin(t * 1.3 + me) * 0.8;
      if (k === 1) p.nod = -0.3;
      if (k === 2 && f.need.warm < 0.7) [p.la, p.ra, p.lo, p.ro, p.le, p.re] = [-0.7, -0.7, -0.3, -0.3, 1.2 + Math.sin(t * 15) * 0.18, 1.2 - Math.sin(t * 15) * 0.18];
      break;
    }
    case 'kick': [p.ll, p.la, p.ra, p.lean] = [for_ < 0.4 ? 0.7 : -1.4, 0.6, -0.6, for_ < 0.4 ? 0.1 : -0.25]; speed = 26; break;
    case 'crouch': [p.low, p.lean, p.la, p.ra, p.re] = [4.4, 0.35, -0.8, -1 + Math.sin(t * 5) * 0.2, 0.2]; break;
    case 'ride': [p.sit, p.up, p.lk, p.rk, p.la, p.ra, p.le, p.re] = [true, -1.6, -1.25, -1.25, -0.7, -0.7, 0.2, 0.2]; break;
    case 'wait': p.head = Math.sin(t * 0.9 + me) * 0.3; if (f.need.warm < 0.5) p.up = Math.max(0, Math.sin(t * 5 + me)) * 0.8; break;
    case 'leap': [p.up, p.lo, p.ro, p.le, p.re, p.lean] = [Math.sin(Math.min(1, for_ / 0.5) * Math.PI) * 5, 1.4, 1.4, 0.6, 0.6, -0.15]; speed = 24; break;
    default: if (music && f.musical > 0.5) [p.nod, p.head] = [beat % 2 ? 0.12 : -0.02, beat % 4 < 2 ? 0.15 : -0.15]; // nodding along
  }
  if (f.held && !['dance', 'throw', 'scoop', 'give', 'knock', 'shovel', 'cheer', 'leap', 'down'].includes(f.doing)) carry(p, f, t);
  if (f.held === 'shovel' && f.doing === 'walk') carry(p, f, t);
  if (f.waves > t && f.held !== 'gift' && f.held !== 'accordion') [p.lo, p.la, p.le] = [2.3 + Math.sin(t * 9 + me) * 0.25, 0, 0.5 + Math.sin(t * 9 + me) * 0.5];
  if (f.laughs > t) {
    const ha = Math.abs(Math.sin(t * 13));
    [p.nod, p.lean, p.lo, p.ro] = [-0.25 + ha * 0.12, p.lean - 0.06, p.lo + ha * 0.12, p.ro + ha * 0.12];
  }
  p.lo += cold;
  p.ro -= cold;
  // Heads turn to whatever has caught their eye
  if (f.eye.until > t && f.doing !== 'down' && f.doing !== 'spin') {
    let to = Math.atan2(f.eye.x - f.x, Math.max(4, f.eye.z - f.z)) - f.yaw;
    to = Math.atan2(Math.sin(to), Math.cos(to));
    if (Math.abs(to) < 1.9) p.head = Math.max(-1.15, Math.min(1.15, to));
    if (f.eye.up) p.nod = -0.5;
  }
  const poked = t - f.poked;
  if (poked < 1.05) {
    // Crouch, leap, land
    [p.la, p.ra, p.lo, p.ro, p.le, p.re, p.ll, p.rl, p.lk, p.rk, p.up, p.lean, p.sit] = [0, 0, 0.2, 0.2, 0.3, 0.3, 0, 0, 0, 0, 0, 0, false];
    if (poked < 0.16) p.low = 4;
    else if (poked < 0.86) [p.up, p.lo, p.ro, p.le, p.re, p.lk, p.rk, p.low] = [Math.sin(((poked - 0.16) / 0.7) * Math.PI) * 13, 2.7, 2.7, 0, 0, 0.9, 0.9, 0];
    else p.low = 3.4;
    speed = 26;
  }
  let now = bodies.get(f);
  if (!now) bodies.set(f, (now = p));
  const k = dt ? 1 - Math.exp(-dt * speed) : 1;
  for (const key of LIMBS) now[key] = ease(now[key], p[key], k);
  now.sit = p.sit;

  const off = (me * 1.37) % 9;
  let face = glad > 0.45 ? Face.smile : glad < -0.4 ? Face.cross : Face.calm;
  if (f.bubble?.icon === 'cross') face = Face.cross;
  if (f.laughs > t || ['cheer', 'dance', 'ride', 'spin'].includes(f.doing)) face = Face.smile;
  if ((t + off) % (2.8 + (off % 2)) < 0.13) face = Face.blink;
  if ((f.speaks > t && Math.sin(t * 13 + me) > -0.1) || (f.doing === 'sing' && Math.sin(t * 5 + (me % 2)) > -0.1) || (poked > 0.1 && poked < 0.9) || f.doing === 'leap' || (f.doing === 'down' && f.stun > 2.8)) face = Face.talk;
  return { pose: now, face };
}
