export interface Stream {
  kind: 'stream';
  name: string;
  url: string;
  codec: string;
  bitrate: number;
  tags: string;
  homepage: string;
  uuid: string;
  votes: number;
  country: string;
  state: string;
  via: string;
  /** The station's own one-line description. */
  about?: string;
  miles: number | null;
  lat: number | null;
  lon: number | null;
}

export interface Broadcast {
  kind: 'broadcast';
  call: string;
  freq: string;
  type: 'FM' | 'AM' | 'FL' | 'FX';
  city: string;
  owner: string;
  power: number;
  lat: number;
  lon: number;
  miles: number | null;
  dir: string;
  signal: number;
  /** What the station calls itself, such as "Power 99". */
  brand?: string;
  /** The station or network whose stream this repeater carries. */
  relays?: string;
  /** Streams known to carry this station, best first. */
  online: Stream[];
}

export interface Track {
  kind: 'track';
  path: string;
  title: string;
  artist: string;
  album: string;
  seconds: number;
  size: number;
  modified: number;
}

export type Station = Stream | Broadcast;
export type Item = Station | Track;

export interface Area {
  place: string;
  lat: number;
  lon: number;
  miles: number;
  broadcast: Broadcast[];
  streams: Stream[];
  warnings: string[];
  updated: number;
}

export interface HistoryEntry {
  t: number;
  station: string;
  song: string;
  item: Station;
}

export const NATIONWIDE = 99999;
export const BANDS = { FM: 'FM', AM: 'AM', FL: 'Low-power FM', FX: 'Translator' } as const;

export const keyOf = (i: Item) =>
  i.kind === 'stream' ? i.url : i.kind === 'track' ? i.path : `${i.call}|${i.freq}`;
export const freqOf = (b: Broadcast) => parseFloat(b.freq);
export const isAM = (b: Broadcast) => b.type === 'AM';
export const titleCase = (s: string) => {
  const [city, st] = s.split(/,\s*(?=[^,]*$)/);
  return city.toLowerCase().replace(/(^|[\s\-(.])\p{L}/gu, (c) => c.toUpperCase()) + (st ? `, ${st}` : '');
};
export const nameOf = (i: Item) =>
  i.kind === 'track' ? i.title : i.kind === 'stream' ? i.name : `${i.call} ${parseFloat(i.freq)}`;
export const milesText = (m: number | null) => (m == null ? '' : m < 10 ? `${m.toFixed(1)} mi` : `${Math.round(m).toLocaleString()} mi`);
export function milesBetween(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 7917.6 * Math.asin(Math.sqrt(a));
}
export const clock = (s: number) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600);
  const mm = Math.floor(s / 60) % 60;
  return (h ? `${h}:${String(mm).padStart(2, '0')}` : mm) + ':' + String(s % 60).padStart(2, '0');
};
export const bytes = (n: number) => (n < 1e6 ? `${Math.round(n / 1e3)} KB` : `${(n / 1e6).toFixed(1)} MB`);
