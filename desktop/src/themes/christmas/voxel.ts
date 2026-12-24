/**
 * A tiny block renderer: boxes with pixel textures, seen from slightly above, without perspective.
 * Every texture lives in one picture, so the graphics card draws a whole village in a few calls.
 */
const PITCH = 0.42;
export const UP = Math.cos(PITCH); // screen height of one unit up
export const DEEP = Math.sin(PITCH); // screen height of one unit towards the viewer

type Paint = (x: number, y: number) => string;
/** A pixel picture's place in the shared one. */
export interface Tex { u: number; v: number; w: number; h: number }

export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Remember what `make` returned, because each result keeps its textures for good. */
export function memo<A extends unknown[], T>(make: (...a: A) => T): (...a: A) => T {
  const known = new Map<string, T>();
  return (...a) => {
    const k = JSON.stringify(a);
    if (!known.has(k)) known.set(k, make(...a));
    return known.get(k)!;
  };
}

const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export const tint = (c: string, k: number) => `#${rgb(c).map((n) => Math.max(0, Math.min(255, Math.round(n * k))).toString(16).padStart(2, '0')).join('')}`;

const AW = 1024;
const AH = 1024;
const atlas = new Uint8Array(AW * AH * 4);
let shelf = { x: 0, y: 0, h: 0 };
let version = 0;
function place(w: number, h: number): Tex {
  if (shelf.x + w > AW) shelf = { x: 0, y: shelf.y + shelf.h, h: 0 };
  if (shelf.y + h > AH) return { u: 0, v: 0, w: 1, h: 1 }; // full; far more than the village needs
  const t = { u: shelf.x, v: shelf.y, w, h };
  shelf.x += w;
  shelf.h = Math.max(shelf.h, h);
  version++;
  return t;
}
const grain = random(7);
/** Paint `w` by `h` pixels. `rough` varies each pixel's brightness, like cloth or wood. */
export function tex(w: number, h: number, paint: string | Paint, rough = 0.07): Tex {
  const t = place(w, h);
  for (let y = 0; y < t.h; y++)
    for (let x = 0; x < t.w; x++) {
      const k = 1 + (grain() - 0.5) * 2 * rough;
      const c = rgb(typeof paint === 'string' ? paint : paint(x, y));
      atlas.set([...c.map((n) => Math.max(0, Math.min(255, n * k))), 255], ((t.v + y) * AW + t.u + x) * 4);
    }
  return t;
}
function soft(size: number, alpha: (d: number) => number): Tex {
  const t = place(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) atlas.set([255, 255, 255, 255 * alpha(Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2))], ((t.v + y) * AW + t.u + x) * 4);
  return t;
}
export const WHITE = tex(2, 2, '#ffffff', 0);
export const SHADOW = soft(16, (d) => (d < 1 ? 0.34 * Math.min(1, (1 - d) * 2.4) : 0));
export const GLOW = soft(64, (d) => Math.max(0, 1 - d) ** 2);

export interface Box {
  x: number; y: number; z: number;
  w: number; h: number; d: number;
  /** Front, back, sides and top. Missing ones use the front. */
  f: Tex; b?: Tex; s?: Tex; t?: Tex;
  /** Turn around the upright axis first (a head), then swing on a joint at (px, py, pz). */
  ry?: number; rx?: number; rz?: number; px?: number; py?: number; pz?: number;
  /** Lit from inside, so never in shadow. */
  glow?: boolean;
}

const STRIDE = 24;
/** Four-cornered faces waiting to be drawn. */
export class Mesh {
  #data = new ArrayBuffer(STRIDE * 4 * 2048);
  #f = new Float32Array(this.#data);
  #c = new Uint8Array(this.#data);
  faces = 0;
  get bytes() {
    return new Uint8Array(this.#data, 0, this.faces * 4 * STRIDE);
  }
  clear() {
    this.faces = 0;
  }

  #face(t: Tex, ox: number, oy: number, oz: number, ux: number, uy: number, uz: number, vx: number, vy: number, vz: number, r: number, g: number, b: number, a: number) {
    if ((this.faces + 1) * 4 * STRIDE > this.#data.byteLength) {
      const bigger = new ArrayBuffer(this.#data.byteLength * 2);
      new Uint8Array(bigger).set(this.#c);
      this.#data = bigger;
      this.#f = new Float32Array(bigger);
      this.#c = new Uint8Array(bigger);
    }
    for (let i = 0; i < 4; i++) {
      const [p, q] = [i === 1 || i === 2 ? 1 : 0, i > 1 ? 1 : 0];
      const n = (this.faces * 4 + i) * 6;
      const [x, y, z] = [ox + ux * p + vx * q, oy + uy * p + vy * q, oz + uz * p + vz * q];
      this.#f[n] = x;
      this.#f[n + 1] = z * DEEP - y * UP;
      this.#f[n + 2] = z * UP + y * DEEP;
      // Just inside the edge, so a neighbour in the shared picture never shows.
      this.#f[n + 3] = (t.u + (p ? t.w - 0.02 : 0.02)) / AW;
      this.#f[n + 4] = (t.v + (q ? t.h - 0.02 : 0.02)) / AH;
      const c = n * 4 + 20;
      this.#c[c] = r; this.#c[c + 1] = g; this.#c[c + 2] = b; this.#c[c + 3] = a;
    }
    this.faces++;
  }

  /** Boxes standing on the ground at (x, z), turned by `yaw` (0 faces the viewer). */
  add(boxes: Box[], x: number, z: number, s = 1, yaw = 0, lift = 0) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    for (const b of boxes) {
      const ca = b.ry ? Math.cos(b.ry) : 1, sa = b.ry ? Math.sin(b.ry) : 0;
      const cx = b.rx ? Math.cos(b.rx) : 1, sx = b.rx ? Math.sin(b.rx) : 0;
      const cz = b.rz ? Math.cos(b.rz) : 1, sz = b.rz ? Math.sin(b.rz) : 0;
      // The box's own right, up and out, after the turn, the swing and the yaw.
      let y2 = sa * sx, z2 = -sa * cx, x3 = ca * cz - y2 * sz;
      const rx = x3 * cy + z2 * sy, ry = ca * sz + y2 * cz, rz = -x3 * sy + z2 * cy;
      x3 = -cx * sz;
      const ux = x3 * cy + sx * sy, uy = cx * cz, uz = -x3 * sy + sx * cy;
      y2 = -ca * sx; z2 = ca * cx; x3 = sa * cz - y2 * sz;
      const fx = x3 * cy + z2 * sy, fy = sa * sz + y2 * cz, fz = -x3 * sy + z2 * cy;
      const px = b.px ?? 0, py = b.py ?? 0, pz = b.pz ?? 0;
      const [lx, ly, lz] = [b.x - px, b.y - py, b.z - pz];
      // The far bottom left corner
      const ox = x + s * (px * cy + pz * sy + lx * rx + ly * ux + lz * fx);
      const oy = lift + s * (py + lx * ry + ly * uy + lz * fy);
      const oz = z + s * (-px * sy + pz * cy + lx * rz + ly * uz + lz * fz);
      const [w, h, d] = [b.w * s, b.h * s, b.d * s];
      const Rx = rx * w, Ry = ry * w, Rz = rz * w, Ux = ux * h, Uy = uy * h, Uz = uz * h, Fx = fx * d, Fy = fy * d, Fz = fz * d;
      const side = b.s ?? b.f;
      const seen = (ny: number, nz: number) => ny * DEEP + nz * UP > 0.001;
      const face = (t: Tex, X: number, Y: number, Z: number, ax: number, ay: number, az: number, nx: number, ny: number, nz: number) => {
        // The light comes from above, in front and a little to the left. Shadows are blue at night.
        const k = b.glow ? 1 : Math.max(0.42, Math.min(1, 0.7 + 0.3 * ny + 0.2 * nz - 0.2 * nx));
        this.#face(t, X, Y, Z, ax, ay, az, -Ux, -Uy, -Uz, 255 * k, 255 * Math.min(1, k + 0.02), 255 * (k + (1 - k) * 0.3), 255);
      };
      if (seen(fy, fz)) face(b.f, ox + Ux + Fx, oy + Uy + Fy, oz + Uz + Fz, Rx, Ry, Rz, fx, fy, fz);
      else face(b.b ?? b.f, ox + Ux + Rx, oy + Uy + Ry, oz + Uz + Rz, -Rx, -Ry, -Rz, -fx, -fy, -fz);
      if (seen(ry, rz)) face(side, ox + Ux + Rx + Fx, oy + Uy + Ry + Fy, oz + Uz + Rz + Fz, -Fx, -Fy, -Fz, rx, ry, rz);
      else face(side, ox + Ux, oy + Uy, oz + Uz, Fx, Fy, Fz, -rx, -ry, -rz);
      if (seen(uy, uz)) {
        const k = b.glow ? 1 : Math.max(0.5, Math.min(1, 0.7 + 0.3 * uy + 0.2 * uz - 0.2 * ux));
        this.#face(b.t ?? b.f, ox + Ux, oy + Uy, oz + Uz, Rx, Ry, Rz, Fx, Fy, Fz, 255 * k, 255 * k, 255 * k, 255);
      }
    }
  }

  /** A flat picture facing the viewer, centred on a point: a bulb, a flake, a glow. */
  dot(t: Tex, x: number, y: number, z: number, w: number, h: number, c: string, alpha = 1) {
    const n = parseInt(c.slice(1), 16);
    const a = 255 * Math.max(0, alpha);
    // Upright on the screen, whatever the pitch.
    this.#face(t, x - w / 2, y + (h / 2) * UP, z - (h / 2) * DEEP, w, 0, 0, 0, -h * UP, h * DEEP, n >> 16, (n >> 8) & 255, n & 255, a);
  }
  /** A flat picture on the ground. */
  flat(t: Tex, x: number, z: number, w: number, d: number, c = '#0c1830', alpha = 1) {
    const n = parseInt(c.slice(1), 16);
    this.#face(t, x - w / 2, 0.05, z - d / 2, w, 0, 0, 0, 0, d, n >> 16, (n >> 8) & 255, n & 255, 255 * alpha);
  }
}

const VERTEX = `attribute vec3 p; attribute vec2 t; attribute vec4 c; uniform vec4 v; varying vec2 uv; varying vec4 k;
void main() { gl_Position = vec4(p.x * v.x - 1.0, 1.0 - (p.y + v.z) * v.y, -p.z / 200.0, 1.0); uv = t; k = c; }`;
const FRAGMENT = `precision mediump float; uniform sampler2D s; varying vec2 uv; varying vec4 k;
void main() { vec4 q = texture2D(s, uv) * k; if (q.a < 0.004) discard; gl_FragColor = vec4(q.rgb * q.a, q.a); }`;

/** Draws meshes on a canvas. `null` when the computer can't. */
export function painter(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl || gl.isContextLost()) return null;
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  const places = ['p', 't', 'c'].map((n) => gl.getAttribLocation(program, n));
  places.forEach((n) => gl.enableVertexAttribArray(n));
  const view = gl.getUniformLocation(program, 'v');
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  let uploaded = -1;
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthFunc(gl.LEQUAL);
  // Two triangles a face, for as many faces as short numbers can address.
  const MOST = 16_383;
  const order = new Uint16Array(MOST * 6);
  for (let i = 0; i < MOST; i++) order.set([0, 1, 2, 0, 2, 3].map((n) => i * 4 + n), i * 6);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
  const buffers = new Map<Mesh, WebGLBuffer>();

  return {
    /** `W` units across; the ground starts `back` units from the top of `H`. */
    begin(W: number, H: number, back: number) {
      if (uploaded !== version) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, AW, AH, 0, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
      uploaded = version;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform4f(view, 2 / W, 2 / H, back, 0);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    },
    /** `solid` things hide what is behind them; the others only blend in. */
    draw(mesh: Mesh, solid: boolean, fixed = false) {
      if (!mesh.faces) return;
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(solid);
      let buffer = buffers.get(mesh);
      const fresh = !buffer;
      if (!buffer) buffers.set(mesh, (buffer = gl.createBuffer()!));
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      if (fresh || !fixed) gl.bufferData(gl.ARRAY_BUFFER, mesh.bytes, fixed ? gl.STATIC_DRAW : gl.DYNAMIC_DRAW);
      for (let from = 0; from < mesh.faces; from += MOST) {
        const at = from * 4 * STRIDE;
        gl.vertexAttribPointer(places[0], 3, gl.FLOAT, false, STRIDE, at);
        gl.vertexAttribPointer(places[1], 2, gl.FLOAT, false, STRIDE, at + 12);
        gl.vertexAttribPointer(places[2], 4, gl.UNSIGNED_BYTE, true, STRIDE, at + 20);
        gl.drawElements(gl.TRIANGLES, Math.min(MOST, mesh.faces - from) * 6, gl.UNSIGNED_SHORT, 0);
      }
    },
    end() {
      buffers.forEach((b) => gl.deleteBuffer(b));
      gl.deleteProgram(program);
    },
  };
}
