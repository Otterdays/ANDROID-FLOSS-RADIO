<script lang="ts">
  import { player } from '../../lib/player.svelte';
  import { store } from '../../lib/store.svelte';
  import { crowd, recast, scenes, type Actor, type Ball, type Door, type Mood } from './life';
  import { animal, person, rest } from './people';
  import { asleep, bench, bulb, carriage, engine, hands, opened, shadowOf, DEPTH, HEIGHT, house, lamp, pine, presents, sleigh, snowman, stall, star, tower, turned, type Bulb, type House } from './town';
  import { DEEP, GLOW, Mesh, painter, random, SHADOW, UP, WHITE } from './voxel';

  let canvas = $state<HTMLCanvasElement>(); // the people and buildings
  let ground = $state<HTMLCanvasElement>(); // the sky and snow behind them
  let lost = $state(0);
  let w = $state(0);
  let h = $state(0);
  let poke: (x: number, y: number) => void = () => {};
  let mouse: { x: number; y: number } | null = null;

  const FIRST = ['square', 'market', 'pond', 'choir', 'santa', 'snowman', 'snowfight', 'bench', 'toys'];
  const AGAIN = ['bench', 'choir', 'snowfight', 'market', 'snowman', 'pond', 'toys'];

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
    recast();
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

    // Scenes side by side, as many as fit, with the spare room shared out
    const cast: Actor[] = [];
    const balls: Ball[] = [];
    const chosen: string[] = [];
    let used = 0;
    for (const name of [...FIRST, ...AGAIN, ...AGAIN, ...AGAIN]) if (used + scenes[name].width + 10 <= W) (chosen.push(name), (used += scenes[name].width + 10));
    const gap = (W - used) / Math.max(1, chosen.length);
    let at = gap / 2;
    const lamps: { x: number; z: number }[] = [];
    // The square belongs in the middle.
    const order = chosen.length > 3 ? [...chosen.slice(1, 1 + (chosen.length >> 1)), chosen[0], ...chosen.slice(1 + (chosen.length >> 1))] : chosen;
    order.forEach((name, i) => {
      const scene = scenes[name];
      const x = at + scene.width / 2 + 5;
      at += scene.width + 10 + gap;
      if (scene.still === 'tree') {
        const t = pine(58, true, 0.27);
        town.add(t.boxes, x, 29);
        town.add(star.map((o) => ({ ...o, y: o.y + 61 })), x, 29);
        town.add(presents(3), x, 46);
        t.bulbs.forEach((p, j) => bulbs.push(bulb({ x: x + p.x, y: p.y, z: 29 + p.z }, j)));
      }
      if (scene.still === 'pond') {
        for (const [k, c] of [[1.09, '#f3f8fc'], [1.03, '#8fb2cf'], [1, '#a9cbe4']] as const) {
          b.fillStyle = c;
          for (let z = -22; z < 22; z += 2) { const half = Math.floor((Math.sqrt(Math.max(0, 1 - (z / 22 / k) ** 2)) * 50 * k) / 3) * 3; b.fillRect(sx(x - half), sy(0, 40 + z), half * 2 * s, 2 * DEEP * s + 0.6); }
        }
        b.fillStyle = '#d6e9f6';
        for (let j = 0; j < 26; j++) b.fillRect(sx(x - 32 + r() * 56), sy(0, 26 + r() * 28), (3 + r() * 9) * s, 0.7 * s);
      }
      if (scene.still === 'stall' || scene.still === 'stall2') town.add(stall(scene.still === 'stall' ? 1 + (i % 2) * 2 : 2), x, 30);
      if (scene.still === 'sleigh') town.add(sleigh, x - 18, 30, 1, 0.25);
      if (scene.still === 'bench') town.add(bench, x, 32);
      if (scene.still === 'snowman') town.add(snowman(), x, 34, 1, 0.15);
      cast.push(...scene.actors(x, balls));
      lamps.push({ x: at - gap / 2 - 1, z: 50 });
    });
    for (const l of lamps) town.add(lamp, l.x, l.z);
    cast.push(...crowd(Math.round(W / 34), () => W, doors));

    for (const l of lamps) {
      glows.dot(GLOW, l.x, 33, l.z + 4, 40, 40, '#ffbe5f', 0.5);
      glows.flat(GLOW, l.x, l.z, 58, 50, '#ffbe5f', 0.3);
    }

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
    const riders = Array.from({ length: 6 }, (_, i) => ({ who: person(700 + i, { kid: i % 2 === 0 }), pose: rest() }));
    const flight = { x: -200, wait: 24 };
    const team = animal('deer', 1);
    const pilot = person(777, { santa: true, beard: true });
    const flakes = Array.from({ length: moving ? Math.round(W / 9) : 0 }, () => ({ x: Math.random() * W, y: Math.random() * 60, z: Math.random() * 76, v: 5 + Math.random() * 5, n: Math.random() * 9 }));
    const express = (dt: number, m: Mood) => {
      if (train.wait > 0) {
        train.wait -= dt;
        if (train.wait <= 0) [train.dir, train.x] = [Math.random() < 0.5 ? 1 : -1, 0];
        return;
      }
      train.x += 34 * dt;
      const at = (back: number) => (train.dir > 0 ? train.x - 20 - back : W + 20 - train.x + back);
      const turn = train.x / 2.6;
      // Seen from the side, a little towards us; it only ever turns by mirroring.
      const yaw = train.dir > 0 ? 0 : Math.PI;
      const side = (boxes: ReturnType<typeof engine>) => (train.dir > 0 ? boxes : boxes.map((o) => ({ ...o, z: -o.z - o.d, pz: -(o.pz ?? 0), rz: o.rz })));
      const chug = Math.abs(Math.sin(train.x / 5)) * 0.35;
      people.add(side(engine(turn)), at(0), 70.5, 0.9, yaw, chug);
      air.dot(GLOW, at(-20), 11, 73, 34, 26, '#ffe9a8', 0.55);
      riders.forEach((o, i) => {
        const car = Math.floor(i / 2);
        const back = 29 + car * 27;
        if (i % 2 === 0) people.add(side(carriage(car, turn)), at(back), 70.5, 0.9, yaw, chug);
        Object.assign(o.pose, { sit: true, ro: i % 3 ? 2.3 + Math.sin(m.t * 8 + i) * 0.3 : 0.2, re: 0.3, lo: 0.2, head: Math.sin(m.t + i) * 0.5, sing: i % 3 > 0, flap: 0.8 });
        people.add(o.who.boxes(o.pose), at(back + (i % 2 ? 5 : -5)), 70, 0.7, 0.3 * train.dir, 4 + chug);
      });
      if (at(0) > -10 && at(0) < W + 10 && Math.random() < dt * 14) puff({ x: at(-7.6), y: 23, z: 70, vx: -train.dir * 5, vy: 8, life: 2.2, k: 2.6, c: '#dfe7f0' });
      if (train.x > W + 170) train.wait = 28 + Math.random() * 25;
    };
    const overhead = (dt: number, m: Mood) => {
      if (flight.wait > 0) {
        flight.wait -= dt;
        if (flight.wait <= 0) flight.x = -20;
        return;
      }
      flight.x += 30 * dt;
      const y = (k: number) => 58 + Math.sin((flight.x + k) / 34) * 2.4;
      for (let i = 0; i < 4; i++) people.add(team(m.t * 11 + i, 0), flight.x + 12 + i * 7, 14, 0.32, Math.PI / 2, y(12 + i * 7));
      people.add(sleigh.map((o) => ({ ...o, x: -o.x - o.w })), flight.x, 14, 0.34, 0, y(0));
      people.add(pilot.boxes({ ...rest(), sit: true, ro: 2.4 + Math.sin(m.t * 7) * 0.4 }), flight.x + 1, 15, 0.3, 0.9, y(0) + 2);
      if (Math.random() < dt * 26) puff({ x: flight.x - 5, y: y(0) + Math.random() * 3, z: 14, vx: -2, vy: -4, life: 1.5, k: 0.9, c: ['#ffe27a', '#ffffff', '#ffb0a8'][Math.floor(Math.random() * 3)] });
      if (flight.x > W + 60) flight.wait = 50 + Math.random() * 40;
    };
    let lastPuff = 0;
    const draw = (dt: number) => {
      t += dt;
      const music = player.status === 'playing';
      if (moving) listen(dt, music);
      const wind = 0.35 + Math.sin(t * 0.37) * 0.3 + Math.max(0, Math.sin(t * 0.21)) ** 8 * 1.2;
      const m: Mood = { t, dt, music, beat, wind, look: mouse && moving ? { x: mouse.x / s, z: (mouse.y - back) / s / DEEP } : null };
      shadows.clear(); people.clear(); air.clear();
      for (const a of cast) {
        const boxes = a.boxes(m); // moves them, too
        if (a.away) continue;
        // A little smaller further away
        people.add(boxes, a.x, a.z, a.scale * (0.8 + a.z * 0.0022), a.yaw);
        shadows.flat(SHADOW, a.x, a.z, 17 * a.scale, 13 * a.scale);
        if (a.glow) air.dot(GLOW, a.x, 8, a.z + 6, a.glow * 2, a.glow * 2, '#ffbe5f', 0.5);
      }
      for (const d of doors) {
        if (d.open <= 0) continue;
        d.open -= dt * 1.4;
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
      if (moving) (express(dt, m), overhead(dt, m));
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
      for (let i = balls.length - 1; i >= 0; i--) {
        const q = balls[i];
        q.vy -= 46 * dt;
        [q.x, q.y, q.z] = [q.x + q.vx * dt, q.y + q.vy * dt, q.z + q.vz * dt];
        air.dot(WHITE, q.x, q.y, q.z, 2.4, 2.4, '#ffffff');
        if (q.y > 0) continue;
        balls.splice(i, 1);
        for (let j = 0; j < 4; j++) puff({ x: q.x, y: 1, z: q.z, vx: (Math.random() - 0.5) * 16, vy: 7 * Math.random(), life: 0.4, k: 1.3, c: '#ffffff' });
      }
      if (moving && t - lastPuff > 0.32) {
        lastPuff = t;
        for (const q of smoke) if (Math.random() < 0.6) puff({ ...q, vx: 1 + wind * 5, vy: 5, life: 3.4, k: 2, c: '#b9c6d6' });
        for (const a of cast) {
          if (a.breath === 'steam' && Math.random() < 0.35) puff({ x: a.x + 4, y: 19, z: a.z + 4, vx: 0, vy: 5, life: 1.1, k: 1.1, c: '#ffffff' });
          if (a.breath === 'note' && Math.random() < 0.16) puff({ x: a.x, y: 36, z: a.z, vx: (Math.random() - 0.5) * 5, vy: 8, life: 1.8, k: 1.1, c: ['#ffd86b', '#ff8f86', '#8fd0ff'][Math.floor(Math.random() * 3)], note: true });
        }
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
      paint.draw(glows, false, true);
      paint.draw(air, false);
    };

    poke = (px, py) => {
      const near = cast.map((a) => ({ a, d: Math.hypot(sx(a.x) - px, sy(14, a.z) - py) })).sort((p, q) => p.d - q.d)[0];
      if (!moving || !near || near.d > 20 * s) return;
      near.a.poked = t;
      for (let i = 0; i < 9; i++) puff({ x: near.a.x, y: 34, z: near.a.z + 2, vx: Math.cos(i * 0.7) * 13, vy: 9 + Math.sin(i * 0.7) * 11, life: 0.9, k: 1.5, c: ['#ffd86b', '#ff6b6b', '#45cf7c'][i % 3] });
    };

    // Let everyone settle in before the first picture.
    for (let i = 0; i < 40; i++) for (const a of cast) a.boxes({ t: (t += 0.002), dt: 0.1, music: false, beat: 0, wind: 0.4, look: null });
    for (const d of doors) d.open = 0;
    balls.length = 0;
    draw(0);
    if (!moving) return () => paint.end();
    let last = performance.now();
    let frame = requestAnimationFrame(function live(now) {
      frame = requestAnimationFrame(live);
      if (now - last < 32) return; // thirty pictures a second is plenty
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      draw(dt);
    });
    return () => (cancelAnimationFrame(frame), paint.end());
  });
</script>

{#if store.settings.village}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="village" aria-hidden="true" bind:clientWidth={w} bind:clientHeight={h} onclick={(e) => poke(e.offsetX, e.offsetY)} onpointermove={(e) => (mouse = { x: e.offsetX, y: e.offsetY })} onpointerleave={() => (mouse = null)}><canvas bind:this={ground}></canvas><canvas bind:this={canvas}></canvas></div>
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
  :global(footer:has(> .village)) { --village: 128px; margin-top: var(--village); }
  @media (max-height: 859px) { :global(footer:has(> .village)) { --village: 108px; } }
  @media (max-height: 699px) { :global(footer:has(> .village)) { --village: 72px; } }
  @media (max-height: 579px) { .village { display: none; } :global(footer:has(> .village)) { margin-top: 0; } }
</style>
