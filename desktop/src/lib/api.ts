import type { Area, Broadcast, Stream, Track } from './types';

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`api/${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('FLOSS Radio’s player service stopped. Restart the app.');
  }
  const text = await r.text();
  if (!r.ok) throw new Error(text || `Request failed (${r.status})`);
  return (text ? JSON.parse(text) : null) as T;
}

const qs = (o: Record<string, string | number>) => new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)]));
const streams = (rows: Stream[]) => rows.map((s) => ({ ...s, kind: 'stream' as const }));

export interface Live {
  sid: number;
  title: string;
  recording: [seconds: number, bytes: number] | null;
  finished: { path: string; bytes: number; ok: boolean } | null;
}

export const api = {
  state: () => call<any>('state'),
  saveState: (s: unknown) => call<null>('state', 'PUT', s),
  async search(q: string, miles: number): Promise<Area> {
    const r = await call<any>(`search?${qs({ q, miles })}`);
    const all = streams(r.streams);
    const broadcast: Broadcast[] = r.broadcast.map((b: any) => ({ ...b, kind: 'broadcast', online: streams(b.streams) }));
    return { ...r, streams: all, broadcast, updated: r.broadcast_updated };
  },
  lookup: async (b: Broadcast) => streams(await call<Stream[]>(`lookup?${qs({ call: b.call, band: b.type, owner: b.owner })}`)),
  /** Ask the streaming networks about stations no list has. */
  discover: (rows: Broadcast[]) => call<Record<string, Stream>>('discover', 'POST', rows.map((b) => [b.call, b.type, b.owner])),
  explore: async (q: Record<string, string | number>) => streams(await call<Stream[]>(`explore?${qs(q)}`)),
  countries: () => call<{ name: string; iso_3166_1: string; stationcount: number }[]>('countries'),
  refresh: (force: boolean) =>
    call<{ broadcast: number | null; streams: number | null; errors: string[]; broadcastUpdated: number }>(`refresh${force ? '?force=1' : ''}`, 'POST'),
  played: (uuid: string) => call<null>(`played?${qs({ uuid })}`, 'POST'),
  live: () => call<Live>('live'),
  record: (name: string, stamp: string) => call<null>('record', 'POST', { name, stamp }),
  stopRecording: () => call<null>('record/stop', 'POST'),
  library: async () => {
    const r = await call<{ folder: string; recordings: string; tracks: Track[] }>('library');
    return { ...r, tracks: r.tracks.map((t) => ({ ...t, kind: 'track' as const })) };
  },
  reveal: (path: string) => call<null>(`reveal?${qs({ path })}`, 'POST'),
  open: (url: string) => call<null>(`open?${qs({ url })}`, 'POST'),
  pickFolder: () => call<string | null>('pick-folder', 'POST'),
  saveAs: (name: string, content: string) => call<string | null>('save-as', 'POST', { name, content }),
  now: (title: string, playing: boolean) => call<null>('now', 'POST', { title, playing }),
};
