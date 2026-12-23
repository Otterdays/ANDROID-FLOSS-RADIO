import { api } from '../lib/api';
import { player } from '../lib/player.svelte';
import { store } from '../lib/store.svelte';
import { type Broadcast, type Station } from '../lib/types';

export interface MenuItem {
  label: string;
  run: () => void;
}
export const menu = $state<{ at: { x: number; y: number } | null; items: MenuItem[] }>({ at: null, items: [] });
export const mapFocus = $state<{ point: { lat: number; lon: number } | null }>({ point: null });

export const copy = (text: string) =>
  navigator.clipboard.writeText(text).then(() => store.say('Copied'), () => store.say('Couldn’t copy to the clipboard'));
export const openWeb = (url: string) => api.open(url).catch((e) => store.say(e.message));

export function openMenu(e: MouseEvent, i: Station) {
  e.preventDefault();
  const items: MenuItem[] = [{ label: 'Play', run: () => player.play(i) }];
  if (i.kind === 'broadcast') {
    if (i.online.length > 1) items.push({ label: 'Choose a stream…', run: () => (player.choosing = i as Broadcast) });
    items.push({ label: 'Search the web', run: () => openWeb(`https://duckduckgo.com/?q=${encodeURIComponent(`${i.call} ${i.freq} ${i.city} radio`)}`) });
    items.push({ label: 'Copy call sign', run: () => copy(i.call) });
  } else {
    if (/^https?:/.test(i.homepage)) items.push({ label: 'Open station website', run: () => openWeb(i.homepage) });
    items.push({ label: 'Play in another app', run: () => openWeb(i.url) });
    items.push({ label: 'Copy stream address', run: () => copy(i.url) });
  }
  items.push({ label: store.isFav(i) ? 'Remove from presets' : 'Save as a preset', run: () => store.toggleFav(i) });
  if (i.lat != null && i.lon != null && (store.view === 'near' || store.view === 'world')) {
    items.push({ label: 'Show on map', run: () => (mapFocus.point = { lat: i.lat!, lon: i.lon! }) });
  }
  if (i.kind === 'stream') {
    for (const t of i.tags.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 3)) items.push({ label: `More ${t} worldwide`, run: () => store.exploreTag(t) });
  }
  menu.items = items;
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  menu.at = e.type === 'contextmenu' || !e.clientX ? { x: e.clientX || r.left, y: e.clientY || r.bottom } : { x: r.right, y: r.bottom };
}
