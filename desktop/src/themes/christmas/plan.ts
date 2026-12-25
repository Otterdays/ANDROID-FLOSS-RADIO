/** Where things stand in the village, and where people can stand around them. */
import type { Block, Place, Slot } from './brain';

export type Thing = 'tree' | 'pond' | 'cocoa' | 'toys' | 'sleigh' | 'bench' | 'snowman' | 'fire' | 'lamp';
export interface Plan { places: Place[]; blocks: Block[]; things: { what: Thing; x: number; z: number }[] }

const slot = (x: number, z: number, yaw: number): Slot => ({ x, z, yaw, by: null });
const to = (x: number, z: number, cx: number, cz: number) => slot(x, z, Math.atan2(cx - x, cz - z + 6));

interface Part { width: number; lay: (x: number, p: Plan) => void }
const place = (p: Plan, kind: Place['kind'], x: number, z: number, slots: Slot[], post?: Slot) => p.places.push({ kind, x, z, slots, post, built: 0, since: -999 });
const stall = (kind: 'cocoa' | 'toys'): Part => ({
  width: 60,
  lay(x, p) {
    p.things.push({ what: kind, x, z: 30 });
    p.blocks.push({ x, z: 26, w: 32, d: 20 });
    place(p, kind, x, 30, [-13, 0, 13].map((d) => to(x + d, 44 + Math.abs(d) * 0.1, x, 20)), slot(x - 1, 20.5, 0));
  },
});

const PARTS: Record<string, Part> = {
  cocoa: stall('cocoa'),
  toys: stall('toys'),
  square: {
    width: 126,
    lay(x, p) {
      p.things.push({ what: 'tree', x, z: 29 });
      p.blocks.push({ x, z: 32, w: 34, d: 36, round: true });
      const ring = Array.from({ length: 11 }, (_, i) => {
        const a = ((i + 0.5) / 11) * Math.PI * 1.1 - 0.16;
        return slot(x + Math.cos(a) * 41, 36 + Math.sin(a) * 25, -Math.cos(a) * 0.8);
      });
      place(p, 'tree', x, 29, ring, slot(x + 56, 24, -0.5));
    },
  },
  pond: {
    width: 114,
    lay(x, p) {
      p.things.push({ what: 'pond', x, z: 40 });
      p.blocks.push({ x, z: 40, w: 100, d: 42, round: true });
      place(p, 'pond', x, 40, Array.from({ length: 8 }, () => slot(x, 40, 0)));
    },
  },
  choir: { width: 66, lay: (x, p) => place(p, 'choir', x, 34, Array.from({ length: 8 }, (_, i) => slot(x - 21 + (i % 4) * 14 + (i > 3 ? 5 : 0), i > 3 ? 45 : 32, 0))) },
  santa: {
    width: 118,
    lay(x, p) {
      p.things.push({ what: 'sleigh', x: x - 20, z: 30 });
      p.blocks.push({ x: x - 20, z: 30, w: 34, d: 18 }, { x: x - 48, z: 25, w: 26, d: 26 });
      place(p, 'santa', x, 34, [0, 1, 2, 3].map((i) => to(x + 21 + i * 11, 42 + (i % 2) * 8, x + 6, 36)), slot(x + 7, 40, 0.2));
    },
  },
  snowman: {
    width: 52,
    lay(x, p) {
      p.things.push({ what: 'snowman', x, z: 34 });
      p.blocks.push({ x, z: 34, w: 11, d: 10 });
      place(p, 'snowman', x, 34, [[-14, 37], [14, 37], [-9, 46], [10, 45]].map(([a, z]) => to(x + a, z, x, 34)));
    },
  },
  fire: {
    width: 56,
    lay(x, p) {
      p.things.push({ what: 'fire', x, z: 38 });
      p.blocks.push({ x, z: 38, w: 13, d: 11 });
      place(p, 'fire', x, 38, [3.3, 3.95, 4.7, 5.5, 6.15, 0.45, 2.7].map((a) => to(x + Math.cos(a) * 16, 38 + Math.sin(a) * 13, x, 38)));
    },
  },
  bench: {
    width: 44,
    lay(x, p) {
      p.things.push({ what: 'bench', x, z: 32 });
      p.blocks.push({ x, z: 30, w: 23, d: 7 });
      place(p, 'bench', x, 31, [slot(x - 5, 31, 0.15), slot(x + 5, 31, -0.15)]);
    },
  },
  /** Open snow, for whatever people make of it. */
  field: { width: 56, lay: () => {} },
};
const FIRST = ['square', 'cocoa', 'pond', 'fire', 'santa', 'choir', 'snowman', 'toys', 'bench', 'field'];
const AGAIN = ['fire', 'cocoa', 'bench', 'snowman', 'field', 'pond'];

/** Fill `W` units with as many parts as fit, the square in the middle, and share out the spare room. */
export function plan(W: number): Plan {
  const p: Plan = { places: [], blocks: [], things: [] };
  const chosen: string[] = [];
  let used = 0;
  for (const name of [...FIRST, ...AGAIN, ...AGAIN, ...AGAIN]) if (used + PARTS[name].width + 8 <= W) (chosen.push(name), (used += PARTS[name].width + 8));
  const half = (chosen.length - 1) >> 1;
  const order = [...chosen.slice(1, 1 + half), chosen[0], ...chosen.slice(1 + half)].filter(Boolean);
  const gap = (W - used) / Math.max(1, order.length);
  let at = gap / 2;
  for (const name of order) {
    const { width, lay } = PARTS[name];
    lay(at + width / 2 + 4, p);
    at += width + 8 + gap;
    const lamp = { x: at - gap / 2, z: 51 };
    if (at < W) (p.things.push({ what: 'lamp', ...lamp }), p.blocks.push({ ...lamp, w: 1, d: 1 }));
  }
  return p;
}
