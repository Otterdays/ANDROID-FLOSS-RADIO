<script lang="ts">
  import { api } from '../lib/api';
  import { player } from '../lib/player.svelte';
  import { store } from '../lib/store.svelte';
  import { bytes, clock, type Track } from '../lib/types';

  let data = $state.raw<{ folder: string; recordings: string; tracks: Track[] } | null>(null);
  let error = $state('');
  let text = $state('');
  let recordings = $state(false);
  let sort = $state<'modified' | 'title' | 'artist' | 'album'>('modified');
  let limit = $state(300);
  async function load() {
    error = '';
    try {
      data = await api.library();
    } catch (e) {
      error = (e as Error).message;
    }
  }
  load();
  // A finished recording belongs in the list straight away.
  let was = false;
  $effect(() => {
    if (was && !player.recording) load();
    was = !!player.recording;
  });
  const rows = $derived.by(() => {
    const r = (data?.tracks ?? []).filter(
      (t) => (!recordings || t.path.startsWith(data!.recordings)) && `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(text.toLowerCase()),
    );
    const key = sort;
    return key === 'modified' ? r : r.sort((a, b) => a[key].localeCompare(b[key]) || a.title.localeCompare(b.title));
  });
  async function pick() {
    const f = await api.pickFolder().catch(() => null);
    if (!f) return;
    store.settings.library = f;
    await store.flush();
    data = null;
    load();
  }
</script>

<div class="pane full">
  <div class="bar">
    <h1>Library</h1>
    <input class="field grow" id="filter" type="search" placeholder="Search title, artist or album" aria-label="Search library" bind:value={text} />
    <label class="check"><input type="checkbox" bind:checked={recordings} /> Radio recordings only</label>
    <select class="field" aria-label="Sort by" bind:value={sort}>
      <option value="modified">Newest</option><option value="title">Title</option><option value="artist">Artist</option><option value="album">Album</option>
    </select>
    <button class="btn" onclick={pick}>Change folder</button>
  </div>
  {#if data}<p class="soft where clip">{rows.length.toLocaleString()} tracks in {data.folder}</p>{/if}
  {#if error}<div class="empty"><h2>Couldn’t read the library</h2><p>{error}</p><button class="btn" onclick={load}>Try again</button></div>
  {:else if !data}<div class="empty"><h2>Reading your music folder</h2></div>
  {:else if !rows.length}
    <div class="empty"><h2>{data.tracks.length ? 'No matches' : 'No music here'}</h2><p>{data.tracks.length ? 'Try a different search.' : 'Choose the folder that holds your music. Radio recordings are saved there too.'}</p></div>
  {:else}
    <div class="scroll">
      {#each rows.slice(0, limit) as t (t.path)}
        <div class={['entry', { on: player.key === t.path }]}>
          <button class="hit" onclick={() => player.play(t, rows)}>
            <b class="clip">{t.title}</b><span class="clip soft">{t.artist}</span><span class="clip soft">{t.album}</span>
            <span class="num soft">{t.seconds ? clock(t.seconds) : bytes(t.size)}</span>
          </button>
          <button class="link" onclick={() => api.reveal(t.path).catch((e) => store.say(e.message))}>Show file</button>
        </div>
      {/each}
      {#if rows.length > limit}<div class="entry"><button class="btn" onclick={() => (limit += 500)}>Show more</button></div>{/if}
    </div>
  {/if}
</div>

<style>
  .where { padding: 0 20px 10px; font-size: 14px; flex: none; }
  .scroll { overflow-y: auto; border-top: 1px solid var(--line); }
  .entry { display: flex; align-items: center; padding: 0 20px 0 0; min-height: 46px; border-bottom: 1px solid var(--line); font-size: 14px; }
  .entry:hover { background: var(--hover); }
  .hit { flex: 1; height: 46px; padding: 0 20px; display: grid; grid-template-columns: 2fr 1fr 1fr 64px; gap: 14px; align-items: center; text-align: left; }
  .hit > :last-child { text-align: right; }
  .hit:focus-visible { outline-offset: -3px; }
  b { font-size: 15px; font-weight: 600; }
  .on b { color: var(--accent); }
</style>
