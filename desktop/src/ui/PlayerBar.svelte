<script lang="ts">
  import { player } from '../lib/player.svelte';
  import { store } from '../lib/store.svelte';
  import { bytes, clock, freqOf, titleCase, type Station } from '../lib/types';
  import Grille from './Grille.svelte';
  import { look } from '../themes/index.svelte';
  import Icon from './Icon.svelte';

  let { ontimer }: { ontimer: () => void } = $props();
  const i = $derived(player.item);
  const track = $derived(i?.kind === 'track' ? i : null);
  const station = $derived(i && i.kind !== 'track' ? (i as Station) : null);
  const title = $derived(!i ? 'Nothing playing' : i.kind === 'broadcast' ? `${i.call} ${freqOf(i)}` : i.kind === 'track' ? i.title : i.name);
  const detail = $derived.by(() => {
    if (!i) return 'Tune the dial or choose a station';
    if (player.message) return player.message;
    if (track) return [track.artist, track.album].filter(Boolean).join(' · ');
    if (player.status === 'stopped') return 'Stopped';
    if (player.song) return player.song;
    const s = player.stream;
    return ['Live', i.kind === 'broadcast' ? titleCase(i.city) : '', s?.codec, s?.bitrate ? `${s.bitrate} kbps` : ''].filter(Boolean).join(' · ');
  });
  let noArt = $state('');
  const toggleLabel = $derived(player.active ? (track ? 'Pause' : 'Stop') : 'Play');
</script>

<footer class="glass">
  {#if look.now.player}<look.now.player />{/if}
  <Grille />
  {#if track && noArt !== track.path}<img src="art?path={encodeURIComponent(track.path)}" alt="" onerror={() => (noArt = track.path)} />{/if}
  <div class="now">
    <p class="clip title">{title}</p>
    <p class={['clip detail', { bad: player.status === 'error' }]} aria-live="polite" title={detail}>{detail || '\u00a0'}</p>
    {#if track}
      <div class="seek num"><span>{clock(player.position)}</span>
        <input type="range" aria-label="Position" min="0" max={player.duration || 1} step="1" value={player.position} oninput={(e) => player.seek(+e.currentTarget.value)} />
        <span>{clock(player.duration)}</span></div>
    {/if}
  </div>
  <div class="keys">
    {#if track}<button class={['icon', { on: player.shuffle }]} aria-pressed={player.shuffle} onclick={() => (player.shuffle = !player.shuffle)} aria-label="Shuffle" title="Shuffle"><Icon name="shuffle" /></button>{/if}
    <button class="icon" onclick={() => player.step(-1)} aria-label="Previous" title="Previous in list"><Icon name="prev" /></button>
    <button data-part="play" class={['big', { busy: player.status === 'connecting' }]} onclick={() => player.toggle()} aria-label={toggleLabel} title="{toggleLabel} (Space)"><Icon name={player.active ? (track ? 'pause' : 'stop') : 'play'} size={30} /></button>
    <button class="icon" onclick={() => player.step(1)} aria-label="Next" title="Next in list"><Icon name="next" /></button>
    {#if track}<button class={['icon rep', { on: player.repeat !== 'off' }]} onclick={() => (player.repeat = player.repeat === 'off' ? 'all' : player.repeat === 'all' ? 'one' : 'off')} aria-label="Repeat: {player.repeat}" title="Repeat: {player.repeat}"><Icon name="repeat" />{#if player.repeat === 'one'}<small>1</small>{/if}</button>{/if}
  </div>
  <div class="extra">
    {#if station}
      <button class={['icon', { on: store.isFav(station) }]} aria-pressed={store.isFav(station)} onclick={() => store.toggleFav(station)} aria-label="Save as a preset" title="Save as a preset"><Icon name="star" outline={!store.isFav(station)} /></button>
      <button class={['rec', { rolling: player.recording }]} disabled={!player.recording && (player.status !== 'playing' || player.hls)} onclick={() => player.toggleRecord()} title={player.hls ? 'This station’s stream format can’t be recorded' : player.recording ? 'Stop recording' : 'Record this station'}>
        <Icon name={player.recording ? 'stop' : 'record'} size={16} />{#if player.recording}<span class="num">{clock(player.recording[0])} · {bytes(player.recording[1])}</span>{:else}Record{/if}
      </button>
    {/if}
    <button class="icon" onclick={() => player.surprise()} aria-label="Surprise me" title="Surprise me"><Icon name="dice" /></button>
    <button class={['timer num', { on: player.sleepAt }]} onclick={ontimer} aria-label="Sleep timer and alarm" title="Sleep timer and alarm"><Icon name="moon" />{#if player.sleepAt}{clock(player.sleepLeft)}{/if}</button>
    <button class="icon" onclick={() => player.toggleMute()} aria-pressed={player.muted} aria-label="Mute" title="Mute (M)"><Icon name={player.muted ? 'mute' : 'vol'} /></button>
    <input class="vol" type="range" aria-label="Volume" min="0" max="100" value={store.settings.volume} style:--v="{store.settings.volume}%"
      oninput={(e) => player.setVolume(+e.currentTarget.value)} onwheel={(e) => player.setVolume(store.settings.volume - Math.sign(e.deltaY) * 4)} />
  </div>
</footer>

<style>
  footer { position: relative; display: flex; align-items: center; gap: 18px; height: 88px; padding: 0 20px; background: var(--glass); color: var(--glass-ink); }
  .now, .keys, .extra, img { position: relative; }
  img { width: 60px; height: 60px; border-radius: 6px; object-fit: cover; flex: none; }
  .now { flex: 1; }
  .title { line-height: 1.25; font-size: 19px; font-weight: 650; font-stretch: 106%; }
  .detail { color: var(--glass-soft); user-select: text; -webkit-user-select: text; }
  .detail.bad { color: #ffb4a3; }
  .seek { display: flex; align-items: center; gap: 10px; font-size: 13px; color: var(--glass-soft); }
  .seek input { flex: 1; accent-color: var(--needle); height: 16px; }
  .keys, .extra { display: flex; align-items: center; gap: 4px; flex: none; }
  .big { width: 60px; height: 60px; margin: 0 6px; border-radius: 50%; display: grid; place-items: center; background: var(--key); color: var(--key-ink); box-shadow: inset 0 -3px 0 var(--key-deep), inset 0 1px 0 #ffffff40; }
  .big:hover { filter: brightness(1.08); }
  .big:active { box-shadow: inset 0 2px 0 var(--key-deep); }
  .big.busy { animation: wait 1s ease-in-out infinite alternate; }
  @keyframes wait { to { opacity: 0.55; } }
  .rec, .timer { height: 36px; padding: 0 10px; border-radius: 8px; display: flex; align-items: center; gap: 7px; font-size: 14px; font-weight: 550; white-space: nowrap; }
  .rec:hover:not(:disabled), .timer:hover { background: #ffffff1c; }
  .rec.rolling, .rec.rolling:hover:not(:disabled) { background: #d3301c; color: #fff; }
  .timer.on { color: var(--needle); }
  .rep { position: relative; }
  .rep small { position: absolute; right: 3px; top: 1px; font-size: 13px; font-weight: 700; }
  .vol { width: 96px; height: 24px; appearance: none; background: none; cursor: pointer; }
  .vol::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(90deg, var(--glass-ink) var(--v), var(--glass-line) var(--v)); }
  .vol::-webkit-slider-thumb { appearance: none; width: 16px; height: 16px; margin-top: -6px; border-radius: 50%; background: var(--glass-ink); }
  @media (max-height: 699px) {
    footer { height: 70px; }
    .big { width: 50px; height: 50px; }
    img { width: 50px; height: 50px; }
  }
  @media (max-width: 640px) { .vol, .extra .icon:not(:first-child), .rec:not(.rolling) { display: none; } }
  @media (max-width: 900px) { footer { gap: 10px; } .vol { width: 64px; } }
</style>
