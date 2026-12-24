import type Hls from 'hls.js';
import { api, type Live } from './api';
import { localDay, store } from './store.svelte';
import { keyOf, nameOf, type Broadcast, type Item, type Station, type Stream, type Track } from './types';

type Status = 'idle' | 'connecting' | 'playing' | 'paused' | 'stopped' | 'error';
const RETRIES = 6;
const STALL_MS = 15_000;
const AHEAD_S = 60;
const FEEDABLE = ['audio/mpeg', 'audio/aac'];

class Player {
  item = $state.raw<Item | null>(null);
  stream = $state.raw<Stream | null>(null);
  status = $state<Status>('idle');
  message = $state('');
  song = $state('');
  /** What the station announces right now: like `song`, but empty during ads. */
  title = $state('');
  hls = $state(false);
  recording = $state.raw<Live['recording']>(null);
  muted = $state(false);
  position = $state(0);
  duration = $state(0);
  shuffle = $state(false);
  repeat = $state<'off' | 'all' | 'one'>('off');
  sleepAt = $state(0);
  sleepLeft = $state(0);
  /** A broadcast station with more than one stream, waiting for a choice. */
  choosing = $state.raw<Broadcast | null>(null);
  analyser: AnalyserNode | null = null;
  key = $derived(this.item ? keyOf(this.item) : '');
  live = $derived(!!this.item && this.item.kind !== 'track');
  active = $derived(this.status === 'playing' || this.status === 'connecting');

  #audio = new Audio();
  #ctx: AudioContext | null = null;
  #hlsjs: Hls | null = null;
  #list: Item[] = [];
  #candidates: Stream[] = [];
  #sid = Date.now();
  #abort: AbortController | null = null;
  #tries = 0;
  #heard = false;
  #retry = 0;
  #stall = 0;
  #fade = 1;
  #fadeIn = 0;
  #request = 0;
  #rolling = false;

  constructor() {
    const a = this.#audio;
    a.preload = 'none';
    a.addEventListener('playing', () => {
      clearTimeout(this.#stall);
      this.status = 'playing';
      this.message = '';
      this.#tries = 0;
      if (!this.#heard && this.live && this.stream) {
        this.#heard = true;
        store.log(this.item as Station, '');
        if (this.stream.uuid) api.played(this.stream.uuid).catch(() => {});
      }
      this.#announce();
    });
    a.addEventListener('waiting', () => {
      if (!this.live || !this.active) return;
      this.status = 'connecting';
      this.message = this.#heard ? 'Buffering' : 'Connecting';
      this.#watch();
    });
    a.addEventListener('error', () => a.getAttribute('src') && this.#failed());
    a.addEventListener('ended', () => (this.live ? this.#failed() : this.#trackEnded()));
    a.addEventListener('timeupdate', () => (this.position = a.currentTime));
    a.addEventListener('durationchange', () => (this.duration = isFinite(a.duration) ? a.duration : 0));
    setInterval(() => this.#tick(), 1000);
    const ms = navigator.mediaSession;
    if (ms) {
      ms.setActionHandler('play', () => this.toggle());
      ms.setActionHandler('pause', () => this.toggle());
      ms.setActionHandler('stop', () => this.stop());
      ms.setActionHandler('nexttrack', () => this.step(1));
      ms.setActionHandler('previoustrack', () => this.step(-1));
    }
  }

  /** `list` is where next and previous go from here. */
  async play(item: Item, list?: Item[], choice?: Stream) {
    const request = ++this.#request;
    if (list) this.#list = list;
    let options: Stream[] = [];
    if (item.kind === 'stream') options = [item];
    else if (item.kind === 'broadcast') {
      options = choice ? [choice, ...item.online.filter((s) => s !== choice)] : item.online;
      if (!options.length) {
        store.say(`Looking for ${item.call} online…`);
        options = await api.lookup(item).catch(() => []);
        if (request !== this.#request) return;
        if (!options.length) {
          const q = `${item.call} ${item.freq} ${item.city} listen live`;
          store.say(`${item.call} has no listed stream.`, { label: 'Search the web', run: () => api.open(`https://duckduckgo.com/?q=${encodeURIComponent(q)}`) });
          return;
        }
        item = { ...item, online: options };
        store.toast = null;
      }
    }
    this.#halt();
    this.item = item;
    this.#candidates = options;
    this.#tries = 0;
    this.song = '';
    this.position = this.duration = 0;
    this.#connectAudio();
    if (item.kind === 'track') {
      this.stream = null;
      this.#audio.src = `file?path=${encodeURIComponent(item.path)}`;
      this.#start();
    } else this.#open(options[0]);
  }

  #open(s: Stream) {
    this.stream = s;
    this.title = '';
    this.#heard = false;
    this.#listen();
  }

  #listen() {
    const s = this.stream!;
    this.#sid++;
    this.status = 'connecting';
    this.message = this.#heard ? 'Reconnecting' : 'Connecting';
    this.#watch();
    this.#announce();
    this.#fetchStream(`stream?${new URLSearchParams({ url: s.url, sid: String(this.#sid) })}`, this.#sid);
  }

  /**
   * Feed the stream to the audio element ourselves. Given a plain live URL, Chromium
   * buffers for ten seconds or more before the first sound; this way it starts at once.
   */
  async #fetchStream(src: string, sid: number) {
    this.#abort?.abort();
    const abort = (this.#abort = new AbortController());
    const current = () => sid === this.#sid && !abort.signal.aborted;
    try {
      const r = await fetch(src, { signal: abort.signal });
      if (!current()) return;
      if (!r.ok) {
        const reason = await r.text();
        if (current()) await (reason === 'hls' ? this.#playHls(sid) : this.#failed(reason));
        return;
      }
      const type = r.headers.get('Content-Type') ?? '';
      if (!FEEDABLE.includes(type) || !MediaSource.isTypeSupported(type)) {
        abort.abort(); // Ogg and FLAC: the element has to open these itself
        this.#audio.src = src;
        this.#start();
        return;
      }
      const media = new MediaSource();
      const url = URL.createObjectURL(media);
      this.#audio.src = url;
      await new Promise((done) => media.addEventListener('sourceopen', done, { once: true }));
      URL.revokeObjectURL(url);
      if (!current()) return;
      const buffer = media.addSourceBuffer(type);
      buffer.mode = 'sequence';
      const settled = () => new Promise((done) => buffer.addEventListener('updateend', done, { once: true }));
      const reader = r.body!.getReader();
      this.#start();
      for (;;) {
        const { done, value } = await reader.read();
        if (!current()) return;
        if (done) break;
        buffer.appendBuffer(value);
        await settled();
        if (!current()) return;
        const at = this.#audio.currentTime;
        if (at - (buffer.buffered.length ? buffer.buffered.start(0) : at) > 60) {
          buffer.remove(0, at - 20);
          await settled();
        }
        while (current() && buffer.buffered.length && buffer.buffered.end(buffer.buffered.length - 1) - this.#audio.currentTime > AHEAD_S) {
          await new Promise((next) => setTimeout(next, 500));
        }
        if (!current()) return;
      }
      if (media.readyState === 'open') media.endOfStream(); // plays out, then 'ended' reconnects
      if (!this.#heard) this.#failed();
    } catch {
      if (current()) this.#failed();
    }
  }

  #start() {
    this.#ctx?.resume();
    this.#audio.play().catch((e) => {
      if (e.name === 'NotAllowedError') {
        this.status = 'stopped';
        this.message = 'Press play to start';
      }
    });
    this.#announce();
  }

  #connectAudio() {
    if (this.#ctx) return;
    this.#ctx = new AudioContext();
    this.analyser = this.#ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.78;
    this.#ctx.createMediaElementSource(this.#audio).connect(this.analyser).connect(this.#ctx.destination);
  }

  #watch() {
    clearTimeout(this.#stall);
    this.#stall = window.setTimeout(() => this.status === 'connecting' && this.#failed(), STALL_MS);
  }

  #failed(reason = '') {
    if (!this.item || this.status === 'stopped' || this.status === 'error') return;
    clearTimeout(this.#stall);
    clearTimeout(this.#retry);
    if (!this.live) {
      this.status = 'error';
      this.message = 'This file can’t be played';
      return;
    }
    this.#sid++;
    this.#abort?.abort();
    this.#dropHls();
    if (!this.#heard) {
      const next = this.#candidates[this.#candidates.indexOf(this.stream!) + 1];
      if (next) return this.#open(next);
    } else if (this.#tries < RETRIES) {
      this.status = 'connecting';
      this.message = 'Reconnecting';
      this.#retry = window.setTimeout(() => this.#listen(), Math.min(1000 * 2 ** this.#tries++, 15_000));
      return;
    }
    this.#audio.removeAttribute('src');
    this.#audio.load();
    this.status = 'error';
    this.message = reason || 'This station isn’t playing right now';
    this.#announce();
  }

  #noise: { gain: GainNode } | null = null;
  /** Hiss between stations while the needle moves. */
  hiss(on: boolean) {
    if (!store.settings.static || (!on && !this.#noise)) return;
    this.#connectAudio();
    const ctx = this.#ctx!;
    if (!this.#noise) {
      const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const source = new AudioBufferSourceNode(ctx, { buffer, loop: true });
      const gain = new GainNode(ctx, { gain: 0 });
      source.connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 2400, Q: 0.4 })).connect(gain).connect(ctx.destination);
      source.start();
      this.#noise = { gain };
    }
    ctx.resume();
    const level = on && !this.muted ? 0.12 * (store.settings.volume / 100) ** 2 : 0;
    this.#noise.gain.gain.setTargetAtTime(level, ctx.currentTime, 0.05);
  }

  async #playHls(sid: number) {
    const { default: Hls } = await import('hls.js');
    if (sid !== this.#sid) return;
    const h = (this.#hlsjs = new Hls({ enableWorker: false }));
    this.hls = true;
    h.on(Hls.Events.ERROR, (_e, d) => d.fatal && this.#hlsjs === h && this.#failed());
    h.loadSource(new URL(`hls?url=${encodeURIComponent(this.stream!.url)}`, location.href).href);
    h.attachMedia(this.#audio);
    this.#start();
    this.#watch();
  }

  #dropHls() {
    this.#hlsjs?.destroy();
    this.#hlsjs = null;
    this.hls = false;
  }

  #halt() {
    clearTimeout(this.#stall);
    clearTimeout(this.#retry);
    this.#sid++;
    this.#abort?.abort();
    this.#dropHls();
    this.#audio.pause();
    this.#audio.removeAttribute('src');
    this.#audio.load();
    this.#fadeIn = 0;
    this.#fade = 1;
    this.setVolume();
  }

  stop() {
    this.#request++;
    this.#halt();
    if (this.item) this.status = 'stopped';
    this.message = '';
    this.#announce();
  }

  toggle() {
    if (!this.item) return this.step(1);
    if (!this.live) {
      if (this.status === 'playing') {
        this.#audio.pause();
        this.status = 'paused';
        this.#announce();
      } else if (this.status === 'paused') this.#start();
      else this.play(this.item);
      return;
    }
    if (this.active) this.stop();
    else this.play(this.item, undefined, this.stream ?? undefined);
  }

  /** Next or previous in the list playback started from. */
  step(dir: 1 | -1) {
    if (this.item?.kind === 'track' && dir < 0 && this.position > 3) return this.seek(0);
    const playable = (i: Item) => i.kind !== 'broadcast' || i.online.length > 0;
    let list = this.#list.filter(playable);
    if (!list.length) list = store.favorites.length ? store.favorites : (store.area?.broadcast.filter(playable) ?? []);
    if (!list.length) return store.say('Set your location or pick a station first');
    const at = list.findIndex((i) => keyOf(i) === this.key);
    if (this.shuffle && this.item?.kind === 'track') return this.play(this.#random(list));
    this.play(list[at < 0 ? 0 : (at + dir + list.length) % list.length]);
  }

  #random(list: Item[]) {
    const rest = list.filter((i) => keyOf(i) !== this.key);
    return rest[Math.floor(Math.random() * rest.length)] ?? list[0];
  }

  surprise() {
    const near = store.area ? [...store.area.broadcast.filter((b) => b.online.length), ...store.area.streams] : [];
    const list: Item[] = store.view === 'radar' && store.radarShown.length ? store.radarShown : store.view === 'season' && store.seasonShown.length ? store.seasonShown : store.view === 'world' && store.world.length ? store.world : store.view === 'favorites' && store.favorites.length ? store.favorites : near.length ? near : store.world;
    if (!list.length) return store.say('Set your location or search worldwide first');
    this.play(this.#random(list), list);
  }

  #trackEnded() {
    if (this.repeat === 'one') return this.play(this.item!);
    const at = this.#list.findIndex((i) => keyOf(i) === this.key);
    if (this.shuffle || this.repeat === 'all' || at < this.#list.length - 1) this.step(1);
    else {
      this.status = 'stopped';
      this.#announce();
    }
  }

  seek(s: number) {
    this.#audio.currentTime = this.position = s;
  }

  setVolume(v?: number) {
    if (v !== undefined) {
      store.settings.volume = Math.max(0, Math.min(100, Math.round(v)));
      this.muted = false;
      this.#fadeIn = 0;
      if (!this.sleepAt) this.#fade = 1;
      store.save();
    }
    // Squared, because loudness isn't linear in amplitude.
    this.#audio.volume = Math.min(1, (store.settings.volume / 100) ** 2 * this.#fade);
    this.#audio.muted = this.muted;
  }

  toggleMute() {
    this.muted = !this.muted;
    this.setVolume();
  }

  async toggleRecord() {
    try {
      if (this.recording) await api.stopRecording();
      else {
        const d = new Date();
        const stamp = `${localDay(d)} ${d.toTimeString().slice(0, 8).replaceAll(':', '')}`;
        await api.record(nameOf(this.item!), stamp);
        this.#rolling = true;
      }
      await this.#poll();
    } catch (e) {
      store.say((e as Error).message);
    }
  }

  async #poll() {
    const l = await api.live().catch(() => null);
    if (!l) return;
    this.recording = l.recording;
    const f = l.finished;
    if (f && this.#rolling) {
      this.#rolling = false;
      if (f.ok) store.say('Recording saved to your library', { label: 'Show file', run: () => api.reveal(f.path).catch((e) => store.say(e.message)) });
      else store.say('Nothing was recorded: no audio arrived');
    }
    if (l.sid === this.#sid && this.live) this.title = l.title;
    if (l.sid === this.#sid && this.live && l.title && l.title !== this.song && this.status === 'playing') {
      this.song = l.title;
      store.log(this.item as Station, l.title);
      this.#announce();
    }
  }

  setSleep(minutes: number) {
    this.sleepAt = minutes ? Date.now() + minutes * 60_000 : 0;
    this.sleepLeft = minutes * 60;
    this.#fade = 1;
    this.setVolume();
  }

  #tick() {
    if ((this.live && this.active) || this.recording) this.#poll();
    if (this.sleepAt) {
      this.sleepLeft = Math.max(0, (this.sleepAt - Date.now()) / 1000);
      if (this.sleepLeft <= 0) {
        this.sleepAt = 0;
        this.stop();
        store.say('Sleep timer finished');
      } else if (this.sleepLeft < 30) {
        this.#fade = this.sleepLeft / 30;
        this.setVolume();
      }
    } else if (this.#fadeIn) {
      this.#fade = Math.min(1, (Date.now() - this.#fadeIn) / 60_000);
      if (this.#fade >= 1) this.#fadeIn = 0;
      this.setVolume();
    }
    const al = store.settings.alarm;
    if (store.ready && al.on && al.item && al.fired !== localDay()) {
      const late = Date.now() - alarmToday(al.time);
      if (late >= 0 && late < 10 * 60_000) {
        al.fired = localDay();
        store.save();
        this.play($state.snapshot(al.item) as Station).then(() => {
          this.#fadeIn = Date.now();
          this.#fade = 0;
          this.setVolume();
        });
        store.say('Good morning. Your alarm is playing.');
      }
    }
  }

  #announce() {
    const i = this.item;
    if (!i) return;
    const name = nameOf(i);
    const artist = i.kind === 'track' ? (i as Track).artist : this.song ? name : 'Live radio';
    if (navigator.mediaSession) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: this.song || name, artist });
      navigator.mediaSession.playbackState = this.active ? 'playing' : 'paused';
    }
    api.now(this.song ? `${this.song} · ${name}` : name, this.active).catch(() => {});
  }
}

export const alarmToday = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return new Date().setHours(h, m, 0, 0);
};
export const player = new Player();
