<script lang="ts">
  import { canPlay, radiusText, store } from '../lib/store.svelte';
  import { freqOf, nameOf, type Broadcast, type Station } from '../lib/types';
  import MapView from './MapView.svelte';
  import StationList from './StationList.svelte';

  let source = $state<'air' | 'net'>('air');
  let text = $state('');
  let band = $state('');
  let sort = $state('signal');

  const area = $derived(store.area);
  const words = $derived(text.toLowerCase().split(/\s+/).filter(Boolean));
  const air = $derived.by(() => {
    const rows = (area?.broadcast ?? []).filter(
      (b) =>
        (!band || b.type === band) &&
        words.every((w) => `${b.call} ${b.brand ?? ''} ${b.freq} ${b.city} ${b.owner} ${b.online.map((s) => `${s.name} ${s.tags}`).join(' ')}`.toLowerCase().includes(w)),
    );
    const by: Record<string, (a: Broadcast, b: Broadcast) => number> = {
      signal: (a, b) => b.signal - a.signal,
      near: (a, b) => a.miles! - b.miles!,
      freq: (a, b) => +(a.type === 'AM') - +(b.type === 'AM') || freqOf(a) - freqOf(b),
      name: (a, b) => a.call.localeCompare(b.call),
    };
    return rows.sort(by[sort] ?? by.signal);
  });
  const playable = $derived(air.filter(canPlay));
  const net = $derived.by(() => {
    const rows = (area?.streams ?? []).filter((s) => words.every((w) => `${s.name} ${s.tags} ${s.via}`.toLowerCase().includes(w)));
    return sort === 'name' ? rows.sort((a, b) => a.name.localeCompare(b.name)) : sort === 'near' ? rows.sort((a, b) => (a.miles ?? 1e6) - (b.miles ?? 1e6)) : rows; // already by votes
  });
  const items = $derived<Station[]>(source === 'net' ? net : store.settings.playableOnly ? playable : air);
  const home = $derived(area && { lat: area.lat, lon: area.lon, miles: area.miles });

  function save() {
    if (source === 'net')
      store.exportCsv(`Internet streams near ${area!.place}`, ['name', 'miles', 'codec', 'bitrate', 'tags', 'url', 'homepage'], net.map((s) => [s.name, s.miles, s.codec, s.bitrate, s.tags, s.url, s.homepage]));
    else
      store.exportCsv(`Stations near ${area!.place}`, ['call', 'frequency', 'type', 'city', 'owner', 'power_kw', 'miles', 'direction', 'stream'], (items as Broadcast[]).map((b) => [b.call, b.freq, b.type, b.city, b.owner, b.power, b.miles, b.dir, b.online[0]?.url]));
  }
</script>

{#if !area}
  <div class="empty">
    {#if store.searching}<h2>Finding stations near {store.settings.place}</h2>
      <p>The first search downloads the list of US streams and can take a minute.</p>
    {:else if store.searchError}<h2>That search didn’t work</h2>
      <p>{store.searchError}</p>
      <button class="btn" onclick={() => store.search()}>Try again</button>
    {:else}<h2>Where are you listening?</h2>
      <p>Enter a US ZIP code or a city and state above to put your local stations on the dial.</p>
      <button class="btn" onclick={() => store.go('world')}>Listen worldwide instead</button>{/if}
  </div>
{:else}
  <div class="split">
    <div class="pane">
      <div class="bar">
        <div class="tabs" role="group" aria-label="Source">
          <button aria-pressed={source === 'air'} onclick={() => (source = 'air')}>On the air</button>
          <button aria-pressed={source === 'net'} onclick={() => (source = 'net')}>Internet streams</button>
        </div>
        <input class="field grow" id="filter" type="search" placeholder="Filter by name, city or genre" aria-label="Filter stations" bind:value={text} />
      </div>
      <div class="count">
        <span class="num clip"><b>{items.length.toLocaleString()}</b> {source === 'air' ? 'stations' : 'streams'}{#if store.checking && source === 'air'}<span class="soft">&nbsp;· checking {store.checking} more</span>{/if}</span>
        {#if source === 'air'}
          <label class="check"><input type="checkbox" bind:checked={store.settings.playableOnly} onchange={() => store.save()} /> Playable only</label>
        {/if}
        <button class="link" disabled={!items.length} onclick={save}>Export</button>
        {#if source === 'air'}
          <select class="field" aria-label="Band" bind:value={band}>
            <option value="">All bands</option><option value="FM">FM</option><option value="AM">AM</option><option value="FL">Low-power FM</option><option value="FX">Translators</option>
          </select>
        {/if}
        <select class="field" aria-label="Sort by" bind:value={sort}>
          <option value="signal">{source === 'air' ? 'Strongest first' : 'Most voted'}</option><option value="near">Nearest</option>
          {#if source === 'air'}<option value="freq">Frequency</option>{/if}<option value="name">Name</option>
        </select>
      </div>
      {#if items.length}<StationList {items} />
      {:else}
        <div class="empty">
          <h2>{text || band ? 'No matches' : 'Nothing here yet'}</h2>
          <p>{source === 'air' && store.settings.playableOnly && air.length ? `${air.length.toLocaleString()} stations broadcast here, but none of them has a listed stream.` : text || band ? 'Try a shorter filter.' : 'Try a wider radius.'}</p>
          {#if source === 'air' && store.settings.playableOnly && air.length}<button class="btn" onclick={() => ((store.settings.playableOnly = false), store.save())}>Show all stations</button>{/if}
        </div>
      {/if}
    </div>
    <div class="mapside"><MapView {items} {home} /><p class="where"><b>{area.place}</b> {radiusText(area.miles)}</p></div>
  </div>
{/if}

<style>
  .tabs { display: flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: var(--raised); }
  .tabs button { height: 34px; padding: 0 13px; font-weight: 550; white-space: nowrap; }
  .tabs button[aria-pressed='true'] { background: var(--ink); color: var(--paper); }
  .grow { flex: 1 1 150px; }
  .count { display: flex; gap: 6px 14px; align-items: center; padding: 0 20px 10px; border-bottom: 1px solid var(--line); font-size: 14px; }
  .count > span { flex: 1 1 0; min-width: 86px; }
  .count .check { gap: 8px; }
  .count .check, .count .link { flex: none; white-space: nowrap; }
  @media (max-width: 1160px) { .count { flex-wrap: wrap; } }
  .where { position: absolute; left: 14px; top: 14px; padding: 6px 12px; border-radius: 8px; background: var(--raised); border: 1px solid var(--line); pointer-events: none; }
</style>
