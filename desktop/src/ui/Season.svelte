<script lang="ts">
  import { player } from '../lib/player.svelte';
  import { store } from '../lib/store.svelte';
  import { milesBetween, NATIONWIDE, type Stream } from '../lib/types';
  import type { Theme } from '../themes/theme';
  import MapView from './MapView.svelte';
  import StationList from './StationList.svelte';

  let { theme }: { theme: Theme } = $props();
  const about = $derived(theme.season!.stations!);
  let mood = $state('');
  let text = $state('');
  let sort = $state<'best' | 'near' | 'name'>('best');

  const load = () => store.loadSeason(theme.id, about.words, about.tags);
  $effect(() => void load());

  const area = $derived(store.area);
  const all = $derived.by(() => {
    const named = new Set<string>();
    const rows: { s: Stream; text: string }[] = [];
    for (const s of store.season) {
      const name = s.name.toLowerCase();
      if (s.uuid && about.skip?.test(s.tags) && !about.words.some((w) => name.includes(w))) continue;
      // The same channel is often listed once per bitrate. FM stations in different cities do share names.
      const plain = name.replace(/\(.*?\)|\[.*?\]|\b(\d+ ?k(bps|bit)?|aac\+?|mp3|hd|hq|flac|ogg)\b/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
      if (!s.via && plain && named.has(plain)) continue;
      named.add(plain);
      const miles = area && s.lat != null && s.lon != null ? milesBetween(area.lat, area.lon, s.lat, s.lon) : null;
      rows.push({ s: { ...s, miles }, text: `${s.name} ${s.about ?? ''} ${s.tags}` });
    }
    return rows;
  });
  const moods = $derived(about.moods.map((m) => ({ ...m, n: all.filter((r) => m.test(r.s, r.text)).length })).filter((m) => m.n));
  const items = $derived.by(() => {
    const m = about.moods.find((m) => m.name === mood);
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = all.filter((r) => (!m || m.test(r.s, r.text)) && words.every((w) => `${r.text} ${r.s.via} ${r.s.country}`.toLowerCase().includes(w))).map((r) => r.s);
    if (sort === 'near') rows.sort((a, b) => (a.miles ?? 1e6) - (b.miles ?? 1e6));
    if (sort === 'name') rows.sort((a, b) => a.name.localeCompare(b.name));
    return rows;
  });
  $effect(() => void (store.seasonShown = items));
  // Abroad gets a world map; otherwise the country.
  const home = $derived(area && items.filter((s) => s.lat != null && s.country === 'US').length * 2 > items.filter((s) => s.lat != null).length ? { lat: area.lat, lon: area.lon, miles: NATIONWIDE } : null);

  function pick(name: string) {
    mood = mood === name ? '' : name;
    // Distance is what matters for a real FM station.
    sort = mood === 'On the FM' && area ? 'near' : 'best';
  }
</script>

<div class="split">
  <div class="pane">
    <div class="bar">
      <button class="btn main" disabled={!items.length} onclick={() => player.surprise()}>Play something {mood ? mood.toLowerCase().replace(/\bfm\b/, 'FM').replace('r&b', 'R&B').replace('navidad', 'Navidad').replace('classics', 'classic') : `for ${theme.name}`}</button>
      <input class="field grow" id="filter" type="search" placeholder="Filter by name or city" aria-label="Filter stations" bind:value={text} />
      <select class="field" aria-label="Sort by" bind:value={sort}>
        <option value="best">Most popular</option>{#if area}<option value="near">Nearest</option>{/if}<option value="name">Name</option>
      </select>
    </div>
    {#if moods.length}
      <div class="moods" role="group" aria-label="Mood">
        <button aria-pressed={!mood} onclick={() => ((mood = ''), (sort = 'best'))}>Everything<span class="num">{all.length}</span></button>
        {#each moods as m (m.name)}<button aria-pressed={mood === m.name} title="{m.n} stations" onclick={() => pick(m.name)}>{m.name}{#if mood === m.name}<span class="num">{m.n}</span>{/if}</button>{/each}
      </div>
    {/if}
    {#if items.length}<StationList {items} />
    {:else}
      <div class="empty">
        {#if store.seasonBusy}<h2>Gathering {theme.name} stations</h2><p>Looking through US radio and stations around the world.</p>
        {:else if store.seasonError}<h2>That search didn’t work</h2><p>{store.seasonError}</p><button class="btn" onclick={load}>Try again</button>
        {:else}<h2>No stations match</h2><p>Try a shorter filter or another mood.</p>{/if}
      </div>
    {/if}
  </div>
  <div class="mapside"><MapView {items} {home} /></div>
</div>

<style>
  .grow { flex: 1 1 120px; }
  .moods { display: flex; flex-wrap: wrap; gap: 5px; padding: 0 20px 10px; border-bottom: 1px solid var(--line); flex: none; }
  .moods button { height: 30px; padding: 0 10px; border-radius: 8px; background: var(--hover); font-size: 14px; white-space: nowrap; }
  .moods button[aria-pressed='true'] { background: var(--ink); color: var(--paper); }
  .moods span { opacity: 0.65; margin-left: 6px; }
  @media (max-height: 699px), (max-width: 900px) { .moods { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; } .moods button { flex: none; } }
</style>
