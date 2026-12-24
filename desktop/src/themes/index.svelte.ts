import { store } from '../lib/store.svelte';
import { everyday } from './everyday';
import { inSeason, type Theme } from './theme';

/** Each folder here with an index.ts is a theme, so adding one needs no other change. */
const found = import.meta.glob<Theme>('./*/index.ts', { eager: true, import: 'default' });
export const special = Object.values(found);
export const themes = [...everyday, ...special];

const byId = (id: string) => themes.find((t) => t.id === id);

class Look {
  now = $derived(byId(store.settings.look) ?? everyday[0]);
  /** The special theme the header offers: the one in use, or one whose season it is. */
  offer = $derived(this.now.season ? this.now : special.find((t) => inSeason(t)));

  wear(t: Theme) {
    const s = store.settings;
    if (t.id === this.now.id) return;
    if (!this.now.season) s.everyday = this.now.id;
    s.look = t.id;
    store.save();
    const { season } = t;
    if (!season) return;
    if (t.scenery && !s.lively) store.say(season.greeting, { label: 'Let it snow', run: () => ((s.lively = true), store.save()) });
    else
      store.say(season.greeting, season.stations && { label: `Find ${t.name} stations`, run: () => store.go('season') });
  }
  toggle(t: Theme) {
    this.wear(this.now.id === t.id ? (byId(store.settings.everyday) ?? everyday[0]) : t);
  }
}
export const look = new Look();

let worn: string[] = [];
export function dress(t: Theme) {
  const root = document.documentElement;
  for (const k of worn) root.style.removeProperty(k);
  worn = Object.keys(t.colors);
  for (const [k, v] of Object.entries(t.colors)) root.style.setProperty(k, v);
  root.dataset.look = t.id;
}
