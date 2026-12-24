<script lang="ts">
  import { player } from './lib/player.svelte';
  import { radiusText, store, type View } from './lib/store.svelte';
  import { keyOf, NATIONWIDE, type Station } from './lib/types';
  import Dial from './ui/Dial.svelte';
  import Dialogs from './ui/Dialogs.svelte';
  import Favorites from './ui/Favorites.svelte';
  import History from './ui/History.svelte';
  import Icon from './ui/Icon.svelte';
  import Library from './ui/Library.svelte';
  import Menu from './ui/Menu.svelte';
  import Near from './ui/Near.svelte';
  import PlayerBar from './ui/PlayerBar.svelte';
  import Radar from './ui/Radar.svelte';
  import Season from './ui/Season.svelte';
  import World from './ui/World.svelte';
  import { dress, look } from './themes/index.svelte';

  const VIEWS: [View, string][] = [['near', 'Near you'], ['radar', 'Radar'], ['world', 'Worldwide'], ['favorites', 'Presets'], ['history', 'History'], ['library', 'Library']];
  const RADII = [10, 25, 50, 75, 100, 150, 200, 300, 500, 1000, NATIONWIDE];
  // The seasonal tab may be the last one used in a season that's now over.
  const view = $derived(store.view === 'season' && !look.offer?.season?.stations ? 'near' : store.view);
  let dialogs: Dialogs;
  let failed = $state('');
  store.load().then(() => player.setVolume(), (e) => (failed = e.message));

  // Before the children draw, because the dial, map and speaker read the colours.
  $effect.pre(() => dress(look.now));
  $effect(() => {
    document.documentElement.dataset.theme = store.settings.theme === 'system' ? '' : store.settings.theme;
  });
  // A radius carried over from the classic app may not be in the list.
  const radii = $derived([...new Set([...RADII, store.settings.miles])].sort((a, b) => a - b));

  function locate() {
    if (!store.settings.place.trim()) return;
    store.go('near');
    store.search();
  }
  const short = (s: Station) => (s.kind === 'broadcast' ? s.call : s.name);

  function keys(e: KeyboardEvent) {
    const el = e.target as HTMLElement;
    if (e.ctrlKey && e.key === 'f') {
      e.preventDefault();
      return document.getElementById('filter')?.focus();
    }
    if (e.ctrlKey || e.altKey || e.metaKey || el.closest('input,select,dialog,[role=menu]')) return;
    if (e.key === ' ' && !el.closest('button')) (e.preventDefault(), player.toggle());
    else if (e.key === 'm') player.toggleMute();
    else if (e.key === '/') (e.preventDefault(), document.getElementById('filter')?.focus());
    else if (/^[1-8]$/.test(e.key) && store.favorites[+e.key - 1]) player.play(store.favorites[+e.key - 1], store.favorites);
  }
  function tray(e: Event) {
    const c = (e as CustomEvent<string>).detail;
    if (c === 'toggle') player.toggle();
    if (c === 'next') player.step(1);
    if (c === 'surprise') player.surprise();
  }
  $effect(() => {
    addEventListener('tray', tray);
    return () => removeEventListener('tray', tray);
  });
</script>

<svelte:window onkeydown={keys} onpagehide={() => store.flushPending()} oncontextmenu={(e) => !(e.target as HTMLElement).closest('input') && e.preventDefault()} />

<div class="app">
  <header class="shell" data-part="header">
    <span class="mark">FLOSS Radio</span>
    <nav aria-label="Main">
      {#each VIEWS as [id, name]}
        <button aria-current={view === id ? 'page' : undefined} onclick={() => store.go(id)}>{name}</button>
        {#if id === 'radar' && look.offer?.season?.stations}
          <button class="seasonal" aria-current={view === 'season' ? 'page' : undefined} onclick={() => store.go('season')}>{look.offer.name}</button>
        {/if}
      {/each}
    </nav>
    <form onsubmit={(e) => { e.preventDefault(); locate(); }}>
      <input class="place" placeholder="ZIP or city, ST" aria-label="Your location" bind:value={store.settings.place} />
      <select class="place" aria-label="Distance" bind:value={store.settings.miles} onchange={locate}>{#each radii as r}<option value={r}>{radiusText(r)}</option>{/each}</select>
      <button class="find" data-part="find" disabled={store.searching}>{store.searching ? 'Finding…' : 'Find'}</button>
    </form>
    {#if look.offer?.season}
      {const t = $derived(look.offer)}
      {const on = $derived(look.now.id === t.id)}
      <button class={['icon season', { on }]} aria-pressed={on} onclick={() => look.toggle(t)} aria-label="{t.name} theme" title={on ? `Take down the ${t.name} theme` : `Put up the ${t.name} theme`}><Icon path={t.season!.icon} /></button>
    {/if}
    <button class="icon" onclick={() => dialogs.openSettings()} aria-label="Settings" title="Settings"><Icon name="gear" /></button>
  </header>

  <Dial />

  {#if store.favorites.length}
    <div class="presets shell" role="group" aria-label="Presets">
      {#each store.favorites.slice(0, 8) as f, i (keyOf(f))}
        <button data-part="preset" aria-pressed={player.key === keyOf(f)} onclick={() => player.play(f, store.favorites)} title={short(f)}><span class="num">{i + 1}</span><b class="clip">{short(f)}</b></button>
      {/each}
    </div>
  {/if}

  <main>
    {#if failed}<div class="empty"><h2>FLOSS Radio couldn’t start</h2><p>{failed}</p></div>
    {:else if !store.ready}<div></div>
    {:else if view === 'near'}<Near />
    {:else if view === 'radar'}<Radar />
    {:else if view === 'season'}<Season theme={look.offer!} />
    {:else if view === 'world'}<World />
    {:else if view === 'favorites'}<Favorites />
    {:else if view === 'history'}<History />
    {:else}<Library />{/if}
  </main>

  <PlayerBar ontimer={() => dialogs.openTimer()} />
</div>

{#if store.toast}
  <div class="toast" role="status">
    <span>{store.toast.text}</span>
    {#if store.toast.action}<button onclick={() => { const a = store.toast!.action!; store.toast = null; a.run(); }}>{store.toast.action.label}</button>{/if}
  </div>
{/if}
{#if look.now.scenery}<look.now.scenery moving={store.settings.lively} />{/if}
<Menu />
<Dialogs bind:this={dialogs} />

<style>
  .app { height: 100%; display: flex; flex-direction: column; }
  main { flex: 1; min-height: 0; display: grid; grid-template-rows: minmax(0, 1fr); }
  main :global(.full) { height: 100%; }
  main :global(h1) { font-size: 22px; font-weight: 700; font-stretch: 110%; margin-right: 8px; }
  .shell { background: var(--shell); color: var(--shell-ink); }
  header { display: flex; align-items: center; gap: 18px; padding: 10px 20px; }
  .mark { font-size: 21px; font-weight: 800; font-stretch: 122%; letter-spacing: -0.02em; white-space: nowrap; }
  nav { display: flex; flex: 1; gap: 2px; overflow-x: auto; scrollbar-width: none; }
  nav button { flex: none; height: 38px; padding: 0 12px; border-radius: 8px; font-weight: 550; white-space: nowrap; }
  nav button:hover { background: var(--shell-deep); }
  nav button[aria-current] { background: var(--shell-ink); color: var(--nav-ink); }
  form { display: flex; gap: 6px; }
  .place { height: 38px; padding: 0 11px; border-radius: 8px; border: 0; background: var(--shell-deep); color: var(--shell-ink); }
  input.place { width: 150px; user-select: text; -webkit-user-select: text; }
  .place::placeholder { color: inherit; opacity: 0.8; }
  .find { height: 38px; padding: 0 14px; border-radius: 8px; font-weight: 650; background: var(--glass); color: var(--glass-ink); }
  .season.on { color: var(--needle); background: var(--shell-deep); }
  .presets { display: flex; gap: 6px; padding: 8px 20px; }
  .presets button { flex: 1 1 0; max-width: 220px; height: 38px; padding: 0 12px; display: flex; gap: 9px; align-items: center; border-radius: 6px; background: var(--shell-deep); box-shadow: inset 0 1px 0 #ffffff30, 0 2px 0 #00000040; text-align: left; }
  .presets button:hover { filter: brightness(1.1); }
  .presets button:active, .presets button[aria-pressed='true'] { background: var(--glass); color: var(--glass-ink); box-shadow: inset 0 2px 3px #000; }
  .presets b { font-weight: 600; font-stretch: 88%; }
  .toast { position: fixed; z-index: 30; left: 50%; bottom: 104px; transform: translateX(-50%); max-width: min(620px, calc(100vw - 40px)); display: flex; gap: 16px; align-items: center; padding: 12px 18px; border-radius: 10px; background: var(--ink); color: var(--paper); box-shadow: 0 8px 28px #0005; }
  .toast button { font-weight: 700; text-decoration: underline; text-underline-offset: 3px; white-space: nowrap; }
  @media (max-height: 699px) {
    header { padding-block: 6px; }
    .presets { padding-block: 5px 6px; }
    .presets button { height: 30px; }
    .toast { bottom: 84px; }
  }
  @media (max-width: 1080px) { header { gap: 8px; } nav button { padding: 0 9px; } input.place { width: 110px; } }
  @media (max-width: 740px) {
    header { flex-wrap: wrap; }
    nav { overflow-x: auto; }
    form { order: 3; flex: 1 0 100%; }
    input.place { flex: 1; }
    .presets { overflow-x: auto; scrollbar-width: none; }
    .presets button { flex: 1 0 96px; }
  }
  @media (max-width: 1160px) { header:has(.seasonal) .mark { display: none; } }
  @media (max-width: 940px) { .mark { display: none; } nav button { padding: 0 7px; font-size: 14px; } .find { padding: 0 10px; } }
</style>
