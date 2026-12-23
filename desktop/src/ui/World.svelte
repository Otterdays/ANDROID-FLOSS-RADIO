<script lang="ts">
  import { onMount } from 'svelte';
  import { api } from '../lib/api';
  import { EXPLORE_ORDER, store } from '../lib/store.svelte';
  import MapView from './MapView.svelte';
  import StationList from './StationList.svelte';

  const GENRES = ['jazz', 'classical', 'rock', 'electronic', 'ambient', 'news', 'hip hop', 'country', 'blues', 'reggae', 'soul', 'metal', 'latin', 'folk', 'oldies', '80s', 'college radio', 'public radio'];
  let countries = $state.raw<{ name: string; iso_3166_1: string; stationcount: number }[]>([]);
  const q = $derived(store.worldQuery);
  onMount(() => {
    if (!store.world.length && !store.worldBusy) store.explore();
    api.countries().then((c) => (countries = c.filter((x) => x.iso_3166_1 && x.stationcount > 4).sort((a, b) => a.name.localeCompare(b.name))), () => {});
  });
  const genre = (g: string) => ((store.worldQuery.tag = q.tag === g ? '' : g), store.explore());
</script>

<div class="split">
  <div class="pane">
    <form class="bar" onsubmit={(e) => { e.preventDefault(); store.explore(); }}>
      <input class="field grow" id="filter" type="search" placeholder="Station name" aria-label="Station name" bind:value={store.worldQuery.name} />
      <input class="field tag" list="genres" placeholder="Genre" aria-label="Genre" bind:value={store.worldQuery.tag} />
      <datalist id="genres">{#each GENRES as g}<option value={g}></option>{/each}</datalist>
      <select class="field country" aria-label="Country" bind:value={store.worldQuery.countrycode} onchange={() => store.explore()}>
        <option value="">Any country</option>{#each countries as c}<option value={c.iso_3166_1}>{c.name}</option>{/each}
      </select>
      <select class="field" aria-label="Order" bind:value={store.worldQuery.order} onchange={() => store.explore()}>
        {#each Object.entries(EXPLORE_ORDER) as [v, l]}<option value={v}>{l}</option>{/each}
      </select>
      <button class="btn main" disabled={store.worldBusy}>Search</button>
    </form>
    <div class="genres">
      {#each GENRES as g}<button aria-pressed={q.tag === g} onclick={() => genre(g)}>{g}</button>{/each}
    </div>
    {#if store.world.length}
      <StationList items={store.world}>
        {#snippet footer()}
          {#if store.worldMore}<div class="more"><button class="btn" disabled={store.worldBusy} onclick={() => store.explore(true)}>{store.worldBusy ? 'Loading…' : 'Load more'}</button></div>{/if}
        {/snippet}
      </StationList>
    {:else}
      <div class="empty">
        {#if store.worldBusy}<h2>Searching the world’s stations</h2>
        {:else if store.worldError}<h2>That search didn’t work</h2><p>{store.worldError}</p><button class="btn" onclick={() => store.explore()}>Try again</button>
        {:else}<h2>No stations match</h2><p>Try fewer words, another genre or any country.</p>{/if}
      </div>
    {/if}
  </div>
  <div class="mapside"><MapView items={store.world} /></div>
</div>

<style>
  .grow { flex: 1 1 100px; }
  .tag { width: 96px; }
  .country { width: 124px; }
  .genres { display: flex; gap: 6px; padding: 0 20px 12px; overflow-x: auto; border-bottom: 1px solid var(--line); flex: none; scrollbar-width: none; }
  .genres button { flex: none; height: 32px; padding: 0 12px; border-radius: 8px; background: var(--hover); font-size: 14px; text-transform: capitalize; }
  .genres button[aria-pressed='true'] { background: var(--ink); color: var(--paper); }
  .more { display: grid; place-items: center; padding: 16px; }
</style>
