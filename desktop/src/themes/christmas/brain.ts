/**
 * The villagers' minds. Nobody follows a script: each has needs that run down, a character, friends and
 * a memory, and keeps choosing what to do next from what the village offers at that moment. Fights,
 * friendships, news and rescues come out of that. Nothing here draws, so it also runs without a window.
 */
import type { Held, Look } from './people';
import { random } from './voxel';

export const NEEDS = ['warm', 'fed', 'rested', 'company', 'fun', 'useful'] as const;
export type Need = (typeof NEEDS)[number];
export type Icon = 'heart' | 'note' | 'mug' | 'gift' | 'snow' | 'what' | 'wow' | 'dots' | 'laugh' | 'cross' | 'sleep' | 'santa' | 'train' | 'snowman' | 'house' | 'letter' | 'fire' | 'skate' | 'star' | 'dog';
type Job = 'cocoa' | 'toys' | 'santa' | 'music' | 'post' | 'shovel';
type Kind =
  | 'stroll' | 'skate' | 'tree' | 'sing' | 'cocoa' | 'toys' | 'santa' | 'build' | 'topple' | 'sit' | 'fire' | 'home'
  | 'seek' | 'talk' | 'snow' | 'tag' | 'give' | 'work' | 'help' | 'pet' | 'sled' | 'pull';
export type Doing = 'stand' | 'walk' | 'skate' | 'spin' | 'dance' | 'sing' | 'play' | 'serve' | 'build' | 'sit' | 'warm' | 'talk' | 'scoop' | 'throw' | 'duck' | 'down' | 'shovel' | 'knock' | 'give' | 'cheer' | 'look' | 'kick' | 'crouch' | 'ride' | 'wait' | 'leap';

export interface Slot { x: number; z: number; yaw: number; by: Folk | null }
export interface Place { kind: 'pond' | 'tree' | 'choir' | 'cocoa' | 'toys' | 'santa' | 'snowman' | 'bench' | 'fire'; x: number; z: number; slots: Slot[]; /** Behind the counter. */ post?: Slot; /** How far a snowman is. */ built: number; since: number }
export interface Door { x: number; z: number; open: number }
export interface Block { x: number; z: number; w: number; d: number; round?: boolean }
export interface Ball { x: number; y: number; z: number; vx: number; vy: number; vz: number; from: Folk | null; at: Folk | null }
/** `about` is who did it, `team` everyone who had a hand in it. */
interface News { id: number; icon: Icon; text: string; about: Folk | null; team: Folk[]; bad: number; born: number }
export interface Memory { t: number; text: string }
interface Chat { x: number; z: number; people: Folk[]; speaker: number; next: number; until: number }
interface Game { it: Folk; players: Folk[]; until: number; safe: number }
interface Task { kind: Kind; why: Need | 'whim'; stage: number; until: number; place?: Place; slot?: Slot; who?: Folk; door?: Door; beast?: Beast; x: number; z: number; }

export interface Folk {
  id: number; seed: number; name: string; family: string; look: Look; age: 'child' | 'grown' | 'old'; job: Job | null; home: number;
  /** Character, each 0 to 1. */
  playful: number; social: number; curious: number; naughty: number; kind: number; musical: number;
  need: Record<Need, number>;
  /** -1 miserable to 1 delighted. */
  mood: number;
  likes: Map<number, number>;
  memories: Memory[];
  knows: Set<number>;
  x: number; z: number; vx: number; vz: number; yaw: number; face: number; // `face`: the way they want to look
  doing: Doing; since: number; step: number; speed: number;
  held: Held | null; cup: number; present: Folk | null;
  away: boolean;
  task: Task | null; chat: Chat | null; game: Game | null;
  stun: number;
  /** Looking at a point, and until when. */
  eye: { x: number; z: number; up: boolean; until: number };
  waves: number; laughs: number; speaks: number; poked: number;
  bubble: { icon: Icon; until: number } | null;
  think: number;
  path: number[]; goal: { x: number; z: number } | null; stuck: number; far: number; fails: number;
  last: Partial<Record<Kind, number>>;
  greeted: Map<number, number>;
}

export interface Beast { kind: 'dog' | 'cat' | 'fox'; name: string; seed: number; x: number; z: number; yaw: number; step: number; sit: boolean; owner: Folk | null; tx: number; tz: number; until: number; away: boolean; poked: number; happy: number }

const FIRST = 'Ada Bram Clara Dov Elsie Finn Greta Hugo Ines Jonas Kaia Leo Mina Nils Olive Pim Quinn Rosa Sven Tilda Uma Viktor Wren Xavi Yara Zeke Amos Birdie Caspar Dot Emil Freya Gus Hattie Ivo June Klaus Lotte Milo Nora Otto Pearl Rafi Sunny Tove Ulla Vera Walt Anouk Basil Cleo Dagny Ezra Fern Gideon Hilde Iris Joss Kit Linus Mabel Ned Odette Percy Ruth Silas Thea Umi Vito Willa Yusuf Zora Arlo Bea Cyrus Della Enzo Flora Gwen Hal Ida Jude Kofi Lena Magnus Nell Oren Posy Remy Saga Teo Ursa Vince Winnie Yael Ansel Bodil Cato Dina Eskil Faye Gil Hedda Idris Juno Kasper Liv Moss Nadia Orla Pavel Rune Sadie Tomas'.split(' ');
const FAMILY = 'Frost Pine Holly Winter Candle Berry Bell Garland Hearth Snow Lantern Clove Juniper Maple Robin Sleigh Tinsel Nutmeg Birch Hollis Ember Fields Rivers Cooper Baker Miller Weaver Hill Marsh Stone'.split(' ');
const DOGS = 'Biscuit Pepper Waffles Moose Pickle Truffle Bramble Scout Cocoa Ziggy'.split(' ');

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const near = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const FRONT = 66; // nobody walks on the railway
const CELL = 5;

/** What an hour of something does, a second at a time. */
const GIVES: Partial<Record<Kind, Partial<Record<Need, number>>>> = {
  skate: { fun: 0.05, warm: -0.003 }, tree: { fun: 0.02, rested: 0.004, company: 0.008 }, sing: { fun: 0.03, company: 0.03, useful: 0.012 },
  build: { fun: 0.03, useful: 0.035, company: 0.01 }, sit: { rested: 0.05 }, fire: { warm: 0.075, company: 0.012, rested: 0.01 },
  home: { rested: 0.05, warm: 0.07, fed: 0.06, company: 0.01 }, snow: { fun: 0.05, company: 0.01 }, tag: { fun: 0.06, company: 0.03 },
  work: { useful: 0.045, rested: -0.002 }, stroll: { fun: 0.006, rested: -0.001 }, sled: { fun: 0.06, company: 0.03 }, pull: { useful: 0.03, company: 0.03 }, santa: { fun: 0.03 }, pet: { fun: 0.05, company: 0.03 },
};
/** What to expect of it when choosing. */
const HOPES: Record<Exclude<Kind, 'talk' | 'pull' | 'help'>, Partial<Record<Need, number>>> = {
  stroll: { fun: 0.12 }, skate: { fun: 0.9 }, tree: { fun: 0.35, company: 0.15 }, sing: { fun: 0.5, company: 0.5, useful: 0.2 }, cocoa: { fed: 0.95, warm: 0.5 }, toys: { useful: 0.75, fun: 0.1 },
  santa: { fun: 0.8 }, build: { fun: 0.5, useful: 0.6 }, topple: { fun: 0.5 }, sit: { rested: 0.75 }, fire: { warm: 1, company: 0.2 }, home: { rested: 0.95, warm: 0.7, fed: 0.6 }, seek: { company: 1 },
  snow: { fun: 0.85, company: 0.1 }, tag: { fun: 0.85, company: 0.4 }, give: { useful: 1, company: 0.4 }, work: { useful: 1.3 }, pet: { fun: 0.5, company: 0.4 }, sled: { fun: 0.8, company: 0.3 },
};

export interface Setting { W: number; places: Place[]; doors: Door[]; blocks: Block[]; seed?: number; count: number }
export interface Outside { music: boolean; beat: number; song: string; train: number | null; flight: number | null; mouse: { x: number; z: number } | null }
export type Saved = { [id: number]: { l: [number, number][]; m: string[] } };

export class Village {
  t = 0;
  folk: Folk[] = [];
  beasts: Beast[] = [];
  balls: Ball[] = [];
  news: News[] = [];
  chats: Chat[] = [];
  games: Game[] = [];
  out: Outside = { music: false, beat: 0, song: '', train: null, flight: null, mouse: null };
  /** Snow bursts for the painter to draw. */
  splats: { x: number; y: number; z: number; big: boolean }[] = [];
  counts: Record<string, number> = {};
  readonly W: number;
  readonly places: Place[];
  readonly doors: Door[];
  #r: () => number;
  #cols: number;
  #rows: number;
  #shut: Uint8Array;
  #paths = 0; // left this tick
  #near = new Map<number, Folk[]>();

  constructor(s: Setting, saved: Saved = {}) {
    [this.W, this.places, this.doors] = [s.W, s.places, s.doors];
    this.#r = random(s.seed ?? 99);
    this.#cols = Math.ceil(s.W / CELL) + 1;
    this.#rows = Math.ceil(FRONT / CELL) + 1;
    this.#shut = new Uint8Array(this.#cols * this.#rows);
    for (let c = 0; c < this.#cols; c++)
      for (let r = 0; r < this.#rows; r++) {
        const [x, z] = [c * CELL, r * CELL];
        const hit = s.blocks.some((b) => (b.round ? ((x - b.x) / (b.w / 2 + 2)) ** 2 + ((z - b.z) / (b.d / 2 + 2)) ** 2 < 1 : Math.abs(x - b.x) < b.w / 2 + 2 && Math.abs(z - b.z) < b.d / 2 + 2));
        if (hit || r < 2) this.#shut[r * this.#cols + c] = 1;
      }
    this.#settle(s.count, saved);
  }

  #settle(count: number, saved: Saved) {
    const r = random(4242); // the same neighbours every time
    // Enough hands to keep every stall open
    const stalls = this.places.flatMap((p) => (p.kind === 'cocoa' || p.kind === 'toys' ? [p.kind] : []));
    const jobs: Job[] = ['santa', ...stalls, 'music', 'post', ...stalls, 'shovel', 'post', ...stalls, 'music', 'shovel'];
    let house = 0, left = 0, family = '', grownups = 0;
    for (let i = 0; i < count; i++) {
      if (!left) {
        left = i === 0 ? 1 : 2 + Math.floor(r() * 3);
        family = i === 0 ? 'Claus' : FAMILY[house % FAMILY.length];
        grownups = 0;
        house++;
      }
      const age = i === 0 || grownups < 1 ? (r() < 0.2 ? 'old' : 'grown') : r() < 0.62 ? 'child' : r() < 0.25 ? 'old' : 'grown';
      if (age !== 'child') grownups++;
      left--;
      const job = i === 0 ? 'santa' : age === 'child' ? null : (jobs[(jobs.indexOf('santa') + 1 + this.folk.filter((f) => f.job && f.job !== 'santa').length)] ?? null);
      const look: Look = { kid: age === 'child', old: age === 'old' };
      if (i === 0) Object.assign(look, { santa: true, beard: true, old: false });
      if (job === 'toys') look.elf = look.apron = true;
      if (job === 'cocoa') [look.hat, look.apron] = ['chef', true];
      if (job === 'music') [look.hat, look.beard] = ['flat', true];
      if (job === 'post') [look.hat, look.coat] = ['flat', '#2b5fa8'];
      const f: Folk = {
        id: i, seed: i + 1, name: i === 0 ? 'Santa' : FIRST[(i * 37) % FIRST.length], family, look, age, job, home: house % Math.max(1, this.doors.length),
        playful: clamp((age === 'child' ? 0.45 : age === 'old' ? 0 : 0.15) + r() * 0.65), social: 0.2 + r() * 0.8, curious: 0.1 + r() * 0.9, naughty: r() ** 2, kind: 0.15 + r() * 0.85, musical: r(),
        need: { warm: 0, fed: 0, rested: 0, company: 0, fun: 0, useful: 0 }, mood: 0.2, likes: new Map(), memories: [], knows: new Set(),
        x: 0, z: 0, vx: 0, vz: 0, yaw: 0, face: 0, doing: 'stand', since: 0, step: r() * 9, speed: 0, held: null, cup: 0, present: null, away: false, task: null, chat: null, game: null, stun: 0,
        eye: { x: 0, z: 0, up: false, until: 0 }, waves: 0, laughs: 0, speaks: 0, poked: -9, bubble: null, think: r(), path: [], goal: null, stuck: 0, far: 0, fails: 0, last: {}, greeted: new Map(),
      };
      for (const n of NEEDS) f.need[n] = 0.35 + this.#r() * 0.6;
      do [f.x, f.z] = [8 + this.#r() * (this.W - 16), 12 + this.#r() * (FRONT - 14)];
      while (this.#closed(f.x, f.z));
      this.folk.push(f);
    }
    for (const f of this.folk) {
      for (const o of this.folk) if (o !== f && o.family === f.family) f.likes.set(o.id, 0.6 + r() * 0.3);
      const s = saved[f.id];
      for (const [id, v] of s?.l ?? []) if (this.folk[id]) f.likes.set(id, v);
      f.memories = (s?.m ?? []).map((text) => ({ t: -1, text }));
    }
    const owners = this.folk.filter((f) => f.age !== 'child' && !f.job);
    for (let i = 0; i < Math.min(8, Math.round(count / 13)); i++) this.#beast('dog', DOGS[i % DOGS.length], i, owners[(i * 3) % Math.max(1, owners.length)] ?? null);
    for (let i = 0; i < 3; i++) this.#beast('cat', ['Soot', 'Marmalade', 'Mitten'][i], i + 2, null);
    this.#beast('fox', 'the fox', 5, null);
  }
  #beast(kind: Beast['kind'], name: string, seed: number, owner: Folk | null) {
    const x = owner?.x ?? this.#r() * this.W;
    this.beasts.push({ kind, name, seed, x, z: owner?.z ?? 14, yaw: 0, step: 0, sit: false, owner, tx: x, tz: 14, until: 0, away: false, poked: -9, happy: 0 });
  }

  /** Friendships and memories worth keeping until next time. */
  keep(): Saved {
    const out: Saved = {};
    for (const f of this.folk) {
      const l = [...f.likes].filter(([, v]) => Math.abs(v) > 0.18).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 10).map(([k, v]): [number, number] => [k, Math.round(v * 100) / 100]);
      out[f.id] = { l, m: f.memories.slice(0, 4).map((m) => m.text) };
    }
    return out;
  }

  // Getting about

  #closed(x: number, z: number) {
    const c = Math.round(x / CELL), r = Math.round(z / CELL);
    return c < 0 || r < 0 || c >= this.#cols || r >= this.#rows || this.#shut[r * this.#cols + c] === 1;
  }
  #open(x: number, z: number): number {
    const [c, r] = [clamp(Math.round(x / CELL), 0, this.#cols - 1), clamp(Math.round(z / CELL), 0, this.#rows - 1)];
    for (let d = 0; d < 14; d++)
      for (let i = -d; i <= d; i++)
        for (let j = -d; j <= d; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== d) continue;
          const [a, b] = [c + i, r + j];
          if (a >= 0 && b >= 0 && a < this.#cols && b < this.#rows && !this.#shut[b * this.#cols + a]) return b * this.#cols + a;
        }
    return r * this.#cols + c;
  }
  #clear(x0: number, z0: number, x1: number, z1: number) {
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 2.5);
    for (let i = 1; i < n; i++) if (this.#closed(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n)) return false;
    return true;
  }
  #g = new Float32Array(0);
  #from = new Int32Array(0);
  /** A* over the snow, then straightened. A flat list of x, z. */
  #route(x0: number, z0: number, x1: number, z1: number): number[] {
    if (this.#clear(x0, z0, x1, z1)) return [x1, z1];
    const n = this.#shut.length;
    if (this.#g.length !== n) [this.#g, this.#from] = [new Float32Array(n), new Int32Array(n)];
    const [g, from, cols] = [this.#g, this.#from, this.#cols];
    g.fill(Infinity);
    const [a, b] = [this.#open(x0, z0), this.#open(x1, z1)];
    const [bc, br] = [b % cols, Math.floor(b / cols)];
    const heap: [number, number][] = [[0, a]];
    g[a] = 0;
    from[a] = -1;
    while (heap.length) {
      const [, i] = heap[0];
      const end = heap.pop()!;
      if (heap.length) {
        let k = 0;
        for (;;) {
          let c = k * 2 + 1;
          if (c >= heap.length) break;
          if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
          if (heap[c][0] >= end[0]) break;
          heap[k] = heap[c];
          k = c;
        }
        heap[k] = end;
      }
      if (i === b) break;
      const c = i % cols, r = Math.floor(i / cols);
      for (let dr = -1; dr < 2; dr++)
        for (let dc = -1; dc < 2; dc++) {
          const [nc, nr] = [c + dc, r + dr];
          if ((!dc && !dr) || nc < 0 || nr < 0 || nc >= cols || nr >= this.#rows) continue;
          const j = nr * cols + nc;
          if (this.#shut[j] || (dc && dr && (this.#shut[r * cols + nc] || this.#shut[nr * cols + c]))) continue;
          const cost = g[i] + (dc && dr ? 1.414 : 1);
          if (cost >= g[j]) continue;
          [g[j], from[j]] = [cost, i];
          const e: [number, number] = [cost + Math.hypot(nc - bc, nr - br), j];
          let k = heap.length;
          while (k && heap[(k - 1) >> 1][0] > e[0]) (heap[k] = heap[(k - 1) >> 1]), (k = (k - 1) >> 1);
          heap[k] = e;
        }
    }
    if (g[b] === Infinity) return [x1, z1];
    const points: [number, number][] = [[x1, z1]];
    for (let i = b; i >= 0; i = from[i]) points.unshift([(i % cols) * CELL, Math.floor(i / cols) * CELL]);
    const out: number[] = [];
    let [x, z] = [x0, z0];
    for (let i = 0; i < points.length; ) {
      let j = Math.min(points.length - 1, i + 24);
      while (j > i && !this.#clear(x, z, ...points[j])) j--;
      [x, z] = points[j];
      out.push(x, z);
      i = j + 1;
    }
    return out;
  }

  /** Walk towards a point. True on arrival. */
  #go(f: Folk, x: number, z: number, dt: number, close = 1.5, hurry = 1): boolean {
    const d = Math.hypot(x - f.x, z - f.z);
    if (d < close) {
      f.goal = null;
      f.vx *= 0.6;
      f.vz *= 0.6;
      return true;
    }
    if (!f.goal || Math.hypot(f.goal.x - x, f.goal.z - z) > 6 || f.stuck > 1.6) {
      if (this.#paths > 0) {
        this.#paths--;
        if (f.stuck > 1.6) f.fails++;
        [f.path, f.goal, f.stuck, f.far] = [this.#route(f.x, f.z, x, z), { x, z }, 0, 1e9];
      } else if (!f.goal) return false; // too many asking the way; wait a moment
    }
    let [px, pz] = f.path.length > 2 ? [f.path[0], f.path[1]] : [x, z];
    if (f.path.length > 2 && Math.hypot(px - f.x, pz - f.z) < 4) (f.path.splice(0, 2), ([px, pz] = f.path.length > 2 ? [f.path[0], f.path[1]] : [x, z]));
    if (d < f.far - 0.6 || f.path.length > 2) {
      if (d < f.far - 0.6) (f.far = d), (f.stuck = 0);
      else f.stuck += dt * 0.3;
    } else f.stuck += dt;
    const pace = (f.age === 'child' ? 12.5 : f.age === 'old' ? 6 : 9) * (0.85 + f.playful * 0.25) * hurry * (f.held === 'sack' ? 0.8 : 1);
    const l = Math.hypot(px - f.x, pz - f.z) || 1;
    let [wx, wz] = [(px - f.x) / l, (pz - f.z) / l];
    // Give way to people, on the right
    for (const o of this.around(f, 13)) {
      const [dx, dz] = [f.x - o.x, f.z - o.z];
      const gap = Math.hypot(dx, dz) || 0.1;
      if (gap > 12) continue;
      const push = ((12 - gap) / 12) ** 2 * (o.speed > 1 ? 1.3 : 1);
      wx += (dx / gap) * push - (wz * push) * 0.6;
      wz += (dz / gap) * push + (wx * push) * 0.6;
    }
    const w = Math.hypot(wx, wz) || 1;
    const k = Math.min(1, dt * 6);
    f.vx += ((wx / w) * pace - f.vx) * k;
    f.vz += ((wz / w) * pace - f.vz) * k;
    const [nx, nz] = [f.x + f.vx * dt, f.z + f.vz * dt];
    // Slide along things, unless the way there leads through one, such as behind a counter
    if (d > 16 && this.#closed(nx, nz) && !this.#closed(f.x, f.z)) {
      if (!this.#closed(nx, f.z)) f.x = nx;
      else if (!this.#closed(f.x, nz)) f.z = nz;
      else f.stuck += dt;
    } else [f.x, f.z] = [nx, nz];
    f.x = clamp(f.x, 2, this.W - 2);
    f.z = clamp(f.z, 4, FRONT);
    f.speed = Math.hypot(f.vx, f.vz);
    f.face = Math.atan2(f.vx, f.vz + f.speed * 0.4); // turned a little to us
    this.#do(f, 'walk');
    return false;
  }
  #do(f: Folk, what: Doing) {
    if (f.doing !== what) [f.doing, f.since] = [what, this.t];
  }

  around(f: { x: number; z: number }, within: number): Folk[] {
    const out: Folk[] = [];
    for (let k = Math.floor((f.x - within) / 20); k <= Math.floor((f.x + within) / 20); k++)
      for (const o of this.#near.get(k) ?? []) if (o !== f && Math.abs(o.x - f.x) <= within && Math.abs(o.z - f.z) <= within) out.push(o);
    return out;
  }

  // Feeling and remembering

  #feel(f: Folk, by: number) {
    f.mood = clamp(f.mood + by, -1, 1);
  }
  like = (f: Folk, o: Folk) => f.likes.get(o.id) ?? 0;
  #warmTo(f: Folk, o: Folk, by: number) {
    const was = this.like(f, o);
    const now = clamp(was + by * (by > 0 ? 1 - Math.max(0, was) * 0.7 : 1), -1, 1);
    f.likes.set(o.id, now);
    if (was < 0.4 && now >= 0.4) this.#remember(f, `Made friends with ${o.name}`), this.#count('friendships');
    if (was > -0.4 && now <= -0.4) this.#remember(f, `Fell out with ${o.name}`), this.#count('feuds');
  }
  #remember(f: Folk, text: string) {
    if (f.memories.some((m) => m.text === text)) return;
    f.memories.unshift({ t: this.t, text });
    f.memories.length = Math.min(f.memories.length, 14);
  }
  #say(f: Folk, icon: Icon, secs = 1.8) {
    f.bubble = { icon, until: this.t + secs };
  }
  #count(what: string) {
    this.counts[what] = (this.counts[what] ?? 0) + 1;
  }
  /** Something worth talking about. Those who see it know it; the rest have to be told. */
  #happen(icon: Icon, text: string, about: Folk | null, x: number, bad = 0, reach = 70, team: Folk[] = about ? [about] : []) {
    const n: News = { id: (this.news.at(-1)?.id ?? 0) + 1, icon, text, about, team, bad, born: this.t };
    this.news.push(n);
    if (this.news.length > 40) this.news.shift();
    for (const f of this.folk) if (!f.away && Math.abs(f.x - x) < reach) this.#learn(f, n, null);
    return n;
  }
  #learn(f: Folk, n: News, from: Folk | null) {
    if (f.knows.has(n.id)) return;
    f.knows.add(n.id);
    if (n.team.includes(f)) return;
    const told = from && n.team.includes(from) ? n.text.replace(from.name, 'they') : n.text;
    this.#remember(f, from ? `Heard from ${from.name} that ${told}` : `Saw that ${n.text}`);
    if (n.about && n.bad) this.#warmTo(f, n.about, -n.bad * f.kind * (from ? 0.6 : 1));
    if (from) this.#count('gossip');
  }

  // Deciding

  #free(p: Place) {
    return p.slots.filter((s) => !s.by);
  }
  #drop(f: Folk) {
    const t = f.task;
    if (t?.slot?.by === f) t.slot.by = null;
    if (t?.kind === 'pull' && t.who?.task?.kind === 'sled') t.who.task.until = 0;
    if (f.game) {
      f.game.players = f.game.players.filter((p) => p !== f);
      f.game = null;
    }
    if (t && t.kind !== 'work' && f.held && ['shovel', 'accordion', 'letter', 'book', 'snow'].includes(f.held)) f.held = null;
    if (t?.kind === 'work') f.held = null;
    f.task = null;
    f.goal = null;
    f.fails = f.stuck = 0;
  }
  #start(f: Folk, kind: Kind, more: Partial<Task> = {}, why: Task['why'] = 'whim') {
    this.#drop(f);
    if (f.chat) this.#leave(f);
    f.task = { kind, why, stage: 0, until: this.t + 40, x: f.x, z: f.z, ...more };
    if (f.task.slot) f.task.slot.by = f;
    f.last[kind] = this.t;
    this.#count(kind);
  }

  /** Weigh up everything there is to do from here, and pick what appeals most. */
  #choose(f: Folk) {
    const options: { score: number; kind: Kind; why: Need; more: Partial<Task> }[] = [];
    const lack = (n: Need) => (1 - f.need[n]) ** 1.8;
    const offer = (kind: keyof typeof HOPES, fit: number, at: { x: number; z: number } | null, more: Partial<Task> = {}) => {
      let score = 0, best = 0;
      let why: Need = 'fun';
      for (const n of NEEDS) {
        const v = (HOPES[kind][n] ?? 0) * lack(n);
        score += v;
        if (v > best) [best, why] = [v, n];
      }
      score *= 0.35 + fit;
      if (at) score -= near(f, at) / 1100;
      score -= 0.4 * Math.exp(-(this.t - (f.last[kind] ?? -999)) / 80); // not again already
      score += this.#r() * 0.16;
      options.push({ score, kind, why, more });
    };
    const kid = f.age === 'child';
    for (const p of this.places) {
      const free = this.#free(p);
      // Friends make a place better, and people they can't stand make it worse
      const here = p.slots.reduce((s, o) => s + (o.by && o.by !== f ? this.like(f, o.by) : 0), 0) * 0.14 * f.social;
      const slot = free[Math.floor(this.#r() * free.length)];
      if (slot) {
        const more = { place: p, slot };
        if (p.kind === 'pond' && f.age !== 'old') offer('skate', f.playful + here, p, more);
        if (p.kind === 'tree') offer('tree', (this.out.music ? 0.3 + f.musical * 1.1 : f.curious * 0.5) + here, p, more);
        if (p.kind === 'choir') offer('sing', f.musical * 1.2 - 0.25 + here, p, more);
        if (p.kind === 'santa' && kid) offer('santa', this.t - (f.last.santa ?? -999) > 240 ? 1.1 : 0, p, more);
        if (p.kind === 'bench') offer('sit', (f.age === 'old' ? 0.9 : 0.4) + here, p, more);
        if (p.kind === 'fire') offer('fire', 0.65 + here, p, more);
        if (p.kind === 'cocoa' && p.post?.by && !f.held) offer('cocoa', 0.75, p, more);
        if (p.kind === 'toys' && p.post?.by && !f.held && !kid) offer('toys', f.kind * 0.9 + 0.1, p, more);
        if (p.kind === 'snowman' && p.built < 1) offer('build', f.playful * 0.8 + 0.15 + here, p, more);
        if (p.kind === 'snowman' && p.built >= 1 && f.naughty > 0.55 && f.kind < 0.6 && this.t - p.since > 50) offer('topple', this.t - (f.last.topple ?? -999) > 400 ? f.naughty * 0.6 : 0, p, more);
      }
      if (p.post && !p.post.by && f.job === p.kind) offer('work', 3.4, p, { place: p, slot: p.post });
    }
    const tree = this.places.find((p) => p.kind === 'tree');
    if (f.job === 'music' && tree?.post && !tree.post.by) offer('work', 1.6, tree, { place: tree, slot: tree.post });
    if ((f.job === 'post' && !f.held) || f.job === 'shovel') offer('work', 1.3, null);
    offer('home', f.present ? 0 : f.held === 'gift' ? 1.3 : f.held === 'mug' ? 0 : 0.25 + (f.age === 'old' ? 0.25 : 0), this.doors[f.home]);
    offer('stroll', f.curious * 0.9, null);
    if (f.present) offer('give', 1.6 + f.kind, f.present, { who: f.present });
    const around = this.around(f, 190).filter((o) => !o.away);
    const pal = around.filter((o) => this.#chatty(o) && this.like(f, o) > -0.25).sort((a, b) => this.like(f, b) - near(f, b) / 260 - this.like(f, a) + near(f, a) / 260)[0];
    if (pal) offer('seek', f.social * 0.9 + this.like(f, pal) * 0.4, pal, { who: pal });
    if (f.age !== 'old' && !f.held) {
      const foe = around.filter((o) => near(f, o) < 110 && o.age !== 'old' && !o.job && !o.stun && (o.playful > 0.5 || this.like(f, o) < -0.3)).sort((a, b) => b.playful - a.playful)[0];
      if (foe) offer('snow', f.playful * 0.9 + f.naughty * 0.35 - 0.2, foe, { who: foe });
      if (kid && around.filter((o) => o.age === 'child' && near(f, o) < 90 && !o.game && (!o.task || o.task.kind === 'stroll' || o.task.kind === 'tree')).length > 1) offer('tag', f.playful, null);
    }
    const dog = this.beasts.find((b) => b.kind !== 'fox' && !b.away && near(f, b) < 60);
    if (dog) offer('pet', f.kind * 0.8, dog, { beast: dog });
    if (kid) {
      const mum = around.find((o) => o.family === f.family && o.age === 'grown' && !o.job && !o.held && (!o.task || o.task.kind === 'stroll' || o.task.kind === 'tree') && !o.chat);
      if (mum) offer('sled', 0.9, mum, { who: mum });
    }
    const pick = options.sort((a, b) => b.score - a.score)[0];
    if (pick) this.#start(f, pick.kind, pick.more, pick.score < 0.1 ? 'whim' as never : pick.why);
  }

  // Talking

  #chatty = (f: Folk) => !f.away && !f.stun && (!f.chat || f.chat.people.length < 4) && (!f.task || ['stroll', 'tree', 'fire', 'sit', 'talk', 'cocoa', 'toys'].includes(f.task.kind)) && f.need.company < 0.97;
  /** Held in place by what they are doing, so they talk from where they are. */
  #anchored = (f: Folk) => !!f.task && !['stroll', 'talk', 'seek'].includes(f.task.kind);
  #meet(f: Folk, o: Folk) {
    let c = o.chat;
    if (!c) {
      c = { x: (f.x + o.x) / 2, z: clamp((f.z + o.z) / 2, 13, FRONT - 6), people: [], speaker: 0, next: this.t + 0.8, until: this.t + 9 + this.#r() * 12 };
      if (this.#anchored(o)) [c.x, c.z] = [o.x + (f.x < o.x ? -7 : 7), Math.min(FRONT - 4, o.z + 2)];
      this.chats.push(c);
      this.#count('chats');
    }
    for (const p of [o, f]) {
      if (p.chat === c) continue;
      if (!this.#anchored(p)) this.#start(p, 'talk', { until: this.t + 60 });
      p.chat = c;
      c.people.push(p);
    }
  }
  #leave(f: Folk) {
    const c = f.chat;
    f.chat = null;
    if (!c) return;
    c.people = c.people.filter((p) => p !== f);
    if (f.task?.kind === 'talk') this.#drop(f);
  }
  #talk(c: Chat) {
    if (this.t > c.until || c.people.length < 2) {
      for (const p of [...c.people]) {
        const friends = c.people.some((o) => o !== p && this.like(p, o) > 0.3);
        if (friends) p.waves = this.t + 1.4;
        this.#leave(p);
      }
      c.people = [];
      return;
    }
    if (this.t < c.next) return;
    c.speaker = (c.speaker + 1 + (this.#r() < 0.25 ? 1 : 0)) % c.people.length;
    const f = c.people[c.speaker];
    const secs = 1.4 + this.#r() * 1.8;
    c.next = this.t + secs + 0.25;
    f.speaks = this.t + secs;
    const others = c.people.filter((o) => o !== f);
    const fresh = [...this.news].reverse().find((n) => f.knows.has(n.id) && this.t - n.born < 400 && others.some((o) => !o.knows.has(n.id) && n.about !== o));
    if (fresh && this.#r() < 0.75) {
      this.#say(f, fresh.icon, secs);
      for (const o of others) {
        this.#learn(o, fresh, f);
        if (fresh.bad) this.#say(o, 'wow', 1.2);
        this.#warmTo(o, f, 0.03);
      }
      return;
    }
    const worst = NEEDS.reduce((a, b) => (f.need[b] < f.need[a] ? b : a));
    const small: Icon[] = f.need[worst] < 0.35 ? [{ warm: 'fire', fed: 'mug', rested: 'sleep', company: 'heart', fun: 'skate', useful: 'gift' }[worst] as Icon] : this.out.music && f.musical > 0.4 ? ['note', 'note', 'laugh'] : ['dots', 'snowman', 'santa', 'laugh', 'star', 'dog', 'mug'];
    this.#say(f, small[Math.floor(this.#r() * small.length)], secs);
    for (const o of others) {
      // People take to those who are like them, and the kind take to everyone a little
      const alike = 1 - (Math.abs(f.playful - o.playful) + Math.abs(f.curious - o.curious) + Math.abs(f.musical - o.musical) + Math.abs(f.naughty - o.naughty)) / 1.6;
      const by = 0.025 + alike * 0.07 + (f.mood + o.kind - 0.6) * 0.03 + (this.#r() - 0.5) * 0.06;
      this.#warmTo(o, f, by);
      this.#warmTo(f, o, by * 0.6);
      if (by > 0.06 && this.#r() < 0.5) (o.laughs = this.t + 1.4), this.#feel(o, 0.06);
      if (by < -0.02) (this.#say(o, 'cross', 1.3), this.#feel(o, -0.05), (c.until -= 5));
    }
  }

  // Noticing

  /** A look around, twice a second or so. */
  #notice(f: Folk) {
    const o = this.out;
    for (const [at, icon, text] of [[o.train, 'train', 'the train came through'], [o.flight, 'santa', 'a sleigh flew over the roofs']] as const) {
      if (at === null || Math.abs(at - f.x) > 75 || this.#r() > 0.25 + f.curious * 0.5) continue;
      f.eye = { x: at, z: icon === 'train' ? 74 : 20, up: icon === 'santa', until: this.t + 1.6 };
      if (f.age === 'child' && !f.held) f.waves = this.t + 1.5;
      let n = this.news.findLast((n) => n.icon === icon && this.t - n.born < 60);
      if (!n) n = this.#happen(icon, text, null, at, 0, 0);
      if (!f.knows.has(n.id)) (this.#learn(f, n, null), this.#say(f, 'wow'), this.#feel(f, 0.15));
    }
    if (o.mouse && Math.hypot(o.mouse.x - f.x, o.mouse.z - 20 - f.z) < 30 + f.curious * 45) f.eye = { x: o.mouse.x, z: 90, up: false, until: this.t + 1 };
    const relaxed = !f.task || ['stroll', 'tree', 'talk', 'fire', 'sit', 'cocoa', 'toys', 'home', 'give'].includes(f.task.kind);
    for (const p of this.around(f, 34)) {
      if (p.away) continue;
      if (p.doing === 'down' && !p.game && f.kind > 0.45 && relaxed && !f.held && !this.folk.some((h) => h.task?.kind === 'help' && h.task.who === p) && p.stun > 1.2) {
        this.#start(f, 'help', { who: p, until: this.t + 8 });
        return;
      }
      if (this.t - (f.greeted.get(p.id) ?? -999) < 70 || f.chat || p.chat || !relaxed) continue;
      const v = this.like(f, p);
      if (v > 0.35 || (v >= 0 && f.social > 0.75 && f.mood > 0.3)) {
        f.greeted.set(p.id, this.t);
        f.eye = { x: p.x, z: p.z, up: false, until: this.t + 1.4 };
        if (!f.held) f.waves = this.t + 1.2;
        if (v > 0.6 && this.#r() < 0.5) this.#say(f, 'heart', 1.3);
        this.#warmTo(p, f, 0.02);
        if (f.task?.kind === 'stroll' && f.need.company < 0.75 && this.#chatty(p) && this.#r() < f.social) return void this.#start(f, 'seek', { who: p, until: this.t + 14 }, 'company');
      } else if (v < -0.35) {
        f.greeted.set(p.id, this.t);
        this.#say(f, 'cross', 1.3);
        this.#feel(f, -0.04);
      }
    }
    // Ducking takes seeing it coming
    for (const b of this.balls) if (b.at === f && Math.hypot(b.x - f.x, b.z - f.z) < 40 && this.#r() < 0.12 + f.playful * 0.35) this.#do(f, 'duck');
  }

  #hit(f: Folk, by: Folk | null) {
    this.#count('hits');
    f.stun = 0.7;
    this.#do(f, 'leap');
    if (!by) return;
    const fun = f.playful + this.like(f, by) * 0.4 - (f.age === 'old' ? 0.5 : 0);
    if (fun > 0.45) {
      this.#say(f, 'laugh');
      f.need.fun = clamp(f.need.fun + 0.12);
      this.#warmTo(f, by, 0.05);
    } else {
      this.#say(f, 'cross');
      this.#feel(f, -0.2);
      this.#warmTo(f, by, -0.13);
      this.#remember(f, `Got hit by ${by.name}’s snowball`);
      if (f.age === 'old') this.#happen('snow', `${by.name} hit ${f.name} with a snowball`, by, f.x, 0.15, 40);
    }
    // Some hit back
    if (f.age !== 'old' && !f.held && f.task?.kind !== 'work' && f.task?.kind !== 'skate' && this.#r() < f.playful * 0.8 + f.naughty * 0.4) this.#start(f, 'snow', { who: by });
  }

  // Doing

  tick(dt: number) {
    this.t += dt;
    this.#paths = 5;
    this.#near.clear();
    for (const f of this.folk) if (!f.away) {
      const k = Math.floor(f.x / 20);
      const l = this.#near.get(k);
      if (l) l.push(f);
      else this.#near.set(k, [f]);
    }
    for (const c of this.chats) this.#talk(c);
    this.chats = this.chats.filter((c) => c.people.length);
    this.games = this.games.filter((g) => {
      if (this.t < g.until && g.players.length > 1) return true;
      for (const p of [...g.players]) this.#drop(p);
      return false;
    });
    for (const f of this.folk) this.#live(f, dt);
    for (const b of this.beasts) this.#roam(b, dt);
    this.#fly(dt);
    for (const d of this.doors) d.open = Math.max(0, d.open - dt * 1.4);
    for (const p of this.places) if (p.kind === 'snowman' && p.built >= 1 && this.t - p.since > 260 && !p.slots.some((s) => s.by)) p.built = 0; // melted away
  }

  #live(f: Folk, dt: number) {
    const active = f.age === 'child' ? 1.15 : 1;
    f.need.warm -= f.away ? 0 : dt / 230;
    f.need.fed -= (dt / 330) * active;
    f.need.rested -= (dt / (f.age === 'old' ? 260 : 400)) * (f.speed > 13 ? 2 : 1);
    f.need.company -= (dt / 170) * (0.4 + f.social);
    f.need.fun -= (dt / 260) * (0.4 + f.playful);
    f.need.useful -= dt / (f.age === 'child' ? 600 : 320);
    const gives = f.task && f.task.stage > 0 ? GIVES[f.task.kind] : undefined;
    for (const n in gives) f.need[n as Need] += gives[n as Need]! * dt;
    if (f.chat) f.need.company += 0.05 * dt;
    if (f.held === 'mug' && f.speed < 2) {
      f.need.fed += 0.045 * dt;
      f.need.warm += 0.035 * dt;
      if ((f.cup -= dt) < 0) f.held = null;
    }
    let sum = 0;
    for (const n of NEEDS) sum += f.need[n] = clamp(f.need[n]);
    f.mood += (clamp((sum / 6 - 0.42) * 2, -1, 1) - f.mood) * Math.min(1, dt / 25);
    if (f.bubble && this.t > f.bubble.until) f.bubble = null;
    f.step += f.speed * dt * (f.age === 'child' ? 0.45 : 0.32);

    if (f.stun > 0) {
      f.stun -= dt;
      f.speed *= 0.9;
      if (f.stun <= 0) (f.stun = 0), this.#do(f, 'stand');
      return;
    }
    const was = f.doing;
    if (was !== 'skate' && was !== 'ride') f.speed = 0;
    if ((f.think -= dt) < 0) {
      f.think = 0.4 + this.#r() * 0.35;
      if (!f.away) this.#notice(f);
      // Something urgent comes first
      const t = f.task;
      const urgent = NEEDS.find((n) => f.need[n] < 0.04 && n !== 'useful');
      if (t && t.stage > 0 && urgent && !f.away && !(GIVES[t.kind]?.[urgent]! > 0) && !['give', 'cocoa', 'talk', 'pull', 'sled'].includes(t.kind)) this.#drop(f);
    }
    if (!f.task) {
      if (f.chat) this.#leave(f);
      this.#choose(f);
    }
    if (f.task) this.#act(f, f.task, dt);
    if (f.fails > 3) (this.#count('gave up'), this.#drop(f));
    if (f.doing === 'duck' && this.t - f.since > 0.6) this.#do(f, 'stand');
    f.x = clamp(f.x, 2, this.W - 2);
    f.z = clamp(f.z, 4, FRONT + 2);
    // Turn smoothly to the way they face
    let d = (f.face - f.yaw) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    f.yaw += d * Math.min(1, dt * 8);
  }

  #look(f: Folk, at: { x: number; z: number }) {
    f.face = Math.atan2(at.x - f.x, at.z - f.z + 5);
  }

  #act(f: Folk, t: Task, dt: number) {
    const r = this.#r;
    const over = this.t > t.until;
    const { slot, place, who } = t;
    /** Get to the place, then stay for a while. True once there. */
    const settle = (secs: number) => {
      if (t.stage) return true;
      if (over) return this.#drop(f), false;
      if (!this.#go(f, slot!.x, slot!.z, dt)) return false;
      [t.stage, t.until] = [1, this.t + secs * (0.7 + r() * 0.7)];
      f.face = slot!.yaw;
      return true;
    };
    if (!t.stage && slot && !over && t.until - this.t < 41 && near(f, slot) > 200) t.until += 30; // a long way to go
    // Stopping for a chat along the way
    switch (t.kind) {
      case 'stroll': {
        if (!t.stage) {
          for (let i = 0; i < 8; i++) {
            [t.x, t.z] = [clamp(f.x + (r() - 0.5) * 420, 8, this.W - 8), 13 + r() * (FRONT - 15)];
            if (!this.#closed(t.x, t.z)) break;
          }
          [t.stage, t.until] = [1, this.t + 45];
          if (f.age !== 'child' && !f.held && r() < 0.15) f.held = r() < 0.5 ? 'lantern' : 'cane';
        }
        if (this.#go(f, t.x, t.z, dt, 4)) {
          if (t.stage === 1) [t.stage, t.until] = [2, this.t + 1.5 + r() * 4];
          this.#do(f, 'look');
        }
        if (over) this.#drop(f);
        return;
      }
      case 'tree':
        if (!settle(this.out.music ? 28 : 12)) return;
        this.#do(f, this.out.music && f.musical + f.playful > 0.5 ? 'dance' : 'look');
        if (f.doing === 'dance') {
          f.need.fun += 0.035 * dt;
          if (this.out.song && r() < dt / 6) this.#remember(f, `Danced to “${this.out.song}”`);
        }
        if (over) this.#drop(f);
        return;
      case 'sing':
        if (!settle(35)) return;
        f.held = 'book';
        this.#do(f, 'sing');
        if (r() < dt / 9) this.#say(f, 'note');
        if (over) this.#drop(f);
        return;
      case 'sit':
        if (!settle(26)) return;
        this.#do(f, 'sit');
        if (over) this.#drop(f);
        return;
      case 'fire':
        if (!settle(16)) return;
        this.#do(f, 'warm');
        if (over || f.need.warm > 0.98) this.#drop(f);
        return;
      case 'skate':
        return this.#skate(f, t, dt);
      case 'cocoa':
      case 'toys': {
        if (!settle(14)) return;
        f.face = slot!.yaw;
        const seller = place!.post?.by;
        if (!seller || seller.task?.stage === 0) {
          this.#do(f, 'wait');
          if (over) (this.#remember(f, `Found the ${t.kind === 'cocoa' ? 'cocoa' : 'toy'} stall empty`), this.#feel(f, -0.08), this.#say(f, 'what'), this.#drop(f));
          return;
        }
        if (t.stage === 1) {
          [t.stage, t.until] = [2, this.t + 2.6 + r() * 2];
          this.#say(f, t.kind === 'cocoa' ? 'mug' : 'gift');
          f.speaks = this.t + 1.2;
        }
        this.#do(f, 'wait');
        this.#look(f, seller);
        if (!over) return;
        seller.need.useful = clamp(seller.need.useful + 0.08);
        seller.speaks = this.t + 1;
        this.#warmTo(f, seller, 0.03);
        f.held = t.kind === 'cocoa' ? 'mug' : 'gift';
        if (t.kind === 'cocoa') (f.cup = 16), (f.need.fed = clamp(f.need.fed + 0.3));
        else {
          // For somebody they care about
          const friends = [...f.likes].filter(([, v]) => v > 0.25).sort((a, b) => b[1] + r() * 0.5 - a[1] - r() * 0.5);
          f.present = friends.length ? this.folk[friends[0][0]] : this.folk[1 + Math.floor(r() * (this.folk.length - 1))];
          if (f.present === f) f.present = null;
          if (!f.present) f.held = null;
        }
        this.#drop(f);
        return;
      }
      case 'santa': {
        if (!settle(9)) return;
        const santa = place!.post?.by;
        this.#do(f, santa ? 'cheer' : 'wait');
        if (santa) this.#look(f, santa);
        if (santa && t.stage === 1 && r() < dt / 3) ((t.stage = 2), this.#say(f, 'gift'), (f.speaks = this.t + 1.5), (santa.speaks = this.t + 2.8));
        if (!over) return;
        if (santa) (this.#remember(f, 'Told Santa a wish'), (f.need.fun = clamp(f.need.fun + 0.3)), this.#feel(f, 0.3), this.#warmTo(f, santa, 0.2));
        this.#drop(f);
        return;
      }
      case 'build': {
        if (!settle(40)) return;
        this.#do(f, 'build');
        this.#look(f, place!);
        place!.built += dt * 0.011;
        if (place!.built >= 1) {
          [place!.built, place!.since] = [1, this.t];
          const team = place!.slots.flatMap((s) => (s.by && s.by.task?.stage ? [s.by] : []));
          this.#happen('snowman', `${team.map((p) => p.name).slice(0, 2).join(' and ')} finished a snowman`, f, f.x, 0, 70, team);
          this.#count('snowmen');
          for (const p of team) {
            this.#remember(p, 'Finished a snowman');
            this.#feel(p, 0.4);
            for (const o of team) if (o !== p) this.#warmTo(p, o, 0.12);
            this.#drop(p);
            p.stun = 1.6;
            this.#do(p, 'cheer');
          }
          return;
        }
        if (over) this.#drop(f);
        return;
      }
      case 'topple':
        if (!settle(0.8)) return;
        this.#look(f, place!);
        this.#do(f, 'kick');
        if (!over || place!.built < 1) return void (over && this.#drop(f));
        place!.built = 0.05;
        this.splats.push({ x: place!.x, y: 14, z: place!.z + 4, big: true });
        this.#say(f, 'laugh');
        f.need.fun = clamp(f.need.fun + 0.3);
        this.#happen('cross', `${f.name} knocked the snowman down`, f, f.x, 0.4);
        this.#remember(f, 'Knocked a snowman down');
        this.#count('toppled');
        this.#drop(f);
        return;
      case 'home': {
        const door = this.doors[f.home];
        if (!door) return this.#drop(f);
        if (t.stage === 0) {
          if (over && this.t > t.until + 40) return this.#drop(f);
          if (near(f, door) < 9) door.open = 1.2;
          if (!this.#go(f, door.x, door.z + 1, dt, 2)) return;
          [t.stage, t.until, f.away] = [1, this.t + 14 + (1 - f.need.rested) * 45, true];
          this.#do(f, 'stand');
          if (f.held === 'gift') this.#remember(f, 'Put a present under the tree at home');
          if (f.held !== 'letter') f.held = null;
        } else if (over) {
          f.away = false;
          door.open = 1.4;
          [f.x, f.z, f.face] = [door.x, door.z + 2, 0];
          this.#drop(f);
        }
        return;
      }
      case 'seek':
        if (over || !who || !this.#chatty(who)) return this.#drop(f);
        if (this.#go(f, who.x, who.z, dt, 15)) this.#meet(f, who);
        return;
      case 'talk': {
        const c = f.chat;
        if (!c) return this.#drop(f);
        t.stage = 1;
        const i = c.people.indexOf(f);
        const a = (i / c.people.length) * Math.PI * 2 + 0.35;
        const spot = { x: c.x + Math.cos(a) * 6.5, z: clamp(c.z + Math.sin(a) * 5, 10, FRONT) };
        if (!this.#anchored(c.people[0]) || f !== c.people[0]) if (!this.#go(f, spot.x, spot.z, dt, 2.5)) return;
        this.#look(f, c.people[c.speaker] && c.people[c.speaker] !== f ? c.people[c.speaker] : c.people[(i + 1) % c.people.length]);
        this.#do(f, 'talk');
        return;
      }
      case 'snow':
        return this.#fight(f, t, dt);
      case 'tag':
        return this.#tag(f, dt);
      case 'give': {
        if (!who || f.present !== who) return this.#drop(f);
        if (who.away) {
          // Not in sight: leave it at the door
          const door = this.doors[who.home];
          if (!this.#go(f, door.x, door.z + 4, dt, 3)) return;
          door.open = 1.2;
          this.#remember(who, `Found a present from ${f.name} at the door`);
        } else {
          if (!this.#go(f, who.x, who.z, dt, 9, 1.15)) return void (over && this.t > t.until + 60 && ((f.present = null), (f.held = null), this.#drop(f)));
          this.#look(f, who);
          this.#do(f, 'give');
          if (!t.stage) return void ([t.stage, t.until] = [1, this.t + 1]);
          if (!over) return;
          this.#say(who, 'heart', 2.4);
          who.laughs = this.t + 2;
          this.#remember(who, `Got a present from ${f.name}`);
          if (!who.held && who.task?.kind !== 'work' && who.task?.kind !== 'skate' && !who.game) who.held = 'gift';
        }
        this.#warmTo(who, f, 0.3);
        this.#warmTo(f, who, 0.1);
        this.#feel(who, 0.4);
        this.#feel(f, 0.3);
        this.#remember(f, `Gave ${who.name} a present`);
        f.need.useful = clamp(f.need.useful + 0.6);
        [f.held, f.present] = [null, null];
        this.#count('presents given');
        this.#drop(f);
        return;
      }
      case 'work':
        return this.#work(f, t, dt);
      case 'help':
        if (over || !who || who.doing !== 'down') return this.#drop(f);
        if (!this.#go(f, who.x, who.z, dt, 9, 1.5)) return;
        this.#look(f, who);
        this.#do(f, 'crouch');
        if (!t.stage) return void ([t.stage, t.until] = [1, this.t + 1.1]);
        if (this.t < t.until - 0.15) return;
        who.stun = 0.01;
        this.#warmTo(who, f, 0.25);
        this.#warmTo(f, who, 0.08);
        this.#remember(who, `${f.name} helped me up when I fell`);
        this.#remember(f, `Helped ${who.name} up`);
        f.need.useful = clamp(f.need.useful + 0.3);
        this.#say(who, 'heart');
        this.#count('helped up');
        this.#drop(f);
        return;
      case 'pet': {
        const b = t.beast!;
        if (over || b.away) return this.#drop(f);
        if (!t.stage) {
          if (!this.#go(f, b.x, b.z, dt, 9)) return;
          [t.stage, t.until] = [1, this.t + 3 + r() * 3];
          b.happy = this.t + 5;
          this.#say(f, 'heart');
          this.#remember(f, `Stroked ${b.name}`);
        }
        b.until = Math.max(b.until, this.t + 0.5);
        [b.sit, b.tx, b.tz] = [true, b.x, b.z];
        this.#look(f, b);
        this.#do(f, 'crouch');
        return;
      }
      case 'sled': {
        if (!who || over) return this.#drop(f);
        if (!t.stage) {
          if (!this.#go(f, who.x, who.z, dt, 13, 1.2)) return;
          if (who.chat || (who.task && who.task.kind !== 'stroll' && who.task.kind !== 'tree')) return this.#drop(f);
          this.#start(who, 'pull', { who: f, until: this.t + 34 });
          who.task!.stage = 1;
          [t.stage, t.until] = [1, this.t + 32];
        }
        if (who.task?.kind !== 'pull' || who.task.who !== f) return this.#drop(f);
        const [dx, dz] = [who.x - f.x, who.z - f.z];
        const gap = Math.hypot(dx, dz);
        if (gap > 18) {
          const k = (gap - 18) / gap;
          f.x += dx * k;
          f.z += dz * k;
        }
        f.speed = who.speed;
        if (gap > 2) f.face = Math.atan2(dx, dz + 3);
        this.#do(f, 'ride');
        if (r() < dt / 5) f.waves = this.t + 1.4;
        return;
      }
      case 'pull':
        if (over || who?.task?.kind !== 'sled') return this.#drop(f);
        if (t.stage === 1 || this.#go(f, t.x, t.z, dt, 5, 1.15)) {
          for (let i = 0; i < 6; i++) {
            [t.x, t.z] = [clamp(f.x + (r() < 0.5 ? -1 : 1) * (90 + r() * 160), 25, this.W - 25), 50 + r() * 12];
            if (!this.#closed(t.x, t.z)) break;
          }
          t.stage = 2;
        }
        return;
    }
  }

  #skate(f: Folk, t: Task, dt: number) {
    const p = t.place!;
    const r = this.#r;
    const inside = (x: number, z: number, k: number) => ((x - p.x) / (48 * k)) ** 2 + ((z - p.z) / (20 * k)) ** 2 < 1;
    if (t.stage === 0) {
      if (this.t > t.until) return this.#drop(f);
      // To the nearest edge of the ice
      const a = Math.atan2((f.z - p.z) / 24, (f.x - p.x) / 54);
      if (!this.#go(f, p.x + Math.cos(a) * 54, clamp(p.z + Math.sin(a) * 24, 10, FRONT), dt, 6)) return;
      [t.stage, t.until, t.x, t.z] = [1, this.t + 26 + r() * 28, p.x, p.z];
      return;
    }
    const leaving = this.t > t.until;
    if (leaving && !inside(f.x, f.z, 1)) return this.#drop(f);
    if (Math.hypot(t.x - f.x, t.z - f.z) < 9 || (leaving && t.stage < 3)) {
      const a = leaving ? Math.atan2((f.z - p.z) / 20, (f.x - p.x) / 48) : r() * 7;
      const k = leaving ? 1.12 : 0.3 + r() * 0.55;
      [t.x, t.z] = [p.x + Math.cos(a) * 48 * k, clamp(p.z + Math.sin(a) * 20 * k, 10, FRONT)];
      if (leaving) t.stage = 3;
      else if (f.playful > 0.5 && r() < 0.3) return void (this.#do(f, 'spin'), (t.stage = 2));
    }
    if (t.stage === 2) {
      if (this.t - f.since < 1.8) return void (f.face += dt * 9);
      t.stage = 1;
    }
    const l = Math.hypot(t.x - f.x, t.z - f.z) || 1;
    let [ax, az] = [((t.x - f.x) / l) * 22, ((t.z - f.z) / l) * 16];
    for (const o of this.around(f, 11)) {
      const g = near(f, o) || 0.1;
      if (g > 10) continue;
      ax += ((f.x - o.x) / g) * 34;
      az += ((f.z - o.z) / g) * 26;
      // A real bump at speed
      if (g < 4.5 && f.speed > 13 && o.doing === 'skate' && r() < dt * 1.6) return this.#fall(f, o);
    }
    if (r() < (dt / 60) * (1.3 - f.playful) * (f.speed > 9 ? 1 : 0.2)) return this.#fall(f, null);
    f.vx += (ax - f.vx * 0.9) * dt;
    f.vz += (az - f.vz * 0.9) * dt;
    const v = Math.hypot(f.vx, f.vz);
    if (v > 19) [f.vx, f.vz] = [(f.vx / v) * 19, (f.vz / v) * 19];
    f.x += f.vx * dt;
    f.z += f.vz * dt;
    f.speed = v;
    if (v > 1) f.face = Math.atan2(f.vx, f.vz + v * 0.25);
    this.#do(f, 'skate');
  }
  #fall(f: Folk, bumped: Folk | null) {
    f.stun = 3.6;
    f.vx *= 0.2;
    f.vz *= 0.2;
    this.#do(f, 'down');
    this.#say(f, f.playful > 0.6 ? 'laugh' : 'star', 2);
    this.#count('falls');
    this.#remember(f, bumped ? `Bumped into ${bumped.name} on the ice` : 'Slipped on the ice');
    if (bumped && f.playful < 0.45) this.#warmTo(f, bumped, -0.06);
    for (const o of this.around(f, 30)) if (o.naughty > 0.5 && !o.stun) o.laughs = this.t + 1.6;
  }

  #fight(f: Folk, t: Task, dt: number) {
    const who = t.who!;
    const d = near(f, who);
    if (this.t > t.until || who.away || d > 150 || (t.stage === 0 && f.need.fun > 0.97)) return this.#drop(f);
    if (t.stage === 0) {
      if (d > 62) return void this.#go(f, who.x, who.z, dt, 60, 1.2);
      if (d < 22) {
        // Back off first
        const s = f.x < who.x ? -1 : 1;
        this.#go(f, clamp(who.x + s * 34, 6, this.W - 6), clamp(f.z, 14, FRONT - 2), dt, 3, 1.3);
        if (f.x < 9 || f.x > this.W - 9) t.stage = 1;
        return;
      }
      t.stage = 1;
      this.#do(f, 'scoop');
    }
    this.#look(f, who);
    const spent = this.t - f.since;
    if (f.doing !== 'scoop' && f.doing !== 'throw') this.#do(f, 'scoop');
    else if (f.doing === 'scoop' && spent > 1.1) (this.#do(f, 'throw'), (f.held = 'snow'));
    else if (f.doing === 'throw' && f.held === 'snow' && spent > 0.35) {
      f.held = null;
      const flight = d / 62;
      const miss = 10 + (1 - f.playful) * 12;
      const [tx, tz] = [who.x + who.vx * flight + (this.#r() - 0.5) * miss, who.z + who.vz * flight + (this.#r() - 0.5) * miss];
      this.balls.push({ x: f.x, y: 21, z: f.z, vx: (tx - f.x) / flight, vz: (tz - f.z) / flight, vy: 23 * flight - 5 / flight, from: f, at: who });
      this.#count('snowballs');
    } else if (f.doing === 'throw' && spent > 0.9) {
      this.#do(f, 'stand');
      t.stage = 0;
      f.need.fun = clamp(f.need.fun + 0.05);
      if (this.#r() < 0.18) this.#drop(f);
    }
  }
  #fly(dt: number) {
    this.balls = this.balls.filter((b) => {
      b.vy -= 46 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      for (const f of this.around(b, 5)) {
        if (f === b.from || f.away || Math.hypot(b.x - f.x, b.z - f.z) > 3.4 || b.y > (f.doing === 'duck' || f.doing === 'crouch' ? 12 : f.age === 'child' ? 25 : 34)) continue;
        this.splats.push({ x: b.x, y: b.y, z: b.z + 2, big: false });
        this.#hit(f, b.from);
        return false;
      }
      if (b.y > 0) return true;
      this.splats.push({ x: b.x, y: 1, z: b.z, big: false });
      return false;
    });
  }

  #tag(f: Folk, dt: number) {
    if (!f.game) {
      const others = this.around(f, 100).filter((o) => o.age === 'child' && !o.away && !o.stun && !o.game && !o.held && (!o.task || o.task.kind === 'stroll' || o.task.kind === 'tree') && o.playful > 0.4).slice(0, 5);
      if (others.length < 2) return this.#drop(f);
      const g: Game = { it: f, players: [f, ...others], until: this.t + 26, safe: this.t + 1.5 };
      this.games.push(g);
      this.#count('games of tag');
      for (const o of others) this.#start(o, 'tag', { until: this.t + 60 });
      for (const p of g.players) (p.game = g), (p.task!.stage = 1);
      this.#say(f, 'laugh');
    }
    const g = f.game!;
    if (g.it === f) {
      const prey = g.players.filter((p) => p !== f).sort((a, b) => near(f, a) - near(f, b))[0];
      if (!prey) return this.#drop(f);
      if (!this.#go(f, prey.x, prey.z, dt, 6, 1.75) || this.t < g.safe) return;
      [g.it, g.safe] = [prey, this.t + 1.4];
      this.#say(prey, 'wow', 1);
      f.laughs = this.t + 1;
      this.#warmTo(f, prey, 0.03);
      this.#warmTo(prey, f, 0.03);
      return;
    }
    const d = near(f, g.it);
    if (d > 62) {
      this.#look(f, g.it);
      this.#do(f, 'cheer');
      return;
    }
    // Run where there is room
    const t = f.task!;
    if (!f.goal || this.t > t.until - 34) {
      let best = -1e9;
      for (let i = 0; i < 7; i++) {
        const [x, z] = [f.x + (this.#r() - 0.5) * 120, 14 + this.#r() * (FRONT - 16)];
        const s = Math.hypot(x - g.it.x, z - g.it.z) - (x < 12 || x > this.W - 12 || this.#closed(x, z) ? 200 : 0);
        if (s > best) [best, t.x, t.z] = [s, x, z];
      }
      t.until = this.t + 36;
    }
    if (this.#go(f, clamp(t.x, 6, this.W - 6), t.z, dt, 4, 1.62)) t.until = this.t;
  }

  #work(f: Folk, t: Task, dt: number) {
    const r = this.#r;
    if (t.slot) {
      if (t.stage === 0) {
        if (!this.#go(f, t.slot.x, t.slot.z, dt)) return void (this.t > t.until + 60 && this.#drop(f));
        [t.stage, t.until] = [1, this.t + 110 + r() * 110];
      }
      f.face = t.slot.yaw;
      if (f.job === 'music') (f.held = 'accordion'), this.#do(f, 'play'), r() < dt / 7 && this.#say(f, 'note');
      else {
        this.#do(f, 'serve');
        const guest = t.place!.slots.find((s) => s.by?.task?.stage)?.by;
        if (guest) this.#look(f, guest);
        else if (f.job === 'santa' && r() < dt / 6) f.waves = this.t + 2.5;
      }
      if (f.job === 'santa') for (const n of NEEDS) f.need[n] = Math.max(f.need[n], 0.5);
      if (this.t > t.until && f.job !== 'santa') this.#drop(f);
      return;
    }
    // Rounds: letters to doors, or clearing snow
    f.held = f.job === 'post' ? 'letter' : 'shovel';
    if (t.stage === 0 || t.stage === 2) {
      if (t.stage === 0) t.until = this.t + 100;
      if (this.t > t.until) return this.#drop(f);
      t.door = this.doors[Math.floor(r() * this.doors.length)];
      [t.x, t.z] = f.job === 'post' ? [t.door.x, t.door.z + 5] : [clamp(f.x + (r() - 0.5) * 220, 10, this.W - 10), 46 + r() * 18];
      t.stage = 1;
      f.goal = null;
    }
    if (t.stage === 1 && this.#go(f, t.x, t.z, dt, 3)) [t.stage, t.beast, f.since] = [3, undefined, this.t];
    if (t.stage !== 3) return;
    f.face = f.job === 'post' ? Math.PI : 0.5;
    if (f.doing !== 'knock' && f.doing !== 'shovel') this.#do(f, f.job === 'post' ? 'knock' : 'shovel');
    if (this.t - f.since < (f.job === 'post' ? 2 : 9)) return;
    if (f.job === 'post' && t.door) {
      t.door.open = 1;
      const home = this.folk.filter((o) => this.doors[o.home] === t.door);
      const to = home[Math.floor(r() * home.length)];
      if (to && to !== f) (this.#remember(to, `${f.name} brought me a letter`), this.#warmTo(to, f, 0.05), this.#feel(to, 0.1));
      this.#count('letters');
    }
    this.#do(f, 'stand');
    t.stage = 2;
  }

  // Animals

  #roam(b: Beast, dt: number) {
    const r = this.#r;
    const o = b.owner;
    if (o?.away) {
      // Waiting at the door
      const door = this.doors[o.home];
      if (door) [b.tx, b.tz] = [door.x + 7, door.z + 6];
    }
    if (b.kind === 'fox') {
      const scary = this.around(b, 34)[0] ?? this.beasts.find((d) => d.kind === 'dog' && near(b, d) < 40);
      if (scary && this.t > b.poked + 0.5) [b.tx, b.tz, b.until] = [clamp(b.x + Math.sign(b.x - scary.x || 1) * 90, 5, this.W - 5), 12, this.t + 2];
    }
    if (b.kind === 'cat') {
      const dog = this.beasts.find((d) => d.kind === 'dog' && near(b, d) < 20);
      if (dog && this.t > b.until - 3) [b.tx, b.tz, b.until] = [clamp(b.x + Math.sign(b.x - dog.x || 1) * 60, 5, this.W - 5), 13 + r() * 45, this.t + 6];
    }
    if (this.t > b.until && !o?.away) {
      b.until = this.t + 2 + r() * (b.kind === 'cat' ? 14 : 5);
      if (o) {
        // Mostly at heel, sometimes off after a smell or a snowball
        const ball = this.balls.find((q) => near(b, q) < 60);
        [b.tx, b.tz] = ball ? [ball.x + ball.vx * 0.4, ball.z + 3] : r() < 0.7 ? [o.x + (r() - 0.5) * 16, o.z + 5] : [b.x + (r() - 0.5) * 70, b.z + (r() - 0.5) * 24];
      } else if (b.kind === 'cat') {
        const fire = this.places.filter((p) => p.kind === 'fire')[Math.floor(r() * 2)];
        [b.tx, b.tz] = fire && r() < 0.5 ? [fire.x + 12, fire.z + 7] : [b.x + (r() - 0.5) * 160, 12 + r() * 50];
      } else [b.tx, b.tz] = [r() * this.W, 11 + r() * 8];
    }
    if (o && !o.away && near(b, o) > 42) [b.tx, b.tz] = [o.x, o.z + 5];
    b.tx = clamp(b.tx, 4, this.W - 4);
    b.tz = clamp(b.tz, 10, FRONT);
    const [dx, dz] = [b.tx - b.x, b.tz - b.z];
    const d = Math.hypot(dx, dz);
    const pace = Math.min(d * 1.6, b.kind === 'cat' ? 13 : b.kind === 'fox' ? 26 : 23);
    b.sit = d < 2.5;
    if (b.sit) return;
    // Round things rather than through them
    let [vx, vz] = [dx / d, dz / d];
    if (this.#closed(b.x + vx * 6, b.z + vz * 6) && !this.#closed(b.x, b.z)) [vx, vz] = this.#closed(b.x - vz * 6, b.z + vx * 6) ? [vz, -vx] : [-vz, vx];
    b.x += vx * pace * dt;
    b.z = clamp(b.z + vz * pace * dt, 8, FRONT);
    b.step += pace * dt * 0.8;
    const to = Math.atan2(vx, vz + 0.4);
    let turn = (to - b.yaw) % (Math.PI * 2);
    if (turn > Math.PI) turn -= Math.PI * 2;
    if (turn < -Math.PI) turn += Math.PI * 2;
    b.yaw += turn * Math.min(1, dt * 7);
  }

  // From outside

  /** Somebody up there tapped them. */
  poke(f: Folk) {
    if (f.away) return;
    f.poked = this.t;
    f.eye = { x: f.x, z: 90, up: false, until: this.t + 3 };
    this.#say(f, f.mood > 0 ? 'wow' : 'what', 1.4);
    this.#remember(f, 'Something tapped me from the sky');
    this.#feel(f, 0.08);
    this.#count('pokes');
  }

  friends(f: Folk): { name: string; how: string }[] {
    const all = [...f.likes].filter(([, v]) => Math.abs(v) > 0.3).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    const kin = ([id]: [number, number]) => this.folk[id].family === f.family;
    return [...all.filter((l) => !kin(l)).slice(0, 3), ...all.filter(kin).slice(0, 2)].map(([id, v]) => {
      const o = this.folk[id];
      return { name: o.name, how: o.family === f.family ? 'family' : v < 0 ? 'can’t stand' : v > 0.7 ? 'best friend' : 'friend' };
    });
  }

  /** What someone is doing, in words. */
  describe(f: Folk): string {
    const t = f.task;
    if (f.doing === 'down') return 'Flat on the ice';
    if (f.chat && f.chat.people.length > 1) return `Talking with ${f.chat.people.filter((p) => p !== f).map((p) => p.name).join(' and ')}`;
    if (!t) return 'Thinking about what to do next';
    const going = t.stage === 0;
    const who = t.who?.name ?? 'someone';
    switch (t.kind) {
      case 'stroll': return f.held === 'mug' ? 'Out for a walk with some cocoa' : 'Out for a walk';
      case 'skate': return going ? 'Off to the ice' : 'Skating';
      case 'tree': return going ? 'Heading for the big tree' : f.doing === 'dance' ? 'Dancing by the tree' : 'Admiring the tree';
      case 'sing': return going ? 'Joining the choir' : 'Singing carols';
      case 'cocoa': return going ? 'Off to get some cocoa' : 'Buying cocoa';
      case 'toys': return going ? 'Off to buy a present' : 'Choosing a present';
      case 'santa': return going ? 'Running to see Santa' : 'Telling Santa a wish';
      case 'build': return going ? 'Going to help with the snowman' : 'Building a snowman';
      case 'topple': return 'Up to no good near the snowman';
      case 'sit': return going ? 'Looking for a seat' : 'Resting on the bench';
      case 'fire': return going ? 'Heading for the fire' : 'Warming up by the fire';
      case 'home': return going ? 'Going home' : 'At home';
      case 'seek': return `Going to talk to ${who}`;
      case 'talk': return 'Stopping for a chat';
      case 'snow': return `Throwing snowballs at ${who}`;
      case 'tag': return f.game?.it === f ? 'Playing tag, and it’s their turn to chase' : 'Playing tag';
      case 'give': return `Taking a present to ${who}`;
      case 'help': return `Helping ${who} up`;
      case 'pet': return `Making a fuss of ${t.beast?.name}`;
      case 'sled': return going ? `Asking ${who} for a sled ride` : 'Riding on the sled';
      case 'pull': return `Pulling ${who} on the sled`;
      case 'work': return { cocoa: 'Selling cocoa', toys: 'Selling presents', santa: 'Listening to wishes', music: 'Playing the accordion', post: 'Delivering letters', shovel: 'Clearing the snow' }[f.job!];
    }
  }
  /** Why, in their own words. */
  because(f: Folk): string {
    const t = f.task;
    if (!t || f.chat) return '';
    if (t.kind === 'give') return `“${t.who?.name} will love this.”`;
    if (t.kind === 'help') return '“That looked like it hurt.”';
    if (t.kind === 'topple') return '“Nobody will know it was me.”';
    if (t.kind === 'work') return '“Somebody has to do it.”';
    return ({ warm: '“I’m freezing.”', fed: '“I’m starving.”', rested: '“My feet are killing me.”', company: '“I could use some company.”', fun: '“I want some fun.”', useful: '“I want to do something nice.”', whim: '' } as Record<string, string>)[t.why] ?? '';
  }
  feeling = (f: Folk) => (f.mood > 0.6 ? 'Delighted' : f.mood > 0.25 ? 'Happy' : f.mood > -0.1 ? 'Content' : f.mood > -0.45 ? 'Grumpy' : 'Miserable');
  character(f: Folk): string {
    const all: [number, string][] = [[f.playful, 'playful'], [f.social, 'chatty'], [f.curious, 'curious'], [f.naughty * 1.15, 'mischievous'], [f.kind, 'kind'], [f.musical, 'musical'], [1 - f.social, 'shy'], [1 - f.kind, 'gruff'], [0.95 - f.playful, 'serious']];
    return all.sort((a, b) => b[0] - a[0]).slice(0, 2).map((x) => x[1]).join(' and ');
  }
}
