<script lang="ts">
  import { player } from '../../lib/player.svelte';
  import { store } from '../../lib/store.svelte';
  import { NEEDS, Village, type Door, type Folk } from './brain';
  import { embody } from './life';
  import { animal, Face, person, rest, strike, thing } from './people';
  import { plan } from './plan';
  import { asleep, bench, BUBBLE, bulb, carriage, engine, hands, opened, shadowOf, sled, DEPTH, hearth, HEIGHT, house, ICONS, lamp, pine, presents, sleigh, snowman, stall, star, tower, turned, type Bulb, type House } from './town';
  import { Bodies, DEEP, GLOW, Mesh, painter, random, SHADOW, UP, WHITE } from './voxel';

  let canvas = $state<HTMLCanvasElement>(); // the people and buildings
  let ground = $state<HTMLCanvasElement>(); // the sky and snow behind them
  let lost = $state(0);
  let w = $state(0);
  let h = $state(0);
  let mouse: { x: number; y: number } | null = null;
  /** Click someone to meet them. */
  let pick: (x: number, y: number) => void = () => {};
  interface Card { id: number; left: number; name: string; who: string; feeling: string; doing: string; because: string; needs: { name: string; v: number }[]; friends: { name: string; how: string }[]; memories: string[] }
  let card = $state.raw<Card | null>(null);
  let met = -1;
  const LABEL = { warm: 'Warm', fed: 'Fed', rested: 'Rested', company: 'Company', fun: 'Fun', useful: 'Useful' };
  const JOB = { cocoa: 'cocoa seller', toys: 'toy seller', santa: 'the one and only', music: 'musician', post: 'letter carrier', shovel: 'snow clearer' };

  // The graphics card can restart, after sleep for instance.
  $effect(() => {
    const c = canvas;
    if (!c) return;
    const gone = (e: Event) => (e.preventDefault(), (lost = -1));
    const again = () => (lost = 1);
    c.addEventListener('webglcontextlost', gone);
    c.addEventListener('webglcontextrestored', again);
    return () => (c.removeEventListener('webglcontextlost', gone), c.removeEventListener('webglcontextrestored', again));
  });

  $effect(() => {
    if (!canvas || !ground || !w || !h || lost < 0) return;
    const moving = store.settings.lively;
    const paint = painter(canvas);
    if (!paint) return;
    const dpr = Math.max(1, devicePixelRatio || 1);
    for (const c of [canvas, ground]) [c.width, c.height] = [Math.round(w * dpr), Math.round(h * dpr)];
    const s = h / HEIGHT; // pixels per unit
    const W = w / s;
    const back = h - DEPTH * DEEP * s; // where the houses meet the snow
    const [sx, sy] = [(x: number) => x * s, (y: number, z: number) => back + (z * DEEP - y * UP) * s];

    // What never moves is painted or built once.
    const town = new Mesh();
    const b = ground.getContext('2d')!;
    b.scale(dpr, dpr);
    b.imageSmoothingEnabled = false;
    const r = random(24);
    const sky = b.createLinearGradient(0, 0, 0, back);
    sky.addColorStop(0, '#081222'); sky.addColorStop(0.6, '#152c4c'); sky.addColorStop(1, '#33507a');
    b.fillStyle = sky;
    b.fillRect(0, 0, w, h);
    for (let i = 0; i < W / 9; i++) {
      b.fillStyle = `rgba(255,248,225,${0.25 + r() * 0.6})`;
      const k = r() < 0.12 ? 1.6 : 0.9;
      b.fillRect(sx(r() * W), r() * back * 0.75, k * s, k * s);
    }
    const [mx, my] = [w * 0.78, 5 * s];
    b.fillStyle = '#f7efd2';
    b.fillRect(mx - 3 * s, my - 4 * s, 6 * s, 8 * s); b.fillRect(mx - 4 * s, my - 3 * s, 8 * s, 6 * s);
    b.fillStyle = '#ddd2ae';
    b.fillRect(mx - 2 * s, my - 1 * s, 2 * s, 1.5 * s); b.fillRect(mx + 1 * s, my - 2 * s, s, s);
    // Stepped hills with far pines
    for (const [tall, c, top, seed] of [[30, '#1c3554', '#4d6d95', 0], [19, '#1a3f47', '#7f9dba', 5]] as const)
      for (let x = 0; x < W; x += 5) {
        const y = tall + Math.round((Math.sin(x / 53 + seed) + Math.sin(x / 21 + seed * 2) * 0.5) * 2) * 2.5;
        b.fillStyle = c; b.fillRect(sx(x), sy(y, 0), 5 * s + 1, y * s);
        b.fillStyle = top; b.fillRect(sx(x), sy(y, 0), 5 * s + 1, 1.6 * s);
        if (r() < 0.3) for (let i = 0; i < 4; i++) (b.fillStyle = i ? c : top), b.fillRect(sx(x + i * 0.6), sy(y + 9 - i * 2.4, 0), (5 - (3 - i) * 1.2) * s, 2.5 * s);
      }
    // Snow and a cobbled street
    for (let z = 0; z < DEPTH + 4; z += 2)
      for (let x = 0; x < W; x += 3) {
        const edge = Math.sin(x / 31) * 3 + Math.sin(x / 9) * 1.2;
        const street = z > 50 + edge && z < 65 + edge;
        const rail = z > 67 && z < 75;
        const k = r();
        const light = 176 + z * 0.62 + k * 13;
        b.fillStyle = street && k > 0.16 ? `rgb(${112 + k * 42},${112 + k * 38},${126 + k * 36})` : `rgb(${light - 15},${light + 1},${Math.min(255, light + 21)})`;
        if (rail && x % 9 < 3) b.fillStyle = `rgb(${84 + k * 20},${62 + k * 14},${50 + k * 10})`;
        b.fillRect(sx(x), sy(0, z), 3 * s + 0.6, 2 * DEEP * s + 0.6);
      }

    b.fillStyle = '#5d6878';
    for (const z of [68, 73.5]) b.fillRect(0, sy(0, z), w, 0.9 * s);
    const bulbs: Bulb[] = [];
    const smoke: { x: number; y: number; z: number }[] = [];
    const glows = new Mesh();
    const doors: (Door & { house: House; hx: number; hz: number })[] = [];
    const rooms: { house: House; x: number; z: number; w: number; n: number }[] = [];
    const clocks: { house: House; x: number; z: number }[] = [];
    const build = (o: House, x: number, z: number) => {
      town.add(o.boxes, x, z, 1, o.yaw);
      const at = (p: { x: number; y: number; z: number }) => { const q = turned(p.x, p.y, p.z, o.yaw); return { x: x + q.x, y: q.y, z: z + q.z }; };
      for (const p of o.windows) {
        const q = at(p);
        glows.dot(GLOW, q.x, q.y, q.z + 2, 26, 26, '#ffab46', 0.24);
        glows.flat(GLOW, q.x, q.z + 11, 26, 26, '#ffab46', 0.16);
      }
      o.bulbs.forEach((p, i) => bulbs.push(bulb(at(p), i)));
      if (o.smoke) smoke.push(at(o.smoke));
      if (o.clock) clocks.push({ house: o, x, z });
      else {
        const d = at(o.door);
        doors.push({ x: d.x, z: d.z, open: 0, house: o, hx: x, hz: z });
        o.windows.forEach((_, w) => r() < 0.4 && rooms.push({ house: o, x, z, w, n: r() * 100 }));
      }
    };
    let n = 1;
    for (let x = -4; x < W + 20; n++) {
      const o = n % 9 === 4 ? tower() : house(n);
      if (r() < 0.75) town.add(pine(24 + r() * 16).boxes, x + 2, 1, 1, r());
      build(o, x + o.w / 2 + 5, 4 + r() * 5);
      x += o.w + 3 + r() * 5;
      if (r() < 0.5) town.add(pine(13 + r() * 9).boxes, x, 11, 1, r());
    }

    // What there is to do, and what it looks like
    const { places, blocks, things } = plan(W);
    const lamps = things.filter((o) => o.what === 'lamp');
    const fires = things.filter((o) => o.what === 'fire');
    for (const { what, x, z } of things) {
      if (what === 'tree') {
        const t = pine(58, true, 0.27);
        town.add(t.boxes, x, z);
        town.add(star.map((o) => ({ ...o, y: o.y + 61 })), x, z);
        town.add(presents(3), x, z + 17);
        t.bulbs.forEach((p, j) => bulbs.push(bulb({ x: x + p.x, y: p.y, z: z + p.z }, j)));
      }
      if (what === 'pond') {
        for (const [k, c] of [[1.09, '#f3f8fc'], [1.03, '#8fb2cf'], [1, '#a9cbe4']] as const) {
          b.fillStyle = c;
          for (let q = -22; q < 22; q += 2) { const half = Math.floor((Math.sqrt(Math.max(0, 1 - (q / 22 / k) ** 2)) * 50 * k) / 3) * 3; b.fillRect(sx(x - half), sy(0, z + q), half * 2 * s, 2 * DEEP * s + 0.6); }
        }
        b.fillStyle = '#d6e9f6';
        for (let j = 0; j < 26; j++) b.fillRect(sx(x - 32 + r() * 56), sy(0, z - 14 + r() * 28), (3 + r() * 9) * s, 0.7 * s);
      }
      if (what === 'cocoa') town.add(stall(1), x, z);
      if (what === 'toys') town.add(stall(2), x, z);
      if (what === 'sleigh') town.add(sleigh, x, z, 1, 0.25);
      if (what === 'bench') town.add(bench, x, z);
      if (what === 'lamp') town.add(lamp, x, z);
      if (what === 'fire') (town.add(hearth, x, z), glows.flat(GLOW, x, z, 74, 60, '#ff9a3c', 0.42));
    }
    for (const l of lamps) {
      glows.dot(GLOW, l.x, 33, l.z + 4, 40, 40, '#ffbe5f', 0.5);
      glows.flat(GLOW, l.x, l.z, 58, 50, '#ffbe5f', 0.3);
    }

    const village = new Village({ W, places, doors, blocks, count: Math.max(12, Math.min(130, Math.round(W / 11))), seed: Math.floor(Math.random() * 1e9) }, store.folk);
    const { folk, beasts } = village;
    const builds = beasts.map((q) => animal(q.kind, q.seed));
    const herd = things.filter((o) => o.what === 'sleigh').flatMap((o) => [[-20, -6, 1], [-34, 4, 4], [-38, -12, 8]].map(([x, z, n]) => ({ x: o.x + x, z: o.z + z, yaw: ((n % 5) - 2) * 0.35, build: animal('deer', n), n })));
    // Bodies: the villagers, then the train's passengers, then whoever is up in the sleigh
    const locals = folk.map((f) => person(f.seed, f.look));
    const tourists = Array.from({ length: 6 }, (_, i) => person(700 + i, { kid: i % 2 === 0 }));
    const pilot = person(777, { santa: true, beard: true });
    const everyone = [...locals, ...tourists, pilot];
    const bodies = new Bodies(everyone.map((p) => p.parts));
    const TRAIN = locals.length;
    const PILOT = everyone.length - 1;

    const t0 = () => village.t;
    const [shadows, people, air] = [new Mesh(), new Mesh(), new Mesh()];
    interface Puff { x: number; y: number; z: number; vx: number; vy: number; age: number; life: number; k: number; c: string; note?: boolean }
    let puffs: Puff[] = [];
    const puff = (p: Omit<Puff, 'age'>) => puffs.push({ ...p, age: 0 });
    let t = 0;
    // The beat, from the low notes of whatever is playing
    const bins = new Uint8Array(512);
    let [beat, sinceBeat, usual, kick] = [0, 0, 0, 0];
    const listen = (dt: number, music: boolean) => {
      kick *= Math.exp(-dt * 7);
      sinceBeat += dt;
      if (!music) return;
      let low = 0;
      if (player.analyser) {
        player.analyser.getByteFrequencyData(bins);
        for (let i = 1; i < 5; i++) low += bins[i] / 1020;
      }
      const hit = low > usual * 1.06 + 0.015 && sinceBeat > 0.3;
      usual += (low - usual) * Math.min(1, dt * 5);
      // Songs without a drum still get a pulse.
      if (hit || sinceBeat > 0.66) [beat, sinceBeat, kick] = [beat + 1, 0, 1];
    };
    // The train comes by now and then, and so does somebody overhead.
    const train = { x: -400, dir: 1, wait: 9 };
    const flight = { x: -200, wait: 24 };
    const team = animal('deer', 1);
    const flakes = Array.from({ length: moving ? Math.round(W / 9) : 0 }, () => ({ x: Math.random() * W, y: Math.random() * 60, z: Math.random() * 76, v: 5 + Math.random() * 5, n: Math.random() * 9 }));
    const express = (dt: number) => {
      village.out.train = null;
      if (train.wait > 0) {
        train.wait -= dt;
        if (train.wait <= 0) [train.dir, train.x] = [Math.random() < 0.5 ? 1 : -1, 0];
        return;
      }
      train.x += 34 * dt;
      const at = (back: number) => (train.dir > 0 ? train.x - 20 - back : W + 20 - train.x + back);
      village.out.train = at(30);
      const turn = train.x / 2.6;
      // Seen from the side, a little towards us; it only ever turns by mirroring.
      const yaw = train.dir > 0 ? 0 : Math.PI;
      const side = (boxes: ReturnType<typeof engine>) => (train.dir > 0 ? boxes : boxes.map((o) => ({ ...o, z: -o.z - o.d, pz: -(o.pz ?? 0), rz: o.rz })));
      const chug = Math.abs(Math.sin(train.x / 5)) * 0.35;
      people.add(side(engine(turn)), at(0), 70.5, 0.9, yaw, chug);
      air.dot(GLOW, at(-20), 11, 73, 34, 26, '#ffe9a8', 0.55);
      tourists.forEach((o, i) => {
        const back = 29 + Math.floor(i / 2) * 27;
        if (i % 2 === 0) people.add(side(carriage(i / 2, turn)), at(back), 70.5, 0.9, yaw, chug);
        const waving = i % 3 > 0;
        strike(bodies, TRAIN + i, o, { ...rest(), sit: true, ro: waving ? 2.3 + Math.sin(t * 8 + i) * 0.3 : 0.2, re: 0.3, lo: 0.2, head: Math.sin(t + i) * 0.5, flap: 0.8 }, at(back + (i % 2 ? 5 : -5)), 70, 0.7, 0.3 * train.dir, 4 + chug);
        bodies.face(TRAIN + i, waving ? Face.smile : Face.calm);
      });
      if (at(0) > -10 && at(0) < W + 10 && Math.random() < dt * 14) puff({ x: at(-7.6), y: 23, z: 70, vx: -train.dir * 5, vy: 8, life: 2.2, k: 2.6, c: '#dfe7f0' });
      if (train.x > W + 170) (train.wait = 28 + Math.random() * 25), tourists.forEach((_, i) => bodies.hide(TRAIN + i));
    };
    const overhead = (dt: number) => {
      village.out.flight = null;
      if (flight.wait > 0) {
        flight.wait -= dt;
        if (flight.wait <= 0) flight.x = -20;
        return;
      }
      flight.x += 30 * dt;
      village.out.flight = flight.x;
      const y = (k: number) => 58 + Math.sin((flight.x + k) / 34) * 2.4;
      for (let i = 0; i < 4; i++) people.add(team(t * 11 + i, 0), flight.x + 12 + i * 7, 14, 0.32, Math.PI / 2, y(12 + i * 7));
      people.add(sleigh.map((o) => ({ ...o, x: -o.x - o.w })), flight.x, 14, 0.34, 0, y(0));
      strike(bodies, PILOT, pilot, { ...rest(), sit: true, ro: 2.4 + Math.sin(t * 7) * 0.4 }, flight.x + 1, 15, 0.3, 0.9, y(0) + 2);
      if (Math.random() < dt * 26) puff({ x: flight.x - 5, y: y(0) + Math.random() * 3, z: 14, vx: -2, vy: -4, life: 1.5, k: 0.9, c: ['#ffe27a', '#ffffff', '#ffb0a8'][Math.floor(Math.random() * 3)] });
      if (flight.x > W + 60) (flight.wait = 50 + Math.random() * 40), bodies.hide(PILOT);
    };
    let lastPuff = 0;
    const draw = (dt: number) => {
      t += dt;
      const music = player.status === 'playing';
      if (moving) listen(dt, music);
      const wind = 0.35 + Math.sin(t * 0.37) * 0.3 + Math.max(0, Math.sin(t * 0.21)) ** 8 * 1.2;
      Object.assign(village.out, { music, beat, song: music ? player.song.slice(0, 60) : '', mouse: mouse && moving ? { x: mouse.x / s, z: (mouse.y - back) / s / DEEP } : null });
      if (moving) village.tick(dt);
      shadows.clear(); people.clear(); air.clear();
      folk.forEach((f, i) => {
        if (f.away) return bodies.hide(i);
        const { pose, face } = embody(f, village, dt, wind);
        const body = locals[i];
        const size = body.scale * (0.8 + f.z * 0.0022); // a little smaller further away
        const riding = f.doing === 'ride';
        strike(bodies, i, body, pose, f.x, f.z, riding ? size * 0.9 : size, f.yaw, riding ? 1.5 : 0);
        bodies.face(i, face);
        shadows.flat(SHADOW, f.x, f.z, 17 * body.scale, 13 * body.scale);
        if (riding) people.add(sled, f.x, f.z, 0.95, f.yaw);
        if (f.held) {
          const held = thing(f.held, f.id % 5);
          people.ride(held.boxes, bodies.bones, bodies.at(i) + held.bone * 12);
        }
        if (f.held === 'lantern') air.dot(GLOW, f.x, 8, f.z + 6, 28, 28, '#ffbe5f', 0.5);
        const top = (f.age === 'child' ? 30 : 41) - (f.doing === 'sit' || f.doing === 'down' || f.doing === 'crouch' ? 6 : 0);
        if (f.bubble) {
          const pop = Math.min(1, (f.bubble.until - t0()) * 6);
          air.dot(BUBBLE, f.x, top + 6, f.z + 3, 10 * pop, 11 * pop, '#ffffff', 0.96);
          air.dot(ICONS[f.bubble.icon], f.x, top + 6.6, f.z + 4, 6.6 * pop, 6.6 * pop, '#ffffff');
        }
        if (i === met) {
          air.dot(WHITE, f.x, top + (f.bubble ? 16 : 3) + Math.sin(t * 5), f.z + 5, 3.4, 1.4, '#ffcb57');
          air.dot(WHITE, f.x, top + (f.bubble ? 15 : 2) + Math.sin(t * 5), f.z + 5, 1.4, 1.4, '#ffcb57');
          air.flat(GLOW, f.x, f.z, 34, 26, '#ffcb57', 0.8);
        }
      });
      beasts.forEach((q, i) => {
        const hop = t0() - q.poked < 0.6 ? Math.sin(((t0() - q.poked) / 0.6) * Math.PI) * 7 : 0;
        people.add(builds[i](q.step, t * (q.kind === 'cat' ? 1.5 : q.happy > t0() ? 16 : 8) + q.seed, q.sit), q.x, q.z, 0.8 + q.z * 0.0022, q.yaw, hop);
        shadows.flat(SHADOW, q.x, q.z, 13, 11);
      });
      for (const q of herd) (people.add(q.build(0, t * 2 + q.n), q.x, q.z, 0.86, q.yaw), shadows.flat(SHADOW, q.x, q.z, 20, 15));
      for (const q of places) if (q.kind === 'snowman' && q.built > 0.02) people.add(snowman(q.built >= 1 ? 6 : Math.floor(q.built * 6)), q.x, q.z, 0.9, 0.15);
      for (const q of village.balls) air.dot(WHITE, q.x, q.y, q.z, 2.4, 2.4, '#ffffff');
      for (const q of village.splats.splice(0)) for (let j = 0; j < (q.big ? 26 : 6); j++) puff({ x: q.x, y: q.y, z: q.z, vx: (Math.random() - 0.5) * (q.big ? 34 : 18), vy: (q.big ? 14 : 5) * Math.random(), life: q.big ? 0.9 : 0.4, k: q.big ? 2.6 : 1.4, c: '#ffffff' });
      for (const q of fires) {
        for (let j = 0; j < 7; j++) {
          const k = (t * 1.5 + j * 0.37) % 1;
          air.dot(WHITE, q.x + Math.sin(j * 2.4 + t * 3) * 2.6 * (1 - k), 3 + k * 10, q.z + 2, 3.4 * (1 - k) + 0.6, 3.8 * (1 - k) + 0.6, k < 0.3 ? '#ffe27a' : k < 0.65 ? '#ff9a3c' : '#e2502c', 1 - k * 0.6);
        }
        air.dot(GLOW, q.x, 9, q.z + 3, 46 + Math.sin(t * 11) * 3, 40, '#ff9a3c', 0.5);
      }
      for (const d of doors) {
        if (d.open <= 0) continue;
        people.add(opened(d.house.door, Math.min(1, d.open * 2)), d.hx, d.hz, 1, d.house.yaw);
        air.dot(GLOW, d.x, 7, d.z + 4, 30, 30, '#ffb95a', Math.min(0.5, d.open));
      }
      for (const o of rooms) {
        const k = (t + o.n * 3) % 42;
        const p = o.house.windows[o.w];
        if (o.n < 45 ? k < 15 : false) people.add([asleep(p)], o.x, o.z, 1, o.house.yaw);
        else if (k > 20 && k < 23) people.add(shadowOf(p, (k - 21.5) / 1.5), o.x, o.z, 1, o.house.yaw);
      }
      for (const o of clocks) people.add(hands(o.house.clock!, new Date()), o.x, o.z, 1, o.house.yaw);
      if (moving) (express(dt), overhead(dt));
      for (const q of flakes) {
        q.y -= q.v * dt;
        q.x += (wind * 7 + Math.sin(t * 1.4 + q.n) * 2) * dt;
        if (q.y < 0) [q.y, q.x] = [62, Math.random() * W];
        if (q.x > W) q.x -= W;
        air.dot(WHITE, q.x, q.y, q.z, 0.9, 0.9, '#ffffff', 0.85);
      }
      for (const q of bulbs) {
        // With music on, every other bulb goes with the beat.
        const on = !moving || (music ? (q.n + beat) % 2 === 0 : Math.sin(t * 2.2 + q.n * 2.1) > -0.55);
        air.dot(WHITE, q.x, q.y, q.z + 0.6, 1.5, 1.5, q.c, on ? 1 : 0.4);
        if (on && q.n % 4 < 2) air.dot(GLOW, q.x, q.y, q.z + 0.7, 7 + kick * 5, 7 + kick * 5, q.c, 0.35);
      }
      if (moving && t - lastPuff > 0.32) {
        lastPuff = t;
        for (const q of smoke) if (Math.random() < 0.6) puff({ ...q, vx: 1 + wind * 5, vy: 5, life: 3.4, k: 2, c: '#b9c6d6' });
        for (const f of folk) {
          if (f.away) continue;
          if (f.held === 'mug' && Math.random() < 0.35) puff({ x: f.x + 3, y: 19, z: f.z + 4, vx: 0, vy: 5, life: 1.1, k: 1.1, c: '#ffffff' });
          if ((f.doing === 'sing' || f.doing === 'play') && Math.random() < 0.08) puff({ x: f.x, y: 36, z: f.z, vx: (Math.random() - 0.5) * 5, vy: 8, life: 1.8, k: 1.1, c: ['#ffd86b', '#ff8f86', '#8fd0ff'][Math.floor(Math.random() * 3)], note: true });
        }
        for (const q of fires) puff({ x: q.x, y: 13, z: q.z, vx: 1 + wind * 4, vy: 8, life: 1.6, k: 0.7, c: '#ffb04a' });
      }
      puffs = puffs.filter((q) => (q.age += dt) < q.life);
      for (const q of puffs) {
        [q.x, q.y] = [q.x + q.vx * dt, q.y + q.vy * dt];
        const k = q.age / q.life;
        if (q.note) {
          air.dot(WHITE, q.x, q.y, q.z, 2.2, 1.7, q.c, 1 - k);
          air.dot(WHITE, q.x + 0.8, q.y + 2.2, q.z, 0.8, 5, q.c, 1 - k);
          air.dot(WHITE, q.x + 1.6, q.y + 4.6, q.z, 2.2, 1.1, q.c, 1 - k);
        } else air.dot(WHITE, q.x, q.y, q.z, q.k * (1 + k * 1.4), q.k * (1 + k * 1.4), q.c, (1 - k) * 0.5);
      }
      paint.begin(W, HEIGHT, HEIGHT - DEPTH * DEEP);
      paint.draw(shadows, false);
      paint.draw(town, true, true);
      paint.draw(people, true);
      paint.crowd(bodies);
      paint.draw(glows, false, true);
      paint.draw(air, false);
    };

    const meet = () => {
      const f = folk[met];
      if (!f) return void (card = null);
      const age = { child: 'child', grown: '', old: 'elder' }[f.age];
      card = {
        id: met, left: Math.round(sx(f.away ? doors[f.home].x : f.x)), name: f.job === 'santa' ? 'Santa' : `${f.name} ${f.family}`,
        who: [f.job ? JOB[f.job] : age, village.character(f)].filter(Boolean).join(', '),
        feeling: village.feeling(f), doing: village.describe(f), because: village.because(f), friends: village.friends(f), memories: f.memories.slice(0, 3).map((m) => m.text),
        needs: NEEDS.map((n) => ({ name: LABEL[n], v: Math.round(f.need[n] * 100) })),
      };
    };
    pick = (px, py) => {
      const at = (q: { x: number; z: number }) => Math.hypot(sx(q.x) - px, sy(15, q.z) - py);
      const f = folk.reduce<Folk | null>((a, o) => (o.away || (a && at(a) <= at(o)) ? a : o), null);
      const q = beasts.reduce((a, o) => (at(o) < at(a) ? o : a));
      if (moving && at(q) < 9 * s && (!f || at(q) < at(f))) {
        [q.poked, q.happy] = [village.t, village.t + 4];
        for (let i = 0; i < 5; i++) puff({ x: q.x, y: 14, z: q.z + 2, vx: Math.cos(i * 1.3) * 9, vy: 12, life: 0.8, k: 1.5, c: '#ff6b6b' });
        return;
      }
      if (!f || at(f) > 20 * s) return void ((met = -1), (card = null));
      met = f.id;
      meet();
      if (!moving) return;
      village.poke(f);
      for (let i = 0; i < 9; i++) puff({ x: f.x, y: 34, z: f.z + 2, vx: Math.cos(i * 0.7) * 13, vy: 9 + Math.sin(i * 0.7) * 11, life: 0.9, k: 1.5, c: ['#ffd86b', '#ff6b6b', '#45cf7c'][i % 3] });
    };

    // Life has been going on for a while when we look in.
    for (let i = 0; i < 1300; i++) village.tick(0.1);
    village.splats.length = 0;
    everyone.forEach((_, i) => i >= TRAIN && bodies.hide(i));
    draw(0);
    const keep = () => (store.folk = village.keep());
    if (!moving) return () => (keep(), paint.end());
    let last = performance.now();
    let [cost, skip, shown, saved] = [0, false, 0, last];
    let frame = requestAnimationFrame(function live(now) {
      frame = requestAnimationFrame(live);
      // Every picture the screen can show; every other one on a computer that can't keep up.
      skip = cost > 9 && !skip;
      if (skip) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const from = performance.now();
      draw(dt);
      cost += (performance.now() - from - cost) * 0.05;
      if (now - shown > 350 && (met >= 0 || card)) (shown = now), meet();
      if (now - saved > 120_000) (saved = now), keep(), store.save();
    });
    return () => (cancelAnimationFrame(frame), keep(), paint.end());
  });
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && ((met = -1), (card = null))} />
{#if store.settings.village}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="village" aria-hidden="true" bind:clientWidth={w} bind:clientHeight={h} onclick={(e) => pick(e.offsetX, e.offsetY)} onpointermove={(e) => (mouse = { x: e.offsetX, y: e.offsetY })} onpointerleave={() => (mouse = null)}><canvas bind:this={ground}></canvas><canvas bind:this={canvas}></canvas></div>
  {#if !store.settings.lively}
    <button class="wake" onclick={() => ((store.settings.lively = true), store.save())}><svg viewBox="0 0 10 12" width="10" height="12" aria-hidden="true"><path d="M0 0l10 6-10 6z" fill="currentColor" /></svg>Bring the village to life</button>
  {/if}
  {#if card}
    <section class="card" style:left="clamp(12px, {card.left - 150}px, calc(100% - 312px))" style:--tip="{card.left}px" aria-label="About {card.name}">
      <header><b class="clip">{card.name}</b><span>{card.feeling}</span><button onclick={() => ((met = -1), (card = null))} aria-label="Close">×</button></header>
      <p class="soft clip">{card.who}</p>
      <p>{card.doing}{#if card.because}{' '}<i>{card.because}</i>{/if}</p>
      <ul class="needs">{#each card.needs as n (n.name)}<li title="{n.name}: {n.v}%"><span>{n.name}</span><b style:--v="{n.v}%" class={{ low: n.v < 25 }}></b></li>{/each}</ul>
      {#if card.friends.length}<p class="soft">{#each card.friends as f, i}{i ? ', ' : ''}{f.name} ({f.how}){/each}</p>{/if}
      {#if card.memories.length}<ul class="soft mem">{#each card.memories as m}<li class="clip">{m}</li>{/each}</ul>{/if}
    </section>
  {/if}
{/if}
<!-- Snow lying on the player. -->
<svg class="drift" aria-hidden="true" width="100%" height="15">
  <defs>
    <pattern id="xmas-drift" width="640" height="30" patternUnits="userSpaceOnUse">
      <path class="shade" d="M0 9C40 3 80 3 128 8S210 12 262 6s96-5 140 1 92 6 134 1 72-4 104 1V15H0z" />
      <path class="snow" d="M0 7C40 1 80 1 128 6S210 10 262 4s96-5 140 1 92 6 134 1 72-4 104 1V11C600 14 560 9 520 12S430 14 390 11 300 13 250 11 150 14 100 11 30 13 0 11z" />
    </pattern>
  </defs>
  <rect width="100%" height="15" fill="url(#xmas-drift)" />
</svg>

<style>
  .drift { position: absolute; left: 0; top: -9px; z-index: 12; pointer-events: none; }
  .village ~ .drift { top: -4px; }
  .snow { fill: light-dark(#fff, #eaf2f8); }
  .shade { fill: #a9c0d3; }
  /* The village stands on the player, which makes room for it. */
  .village { position: absolute; left: 0; right: 0; bottom: calc(100% - 8px); height: calc(var(--village) + 8px); overflow: hidden; background: #152c4c; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  .village { cursor: pointer; }
  .wake { position: absolute; left: 50%; bottom: calc(100% + var(--village) - 48px); translate: -50%; z-index: 13; display: flex; align-items: center; gap: 9px; padding: 8px 16px; border-radius: 99px; background: #fff; color: #14263f; font-weight: 700; white-space: nowrap; box-shadow: 0 3px 12px #0008; }
  .wake:hover { background: #ffe9b0; }
  .card { position: absolute; bottom: calc(100% + var(--village) + 8px); width: 300px; z-index: 20; padding: 12px 14px; border-radius: 10px; background: var(--raised); color: var(--ink); border: 1px solid var(--line); box-shadow: 0 10px 30px #0007; font-size: 14px; display: grid; gap: 6px; }
  .card header { display: flex; align-items: baseline; gap: 10px; }
  .card header b { flex: 1; font-size: 17px; font-weight: 700; }
  .card header span { color: var(--accent); font-weight: 600; }
  .card button { width: 26px; height: 26px; border-radius: 6px; font-size: 20px; line-height: 1; }
  .card button:hover { background: var(--hover); }
  .needs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px 12px; font-size: 13px; }
  .needs b { display: block; height: 5px; margin-top: 2px; border-radius: 3px; background: linear-gradient(90deg, #35a36a var(--v), var(--line) var(--v)); }
  .needs b.low { background: linear-gradient(90deg, #e0503f var(--v), var(--line) var(--v)); }
  .mem { border-top: 1px solid var(--line); padding-top: 6px; }
  :global(footer:has(> .village)) { --village: 128px; margin-top: var(--village); }
  @media (max-height: 859px) { :global(footer:has(> .village)) { --village: 108px; } }
  @media (max-height: 699px) { :global(footer:has(> .village)) { --village: 72px; } }
  @media (max-height: 579px) { .village, .wake { display: none; } :global(footer:has(> .village)) { margin-top: 0; } }
</style>
