<script lang="ts">
  import { player } from '../lib/player.svelte';
  import { store } from '../lib/store.svelte';
  import { radar } from '../lib/radar.svelte';
  import type { HistoryEntry } from '../lib/types';
  import { copy, openWeb } from './actions.svelte';

  let text = $state('');
  let songsOnly = $state(false);
  let limit = $state(200);
  const rows = $derived(store.history.filter((e) => (!songsOnly || e.song) && `${e.station} ${e.song}`.toLowerCase().includes(text.toLowerCase())));
  const days = $derived.by(() => {
    const out: { day: string; rows: HistoryEntry[] }[] = [];
    for (const e of rows.slice(0, limit)) {
      const day = new Date(e.t).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
      if (out.at(-1)?.day !== day) out.push({ day, rows: [] });
      out.at(-1)!.rows.push(e);
    }
    return out;
  });
  const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  function clear() {
    const before = store.history;
    store.history = [];
    store.save();
    store.say('History cleared', { label: 'Undo', run: () => ((store.history = [...store.history, ...before]), store.save()) });
  }
</script>

<div class="pane full">
  {#if store.history.length}
    <div class="bar">
      <h1>History</h1>
      <input class="field grow" id="filter" type="search" placeholder="Search songs and stations" aria-label="Search history" bind:value={text} />
      <label class="check"><input type="checkbox" bind:checked={songsOnly} /> Songs only</label>
      <button class="btn" onclick={() => store.exportCsv('Listening history', ['when', 'station', 'song', 'stream'], rows.map((e) => [new Date(e.t).toLocaleString(), e.station, e.song, e.item.kind === 'stream' ? e.item.url : e.item.online[0]?.url]))}>Export</button>
      <button class="btn" onclick={clear}>Clear</button>
    </div>
    <div class="scroll">
      {#each days as d}
        <h2>{d.day}</h2>
        {#each d.rows as e}
          <div class="entry">
            <span class="soft num">{time(e.t)}</span>
            <span class="clip"><b>{e.song || 'Tuned in'}</b></span>
            <button class="link clip" onclick={() => player.play(e.item)}>{e.station}</button>
            <span class="acts">
              {#if e.song}
                <button class="link" onclick={() => radar.search(e.song)}>On now?</button>
                <button class="link" onclick={() => openWeb(`https://www.youtube.com/results?search_query=${encodeURIComponent(e.song)}`)}>Find on YouTube</button>
                <button class="link" onclick={() => copy(e.song)}>Copy</button>
              {/if}
            </span>
          </div>
        {/each}
      {:else}<div class="empty"><h2>No matches</h2></div>{/each}
      {#if rows.length > limit}<div class="entry"><button class="btn" onclick={() => (limit += 300)}>Show older</button></div>{/if}
    </div>
  {:else}
    <div class="empty"><h2>Nothing played yet</h2><p>Stations you tune in to, and the songs they announce, are listed here.</p></div>
  {/if}
</div>

<style>
  .scroll { overflow-y: auto; padding: 0 20px 20px; }
  h2 { font-size: 16px; font-weight: 650; padding: 18px 0 6px; }
  .entry { display: grid; grid-template-columns: 80px minmax(0, 2fr) minmax(0, 1fr) 260px; gap: 12px; align-items: baseline; padding: 9px 0; border-top: 1px solid var(--line); }
  .entry b { font-weight: 600; user-select: text; -webkit-user-select: text; }
  .entry > .link { text-align: left; }
  .acts { display: flex; gap: 14px; justify-content: flex-end; font-size: 14px; }
</style>
