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
const tints = new Map<string, string>();
export const tint = (c: string, k: number) => {
  let made = tints.get(c + k);
  if (!made) tints.set(c + k, (made = `#${rgb(c).map((n) => Math.max(0, Math.min(255, Math.round(n * k))).toString(16).padStart(2, '0')).join('')}`));
  return made;
};

const AW = 2048;
const AH = 2048;
const atlas = new Uint8ClampedArray(AW * AH * 4);
let shelf = { x: 0, y: 0, h: 0 };
let version = 0;
/** Room for a picture, with a pixel to spare all round so that smoothing never picks up a neighbour. */
function place(w: number, h: number): Tex {
  if (shelf.x + w + 2 > AW) shelf = { x: 0, y: shelf.y + shelf.h, h: 0 };
  if (shelf.y + h + 2 > AH) return { u: 0, v: 0, w: 1, h: 1 }; // full; far more than the village needs
  const t = { u: shelf.x + 1, v: shelf.y + 1, w, h };
  shelf.x += w + 2;
  shelf.h = Math.max(shelf.h, h + 2);
  version++;
  return t;
}
/** Repeat a picture's edge into the spare pixels. */
function bleed({ u, v, w, h }: Tex) {
  if (!u) return; // the atlas was full
  const row = AW * 4;
  for (let y = v; y < v + h; y++) {
    atlas.copyWithin(y * row + (u - 1) * 4, y * row + u * 4, y * row + u * 4 + 4);
    atlas.copyWithin(y * row + (u + w) * 4, y * row + (u + w - 1) * 4, y * row + (u + w) * 4);
  }
  for (const [to, from] of [[v - 1, v], [v + h, v + h - 1]]) atlas.copyWithin(to * row + (u - 1) * 4, from * row + (u - 1) * 4, from * row + (u + w + 1) * 4);
}
const grain = random(7);
const colours = new Map<string, number[]>();
/** Paint `w` by `h` pixels. `rough` varies each pixel's brightness, like cloth or wood. */
export function tex(w: number, h: number, paint: string | Paint, rough = 0.07): Tex {
  const t = place(w, h);
  for (let y = 0; y < t.h; y++)
    for (let x = 0; x < t.w; x++) {
      const k = 1 + (grain() - 0.5) * 2 * rough;
      const name = typeof paint === 'string' ? paint : paint(x, y);
      let c = colours.get(name);
      if (!c) colours.set(name, (c = rgb(name)));
      const i = ((t.v + y) * AW + t.u + x) * 4;
      // The array keeps each channel between 0 and 255 itself.
      for (let n = 0; n < 3; n++) atlas[i + n] = c[n] * k;
      atlas[i + 3] = 255;
    }
  bleed(t);
  return t;
}
function soft(size: number, alpha: (d: number) => number): Tex {
  const t = place(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) atlas.set([255, 255, 255, 255 * alpha(Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2))], ((t.v + y) * AW + t.u + x) * 4);
  bleed(t);
  return t;
}
export const WHITE = tex(2, 2, '#ffffff', 0);
export const SHADOW = soft(16, (d) => (d < 1 ? 0.34 * Math.min(1, (1 - d) * 2.4) : 0));
export const GLOW = soft(64, (d) => Math.max(0, 1 - d) ** 2);
/** A small picture with see-through parts: rows of characters, each a key of `ink` or a space. */
export function sign(rows: string[], ink: Record<string, string>): Tex {
  const t = place(rows[0].length, rows.length);
  rows.forEach((row, y) => [...row].forEach((k, x) => atlas.set(ink[k] ? [...rgb(ink[k]), 255] : [0, 0, 0, 0], ((t.v + y) * AW + t.u + x) * 4)));
  bleed(t);
  return t;
}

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
      this.#box(b, ox, oy, oz, rx, ry, rz, ux, uy, uz, fx, fy, fz, s);
    }
  }
  /** Boxes fixed to a bone, such as something held: `m` holds the bone's three rows from `o` on. */
  ride(boxes: Box[], m: Float32Array, o: number) {
    const s = Math.hypot(m[o], m[o + 4], m[o + 8]);
    if (!s) return;
    for (const b of boxes) {
      const at = (row: number) => m[o + row] * b.x + m[o + row + 1] * b.y + m[o + row + 2] * b.z + m[o + row + 3];
      this.#box(b, at(0), at(4), at(8), m[o] / s, m[o + 4] / s, m[o + 8] / s, m[o + 1] / s, m[o + 5] / s, m[o + 9] / s, m[o + 2] / s, m[o + 6] / s, m[o + 10] / s, s);
    }
  }
  #box(b: Box, ox: number, oy: number, oz: number, rx: number, ry: number, rz: number, ux: number, uy: number, uz: number, fx: number, fy: number, fz: number, s: number) {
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

/** Bones in a body. Each is a 3 by 4 matrix, kept as three rows. */
export const BONES = 12;
const ROW = BONES * 3 + 1;

const BODY_VERTEX = `#version 300 es
in vec4 a; in vec4 b; in vec4 f; in vec4 k; in vec4 s; in vec4 t;
uniform vec4 v; uniform highp sampler2D bones; out vec2 uv; out vec4 c;
const vec3 O[5] = vec3[](vec3(0,1,1), vec3(1,1,0), vec3(0,1,0), vec3(1,1,1), vec3(0,1,0));
const vec3 U[5] = vec3[](vec3(1,0,0), vec3(-1,0,0), vec3(0,0,1), vec3(0,0,-1), vec3(1,0,0));
const vec3 V[5] = vec3[](vec3(0,-1,0), vec3(0,-1,0), vec3(0,-1,0), vec3(0,-1,0), vec3(0,0,1));
const vec3 N[5] = vec3[](vec3(0,0,1), vec3(0,0,-1), vec3(-1,0,0), vec3(1,0,0), vec3(0,1,0));
void main() {
  int face = gl_VertexID / 4, i = gl_VertexID % 4;
  vec2 q = vec2(i == 1 || i == 2 ? 1. : 0., i > 1 ? 1. : 0.);
  int who = int(b.w), at = int(a.w);
  bool head = at >= 100;
  if (head) at -= 100;
  vec4 X = texelFetch(bones, ivec2(at * 3, who), 0), Y = texelFetch(bones, ivec2(at * 3 + 1, who), 0), Z = texelFetch(bones, ivec2(at * 3 + 2, who), 0);
  vec4 p = vec4(a.xyz + (O[face] + U[face] * q.x + V[face] * q.y) * b.xyz, 1.);
  vec3 w = vec3(dot(X, p), dot(Y, p), dot(Z, p));
  vec3 n = vec3(dot(X.xyz, N[face]), dot(Y.xyz, N[face]), dot(Z.xyz, N[face]));
  n /= max(length(n), .0001);
  gl_Position = vec4(w.x * v.x - 1., 1. - (w.z * DEEP - w.y * UP + v.z) * v.y, -(w.z * UP + w.y * DEEP) / 200., 1.);
  vec4 r = face == 0 ? f : face == 1 ? k : face == 4 ? t : s;
  if (head && face == 0) r.x += r.z * texelFetch(bones, ivec2(BONES * 3, who), 0).x;
  // Both sides read their picture front to back, so an ear stays behind the face on either one.
  uv = (r.xy + mix(vec2(.02), r.zw - .02, vec2(face == 2 ? 1. - q.x : q.x, q.y))) / vec2(AW, AH);
  float l = clamp(.7 + .3 * n.y + .2 * n.z - .2 * n.x, .42, 1.);
  c = vec4(l, min(1., l + .02), l + (1. - l) * .3, 1.);
}`;
/*
 * Pixels stay square and sharp up close. Further off, where one screen pixel covers several of
 * the picture's, four of them are averaged so that nothing sparkles as people move.
 */
const BODY_FRAGMENT = `#version 300 es
precision highp float; uniform sampler2D s0; in vec2 uv; in vec4 c; out vec4 o;
void main() {
  vec2 d = fwidth(uv) * .25;
  o = (texture(s0, uv - d) + texture(s0, uv + d) + texture(s0, uv + vec2(d.x, -d.y)) + texture(s0, uv + vec2(-d.x, d.y))) * .25 * c;
}`;

/** A box of a body, measured from the joint its bone turns on. `face` boxes change expression. */
export interface Part { box: Box; bone: number; face?: boolean }
/**
 * Everybody's bodies. The boxes go to the graphics card once; after that only the bones do,
 * so a person costs a dozen matrices a frame instead of a few hundred corners.
 */
export class Bodies {
  readonly bones: Float32Array;
  readonly boxes: Float32Array;
  readonly count: number;
  constructor(readonly people: Part[][]) {
    this.bones = new Float32Array(ROW * 4 * people.length);
    const rows: number[] = [];
    const rect = (t: Tex) => [t.u, t.v, t.w, t.h];
    people.forEach((parts, who) => {
      for (const { box: b, bone, face } of parts) rows.push(b.x, b.y, b.z, bone + (face ? 100 : 0), b.w, b.h, b.d, who, ...rect(b.f), ...rect(b.b ?? b.f), ...rect(b.s ?? b.f), ...rect(b.t ?? b.f));
    });
    this.boxes = new Float32Array(rows);
    this.count = rows.length / 24;
  }
  at = (who: number) => who * ROW * 4;
  face(who: number, n: number) {
    this.bones[this.at(who) + BONES * 12] = n;
  }
  /** Out of sight, such as indoors. */
  hide(who: number) {
    this.bones.fill(0, this.at(who), this.at(who) + BONES * 12);
  }
}

const VERTEX = `#version 300 es
in vec3 p; in vec2 t; in vec4 c; uniform vec4 v; out vec2 uv; out vec4 k;
void main() { gl_Position = vec4(p.x * v.x - 1.0, 1.0 - (p.y + v.z) * v.y, -p.z / 200.0, 1.0); uv = t; k = c; }`;
// The same, for pictures with see-through parts: average the colour weighted by how solid it is.
const FRAGMENT = `#version 300 es
precision highp float; uniform sampler2D s; in vec2 uv; in vec4 k; out vec4 o;
vec4 at(vec2 p) { vec4 q = texture(s, p); return vec4(q.rgb * q.a, q.a); }
void main() {
  vec2 d = fwidth(uv) * .25;
  vec4 q = (at(uv - d) + at(uv + d) + at(uv + vec2(d.x, -d.y)) + at(uv + vec2(-d.x, d.y))) * .25;
  if (q.a * k.a < 0.004) discard;
  o = vec4(q.rgb * k.rgb * k.a, q.a * k.a);
}`;

/** Draws meshes on a canvas. `null` when the computer can't. */
export function painter(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl || gl.isContextLost()) return null;
  const link = (vertex: string, fragment: string) => {
    const made = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(made, shader);
    }
    gl.linkProgram(made);
    if (!gl.getProgramParameter(made, gl.LINK_STATUS)) console.error('The village can’t be drawn:', gl.getProgramInfoLog(made));
    return made;
  };
  const program = link(VERTEX, FRAGMENT);
  const body = link(BODY_VERTEX.replace(/\b(DEEP|UP)\b/g, (n) => (n === 'UP' ? UP : DEEP).toFixed(6)).replace(/\bBONES\b/g, String(BONES)).replace('vec2(AW, AH)', `vec2(${AW}., ${AH}.)`), BODY_FRAGMENT);
  gl.useProgram(body);
  gl.uniform1i(gl.getUniformLocation(body, 's0'), 0);
  gl.uniform1i(gl.getUniformLocation(body, 'bones'), 1);
  const bodyView = gl.getUniformLocation(body, 'v');
  gl.useProgram(program);
  const plain = gl.createVertexArray();
  gl.bindVertexArray(plain);
  const places = ['p', 't', 'c'].map((n) => gl.getAttribLocation(program, n));
  places.forEach((n) => gl.enableVertexAttribArray(n));
  const view = gl.getUniformLocation(program, 'v');
  const picture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, picture);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  let uploaded = -1;
  let sent = 0; // rows above this are on the card already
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

  // Bodies: one box, drawn once for every box of everybody.
  let cast: { bodies: Bodies; array: WebGLVertexArrayObject; bones: WebGLTexture } | null = null;
  const dress = (bodies: Bodies) => {
    const array = gl.createVertexArray()!;
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array([0, 1, 2, 3, 4].flatMap((f) => [0, 1, 2, 0, 2, 3].map((n) => f * 4 + n))), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, bodies.boxes, gl.STATIC_DRAW);
    ['a', 'b', 'f', 'k', 's', 't'].forEach((name, i) => {
      const n = gl.getAttribLocation(body, name);
      gl.enableVertexAttribArray(n);
      gl.vertexAttribPointer(n, 4, gl.FLOAT, false, 96, i * 16);
      gl.vertexAttribDivisor(n, 1);
    });
    const bones = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bones);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, ROW, bodies.people.length);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(plain);
    return { bodies, array, bones };
  };

  return {
    /** `W` units across; the ground starts `back` units from the top of `H`. */
    begin(W: number, H: number, back: number) {
      // New pictures only ever go below the old ones, so only those rows are sent again.
      if (uploaded !== version) {
        if (uploaded < 0) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, AW, AH, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(atlas.buffer));
        else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, sent, AW, shelf.y + shelf.h - sent, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(atlas.buffer, sent * AW * 4));
        [uploaded, sent] = [version, shelf.y];
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(body);
      gl.uniform4f(bodyView, 2 / W, 2 / H, back, 0);
      gl.useProgram(program);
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
    crowd(bodies: Bodies) {
      if (cast?.bodies !== bodies) cast = dress(bodies);
      gl.useProgram(body);
      gl.bindVertexArray(cast.array);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, cast.bones);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ROW, bodies.people.length, gl.RGBA, gl.FLOAT, bodies.bones);
      gl.activeTexture(gl.TEXTURE0);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.drawElementsInstanced(gl.TRIANGLES, 30, gl.UNSIGNED_BYTE, 0, bodies.count);
      gl.bindVertexArray(plain);
      gl.useProgram(program);
    },
    end() {
      buffers.forEach((b) => gl.deleteBuffer(b));
      gl.deleteProgram(program);
      gl.deleteProgram(body);
      if (cast) (gl.deleteVertexArray(cast.array), gl.deleteTexture(cast.bones));
    },
  };
}
