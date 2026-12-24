<script lang="ts">
  import type { Snippet } from 'svelte';
  import { player } from '../lib/player.svelte';
  import { canPlay, store } from '../lib/store.svelte';
  import { BANDS, freqOf, keyOf, milesText, nameOf, titleCase, type Station } from '../lib/types';
  import { openMenu } from './actions.svelte';
  import Icon from './Icon.svelte';

  let { items, numbered = false, footer }: { items: Station[]; numbered?: boolean; footer?: Snippet } = $props();
  const H = 62;
  let top = $state(0);
  let height = $state(600);
  let box: HTMLElement;
  const first = $derived(Math.max(0, Math.floor(top / H) - 6));
  const rows = $derived(items.slice(first, first + Math.ceil(height / H) + 12).map((item, i) => ({ item, i: first + i })));

  let last: Station[] = [];
  $effect(() => {
    // A new result set starts at the top; an appended page keeps its place.
    if (last.length && items[0] !== last[0]) box.scrollTop = 0;
    last = items;
  });
  const tags = (t: string) => t.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 4).join(', ');
  const quality = (s: { codec: string; bitrate: number }) => [s.codec, s.bitrate ? `${s.bitrate} kbps` : ''].filter(Boolean).join(' ');
</script>

<div class="list" bind:this={box} bind:clientHeight={height} onscroll={() => (top = box.scrollTop)}>
  <ul style:height="{items.length * H}px">
    {#each rows as { item, i } (keyOf(item))}
      {const on = $derived(player.key === keyOf(item))}
      {const cast = $derived(item.kind === 'broadcast' ? item : null)}
      {const net = $derived(item.kind === 'stream' ? item : null)}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <li class={{ on }} style:transform="translateY({i * H}px)" oncontextmenu={(e) => openMenu(e, item)}>
        <button class="hit" onclick={() => (on && player.active ? player.stop() : player.play(item, items))} aria-label="{on && player.active ? 'Stop' : 'Play'} {nameOf(item)}">
          {#if numbered}<span class="preset num">{i + 1}</span>{/if}
          <span class={['lead num', { off: cast && !canPlay(cast) }]}>
            {#if on && player.active}<Icon name="stop" />{:else if cast}{freqOf(cast)}{:else}<Icon name="play" />{/if}
          </span>
          <span class="text">
            <span class="clip name">{cast ? cast.call : net?.name}{#if cast}<small>{[cast.brand, cast.type === 'FM' ? '' : BANDS[cast.type]].filter(Boolean).join(' · ')}</small>{/if}</span>
            <span class="clip soft">
              {#if cast}{titleCase(cast.city)}{cast.relays ? ` · repeats ${cast.relays}` : canPlay(cast) ? '' : ' · no stream found'}{:else if net}{net.about || tags(net.tags) || [net.state, net.country].filter(Boolean).join(', ') || 'Internet radio'}{/if}
            </span>
          </span>
          <span class="side num soft">
            <span>{milesText(item.miles) || (net?.country ?? '')} {cast?.miles != null ? cast.dir : ''}</span>
            <span>{cast ? (cast.online.length > 1 ? `${cast.online.length} streams` : '') : net ? quality(net) || net.via : ''}</span>
          </span>
        </button>
        {#if numbered}
          <button class="icon" disabled={i === 0} onclick={() => store.moveFav(i, i - 1)} aria-label="Move {nameOf(item)} up"><Icon name="up" /></button>
          <button class="icon" disabled={i === items.length - 1} onclick={() => store.moveFav(i, i + 1)} aria-label="Move {nameOf(item)} down"><Icon name="down" /></button>
        {/if}
        <button class={['icon', { on: store.isFav(item) }]} aria-pressed={store.isFav(item)} onclick={() => store.toggleFav(item)} aria-label="Save {nameOf(item)} as a preset" title="Save as a preset"><Icon name="star" outline={!store.isFav(item)} /></button>
        <button class="icon" onclick={(e) => openMenu(e, item)} aria-label="More for {nameOf(item)}"><Icon name="more" /></button>
      </li>
    {/each}
  </ul>
  {@render footer?.()}
</div>

<style>
  .list { flex: 1; overflow-y: auto; min-height: 0; }
  ul { position: relative; }
  li { position: absolute; inset: 0 0 auto; height: 62px; display: flex; align-items: center; padding-right: 10px; border-bottom: 1px solid var(--line); }
  li:hover { background: var(--hover); }
  .icon { color: var(--soft); }
  .hit { flex: 1; height: 100%; display: flex; align-items: center; gap: 14px; padding: 0 8px 0 20px; text-align: left; }
  .hit:focus-visible { outline-offset: -3px; }
  .lead { width: 66px; flex: none; font-size: 25px; font-weight: 600; font-stretch: 84%; letter-spacing: -0.01em; }
  .lead :global(svg) { margin-left: -3px; }
  .lead.off { color: var(--soft); font-weight: 400; }
  .preset { width: 24px; flex: none; color: var(--soft); }
  .text { flex: 1; display: grid; }
  .name { font-weight: 650; }
  .name small { font-size: 13px; font-weight: 450; color: var(--soft); margin-left: 8px; }
  .soft { font-size: 14px; }
  .side { display: grid; text-align: right; flex: none; }
  li.on .name, li.on .lead { color: var(--accent); }
</style>
