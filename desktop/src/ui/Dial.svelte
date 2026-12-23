<script lang="ts">
  import { player } from '../lib/player.svelte';
  import { canPlay, store } from '../lib/store.svelte';
  import { freqOf, isAM, keyOf, milesText, titleCase, type Broadcast } from '../lib/types';
  import Icon from './Icon.svelte';

  const RANGE = { FM: [87.4, 108.4], AM: [525, 1715] } as const;
  let band = $state<'FM' | 'AM'>('FM');
  let width = $state(600);
  let freq = $state(98);
  let dragging = $state(false);
  let scale: HTMLElement;

  const PAD = 18;
  // Short windows get a shorter dial, so the list keeps its room.
  let tall = $state(true);
  const m = matchMedia('(min-height: 700px)');
  tall = m.matches;
  m.addEventListener('change', () => (tall = m.matches));
  const base = $derived(tall ? 76 : 58);
  const x = (f: number) => PAD + ((f - RANGE[band][0]) / (RANGE[band][1] - RANGE[band][0])) * (width - PAD * 2);

  /** One station per frequency: the one you'd most likely pick up, favouring those you can play. */
  const marks = $derived.by(() => {
    const best = new Map<number, Broadcast>();
    const score = (b: Broadcast) => b.signal + (canPlay(b) ? 12 : 0);
    for (const b of store.area?.broadcast ?? []) {
      if (isAM(b) !== (band === 'AM')) continue;
      const f = freqOf(b);
      const old = best.get(f);
      if (!old || score(b) > score(old)) best.set(f, b);
    }
    return [...best].map(([f, b]) => ({ f, b })).sort((a, b) => a.f - b.f);
  });
  const loud = $derived.by(() => {
    const s = marks.map((m) => m.b.signal);
    const [lo, hi] = [Math.min(...s), Math.max(...s)];
    return (b: Broadcast) => (hi > lo ? (b.signal - lo) / (hi - lo) : 0.5);
  });
  /** Call letters, strongest first, wherever they fit. */
  const labels = $derived.by(() => {
    const out: { b: Broadcast; x: number; w: number }[] = [];
    const order = marks.filter((m) => canPlay(m.b)).sort((a, b) => b.b.signal - a.b.signal);
    for (const { f, b } of order) {
      const text = b.call.split('-')[0];
      const w = text.length * 8 + 8;
      const at = x(f);
      if (at > w / 2 && at < width - w / 2 && out.every((o) => Math.abs(o.x - at) > (o.w + w) / 2)) out.push({ b, x: at, w });
    }
    return out;
  });
  const step = $derived(width < 420 ? 2 : 1);
  const numbers = $derived((band === 'FM' ? [88, 90, 92, 94, 96, 98, 100, 102, 104, 106, 108] : [540, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700]).filter((_, i) => i % step === 0));
  const ticks = $derived(band === 'FM' ? Array.from({ length: 41 }, (_, i) => 88 + i / 2) : Array.from({ length: 24 }, (_, i) => 550 + i * 50));

  const nearest = $derived.by(() => {
    let hit: (typeof marks)[number] | null = null;
    for (const m of marks) if (!hit || Math.abs(m.f - freq) < Math.abs(hit.f - freq)) hit = m;
    return hit && Math.abs(x(hit.f) - x(freq)) < 14 ? hit : null;
  });
  const tuned = $derived(nearest?.b);

  // Follow whatever is playing, wherever it was started from.
  $effect(() => {
    const i = player.item;
    if (!i || i.kind === 'track') return;
    const b = i.kind === 'broadcast' ? i : store.area?.broadcast.find((s) => s.call === i.via);
    if (b) {
      band = isAM(b) ? 'AM' : 'FM';
      freq = freqOf(b);
    }
  });

  function tune(f: number, play = true) {
    freq = f;
    const m = marks.find((k) => k.f === f);
    if (m && play) player.play(m.b, marks.filter((k) => canPlay(k.b)).map((k) => k.b));
  }
  function seek(dir: 1 | -1) {
    const on = marks.filter((m) => canPlay(m.b));
    if (!on.length) return store.say(store.area ? `No ${band} stations here can be played online` : 'Set your location first');
    const next = dir > 0 ? on.find((m) => m.f > freq + 0.01) : on.findLast((m) => m.f < freq - 0.01);
    tune((next ?? (dir > 0 ? on[0] : on[on.length - 1])).f);
  }
  function drag(e: PointerEvent) {
    const [lo, hi] = RANGE[band];
    const at = (e.clientX - scale.getBoundingClientRect().left - PAD) / (width - PAD * 2);
    freq = Math.min(hi, Math.max(lo, lo + at * (hi - lo)));
  }
  function release() {
    if (!dragging) return;
    dragging = false;
    if (nearest) tune(nearest.f);
  }
  function setBand(b: 'FM' | 'AM') {
    if (band === b) return;
    band = b;
    freq = b === 'FM' ? 98 : 1000;
  }
  function keys(e: KeyboardEvent) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') seek(1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') seek(-1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  const shown = $derived(tuned ? freqOf(tuned) : freq);
  const readout = $derived(band === 'FM' ? shown.toFixed(1) : String(tuned ? shown : Math.round(shown / 10) * 10));
</script>

<section class="dial glass" aria-label="Tuning dial">
  <div class="readout">
    <p class="freq num"><b>{readout}</b> {band === 'FM' ? 'MHz' : 'kHz'}</p>
    <p class="clip who">
      {#if tuned}<strong>{tuned.call}</strong> {titleCase(tuned.city)}{:else}<span class="dim">{store.area ? 'Between stations' : 'No location set'}</span>{/if}
    </p>
    <p class="clip dim">
      {#if tuned}{milesText(tuned.miles)} {tuned.dir}{canPlay(tuned) ? '' : ' · not listed online'}{:else}&nbsp;{/if}
    </p>
  </div>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    class="scale" bind:this={scale} bind:clientWidth={width} role="slider" tabindex="0"
    aria-label="Frequency" aria-valuemin={RANGE[band][0]} aria-valuemax={RANGE[band][1]} aria-valuenow={freq}
    aria-valuetext={`${readout} ${tuned?.call ?? ''}`}
    onkeydown={keys}
    onpointerdown={(e) => { if (e.button) return; dragging = true; scale.setPointerCapture(e.pointerId); drag(e); }}
    onpointermove={(e) => dragging && drag(e)}
    onpointerup={release} onpointercancel={() => (dragging = false)}
  >
    <svg {width} height={base + 48} aria-hidden="true">
      {#each labels as l (keyOf(l.b))}
        <text class={['call', { hot: player.key === keyOf(l.b) }]} x={l.x} y="16">{l.b.call.split('-')[0]}</text>
      {/each}
      {#each marks as m (keyOf(m.b))}
        <line class={['mark', { on: canPlay(m.b) }]} x1={x(m.f)} x2={x(m.f)} y1={base - 12 - loud(m.b) * (base - 38)} y2={base} />
      {/each}
      <line class="rule" x1={PAD} x2={width - PAD} y1={base + 7} y2={base + 7} />
      {#each ticks as t}<line class="rule" x1={x(t)} x2={x(t)} y1={base + 7} y2={base + (numbers.includes(t) ? 17 : 12)} />{/each}
      {#each numbers as n}<text class="no" x={x(n)} y={base + 36}>{n}</text>{/each}
    </svg>
    <i class={['needle', { dragging }]} style:height="{base}px" style:transform={`translateX(${x(freq)}px)`}></i>
  </div>

  <div class="tune">
    <div class="bands" role="group" aria-label="Band">
      {#each ['FM', 'AM'] as const as b}<button aria-pressed={band === b} onclick={() => setBand(b)}>{b}</button>{/each}
    </div>
    <div class="bands">
      <button onclick={() => seek(-1)} aria-label="Seek down" title="Seek down (←)"><Icon name="prev" size={18} /></button>
      <button onclick={() => seek(1)} aria-label="Seek up" title="Seek up (→)"><Icon name="next" size={18} /></button>
    </div>
  </div>
</section>
<svelte:window onkeydown={(e) => {
  const el = e.target as HTMLElement;
  if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || el.closest('input,select,dialog,[role=menu]')) return;
  if (e.key === 'ArrowRight') seek(1);
  else if (e.key === 'ArrowLeft') seek(-1);
}} />

<style>
  .dial { display: grid; grid-template-columns: 200px minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 10px 20px; background: var(--glass); color: var(--glass-ink); }
  .freq { font-size: 15px; font-stretch: 110%; }
  .freq b { font-size: 46px; line-height: 1; font-weight: 600; font-stretch: 84%; letter-spacing: -0.02em; }
  .who { margin-top: 6px; }
  .dim { color: var(--glass-soft); font-size: 14px; }
  .scale { position: relative; cursor: ew-resize; touch-action: none; overflow: hidden; }
  svg { pointer-events: none; }
  text { fill: var(--glass-ink); text-anchor: middle; font-stretch: 78%; }
  .call { font-size: 14px; font-weight: 600; }
  .call.hot { fill: var(--needle); }
  .no { font-size: 15px; font-stretch: 100%; font-variant-numeric: tabular-nums; fill: var(--glass-soft); }
  .rule { stroke: #6b625a; }
  .mark { stroke: #57504a; stroke-width: 2; }
  .mark.on { stroke: var(--glass-ink); stroke-width: 3; }
  .needle { position: absolute; top: 22px; left: -1.5px; width: 3px; border-radius: 2px; background: var(--needle); transition: transform 0.45s cubic-bezier(0.2, 0.8, 0.2, 1); }
  .needle.dragging { transition: none; }
  .tune { display: grid; gap: 10px; }
  .bands { display: flex; border: 1px solid #4a433e; border-radius: 9px; overflow: hidden; }
  .bands button { width: 48px; height: 38px; display: grid; place-items: center; font-weight: 600; color: var(--glass-soft); }
  .bands button:hover { background: #2b2624; color: var(--glass-ink); }
  .bands button[aria-pressed='true'] { background: var(--glass-ink); color: var(--glass); }
  @media (max-height: 699px) {
    .dial { padding-block: 6px; }
    .freq b { font-size: 36px; }
    .who { margin-top: 2px; }
    .tune { gap: 6px; }
    .bands button { height: 32px; }
  }
  @media (max-width: 900px) { .dial { grid-template-columns: 160px minmax(0, 1fr) auto; } }
  @media (max-width: 640px) { .dial { grid-template-columns: 104px minmax(0, 1fr) auto; padding-inline: 12px; } .freq b { font-size: 30px; } .bands button { width: 38px; } }
</style>
