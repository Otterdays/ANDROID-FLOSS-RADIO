<script lang="ts">
  import { untrack } from 'svelte';
  import { player } from '../lib/player.svelte';
  import { canPlay, store } from '../lib/store.svelte';
  import { freqOf, isAM, keyOf, milesText, titleCase, type Broadcast } from '../lib/types';
  import { look } from '../themes/index.svelte';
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

  /** Every station on each frequency, likeliest reception first and playable ones ahead of silent ones. */
  const channels = $derived.by(() => {
    const at = new Map<number, Broadcast[]>();
    for (const b of store.area?.broadcast ?? []) {
      if (isAM(b) !== (band === 'AM')) continue;
      const f = freqOf(b);
      at.set(f, [...(at.get(f) ?? []), b]);
    }
    const score = (b: Broadcast) => b.signal + (canPlay(b) ? 1000 : 0);
    for (const list of at.values()) list.sort((a, b) => score(b) - score(a));
    return at;
  });
  /** Where a frequency has several stations, the one picked. */
  let picked = $state<Record<string, string>>({});
  const marks = $derived(
    [...channels].map(([f, all]) => ({ f, all, b: all.find((b) => keyOf(b) === picked[f]) ?? all[0] })).sort((a, b) => a.f - b.f),
  );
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
  const top = (b: Broadcast) => base - 12 - loud(b) * (base - 38);
  const lights = $derived(look.now.lights);
  /** The wire between the bulbs, sagging a little more over a longer gap. */
  const wire = $derived.by(() => {
    if (!lights) return '';
    let [px, py] = [PAD, base - 22];
    let d = `M${px} ${py}`;
    for (const [mx, my] of [...marks.map((m) => [x(m.f), top(m.b)]), [width - PAD, base - 22]]) {
      d += `Q${(px + mx) / 2} ${Math.min(base - 2, Math.max(py, my) + 3 + (mx - px) * 0.18)} ${mx} ${my}`;
      [px, py] = [mx, my];
    }
    return d;
  });
  const step = $derived(width < 420 ? 2 : 1);
  const numbers = $derived((band === 'FM' ? [88, 90, 92, 94, 96, 98, 100, 102, 104, 106, 108] : [540, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700]).filter((_, i) => i % step === 0));
  const ticks = $derived(band === 'FM' ? Array.from({ length: 41 }, (_, i) => 88 + i / 2) : Array.from({ length: 24 }, (_, i) => 550 + i * 50));

  // Silent stations are harder to land on, so the needle favours one you can hear.
  const nearest = $derived.by(() => {
    let hit: (typeof marks)[number] | null = null;
    let least = 14;
    // Less than one channel's width, or the wheel could never leave a playable station.
    const handicap = Math.min(5, (x(RANGE[band][0] + (band === 'FM' ? 0.2 : 10)) - PAD) * 0.6);
    for (const m of marks) {
      const d = Math.abs(x(m.f) - x(freq)) + (canPlay(m.b) ? 0 : handicap);
      if (d < least) [hit, least] = [m, d];
    }
    return hit;
  });
  const tuned = $derived(nearest?.b);
  const sharing = $derived(nearest?.all.filter(canPlay) ?? []);

  // Follow whatever is playing, wherever it was started from.
  $effect(() => {
    void player.key;
    void store.area?.place;
    untrack(() => {
      const i = player.item;
      if (!i || i.kind === 'track' || dragging) return;
      const b = i.kind === 'broadcast' ? i : store.area?.broadcast.find((s) => s.call === i.via);
      if (!b) return;
      band = isAM(b) ? 'AM' : 'FM';
      freq = freqOf(b);
      picked[freq] = keyOf(b);
    });
  });

  let settle = 0;
  const playable = () => marks.filter((m) => canPlay(m.b));
  const isOn = (b: Broadcast) => player.key === keyOf(b) && player.active;

  function tune(m: (typeof marks)[number]) {
    clearTimeout(settle);
    player.hiss(false);
    if (!dragging) freq = m.f;
    if (!isOn(m.b)) player.play(m.b, playable().map((k) => k.b));
  }
  /** Tune by feel: a station starts as soon as the needle rests on it. */
  function moved(f: number) {
    const [lo, hi] = RANGE[band];
    freq = Math.min(hi, Math.max(lo, f));
    seeking = null;
    clearTimeout(settle);
    const m = nearest;
    if (m && isOn(m.b)) return player.hiss(false);
    if (player.active) player.stop();
    player.hiss(true);
    if (m && canPlay(m.b)) settle = window.setTimeout(() => tune(m), 180);
    else if (!dragging) settle = window.setTimeout(() => player.hiss(false), 400);
  }
  function drag(e: PointerEvent) {
    const [lo, hi] = RANGE[band];
    moved(lo + ((e.clientX - scale.getBoundingClientRect().left - PAD) / (width - PAD * 2)) * (hi - lo));
  }
  function release() {
    if (!dragging) return;
    dragging = false;
    player.hiss(false);
    if (nearest) tune(nearest);
  }
  function wheel(e: WheelEvent) {
    e.preventDefault();
    const step = band === 'FM' ? 0.2 : 10;
    const up = (e.deltaY || e.deltaX) < 0 ? 1 : -1;
    moved(Math.round((shown + up * step) * 10) / 10);
  }

  // Seek and scan skip stations that turn out to be off the air.
  let seeking = $state.raw<{ dir: 1 | -1; key: string; left: number } | null>(null);
  let scanning = $state(false);
  function seek(dir: 1 | -1, left = 8) {
    const on = playable();
    if (!on.length) {
      scanning = false;
      return store.say(store.area ? `No ${band} stations here can be played online` : 'Set your location first');
    }
    const next = (dir > 0 ? on.find((m) => m.f > freq + 0.01) : on.findLast((m) => m.f < freq - 0.01)) ?? (dir > 0 ? on[0] : on[on.length - 1]);
    seeking = { dir, key: keyOf(next.b), left };
    tune(next);
  }
  function scan() {
    scanning = !scanning;
    if (scanning) seek(1);
  }
  $effect(() => {
    const [status, key, s, scan] = [player.status, player.key, seeking, scanning];
    if (!s) {
      scanning = false;
      return;
    }
    if (key !== s.key || status === 'stopped') {
      seeking = null; // someone chose something else, or pressed stop
      return;
    }
    if (status === 'error' && s.left > 0) untrack(() => seek(s.dir, s.left - 1));
    else if (status === 'playing' && scan) {
      const t = setTimeout(() => seek(1), 7000);
      return () => clearTimeout(t);
    }
  });

  /** Several stations can share a frequency across a wide area. */
  function nextHere() {
    if (!nearest) return;
    const at = sharing.findIndex((b) => keyOf(b) === keyOf(nearest!.b));
    const b = sharing[(at + 1) % sharing.length];
    seeking = null;
    picked[nearest.f] = keyOf(b);
    player.play(b, playable().map((k) => k.b));
  }

  let typing = $state(false);
  function typed(text: string) {
    typing = false;
    const f = parseFloat(text);
    if (!f) return;
    const to = f >= 530 && f <= 1710 ? 'AM' : f >= 87 && f <= 108.5 ? 'FM' : null;
    if (!to) return store.say('Type an FM frequency from 87.5 to 108, or AM from 530 to 1700');
    band = to;
    freq = f;
    seeking = null;
    const m = marks.find((k) => Math.abs(k.f - f) < 0.05);
    if (m) tune(m);
    else store.say(`No station on ${f} ${to} within your distance`);
  }

  function setBand(b: 'FM' | 'AM') {
    if (band === b) return;
    seeking = null;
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
    {#if typing}
      <!-- svelte-ignore a11y_autofocus -->
      <input class="entry num" autofocus inputmode="decimal" aria-label="Frequency" value={readout} onfocus={(e) => e.currentTarget.select()}
        onblur={() => (typing = false)} onkeydown={(e) => { if (e.key === 'Enter') typed(e.currentTarget.value); else if (e.key === 'Escape') typing = false; }} />
    {:else}
      <button class="freq num" onclick={() => (typing = true)} title="Type a frequency"><b>{readout}</b> {band === 'FM' ? 'MHz' : 'kHz'}</button>
    {/if}
    <p class="clip who">
      {#if tuned}<strong>{tuned.call}</strong> {tuned.brand || titleCase(tuned.city)}{:else}<span class="dim">{store.area ? 'Between stations' : 'No location set'}</span>{/if}
    </p>
    <p class="clip dim">
      {#if tuned && sharing.length > 1}
        <button class="share" onclick={nextHere} title="Play the next station on this frequency">{sharing.findIndex((b) => keyOf(b) === keyOf(tuned)) + 1} of {sharing.length} here · next</button>
      {:else if tuned}{milesText(tuned.miles)} {tuned.dir}{tuned.relays ? ` · repeats ${tuned.relays}` : canPlay(tuned) ? '' : ' · no stream found'}{:else}&nbsp;{/if}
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
    onpointerup={release} onpointercancel={release} onwheel={wheel}
  >
    <svg {width} height={base + 48} aria-hidden="true">
      {#each labels as l (keyOf(l.b))}
        <text class={['call', { hot: player.key === keyOf(l.b) }]} x={l.x} y="16">{l.b.call.split('-')[0]}</text>
      {/each}
      {#each marks as m (keyOf(m.b))}
        <line class={['mark', { on: canPlay(m.b), post: lights }]} x1={x(m.f)} x2={x(m.f)} y1={top(m.b)} y2={base} />
      {/each}
      {#if lights}
        <path class="wire" d={wire} />
        {#each marks as m, i (keyOf(m.b))}
          {const lit = $derived(canPlay(m.b))}
          {const here = $derived(m === nearest)}
          <g class="bulb" transform="translate({x(m.f)} {top(m.b)})" fill={lit ? lights[i % lights.length] : 'var(--mark-off)'}>
            {#if lit}<circle class={['glow', { twinkle: store.settings.lively }]} style:animation-delay="{-((i * 7) % 11) * 0.4}s" r={here ? 13 : 7.500} />{/if}
            <ellipse cy="1" rx={here ? 4 : 2.800} ry={here ? 5.500 : 4} />
          </g>
        {/each}
      {/if}
      <line class="rule" x1={PAD} x2={width - PAD} y1={base + 7} y2={base + 7} />
      {#each ticks as t}<line class="rule" x1={x(t)} x2={x(t)} y1={base + 7} y2={base + (numbers.includes(t) ? 17 : 12)} />{/each}
      {#each numbers as n}<text class="no" x={x(n)} y={base + 36}>{n}</text>{/each}
    </svg>
    <i data-part="needle" class={['needle', { dragging }]} style:height="{base}px" style:transform={`translateX(${x(freq)}px)`}></i>
  </div>

  <div class="tune">
    <div class="bands" role="group" aria-label="Band">
      {#each ['FM', 'AM'] as const as b}<button aria-pressed={band === b} onclick={() => setBand(b)}>{b}</button>{/each}
    </div>
    <div class="bands">
      <button onclick={() => seek(-1)} aria-label="Seek down" title="Seek down (←)"><Icon name="prev" size={18} /></button>
      <button onclick={() => seek(1)} aria-label="Seek up" title="Seek up (→)"><Icon name="next" size={18} /></button>
    </div>
    <button class="scan" aria-pressed={scanning} onclick={scan} title="Play a few seconds of each station">{scanning ? 'Stop scan' : 'Scan'}</button>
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
  .rule { stroke: color-mix(in srgb, var(--glass-soft) 60%, var(--glass)); }
  .wire { fill: none; stroke: color-mix(in srgb, var(--glass-soft) 70%, var(--glass)); stroke-width: 1; }
  .mark.mark.post { stroke: var(--glass-line); stroke-width: 1; }
  .glow { opacity: 0.24; }
  .twinkle { animation: twinkle 2.2s ease-in-out infinite alternate; }
  @keyframes twinkle { from { opacity: 0.08; } to { opacity: 0.42; } }
  .mark { stroke: var(--mark-off); stroke-width: 2; }
  .mark.on { stroke: var(--glass-ink); stroke-width: 3; }
  .needle { position: absolute; top: 22px; left: -1.5px; width: 3px; border-radius: 2px; background: var(--needle); transition: transform 0.45s cubic-bezier(0.2, 0.8, 0.2, 1); }
  .needle.dragging { transition: none; }
  .freq { color: inherit; border-radius: 6px; }
  .entry { width: 130px; height: 46px; font-size: 34px; font-weight: 600; font-stretch: 84%; background: var(--glass-raised); border: 0; border-radius: 6px; padding: 0 8px; color: var(--glass-ink); }
  .share { color: var(--glass-ink); text-decoration: underline; text-underline-offset: 3px; }
  .tune { display: grid; gap: 6px; }
  .scan { height: 30px; border-radius: 9px; border: 1px solid var(--glass-line); font-size: 14px; font-weight: 600; color: var(--glass-soft); }
  .scan:hover { background: var(--glass-raised); color: var(--glass-ink); }
  .scan[aria-pressed='true'] { background: var(--needle); border-color: var(--needle); color: var(--glass); }
  .bands { display: flex; border: 1px solid var(--glass-line); border-radius: 9px; overflow: hidden; }
  .bands button { width: 48px; height: 34px; display: grid; place-items: center; font-weight: 600; color: var(--glass-soft); }
  .bands button:hover { background: var(--glass-raised); color: var(--glass-ink); }
  .bands button[aria-pressed='true'] { background: var(--glass-ink); color: var(--glass); }
  @media (max-height: 699px) {
    .dial { padding-block: 6px; }
    .freq b { font-size: 36px; }
    .who { margin-top: 2px; }
    .tune { gap: 4px; }
    .bands button { height: 28px; }
    .scan { height: 26px; }
  }
  @media (max-width: 900px) { .dial { grid-template-columns: 160px minmax(0, 1fr) auto; } }
  @media (max-width: 640px) { .dial { grid-template-columns: 104px minmax(0, 1fr) auto; padding-inline: 12px; } .freq b { font-size: 30px; } .bands button { width: 38px; } }
</style>
