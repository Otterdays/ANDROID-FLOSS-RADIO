import { api, type RadarSong } from './api';
import { player } from './player.svelte';
import { store } from './store.svelte';
import { keyOf, milesBetween, nameOf, type Broadcast, type Station, type Stream } from './types';

/** One station with a song on. */
export interface Heard {
  url: string;
  item: Station;
  artist: string;
  title: string;
  /** Unix seconds: the song started no earlier than this (0 unknown), and ends then (0 unknown). */
  after: number;
  end: number;
  checked: number;
  miles: number | null;
  /** The same for every station playing the song. */
  song: string;
  words: string;
}
export interface Group {
  song: string;
  artist: string;
  title: string;
  on: Heard[];
}
export type Sort = 'most' | 'new' | 'near';

export const WATCH_MAX = 30;
const REACH = [2000, 4000, 6000];
/** A song nobody has confirmed for this long is probably over. */
const STALE = 330;
/** A new station gets this long to show the song: streams run behind, and titles come late. */
const GRACE = 75_000;

/** Lower case, no accents, no "(Radio Edit)" and no "feat. Someone", with single spaces. */
export const plain = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’'`´]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const core = (s: string) => plain(s.replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\b(feat|ft|featuring)\b.*$/i, '')) || plain(s);
/** Stations often shout. */
const calm = (s: string) => (/\p{Ll}/u.test(s) || s.length < 5 ? s : s.toLowerCase().replace(/(^|[\s\-(/.&])\p{L}/gu, (c) => c.toUpperCase()));

/** Whether `words` has the start of every word in a search. Both are already plain. */
const fits = (q: string, words: string) => !!words && q.split(' ').every((w) => ` ${words}`.includes(` ${w}`));

class Radar {
  query = $state('');
  sort = $state<Sort>('most');
  total = $state(0);
  checked = $state(0);
  bytes = $state(0);
  error = $state('');
  /** The search that playback follows from station to station, or none. */
  follow = $state('');
  /** Unix seconds, moving. */
  now = $state(Math.floor(Date.now() / 1000));
  #rows = $state.raw<Heard[]>([]);
  #all = new Map<string, Heard>();
  #stations = new Map<string, Stream>();
  #since = 0;
  #aimed = '';
  #aiming = false;
  #asking = false;
  #told = new Map<string, number>();

  watching = $derived(store.settings.watchOn && store.settings.watch.length > 0);
  wanted = $derived(store.ready && (store.view === 'radar' || this.watching || !!this.follow));

  live = $derived(this.#rows.filter((h) => (h.end ? h.end + 15 > this.now : h.checked + STALE > this.now)));
  found = $derived(this.match(this.query));
  groups = $derived.by(() => {
    const by = new Map<string, Heard[]>();
    for (const h of this.found) by.get(h.song)?.push(h) ?? by.set(h.song, [h]);
    const out: Group[] = [];
    for (const [song, on] of by) {
      on.sort((a, b) => this.#better(a, b));
      // Some stations announce the title first: go with the majority.
      const votes = new Map<string, number>();
      for (const h of on) votes.set(plain(h.artist), (votes.get(plain(h.artist)) ?? 0) + 1);
      const top = [...votes].sort((a, b) => b[1] - a[1])[0][0];
      const same = on.filter((h) => plain(h.artist) === top);
      const { artist, title } = same.find((h) => /\p{Lu}/u.test(h.title)) ?? same[0];
      out.push({ song, artist, title, on });
    }
    const near = (g: Group) => Math.min(...g.on.map((h) => h.miles ?? 1e6));
    const fresh = (g: Group) => Math.max(...g.on.map((h) => h.after));
    if (this.sort === 'near') return out.sort((a, b) => near(a) - near(b));
    if (this.sort === 'new') return out.sort((a, b) => fresh(b) - fresh(a));
    return out.sort((a, b) => b.on.length - a.on.length || fresh(b) - fresh(a));
  });

  constructor() {
    setInterval(() => this.#tick(), 1000);
  }

  get wider() {
    return REACH.find((r) => r > store.settings.reach);
  }
  widen() {
    if (this.wider) store.settings.reach = this.wider;
    store.save();
  }

  /** Songs with every word of a search. A word may be unfinished, unless `whole`. */
  match(query: string, whole = false): Heard[] {
    const q = plain(query);
    if (!q) return whole ? [] : this.live;
    return this.live.filter((h) => (whole ? ` ${h.words} `.includes(` ${q} `) : fits(q, h.words)));
  }

  /** The station to tune to first: one near the start of the song, then the most recently checked. */
  #better(a: Heard, b: Heard) {
    const ending = (h: Heard) => +(h.end > 0 && h.end - this.now < 40);
    return ending(a) - ending(b) || b.after - a.after || b.checked - a.checked;
  }

  /** The song being tuned to, while its stations are asked whether it's still on. */
  tuning = $state('');
  #tune = 0;

  /**
   * Tune in to the first of `options` that is still playing what we want. Songs are minutes old by
   * the time you see them, so ask the stations first; it takes about a second.
   */
  async tune(options: Heard[], wanted: (h: Heard) => boolean): Promise<Heard | null> {
    const id = ++this.#tune;
    const ask = options.slice(0, 6);
    if (!ask.length) return null;
    this.tuning = ask[0].song;
    const answers = await api.radarConfirm(ask.map((h) => h.url)).catch(() => ({}) as Record<string, RadarSong | null>);
    if (id !== this.#tune) return null;
    this.tuning = '';
    const now = ask.map((h) => {
      const song = answers[h.url];
      const s = this.#stations.get(h.url);
      return song && s ? this.#hear(s, song, this.now) : null;
    });
    // Silence isn't a no: a slow station may well still be playing it.
    const h = now.find((x) => x && wanted(x)) ?? ask.find((x) => !(x.url in answers)) ?? null;
    if (h) player.play(h.item, options.map((x) => x.item));
    return h;
  }

  /** Tune in to a song, on the station given or on any that has it. */
  async play(first: Heard, among: Heard[], only = false) {
    const options = only ? [first] : [first, ...among.filter((x) => x !== first)];
    const id = this.#tune + 1;
    const h = await this.tune(options, (x) => x.song === first.song);
    if (h || id !== this.#tune) return;
    store.say(`“${first.title}” just ended${options.length > 1 ? '' : ` on ${nameOf(first.item)}`}.`, { label: 'Tune in anyway', run: () => player.play(first.item, among.map((x) => x.item)) });
  }

  search(q: string) {
    this.query = q;
    store.go('radar');
  }

  // Watched artists and songs

  watch(q: string) {
    const word = q.trim();
    const s = store.settings;
    if (!plain(word) || s.watch.some((w) => plain(w) === plain(word))) return;
    if (s.watch.length >= WATCH_MAX) return store.say(`You can watch for ${WATCH_MAX} artists or songs. Remove one first.`);
    // What is on already is on the page; tell about the next one.
    for (const h of this.match(word, true)) this.#told.set(`${plain(word)}|${h.song}`, Date.now());
    s.watch = [...s.watch, word];
    s.watchOn = true;
    store.save();
    store.say(`Watching for ${word}. You’ll hear about it while FLOSS Radio is open.`);
  }
  unwatch(word: string) {
    store.settings.watch = store.settings.watch.filter((w) => w !== word);
    store.save();
  }

  #alerted = 0;
  async #alert() {
    // A common word is on somewhere all the time.
    if (!this.watching || Date.now() - this.#alerted < 60_000) return;
    for (const word of store.settings.watch) {
      const w = plain(word);
      const hits = this.match(word, true).sort((a, b) => this.#better(a, b));
      const h = hits.find((h) => Date.now() - (this.#told.get(`${w}|${h.song}`) ?? 0) > 20 * 60_000);
      if (!h) continue;
      for (const x of hits) this.#told.set(`${w}|${x.song}`, Date.now());
      if (hits.some((x) => keyOf(x.item) === player.key)) continue; // already listening
      this.#alerted = Date.now();
      if (store.settings.watchTune && !player.recording) {
        const t = await this.tune(hits, (x) => ` ${x.words} `.includes(` ${w} `));
        if (!t) return;
        store.say(`Tuned in to ${nameOf(t.item)} for ${t.artist}: ${t.title}`);
      } else store.say(`${h.artist}: ${h.title} is on ${nameOf(h.item)}`, { label: 'Tune in', run: () => this.play(h, hits) });
      api.attention().catch(() => {});
      return; // one at a time
    }
  }

  // Following a search from station to station

  #at = { key: '', since: 0, matched: false, song: '' };
  #skip = new Map<string, number>();
  #heard: string[] = [];

  toggleFollow() {
    if (this.follow) return void (this.follow = '');
    this.follow = this.query.trim();
    this.#skip.clear();
    this.#heard = [];
    this.#at = { key: '', since: 0, matched: false, song: '' };
    if (!this.found.some((h) => keyOf(h.item) === player.key && player.active)) this.#hop();
  }

  async #hop() {
    if (this.tuning) return;
    const left = (h: Heard) => (h.end ? h.end - this.now : 999);
    const options = this.match(this.follow).filter((h) => keyOf(h.item) !== this.#at.key && (this.#skip.get(h.url) ?? 0) < Date.now() && left(h) > 25);
    // Something not heard lately comes before another copy of the same song.
    options.sort((a, b) => this.#heard.indexOf(a.song) - this.#heard.indexOf(b.song) || this.#better(a, b));
    const q = plain(this.follow);
    const h = await this.tune(options, (x) => fits(q, x.words));
    if (h && this.follow) this.#arrive(h);
    // Those have moved on; the next round tries others.
    else if (!h) for (const x of options.slice(0, 6)) this.#skip.set(x.url, Date.now() + 60_000);
  }

  #arrive(h: Heard) {
    this.#at = { key: keyOf(h.item), since: Date.now(), matched: false, song: h.song };
    this.#heard = [...this.#heard.filter((s) => s !== h.song), h.song].slice(-30);
  }

  #followOn() {
    if (!this.follow || player.recording || this.tuning) return;
    if (player.key !== this.#at.key) {
      const h = this.match(this.follow).find((h) => keyOf(h.item) === player.key);
      if (h) return this.#arrive(h);
      if (this.#at.key) {
        this.follow = ''; // you picked something else
        return;
      }
      return this.#hop();
    }
    if (player.status === 'stopped') return void (this.follow = '');
    const waited = Date.now() - this.#at.since;
    const q = plain(this.follow);
    // Some stations stop updating their title on a long connection; the radar connects afresh each time.
    const seen = this.#rows.find((h) => keyOf(h.item) === this.#at.key);
    const over = this.#at.matched && waited > 60_000 && !!seen && seen.checked * 1000 > this.#at.since + 60_000 && !fits(q, seen.words);
    if (!over && fits(q, plain(player.title))) {
      this.#at.matched = true;
      return;
    }
    if (player.status === 'error' || waited > GRACE || (this.#at.matched && player.status === 'playing')) {
      const now = this.#rows.find((h) => keyOf(h.item) === this.#at.key);
      if (now) this.#skip.set(now.url, Date.now() + 5 * 60_000);
      this.#hop();
    }
  }

  // Talking to the engine

  /** Your presets and local stations, which the radar checks first. */
  #mine(): { list: Stream[]; items: Map<string, Station> } {
    const items = new Map<string, Station>();
    const list: Stream[] = [];
    const add = (i: Station) => {
      const s = i.kind === 'stream' ? i : i.online[0];
      if (!s || items.has(s.url)) return;
      items.set(s.url, i);
      const b = i.kind === 'broadcast' ? (i as Broadcast) : null;
      list.push(b ? { ...s, name: [nameOf(b), b.brand].filter(Boolean).join(' '), lat: b.lat, lon: b.lon } : s);
    };
    store.favorites.forEach(add);
    const a = store.area;
    if (a) {
      [...a.broadcast].filter((b) => b.online.length && !b.relays).sort((x, y) => y.signal - x.signal).slice(0, 250).forEach(add);
      a.streams.slice(0, 150).forEach(add);
    }
    return { list, items };
  }
  #own = new Map<string, Station>();

  async #aim() {
    const { list, items } = this.#mine();
    const goal = `${store.settings.reach}|${list.map((s) => s.url).join('|')}`;
    if (goal === this.#aimed || this.#aiming) return;
    this.#aiming = true;
    try {
      this.total = await api.radarAim(list, store.settings.reach);
      this.#aimed = goal;
      this.#own = items;
      this.#since = 0;
      this.#all.clear();
      this.error = '';
    } catch (e) {
      this.error = (e as Error).message;
    } finally {
      this.#aiming = false;
    }
  }

  async #ask() {
    if (this.#asking || this.#aiming || !this.#aimed) return;
    this.#asking = true;
    try {
      // Keep what's on the page true: the songs at the top, on two stations each.
      const top = store.view === 'radar' ? this.groups.slice(0, 25).flatMap((g) => g.on.slice(0, 2)) : [];
      const hot = [...top, ...(this.follow ? this.match(this.follow).slice(0, 20) : [])].map((h) => h.url);
      const goal = this.#aimed;
      const u = await api.radar(this.#since, hot, store.view !== 'radar' && !this.follow);
      if (goal !== this.#aimed) return;
      this.#since = u.rev;
      [this.total, this.checked, this.bytes, this.error] = [u.total, u.checked, u.bytes, ''];
      for (const r of u.rows) {
        if (r.station) this.#stations.set(r.url, { ...r.station, kind: 'stream' });
        const s = this.#stations.get(r.url);
        if (r.song && s) this.#all.set(r.url, this.#hear(s, r.song, r.checked));
        else this.#all.delete(r.url);
      }
      if (u.rows.length || !u.rev) this.#rows = [...this.#all.values()];
      this.now = Math.floor(Date.now() / 1000);
      this.#alert();
    } catch (e) {
      this.error = (e as Error).message;
    } finally {
      this.#asking = false;
    }
  }

  #hear(s: Stream, song: RadarSong, checked: number): Heard {
    // "Carey, Mariah"
    const artist = calm(song.artist.replace(/^([\p{L}'’-]+), ([\p{L}'’.-]+)$/u, '$2 $1'));
    const title = calm(song.title);
    const a = store.area;
    return {
      url: s.url, artist, title, checked, after: song.after, end: song.end,
      item: this.#own.get(s.url) ?? s,
      miles: a && s.lat != null && s.lon != null ? milesBetween(a.lat, a.lon, s.lat, s.lon) : null,
      song: [core(artist), core(title)].sort().join('|'),
      words: `${plain(artist)} ${plain(title)}`,
    };
  }

  #beat = 0;
  #tick() {
    if (!this.wanted) return;
    this.#beat++;
    this.now = Math.floor(Date.now() / 1000);
    this.#followOn();
    // Local stations arrive in steps after a search; wait for them to settle.
    if (!this.#aimed ? !store.searching : this.#beat % 5 === 0 && !store.searching && !store.checking) this.#aim();
    if (store.view === 'radar' || this.follow ? this.#beat % 2 === 0 : this.#beat % 8 === 0) this.#ask();
  }
}

export const radar = new Radar();
