import { api } from './api';
import { keyOf, nameOf, NATIONWIDE, type Area, type Broadcast, type HistoryEntry, type Item, type Station, type Stream } from './types';

export type View = 'near' | 'radar' | 'season' | 'world' | 'favorites' | 'history' | 'library';
const HISTORY_MAX = 1000;

export interface Alarm {
  on: boolean;
  time: string;
  item: Station | null;
  fired: string;
}

const defaults = {
  place: '',
  miles: 50,
  volume: 70,
  /** The theme in use, and the everyday one to go back to after a seasonal one. */
  look: 'tomato',
  everyday: 'tomato',
  /** Moving scenery, such as snow. */
  lively: !matchMedia('(prefers-reduced-motion: reduce)').matches,
  /** The Christmas theme's village, which takes some room from the list. */
  village: true,
  theme: 'system' as 'system' | 'light' | 'dark',
  /** Percent of the size Windows asks for; 0 is automatic. */
  size: 0,
  closeToTray: false,
  library: '',
  playableOnly: true,
  static: true,
  spectrum: !matchMedia('(prefers-reduced-motion: reduce)').matches,
  view: 'near' as View,
  /** Artists and songs the radar looks out for, whether it does, and whether it tunes in by itself. */
  watch: [] as string[],
  watchOn: true,
  watchTune: false,
  /** How many stations the radar covers. */
  reach: 2000,
  alarm: { on: false, time: '07:00', item: null, fired: '' } as Alarm,
};

export const EXPLORE_ORDER = { clickcount: 'Most played', votes: 'Most voted', clicktrend: 'Trending', bitrate: 'Highest bitrate', name: 'Name' };
const PAGE = 200;

const emptyStream: Stream = {
  kind: 'stream', name: '', url: '', codec: '', bitrate: 0, tags: '', homepage: '', uuid: '', votes: 0,
  country: '', state: '', via: '', miles: null, lat: null, lon: null,
};

/** Drop what depends on the current search before storing a station. */
export function slim(i: Station): Station {
  if (i.kind === 'stream') return { ...i, miles: null };
  return { ...i, miles: null, online: i.online.slice(0, 4) };
}

export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

class Store {
  settings = $state(structuredClone(defaults));
  favorites = $state.raw<Station[]>([]);
  history = $state.raw<HistoryEntry[]>([]);
  view = $state<View>('near');
  /** What the Christmas villagers remember of each other. Not shown here, so not reactive. */
  folk: Record<number, { l: [number, number][]; m: string[] }> = {};
  ready = $state(false);

  area = $state.raw<Area | null>(null);
  searching = $state(false);
  /** Stations still being checked for a stream. */
  checking = $state(0);
  searchError = $state('');
  refreshing = $state(false);
  refreshNote = $state('');
  dataTime = $state(0);

  /** The seasonal tab's stations, and the ones it is showing. */
  season = $state.raw<Stream[]>([]);
  seasonShown = $state.raw<Stream[]>([]);
  seasonBusy = $state(false);
  seasonError = $state('');

  /** The best station for each song on the radar tab. */
  radarShown = $state.raw<Station[]>([]);

  world = $state.raw<Stream[]>([]);
  worldQuery = $state({ name: '', tag: '', countrycode: '', order: 'clickcount' });
  worldBusy = $state(false);
  worldError = $state('');
  worldMore = $state(false);

  toast = $state.raw<{ text: string; action?: { label: string; run: () => void } } | null>(null);
  favKeys = $derived(new Set(this.favorites.map(keyOf)));
  #toastTimer = 0;
  #saveTimer = 0;
  #searchId = 0;
  #worldId = 0;

  say(text: string, action?: { label: string; run: () => void }) {
    this.toast = { text, action };
    clearTimeout(this.#toastTimer);
    this.#toastTimer = window.setTimeout(() => (this.toast = null), action ? 9000 : 4500);
  }

  async load() {
    const s = await api.state();
    if (s.classic) this.#fromClassic(s.classic);
    else {
      // Saved as `shell` before there were themes.
      const { shell, ...saved } = s.settings ?? {};
      Object.assign(this.settings, shell && { look: shell, everyday: shell }, saved, { alarm: { ...defaults.alarm, ...s.settings?.alarm } });
      this.favorites = s.favorites ?? [];
      this.history = s.history ?? [];
      this.folk = s.folk ?? {};
    }
    this.view = this.settings.view;
    this.ready = true;
    if (this.settings.place) this.search();
    this.refresh(false);
  }

  #fromClassic(c: any) {
    const station = (f: any): Station =>
      f.kind === 'broadcast' ? { signal: 0, dir: '', power: 0, ...f, online: [], miles: null } : { ...emptyStream, ...f, kind: 'stream', miles: null };
    const s = this.settings;
    s.place = c.zip ?? '';
    s.miles = c.radius ?? s.miles;
    s.volume = c.volume ?? s.volume;
    s.closeToTray = !!c.close_to_tray;
    if (c.alarm?.station) s.alarm = { ...defaults.alarm, on: !!c.alarm.on, time: c.alarm.time, item: station(c.alarm.station) };
    this.favorites = (c.favorites ?? []).map(station);
    // Classic history has no year: "Sat Oct 10  07:20 PM"
    this.history = (c.history ?? []).flatMap((e: any) => {
      const now = new Date();
      const d = new Date(`${String(e.t).slice(4)} ${now.getFullYear()}`.replace(/(\w+ \d+)\s+(.*) (\d{4})$/, '$1 $3 $2'));
      if (isNaN(+d) || !e.row?.url) return [];
      if (+d > +now) d.setFullYear(d.getFullYear() - 1);
      return [{ t: +d, station: e.station, song: String(e.song).startsWith('▶') ? '' : e.song, item: station(e.row) }];
    });
    this.save();
  }

  save() {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = window.setTimeout(() => this.flush(), 250);
  }

  /** Write a change that's still waiting, such as when the window closes. */
  flushPending() {
    if (this.#saveTimer) this.flush();
  }

  async flush() {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = 0;
    if (!this.ready) return;
    try {
      await api.saveState({ settings: $state.snapshot(this.settings), favorites: this.favorites, history: this.history, folk: this.folk });
    } catch (e) {
      this.say(`Couldn’t save your settings: ${(e as Error).message}`);
    }
  }

  go(v: View) {
    this.view = this.settings.view = v;
    this.save();
  }

  async search() {
    const id = ++this.#searchId;
    this.checking = 0;
    this.searching = true;
    this.searchError = '';
    try {
      const a = await api.search(this.settings.place.trim(), this.settings.miles);
      if (id !== this.#searchId) return;
      this.area = a;
      this.dataTime = a.updated;
      if (a.warnings.length) this.say(a.warnings.join('. '));
      this.save();
      this.#discover(id);
    } catch (e) {
      if (id === this.#searchId) this.searchError = (e as Error).message;
    } finally {
      if (id === this.#searchId) this.searching = false;
    }
  }

  /** Fill in the dial: look for streams the lists missed, strongest stations first. */
  async #discover(id: number) {
    const silent = this.area!.broadcast.filter((b) => (b.type === 'FM' || b.type === 'AM') && (!b.online.length || b.relays));
    const queue = silent.sort((a, b) => b.signal - a.signal).slice(0, 200);
    let found = 0;
    try {
      for (let i = 0; i < queue.length; i += 20) {
        this.checking = queue.length - i;
        found += Object.keys(await api.discover(queue.slice(i, i + 20))).length;
        if (id !== this.#searchId) return;
      }
      if (!found) return;
      // Search again rather than patch: a new stream can also reach that station's repeaters.
      const a = await api.search(this.settings.place.trim(), this.settings.miles);
      if (id === this.#searchId) this.area = a;
    } catch {
      // The stations already listed still work.
    } finally {
      if (id === this.#searchId) this.checking = 0;
    }
  }

  async refresh(force: boolean) {
    this.refreshing = true;
    this.refreshNote = '';
    try {
      const r = await api.refresh(force);
      const changed = this.dataTime && r.broadcastUpdated !== this.dataTime;
      this.dataTime = r.broadcastUpdated;
      if (force) this.refreshNote = r.errors.length ? `Couldn’t update everything: ${r.errors.join('; ')}. The saved list stays in use.` : 'Station lists are up to date.';
      if ((force || changed) && this.area) this.search();
    } catch (e) {
      if (force) this.refreshNote = (e as Error).message;
    } finally {
      this.refreshing = false;
    }
  }

  async explore(more = false) {
    const id = ++this.#worldId;
    this.worldBusy = true;
    this.worldError = '';
    if (!more) this.world = [];
    try {
      const rows = await api.explore({ ...this.worldQuery, limit: PAGE, offset: more ? this.#offset : 0 });
      if (id !== this.#worldId) return;
      this.#offset = (more ? this.#offset : 0) + PAGE;
      const seen = new Set(this.world.map((r) => r.url));
      this.world = [...this.world, ...rows.filter((r) => !seen.has(r.url))];
      this.worldMore = rows.length > PAGE * 0.6; // duplicates are removed from each page
    } catch (e) {
      if (id === this.#worldId) this.worldError = (e as Error).message;
    } finally {
      if (id === this.#worldId) this.worldBusy = false;
    }
  }
  #offset = 0;

  #seasonOf = '';
  async loadSeason(id: string, words: string[], tags: string[]) {
    if (this.seasonBusy || (this.#seasonOf === id && this.season.length)) return;
    this.seasonBusy = true;
    this.seasonError = '';
    this.season = [];
    try {
      this.season = await api.themed(words, tags);
      this.#seasonOf = id;
    } catch (e) {
      this.seasonError = (e as Error).message;
    } finally {
      this.seasonBusy = false;
    }
  }

  exploreTag(tag: string) {
    this.worldQuery = { name: '', tag, countrycode: '', order: 'clickcount' };
    this.go('world');
    this.explore();
  }

  isFav = (i: Item) => this.favKeys.has(keyOf(i));

  toggleFav(i: Station) {
    const k = keyOf(i);
    if (this.favKeys.has(k)) {
      const before = this.favorites;
      this.favorites = before.filter((f) => keyOf(f) !== k);
      this.say(`Removed ${nameOf(i)} from presets`, { label: 'Undo', run: () => ((this.favorites = before), this.save()) });
    } else {
      this.favorites = [...this.favorites, slim(i)];
      this.say(`Saved ${nameOf(i)} as preset ${this.favorites.length}`);
    }
    this.save();
  }

  moveFav(from: number, to: number) {
    if (to < 0 || to >= this.favorites.length) return;
    const f = [...this.favorites];
    f.splice(to, 0, ...f.splice(from, 1));
    this.favorites = f;
    this.save();
  }

  log(item: Station, song: string) {
    this.history = [{ t: Date.now(), station: nameOf(item), song, item: slim(item) }, ...this.history].slice(0, HISTORY_MAX);
    this.save();
  }

  async exportCsv(name: string, head: string[], rows: unknown[][]) {
    // A leading =, +, - or @ would run as a formula in a spreadsheet; station names are untrusted.
    const cell = (v: unknown) => {
      const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
    };
    try {
      const path = await api.saveAs(name, '\ufeff' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n'));
      if (path) this.say(`Saved ${rows.length.toLocaleString()} rows to ${path}`);
    } catch (e) {
      this.say(`Couldn’t save the file: ${(e as Error).message}`);
    }
  }
}

export const store = new Store();
export const radiusText = (m: number) => (m >= NATIONWIDE ? 'Nationwide' : `${m.toLocaleString()} miles`);
export const canPlay = (b: Broadcast) => b.online.length > 0;
