<script lang="ts">
  import { api } from '../lib/api';
  import { alarmToday, player } from '../lib/player.svelte';
  import { localDay, slim, store } from '../lib/store.svelte';
  import { clock, keyOf, nameOf, type Station } from '../lib/types';
  import { look, themes } from '../themes/index.svelte';

  let settings: HTMLDialogElement;
  let timer: HTMLDialogElement;
  let streams: HTMLDialogElement;
  export const openSettings = () => settings.showModal();
  export function openTimer() {
    const a = store.settings.alarm;
    [on, time, pick] = [a.on, a.time, a.item ? keyOf(a.item) : ''];
    if (!choices.some((c) => keyOf(c) === pick)) pick = choices[0] ? keyOf(choices[0]) : '';
    timer.showModal();
  }
  $effect(() => {
    if (player.choosing) streams.showModal();
  });

  const SIZES = [60, 70, 80, 90, 100, 110, 125, 150];
  let on = $state(false);
  let time = $state('07:00');
  let pick = $state('');
  const choices = $derived.by(() => {
    const now = player.item && player.item.kind !== 'track' ? [slim(player.item as Station)] : [];
    const saved = store.settings.alarm.item ? [$state.snapshot(store.settings.alarm.item) as Station] : [];
    const seen = new Set<string>();
    return [...store.favorites, ...now, ...saved].filter((s) => !seen.has(keyOf(s)) && seen.add(keyOf(s)));
  });
  function saveAlarm(e: Event) {
    e.preventDefault();
    const item = choices.find((c) => keyOf(c) === pick) ?? null;
    // A time that has already passed today means tomorrow.
    store.settings.alarm = { on: on && !!item, time, item, fired: Date.now() >= alarmToday(time) ? localDay() : '' };
    store.save();
    timer.close();
    if (on && item) store.say(`Alarm set for ${new Date(alarmToday(time)).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} with ${nameOf(item)}`);
  }
  const age = $derived(store.dataTime ? new Date(store.dataTime * 1000).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) : '');
  const outside = (e: MouseEvent) => e.target === e.currentTarget && (e.currentTarget as HTMLDialogElement).close();
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog bind:this={settings} onclick={outside} aria-labelledby="set-h">
  <h2 id="set-h">Settings</h2>
  <h3>Theme</h3>
  <div class="row">
    {#each themes as t (t.id)}
      <button class="swatch" aria-pressed={look.now.id === t.id} onclick={() => look.wear(t)}>
        <i style:background={t.colors['--shell'] ?? '#c92f1b'}>{#each t.lights ?? [] as c}<b style:background={c}></b>{/each}</i>{t.name}
      </button>
    {/each}
  </div>
  {#if look.now.scenery}<label class="check" style="margin-top:12px"><input type="checkbox" bind:checked={store.settings.lively} onchange={() => store.save()} /> Falling snow and moving scenery</label>
    {#if look.now.id === 'christmas'}<label class="check" style="margin-top:8px"><input type="checkbox" bind:checked={store.settings.village} onchange={() => store.save()} /> The village above the player</label>{/if}{/if}
  <h3><label for="theme">Light or dark</label></h3>
  <select class="field" id="theme" bind:value={store.settings.theme} onchange={() => store.save()}>
    <option value="system">Match Windows</option><option value="light">Light</option><option value="dark">Dark</option>
  </select>
  <h3><label for="size">Display size</label></h3>
  <select class="field" id="size" bind:value={store.settings.size} onchange={() => store.save()}>
    <option value={0}>Automatic</option>{#each SIZES as s}<option value={s}>{s}%</option>{/each}
  </select>
  <label class="check" style="margin-top:14px"><input type="checkbox" bind:checked={store.settings.spectrum} onchange={() => store.save()} /> Light the speaker grille with the music</label>
  <label class="check" style="margin-top:8px"><input type="checkbox" bind:checked={store.settings.static} onchange={() => store.save()} /> Static between stations while tuning</label>
  <h3>Window</h3>
  <label class="check"><input type="checkbox" bind:checked={store.settings.closeToTray} onchange={() => store.save()} /> Keep playing in the tray when I close the window</label>
  <h3>Station data</h3>
  <p class="soft">US broadcast list from {age || 'the FCC'}. Station lists update daily when the sources are available.</p>
  <div class="row" style="margin-top:10px"><button class="btn" disabled={store.refreshing} onclick={() => store.refresh(true)}>{store.refreshing ? 'Updating…' : 'Update now'}</button></div>
  <p role="status">{store.refreshNote}</p>
  <p class="soft credit">Stations come from the FCC, iHeart’s station directory and
    <button class="link" onclick={() => api.open('https://www.radio-browser.info/')}>Radio Browser</button>. Places come from Zippopotam.us and OpenStreetMap.</p>
  <div class="foot"><button class="btn main" onclick={() => settings.close()}>Done</button></div>
</dialog>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog bind:this={timer} onclick={outside} aria-labelledby="tim-h">
  <h2 id="tim-h">Sleep timer and alarm</h2>
  <h3>Stop playing in</h3>
  <div class="row">
    {#each [15, 30, 45, 60, 90] as m}<button class="btn" onclick={() => { player.setSleep(m); timer.close(); store.say(`Stopping in ${m} minutes, fading out at the end`); }}>{m} min</button>{/each}
    {#if player.sleepAt}<button class="btn" onclick={() => player.setSleep(0)}>Cancel ({clock(player.sleepLeft)} left)</button>{/if}
  </div>
  <form onsubmit={saveAlarm}>
    <h3>Wake up to a station</h3>
    {#if choices.length}
      <label class="check"><input type="checkbox" bind:checked={on} /> Alarm on</label>
      <div class="row" style="margin-top:10px">
        <input class="field" type="time" aria-label="Alarm time" required bind:value={time} />
        <select class="field grow" aria-label="Alarm station" bind:value={pick}>{#each choices as c}<option value={keyOf(c)}>{nameOf(c)}</option>{/each}</select>
      </div>
      <p class="soft credit">Repeats daily and fades in over a minute. FLOSS Radio must be running and the computer awake.</p>
    {:else}<p class="soft">Save a preset first, then choose it here.</p>{/if}
    <div class="foot"><button type="button" class="btn" onclick={() => timer.close()}>Cancel</button><button class="btn main" disabled={!choices.length}>Save alarm</button></div>
  </form>
</dialog>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog bind:this={streams} onclick={outside} onclose={() => (player.choosing = null)} aria-labelledby="str-h">
  {#if player.choosing}
    {const b = $derived(player.choosing)}
    <h2 id="str-h">Streams for {nameOf(b)}</h2>
    <ul>
      {#each b.online as s (s.url)}
        <li><button class="stream" onclick={() => { player.play(b, undefined, s); streams.close(); }}><b class="clip">{s.name}</b><span class="soft num">{s.codec} {s.bitrate ? `${s.bitrate} kbps` : ''}</span></button></li>
      {/each}
    </ul>
    <div class="foot"><button class="btn" onclick={() => streams.close()}>Cancel</button></div>
  {/if}
</dialog>

<style>
  .swatch { display: grid; gap: 6px; justify-items: center; font-size: 14px; padding: 8px 9px; border-radius: 10px; border: 2px solid transparent; }
  .swatch i { display: flex; justify-content: center; align-items: center; gap: 4px; width: 58px; height: 38px; border-radius: 8px; box-shadow: inset 0 0 0 1px #0003; }
  .swatch b { width: 6px; height: 6px; border-radius: 50%; }
  .swatch[aria-pressed='true'] { border-color: var(--ink); }
  .credit { margin-top: 14px; font-size: 14px; }
  .stream { width: 100%; padding: 11px 10px; border-radius: 8px; display: flex; gap: 12px; justify-content: space-between; border-bottom: 1px solid var(--line); text-align: left; }
  .stream:hover { background: var(--hover); }
  .stream b { font-weight: 600; }
  .stream span { flex: none; }
</style>
