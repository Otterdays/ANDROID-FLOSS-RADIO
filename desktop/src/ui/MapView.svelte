<script lang="ts">
  import { geoCircle, geoMercator, geoPath } from 'd3-geo';
  import { select } from 'd3-selection';
  import 'd3-transition';
  import { zoom, zoomIdentity, type ZoomTransform } from 'd3-zoom';
  import { feature, mesh } from 'topojson-client';
  import countiesUrl from 'us-atlas/counties-10m.json?url';
  import worldUrl from 'world-atlas/countries-50m.json?url';
  import { player } from '../lib/player.svelte';
  import { canPlay, store } from '../lib/store.svelte';
  import { keyOf, nameOf, NATIONWIDE, titleCase, type Station } from '../lib/types';
  import { look } from '../themes/index.svelte';
  import { mapFocus } from './actions.svelte';
  import Icon from './Icon.svelte';

  let { items, home = null }: { items: Station[]; home?: { lat: number; lon: number; miles: number } | null } = $props();

  // Everything is projected once into a 1000-unit-wide world, then moved by the zoom transform.
  const proj = geoMercator().scale(1000 / (2 * Math.PI)).translate([500, 500]);
  const outline = (o: any) => {
    const p = new Path2D();
    geoPath(proj, p as unknown as CanvasRenderingContext2D)(o);
    return p;
  };
  let base = $state.raw<{ land: Path2D; borders: Path2D; states: Path2D; counties: Path2D } | null>(null);
  Promise.all([fetch(worldUrl), fetch(countiesUrl)].map((r) => r.then((x) => x.json()))).then(([w, u]) => {
    base = {
      land: outline(feature(w, w.objects.countries)),
      borders: outline(mesh(w, w.objects.countries, (a, b) => a !== b)),
      states: outline(mesh(u, u.objects.states)),
      counties: outline(mesh(u, u.objects.counties, (a: any, b: any) => a !== b && String(a.id).slice(0, 2) === String(b.id).slice(0, 2))),
    };
  }, () => {});

  let canvas: HTMLCanvasElement;
  let w = $state(0);
  let h = $state(0);
  let t = $state.raw<ZoomTransform>(zoomIdentity);
  let hover = $state<number>(-1);
  let scheme = $state(0);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => scheme++);

  const points = $derived(
    items.flatMap((item) => {
      if (item.lat == null || item.lon == null || Math.abs(item.lat) > 84) return [];
      const p = proj([item.lon, item.lat])!;
      return [{ item, x: p[0], y: p[1], on: item.kind === 'stream' || canPlay(item) }];
    }).sort((a, b) => +a.on - +b.on),
  );
  const ring = $derived(home && home.miles < NATIONWIDE ? outline(geoCircle().center([home.lon, home.lat]).radius(home.miles / 69.09)()) : null);
  const spot = $derived(home ? proj([home.lon, home.lat]) : null);

  const behavior = zoom<HTMLCanvasElement, unknown>()
    .scaleExtent([0.5, 4000])
    .on('zoom', (e) => ((t = e.transform), (hover = -1)));
  $effect(() => {
    select(canvas).call(behavior).on('dblclick.zoom', null);
  });

  function fit() {
    if (!w || !h) return;
    let k: number, c: [number, number];
    if (spot && home && home.miles < NATIONWIDE) {
      const r = (home.miles / 24_901 / Math.cos((home.lat * Math.PI) / 180)) * 1000;
      k = (Math.min(w, h) / 2 / r) * 0.92;
      c = spot;
    } else if (home) {
      k = Math.min(w / 190, h / 130);
      c = proj([-97, 39])!;
    } else {
      k = Math.max(w / 960, 0.5);
      c = proj([10, 25])!;
    }
    select(canvas).call(behavior.transform, zoomIdentity.translate(w / 2 - c[0] * k, h / 2 - c[1] * k).scale(k));
  }
  $effect(() => {
    void home;
    void (w && h);
    fit();
  });
  $effect(() => {
    const p = mapFocus.point;
    if (!p || !w) return;
    mapFocus.point = null;
    const [x, y] = proj([p.lon, p.lat])!;
    const k = Math.max(t.k, 60);
    select(canvas).transition().duration(500).call(behavior.transform, zoomIdentity.translate(w / 2 - x * k, h / 2 - y * k).scale(k));
  });

  const label = (i: Station) => (i.kind === 'broadcast' ? `${nameOf(i)}  ${titleCase(i.city)}` : i.name);

  $effect(() => {
    void [scheme, store.settings.theme];
    if (!w || !h) return;
    const { lights } = look.now;
    const [tr, land, pts, playing, over, rng] = [t, base, points, player.key, hover, ring];
    const frame = requestAnimationFrame(() => {
      const g = canvas.getContext('2d')!;
      const dpr = devicePixelRatio || 1;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      // Custom properties using light-dark() only resolve through a real property.
      const css = (v: string) => {
        canvas.style.color = `var(${v})`;
        return getComputedStyle(canvas).color;
      };
      const [cLand, cBorder, cInk, cSoft, cAccent, cPaper] = ['--land', '--border', '--ink', '--soft', '--accent', '--paper'].map(css);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      g.save();
      g.translate(tr.x, tr.y);
      g.scale(tr.k, tr.k);
      if (land) {
        g.fillStyle = cLand;
        g.fill(land.land);
        g.strokeStyle = cBorder;
        g.lineWidth = 0.8 / tr.k;
        g.stroke(land.borders);
        if (tr.k > 2) g.stroke(land.states);
        if (tr.k > 35) {
          g.globalAlpha = 0.45;
          g.stroke(land.counties);
          g.globalAlpha = 1;
        }
      }
      if (rng) {
        g.strokeStyle = cAccent;
        g.lineWidth = 1.5 / tr.k;
        g.stroke(rng);
      }
      g.restore();
      const size = Math.min(5, Math.max(2, 1.6 + Math.log2(Math.max(tr.k, 1)) * 0.45));
      const dots = (on: boolean, color: string, one = -1) => {
        g.fillStyle = color;
        g.globalAlpha = on ? 0.85 : 0.35;
        g.beginPath();
        for (const p of pts) {
          // A bulb's colour comes from its place, so it stays the same however the list is sorted.
          if (p.on !== on || (one >= 0 && Math.floor((p.x + p.y) * 9973) % lights!.length !== one)) continue;
          const [x, y] = [p.x * tr.k + tr.x, p.y * tr.k + tr.y];
          if (x < -9 || y < -9 || x > w + 9 || y > h + 9) continue;
          const r = on ? size : size * 0.6;
          g.moveTo(x + r, y);
          g.arc(x, y, r, 0, 7);
        }
        g.fill();
        if (one < 0) return;
        g.strokeStyle = '#0006'; // pale bulbs need an edge on a light map
        g.lineWidth = 0.75;
        g.stroke();
      };
      dots(false, cSoft);
      if (lights) lights.forEach((c, i) => dots(true, c, i));
      else dots(true, cAccent);
      g.globalAlpha = 1;
      if (spot) {
        const [x, y] = [spot[0] * tr.k + tr.x, spot[1] * tr.k + tr.y];
        g.strokeStyle = cInk;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x - 7, y); g.lineTo(x + 7, y); g.moveTo(x, y - 7); g.lineTo(x, y + 7);
        g.stroke();
      }
      const tag = (p: (typeof pts)[number], strong: boolean) => {
        const [x, y] = [p.x * tr.k + tr.x, p.y * tr.k + tr.y];
        g.strokeStyle = cInk;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y, size + 4, 0, 7);
        g.stroke();
        const text = label(p.item);
        g.font = `${strong ? 650 : 500} 14px "Archivo Variable", sans-serif`;
        const tw = Math.min(g.measureText(text).width, 260);
        const tx = Math.max(8, Math.min(w - tw - 24, x - tw / 2 - 8));
        const ty = y > 48 ? y - size - 38 : y + size + 10;
        g.fillStyle = cInk;
        g.beginPath();
        g.roundRect(tx, ty, tw + 16, 27, 7);
        g.fill();
        g.fillStyle = cPaper;
        g.fillText(text, tx + 8, ty + 18, 260);
      };
      const now = pts.find((p) => keyOf(p.item) === playing);
      if (now) tag(now, true);
      if (pts[over] && pts[over] !== now) tag(pts[over], false);
    });
    return () => cancelAnimationFrame(frame);
  });

  function near(e: MouseEvent) {
    const r = canvas.getBoundingClientRect();
    const [mx, my] = [e.clientX - r.left, e.clientY - r.top];
    let best = -1;
    let d = 13 ** 2;
    points.forEach((p, i) => {
      const q = (p.x * t.k + t.x - mx) ** 2 + (p.y * t.k + t.y - my) ** 2 + (p.on ? 0 : 25);
      if (q < d) [best, d] = [i, q];
    });
    return best;
  }
  const by = (k: number) => select(canvas).transition().duration(200).call(behavior.scaleBy, k);
</script>

<div class="map" bind:clientWidth={w} bind:clientHeight={h}>
  <canvas
    bind:this={canvas} style:cursor={hover >= 0 ? 'pointer' : 'grab'} aria-label="Map of {items.length} stations. The list beside it has the same stations."
    onmousemove={(e) => (hover = e.buttons ? -1 : near(e))} onmouseleave={() => (hover = -1)}
    onclick={(e) => { const i = near(e); if (i >= 0) player.play(points[i].item, items); }}
  ></canvas>
  <div class="tools">
    <button class="icon" onclick={() => by(2)} aria-label="Zoom in"><Icon name="plus" /></button>
    <button class="icon" onclick={() => by(0.5)} aria-label="Zoom out"><Icon name="minus" /></button>
    <button class="icon" onclick={fit} aria-label="Reset the map" title="Reset the map"><Icon name="home" /></button>
  </div>
</div>

<style>
  .map { position: absolute; inset: 0; overflow: hidden; background: var(--water); }
  canvas { width: 100%; height: 100%; display: block; }
  .tools { position: absolute; right: 14px; bottom: 14px; display: grid; border-radius: 10px; background: var(--raised); border: 1px solid var(--line); }
</style>
