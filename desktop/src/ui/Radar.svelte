<script lang="ts">
  import { player } from '../lib/player.svelte';
  import { plain, radar, type Group, type Heard, type Sort } from '../lib/radar.svelte';
  import { store } from '../lib/store.svelte';
  import { bytes, keyOf, milesText, nameOf, NATIONWIDE, titleCase, type Station } from '../lib/types';
  import { copy, menu, openWeb } from './actions.svelte';
  import Icon from './Icon.svelte';
  import MapView from './MapView.svelte';

  let limit = $state(80);
  let open = $state('');
  const q = $derived(plain(radar.query));
  const groups = $derived(radar.groups);
  const shown = $derived(groups.slice(0, limit));
  const opened = $derived(groups.find((g) => g.song === open));
  const watched = $derived(store.settings.watch.map((word) => ({ word, n: radar.match(word, true).length })));
  const isWatched = $derived(store.settings.watch.some((w) => plain(w) === q));
  const first = $derived(radar.total > 0 && radar.checked < radar.total * 0.97);

  // The map lights up with the open song, or with everything found.
  let onMap = $state.raw<Station[]>([]);
  $effect(() => {
    const next = (opened ? opened.on : radar.found).map((h) => h.item);
    // Redrawing thousands of dots only matters when a station comes or goes.
    if (next.length !== onMap.length || next.some((s, i) => s !== onMap[i])) onMap = next;
  });
  $effect(() => void (store.radarShown = groups.slice(0, 200).map((g) => g.on[0].item)));
  const area = $derived(store.area);
  const home = $derived(area ? { lat: area.lat, lon: area.lon, miles: NATIONWIDE } : { lat: 39, lon: -97, miles: NATIONWIDE });

  function time(h: Heard) {
    if (h.end) {
      const left = h.end - radar.now;
      return left <= 5 ? 'Ending' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`;
    }
    const s = radar.now - h.after;
    return !h.after || s > 200 ? 'On now' : s < 75 ? 'Just started' : 'Started recently';
  }
  const where = (h: Heard) => {
    const i = h.item;
    const place = i.kind === 'broadcast' ? titleCase(i.city) : i.via && i.via !== 'nearby' && i.via !== 'city' ? i.via : i.state || i.country;
    return [place, milesText(h.miles)].filter(Boolean).join(' · ');
  };
  const playing = (g: Group) => player.active && g.on.some((h) => keyOf(h.item) === player.key);

  function more(e: MouseEvent, g: Group) {
    const song = `${g.artist} - ${g.title}`;
    menu.items = [
      { label: `Everything by ${g.artist}`, run: () => ((radar.query = g.artist), (open = '')) },
      { label: `Watch for ${g.artist}`, run: () => radar.watch(g.artist) },
      { label: 'Watch for this song', run: () => radar.watch(`${g.artist} ${g.title}`) },
      { label: 'Find on YouTube', run: () => openWeb(`https://www.youtube.com/results?search_query=${encodeURIComponent(song)}`) },
      { label: 'Copy the song name', run: () => copy(song) },
    ];
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu.at = { x: r.right, y: r.bottom };
  }
</script>

<div class="split">
  <div class="pane">
    <div class="bar">
      <input class="field grow" id="filter" type="search" placeholder="Search for an artist or song playing now" aria-label="Artist or song" bind:value={radar.query} oninput={() => ((open = ''), (limit = 80))}
        onkeydown={(e) => e.key === 'Enter' && groups[0] && radar.play(groups[0].on[0], groups[0].on)} />
      <select class="field" aria-label="Sort by" value={radar.sort} onchange={(e) => (radar.sort = e.currentTarget.value as Sort)}>
        <option value="most">On the most stations</option><option value="new">Just started</option>{#if area}<option value="near">Nearest</option>{/if}
      </select>
    </div>
    <div class="extras">
    {#if q}
      <div class="tools">
        <button class="btn" disabled={isWatched} onclick={() => radar.watch(radar.query)}>{isWatched ? 'Watching' : 'Tell me when it’s on'}</button>
        <button class={['btn', { main: radar.follow }]} aria-pressed={!!radar.follow} disabled={!radar.follow && !groups.length} onclick={() => radar.toggleFollow()} title="When a song ends, hop to another station playing a match">{radar.follow ? `Following ${radar.follow}` : 'Keep it going'}</button>
      </div>
    {/if}
    {#if watched.length}
      <div class="watch" role="group" aria-label="Watching for">
        {#each watched as { word, n } (word)}
          <span class={['chip', { lit: n }]}><button onclick={() => ((radar.query = word), (open = ''))} title={n ? `On ${n} ${n === 1 ? 'station' : 'stations'} now` : 'Not on right now'}>{word}{#if n}<b class="num">{n}</b>{/if}</button><button class="x" onclick={() => radar.unwatch(word)} aria-label="Stop watching for {word}"><Icon name="close" size={14} /></button></span>
        {/each}
        <label class="check"><input type="checkbox" bind:checked={store.settings.watchOn} onchange={() => store.save()} /> Alerts</label>
        <label class="check"><input type="checkbox" disabled={!store.settings.watchOn} bind:checked={store.settings.watchTune} onchange={() => store.save()} /> Tune in for me</label>
      </div>
    {/if}
    </div>
    <p class="status soft num">
      {#if radar.error}{radar.error}
      {:else if !radar.total}Choosing stations…
      {:else}{#if first}<i style:--p="{(radar.checked / radar.total) * 100}%"></i>Checked {radar.checked.toLocaleString()} of {radar.total.toLocaleString()} stations{:else}Listening across {radar.total.toLocaleString()} stations{/if} · {radar.live.length.toLocaleString()} songs on{/if}
      <span class="gap"></span>
      {#if radar.wider && !first && radar.total}<button class="link wide" onclick={() => radar.widen()} title="Uses more data. {bytes(radar.bytes)} so far.">Check {radar.wider.toLocaleString()} stations</button>{/if}
    </p>

    <div class="wall">
      {#each shown as g (g.song)}
        {const best = $derived(g.on[0])}
        {const on = $derived(playing(g))}
        <div class={['song', { on, tuning: radar.tuning === g.song }]}>
          <button class="hit" onclick={() => (on ? player.stop() : radar.play(best, g.on))} aria-label="{on ? 'Stop' : 'Tune in to'} {g.title} by {g.artist}">
            <Icon name={on ? 'stop' : 'play'} size={24} />
            <span class="text"><b class="clip">{g.title}</b><span class="clip soft">{g.artist}</span></span>
            <span class="side num soft"><span class="clip">{nameOf(best.item)}</span><span>{time(best)}</span></span>
          </button>
          <button class={['count num', { many: g.on.length > 1 }]} aria-expanded={open === g.song} onclick={() => (open = open === g.song ? '' : g.song)}>{g.on.length} {g.on.length === 1 ? 'station' : 'stations'}</button>
          <button class="icon" onclick={(e) => more(e, g)} aria-label="More for {g.title}"><Icon name="more" /></button>
        </div>
        {#if open === g.song}
          <ul>
            {#each g.on.slice(0, 60) as h (h.url)}
              <li><button aria-current={player.key === keyOf(h.item)} onclick={() => radar.play(h, g.on, true)}><b class="clip">{nameOf(h.item)}</b><span class="clip soft">{where(h)}</span><span class="soft num">{time(h)}</span></button></li>
            {/each}
          </ul>
        {/if}
      {:else}
        <div class="empty">
          {#if q && first}<h2>Still looking for “{radar.query}”</h2><p>Songs appear here as stations are checked.</p>
          {:else if q}<h2>Nobody is playing “{radar.query}” right now</h2><p>Radio changes every few minutes. FLOSS Radio can keep an ear out for it.</p>{#if !isWatched}<button class="btn main" onclick={() => radar.watch(radar.query)}>Tell me when it’s on</button>{/if}
          {:else if radar.error}<h2>The radar couldn’t start</h2><p>{radar.error}</p>
          {:else}<h2>Listening for songs</h2><p>The first ones appear in a few seconds.</p>{/if}
        </div>
      {/each}
      {#if groups.length > limit}<div class="morerow"><button class="btn" onclick={() => (limit += 120)}>Show more songs</button></div>{/if}
    </div>
  </div>
  <div class="mapside"><MapView items={onMap} {home} /></div>
</div>

<style>
  .grow { flex: 1 1 120px; }
  .status { display: flex; align-items: center; gap: 0; padding: 0 20px 10px; border-bottom: 1px solid var(--line); font-size: 14px; flex: none; white-space: pre-wrap; }
  .status i { width: 70px; height: 4px; margin-right: 10px; border-radius: 2px; background: linear-gradient(90deg, var(--accent) var(--p), var(--line) var(--p)); }
  .gap { flex: 1; }
  .wide { white-space: nowrap; }
  .extras { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 20px 10px; flex: none; align-items: center; max-height: 122px; overflow-y: auto; }
  .extras:not(:has(*)) { display: none; }
  .tools, .watch { display: contents; }
  .watch .check { font-size: 14px; margin-left: 8px; gap: 7px; }
  .chip { display: flex; align-items: center; height: 30px; border-radius: 8px; background: var(--hover); font-size: 14px; }
  .chip button { height: 100%; padding: 0 2px 0 10px; }
  .chip .x { padding: 0 8px 0 5px; opacity: 0.7; }
  .chip b { margin-left: 7px; }
  .chip.lit { background: var(--ink); color: var(--paper); }
  .wall { flex: 1; overflow-y: auto; min-height: 0; display: flex; flex-direction: column; }
  .song { flex: none; height: 62px; display: flex; align-items: center; padding-right: 10px; border-bottom: 1px solid var(--line); }
  .song:hover { background: var(--hover); }
  .hit { flex: 1; height: 100%; display: flex; align-items: center; gap: 14px; padding: 0 8px 0 18px; text-align: left; }
  .hit:focus-visible, li button:focus-visible { outline-offset: -3px; }
  .hit > :global(svg) { flex: none; }
  .text { flex: 1 1 60%; display: grid; }
  .text b { font-weight: 650; }
  .side { flex: 0 1 170px; display: grid; text-align: right; font-size: 14px; }
  .song.on .text b, .song.on .hit > :global(svg) { color: var(--accent); }
  .song.tuning .hit > :global(svg) { animation: tune 0.5s ease-in-out infinite alternate; }
  @keyframes tune { to { opacity: 0.25; } }
  .count { flex: none; height: 32px; min-width: 88px; padding: 0 10px; border-radius: 8px; font-size: 14px; color: var(--soft); white-space: nowrap; }
  .count.many { background: var(--hover); color: var(--ink); font-weight: 600; }
  .count:hover, .count[aria-expanded='true'] { background: var(--ink); color: var(--paper); }
  .icon { color: var(--soft); }
  ul { flex: none; background: var(--hover); border-bottom: 1px solid var(--line); padding: 6px 0; }
  li button { width: 100%; display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) 150px; gap: 12px; align-items: baseline; padding: 7px 20px 7px 56px; text-align: left; font-size: 14px; }
  li button:hover { background: var(--line); }
  li button > :last-child { text-align: right; }
  li b { font-weight: 600; }
  li [aria-current='true'] b { color: var(--accent); }
  .morerow { padding: 16px; display: grid; place-items: center; }
</style>
