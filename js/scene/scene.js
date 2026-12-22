// The drive. Raw WebGL2, no libraries.
//
// The storm is ray-marched into its own low-resolution buffer, 1/16th of the pixels per
// frame, and reprojected as the camera moves. That keeps the cost small enough for a
// laptop's integrated GPU. The road and sky are cheap and drawn at full resolution.
import { VERT, NOISE, STORM, RESOLVE, VIEW, OBJ_V, OBJ_F } from "./shaders.js";

const lin = (hex, k = 1) => [1, 3, 5].map((i) => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * k;
});

// What the sky is doing at each point of the drive (0 = hero, 1 = final exit).
// storm: [km right, km ahead]. shade: how high the earth's shadow has climbed, in km.
const KEYS = [
  { t: 0,    storm: [4.5, 45],  shade: -0.6, sunHi: lin("#ffd9ae", 3.3), sunLo: lin("#ff9a4d", 3.0), zen: lin("#34475f"), mid: lin("#7d8792", 0.8), hor: lin("#ff9d4e", 1.25), far: lin("#a08f8c", 0.85), amb: lin("#6f83a8", 0.62), glow: lin("#e88a45", 0.16), haze: lin("#a08c90", 0.8), rain: lin("#6b7789", 0.55), ground: lin("#5d5a36", 0.62), road: lin("#5b5c62", 0.5), stars: 0, exp: 0.86 },
  { t: 0.22, storm: [3.5, 38],  shade: 0.8,  sunHi: lin("#ffcb9b", 3.2), sunLo: lin("#f9833c", 2.7), zen: lin("#2f4158"), mid: lin("#717d89", 0.76), hor: lin("#ff934a", 1.2), far: lin("#8d8585", 0.76), amb: lin("#687da2", 0.58), glow: lin("#e88a45", 0.2), haze: lin("#8d8089", 0.7), rain: lin("#637186", 0.5), ground: lin("#55542f", 0.55), road: lin("#565860", 0.46), stars: 0, exp: 0.86 },
  { t: 0.5,  storm: [2, 23],  shade: 2.8,  sunHi: lin("#ffba8c", 2.9), sunLo: lin("#ee6f38", 2.2), zen: lin("#2c394d"), mid: lin("#626b78", 0.8), hor: lin("#f58d45", 1.25), far: lin("#737784", 0.7), amb: lin("#61789a", 0.5), glow: lin("#e5813c", 0.26), haze: lin("#707682", 0.55), rain: lin("#5a6c7c", 0.42), ground: lin("#4a4c2e", 0.45), road: lin("#50545c", 0.4), stars: 0, exp: 0.9 },
  { t: 0.8,  storm: [1.5, 15.5], shade: 6.2, sunHi: lin("#f7a184", 2.2), sunLo: lin("#d95f3a", 1.6), zen: lin("#1f2b35"), mid: lin("#445457", 0.66), hor: lin("#d9803f", 0.95), far: lin("#465655", 0.5), amb: lin("#4f6b78", 0.3), glow: lin("#d9793a", 0.3), haze: lin("#4b5a58", 0.34), rain: lin("#4c6266", 0.36), ground: lin("#3b412c", 0.4), road: lin("#4a4f56", 0.36), stars: 0, exp: 0.95 },
  { t: 1,    storm: [25, 37],   shade: 8.2,  sunHi: lin("#ff9f8e", 2.5), sunLo: lin("#c8536a", 1.2), zen: lin("#132233"), mid: lin("#4a5c6b", 0.62), hor: lin("#ff9450", 1.15), far: lin("#7d6d6c", 0.62), amb: lin("#4b5c8c", 0.4), glow: lin("#d97a4c", 0.12), haze: lin("#5f5c66", 0.45), rain: lin("#46505f", 0.32), ground: lin("#33372f", 0.4), road: lin("#454a58", 0.36), stars: 1, exp: 0.92 },
];
const mix = (a, b, k) => Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * k) : a + (b - a) * k;
function skyAt(t) {
  let i = 0;
  while (i < KEYS.length - 2 && t > KEYS[i + 1].t) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  let k = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
  k = k * k * (3 - 2 * k);
  const o = {};
  for (const n in a) o[n] = mix(a[n], b[n], k);
  return o;
}

// Where a point on the storm lands on screen. pt is km from the storm's center: [east, up, north].
export function project(cam, w, h, pt) {
  const s = skyAt(cam.drive).storm, x = s[0] * (cam.narrow ? 0.62 : 1), z = s[1] * (cam.narrow ? 1.12 : 1) + pt[2], f = cam.zoom * h;
  return [cam.vx * w + (f * (x + pt[0])) / z, cam.vy * h - (f * pt[1]) / z];
}

const SUB = [0, 10, 2, 8, 5, 15, 7, 13, 1, 11, 3, 9, 4, 14, 6, 12].map((i) => [i % 4, i >> 2]);
const TIERS = [
  { dpr: 1.75, storm: 0.8, steps: 88 },
  { dpr: 1.25, storm: 0.62, steps: 72 },
  { dpr: 1, storm: 0.46, steps: 56 },
  { dpr: 0.7, storm: 0.34, steps: 44 },
];

export function createScene(canvas, opts = {}) {
  const gl = canvas.getContext("webgl2", { antialias: true, failIfMajorPerformanceCaveat: !opts.force, alpha: false, depth: false, powerPreference: "high-performance", preserveDrawingBuffer: !!opts.keep });
  if (!gl) return null;
  const hdr = !!gl.getExtension("EXT_color_buffer_float") || !!gl.getExtension("EXT_color_buffer_half_float");
  if (!hdr) return null;
  gl.getExtension("OES_texture_float_linear");
  // A browser drawing WebGL on the CPU would crawl. The still pictures are better there.
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  if (!opts.force && info && /swiftshader|llvmpipe|software|basic render/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))) return null;

  const program = (vs, fs, attribs) => {
    const p = gl.createProgram();
    const parts = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, src]) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
      return s;
    });
    attribs.forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    return { p, parts, u: {} };
  };
  const finish = (o) => {
    if (!gl.getProgramParameter(o.p, gl.LINK_STATUS)) {
      throw new Error(o.parts.map((s) => gl.getShaderInfoLog(s)).join("\n") || gl.getProgramInfoLog(o.p));
    }
    const n = gl.getProgramParameter(o.p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(o.p, i); o.u[a.name] = { loc: gl.getUniformLocation(o.p, a.name), type: a.type }; }
    return o;
  };
  const set = (o, vals) => {
    for (const k in vals) {
      const u = o.u[k]; if (!u) continue;
      const v = vals[k];
      if (u.type === gl.FLOAT) gl.uniform1f(u.loc, v);
      else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.loc, v);
      else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.loc, v);
      else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.loc, v);
      else gl.uniform1i(u.loc, v);
    }
  };

  const noiseP = program(VERT, NOISE, ["a"]);
  const stormP = program(VERT, STORM, ["a"]);
  const resolveP = program(VERT, RESOLVE, ["a"]);
  const viewP = program(VERT, VIEW, ["a"]);
  const objP = program(OBJ_V, OBJ_F, ["p", "c", "q"]);

  const quad = gl.createVertexArray();
  gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const objVao = gl.createVertexArray(), objBuf = gl.createBuffer();
  const verts = new Float32Array(10 * 6 * 1400);
  gl.bindVertexArray(objVao); gl.bindBuffer(gl.ARRAY_BUFFER, objBuf);
  gl.bufferData(gl.ARRAY_BUFFER, verts.byteLength, gl.DYNAMIC_DRAW);
  [[0, 3, 0], [1, 4, 12], [2, 3, 28]].forEach(([i, n, off]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 40, off); });

  const fbo = gl.createFramebuffer();
  const tri = () => { gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  const bindTex = (unit, target, tex) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, tex); };
  const target = (w, h) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    return t;
  };
  const into = (tex, w, h) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
  };

  let noise, atlas;
  function buildNoise() {
    const N = 64;
    noise = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, noise);
    gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA8, N, N, N);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
    gl.useProgram(noiseP.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, N, N);
    for (let z = 0; z < N; z++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, noise, 0, z);
      set(noiseP, { uZ: (z + 0.5) / N });
      tri();
    }
  }

  // ---- signs that stand beside the road in the scene ----
  let signs = [];
  function drawAtlas(list) {
    const c = document.createElement("canvas"); c.width = 2048; c.height = 1280;
    const g = c.getContext("2d");
    const W = 1024, H = 426;
    list.forEach((s, i) => {
      const x = (i % 2) * W, y = Math.floor(i / 2) * H;
      g.save(); g.translate(x + 14, y + 8);
      const w = W - 28, h = H - 16, tab = 92;
      const plate = (px, py, pw, ph, r) => {
        g.fillStyle = "#00684a"; g.beginPath(); g.roundRect(px, py, pw, ph, r); g.fill();
        g.strokeStyle = "#f4f3ea"; g.lineWidth = 7; g.beginPath(); g.roundRect(px + 9, py + 9, pw - 18, ph - 18, r - 6); g.stroke();
      };
      plate(w - 330, 0, 330, tab + 10, 22);
      plate(0, tab, w, h - tab, 30);
      g.fillStyle = "#f4f3ea"; g.textBaseline = "alphabetic";
      g.font = "700 56px Overpass, sans-serif"; g.textAlign = "center";
      g.fillText(s.tab, w - 165, 70);
      g.textAlign = "left";
      let size = 124; do { g.font = `700 ${size}px Overpass, sans-serif`; size -= 4; } while (g.measureText(s.name).width > w - 110);
      g.fillText(s.name, 52, tab + 142);
      g.font = "700 70px Overpass, sans-serif"; g.fillText((s.next || "Next right").toUpperCase(), 52, tab + 254);
      g.restore();
      s.uv = [(x + 14) / 2048, (y + 8) / 1280, (x + W - 14) / 2048, (y + H - 8) / 1280];
    });
    atlas = atlas || gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const an = gl.getExtension("EXT_texture_filter_anisotropic");
    if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  }

  // ---- sizing ----
  let tier = opts.tier ?? 1, W = 1, H = 1, sw = 4, sh = 4, small = null, hist = [null, null], cur = 0, valid = 0;
  function resize(w, h) {
    if (w) { canvas._w = w; canvas._h = h; }
    const cw = canvas._w || canvas.clientWidth, ch = canvas._h || canvas.clientHeight;
    const q = TIERS[tier];
    const dpr = opts.dpr || Math.min(devicePixelRatio || 1, q.dpr);
    W = Math.max(2, Math.round(cw * dpr)); H = Math.max(2, Math.round(ch * dpr));
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const k = opts.stormScale || q.storm;
    const nw = Math.max(4, Math.round(cw * k / 4)) * 4, nh = Math.max(4, Math.round(ch * k / 4)) * 4;
    if (nw !== sw || nh !== sh || !small) {
      [small, ...hist].forEach((t) => t && gl.deleteTexture(t));
      sw = nw; sh = nh; valid = 0;
      small = target(sw / 4, sh / 4); hist = [target(sw, sh), target(sw, sh)];
    }
  }

  // ---- camera ----
  // The view never rolls or tilts. Composition is done with lens shift, so the horizon
  // stays level and the vanishing point can slide out of the way of the text.
  const cam = { drive: 0, travel: 0, speed: 0, vx: 0.6, vy: 0.72, zoom: 1.2, narrow: false };
  function windowFor() {
    const cw = canvas._w || canvas.clientWidth, ch = canvas._h || canvas.clientHeight;
    const f = cam.zoom * ch;
    const x0 = -cam.vx * cw / f, y1 = cam.vy * ch / f;
    return [x0, y1 - ch / f, x0 + cw / f, y1];
  }

  // ---- lightning: a soft glow inside the cloud, never a strobe ----
  // One flash every several seconds, 120 ms rise and about a second of decay.
  const flash = { at: 3, pos: [0, 6, 0], power: 0 };
  function lightning(time, t) {
    if (time > flash.at + 1.6) {
      flash.at = time + 5.5 + Math.random() * 6 - t * 1.2;
      const a = Math.random() * 6.28, r = Math.random() * 3;
      flash.pos = [Math.cos(a) * r + 1.5, 3.5 + Math.random() * 6.5, Math.sin(a) * r - 1.5];
      flash.power = (0.55 + Math.random() * 0.45) * (t > 0.9 ? 0.5 : 1);
    }
    const d = time - flash.at;
    if (d < 0) return 0;
    const rise = Math.min(1, d / 0.12);
    return flash.power * rise * rise * (3 - 2 * rise) * Math.exp(-Math.max(0, d - 0.12) * 3.1);
  }

  // ---- roadside ----
  let n = 0;
  const items = [];
  const push = (z, fn) => items.push([z, fn]);
  function vert(x, y, z, c, a, u, v, k) {
    const o = n * 10;
    verts[o] = x; verts[o + 1] = y; verts[o + 2] = z; verts[o + 3] = c[0]; verts[o + 4] = c[1]; verts[o + 5] = c[2]; verts[o + 6] = a;
    verts[o + 7] = u; verts[o + 8] = v; verts[o + 9] = k; n++;
  }
  function poly(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, c, a = 1, uv = null, k = 0) {
    if (n > 8300 || Math.min(z0, z1, z2, z3) < 0.6) return;
    const [u0, v0, u1, v1] = uv || [0, 0, 0, 0];
    vert(x0, y0, z0, c, a, u0, v1, k); vert(x1, y1, z1, c, a, u1, v1, k); vert(x2, y2, z2, c, a, u1, v0, k);
    vert(x0, y0, z0, c, a, u0, v1, k); vert(x2, y2, z2, c, a, u1, v0, k); vert(x3, y3, z3, c, a, u0, v0, k);
  }
  const rect = (x0, y0, x1, y1, z, c, a, uv, k) => poly(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z, c, a, uv, k);
  const glow = (x, y, z, r, c, a) => { const s = Math.max(r, z * 0.0022); rect(x - s, y - s, x + s, y + s, z, c, a, [-1, 1, 1, -1], 2); };
  const every = (gap, near, far, off, fn) => { for (let i = Math.ceil((cam.travel + near - off) / gap); ; i++) { const z = i * gap + off - cam.travel; if (z > far) break; fn(z, i); } };
  const rnd = (i) => { const s = Math.sin(i * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

  function roadside(time, S, pix) {
    n = 0; items.length = 0;
    const dark = [0.055, 0.062, 0.07], post = [0.24, 0.26, 0.28];
    const lamp = (z) => Math.min(1, 26 / z);
    every(48, 3, 520, 0, (z) => push(z, () => {
      rect(6.75, 0, 6.86, 1.05, z, post, 1); glow(6.8, 1.0, z, 0.13, [1, 0.97, 0.9], 0.75 * lamp(z));
      rect(-5.36, 0, -5.25, 1.05, z, post, 1); glow(-5.3, 1.0, z, 0.13, [1, 0.72, 0.2], 0.8 * lamp(z));
    }));
    // power line along the right of way
    const PX = 31, gap = 74;
    every(gap, 2, 900, 20, (z) => push(z, () => {
      rect(PX - 0.17, 0, PX + 0.17, 11.5, z, dark, 1);
      rect(PX - 1.5, 10.2, PX + 1.5, 10.45, z, dark, 1);
      const th = (d) => Math.max(0.025, d * pix * 0.55);
      if (z > gap * 0.4) for (const wx of [-1.4, 0, 1.4]) for (let s = 0; s < 8; s++) {
        const a = s / 8, b = (s + 1) / 8, za = z - gap * (1 - a), zb = z - gap * (1 - b);
        if (za < 1) continue;
        const ya = 10.5 - 1.5 * 4 * a * (1 - a), yb = 10.5 - 1.5 * 4 * b * (1 - b);
        poly(PX + wx, ya, za, PX + wx, yb, zb, PX + wx, yb + th(zb), zb, PX + wx, ya + th(za), za, dark, 0.75);
      }
    }));
    // farmsteads and windbreaks, far enough out to stay silhouettes
    every(340, 60, 2600, 130, (z, i) => push(z, () => {
      const side = rnd(i) > 0.45 ? 1 : -1, x = side * (90 + rnd(i + 5) * 230) - (side < 0 ? 40 : 0);
      const c = [0.05, 0.055, 0.062];
      rect(x - 8, 0, x + 8, 6.5, z, c, 1);
      poly(x - 8.8, 6.3, z, x + 8.8, 6.3, z, x + 5.2, 10.2, z, x - 5.2, 10.2, z, c);
      poly(x - 5.2, 10.1, z, x + 5.2, 10.1, z, x + 0.3, 12.2, z, x - 0.3, 12.2, z, c);
      const sx = x + side * 13;
      rect(sx - 2.6, 0, sx + 2.6, 15, z, c, 1); poly(sx - 2.6, 15, z, sx + 2.6, 15, z, sx + 1.2, 17, z, sx - 1.2, 17, z, c);
      if (rnd(i + 2) > 0.35) { const h = x - side * 24; rect(h - 5, 0, h + 5, 5, z, c, 1); poly(h - 5.8, 4.9, z, h + 5.8, 4.9, z, h + 0.4, 8.6, z, h - 0.4, 8.6, z, c); glow(h + 1.5, 2.6, z, 1.4, [1, 0.72, 0.36], 0.85); }
      for (let k = 0; k < 9; k++) {
        const tx = x - side * (34 + k * 6.5 + rnd(i * 9 + k) * 5), th = 7 + rnd(i * 7 + k) * 5.5;
        rect(tx - 0.3, 0, tx + 0.3, th * 0.5, z, c, 1);
        for (let q = 0; q < 3; q++) { const w = th * (0.5 - q * 0.08), ox = (rnd(i + k * 3 + q) - 0.5) * th * 0.35, oy = th * (0.45 + q * 0.2); rect(tx + ox - w, oy - w * 0.9, tx + ox + w, oy + w * 0.9, z, [rnd(k * 5 + q + i), 0, 0], 1, [-1, 1, 1, -1], 3); }
      }
    }));
    // wind turbines on the horizon
    for (let i = 0; i < 6; i++) {
      const z = 3300 + i * 420 - cam.travel * 0.35, x = 620 + i * 330 + rnd(i) * 200;
      if (z < 800) continue;
      push(z, () => {
        const c = [0.34, 0.33, 0.36];
        poly(x - 2.6, 0, z, x + 2.6, 0, z, x + 1.4, 92, z, x - 1.4, 92, z, c);
        for (let b = 0; b < 3; b++) { const a = time * 0.55 + i * 1.7 + b * 2.0944, cx = Math.cos(a), cy = Math.sin(a), L = 52, w = 2.0; poly(x - cy * w, 92 + cx * w, z, x + cy * w, 92 - cx * w, z, x + cx * L + cy * 0.5, 92 + cy * L - cx * 0.5, z, x + cx * L - cy * 0.5, 92 + cy * L + cx * 0.5, z, c); }
        glow(x, 94, z, 5, [1, 0.12, 0.08], 0.35 + 0.3 * Math.sin(time * 1.6));
      });
    }
    // a little traffic
    const car = (x, z, a) => {
      rect(x - 0.93, 0.34, x + 0.93, 0.98, z, dark, a);
      poly(x - 0.8, 0.96, z, x + 0.8, 0.96, z, x + 0.6, 1.5, z, x - 0.6, 1.5, z, dark, a);
      poly(x - 0.68, 1.0, z, x + 0.68, 1.0, z, x + 0.54, 1.4, z, x - 0.54, 1.4, z, [0.17, 0.17, 0.2], a);
      for (const s of [-0.72, 0.72]) rect(x + s - 0.13, 0, x + s + 0.13, 0.4, z, [0.02, 0.02, 0.025], a);
    };
    for (let i = 0; i < 5; i++) {
      const span = 1500, z = ((((i * 317 + 90) - time * 31 - cam.travel) % span) + span) % span + 4;
      const x = -21 + (i % 2 ? 1.87 : -1.87);
      push(z, () => { const a = Math.min(1, z / 40) * Math.min(1, (span - z) / 300); car(x, z, a); for (const s of [-0.68, 0.68]) { glow(x + s, 0.72, z, 0.42, [1, 0.94, 0.8], a); glow(x + s, 0.72, z, 1.5, [1, 0.86, 0.62], a * 0.22); } });
    }
    for (let i = 0; i < 3; i++) {
      const z = 70 + i * 135 + Math.sin(time * 0.07 + i * 2.2) * 26 + (i === 0 ? cam.speed * 2 : 0), x = i % 2 ? 1.87 : -1.87;
      push(z, () => { car(x, z, 1); for (const s of [-0.7, 0.7]) { glow(x + s, 0.86, z, 0.3, [1, 0.1, 0.05], 0.95); glow(x + s, 0.86, z, 0.95, [1, 0.12, 0.05], 0.22); } });
    }
    for (const s of signs) {
      const z = s.at - cam.travel;
      if (z < 1 || z > 700 || !s.uv) continue;
      push(z, () => {
        const w = 6.2, h = w * 410 / 996, x = 11.8, y = 2.3, k = 0.42 + 0.58 * Math.min(1, 55 / z);
        for (const q of [-2, 2]) rect(x + q - 0.09, 0, x + q + 0.09, y + h * 0.7, z + 0.05, post, 1);
        rect(x - w / 2, y, x + w / 2, y + h, z, [k, k, k * 0.96], 1, s.uv, 1);
      });
    }
    items.sort((a, b) => b[0] - a[0]).forEach((i) => i[1]());
  }

  const aces = (c, e) => c.map((x) => { x *= e; const v = Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14))); return v ** (1 / 2.2); });

  let prev = null, frame = 0, ready = false;
  const tint = { cloud: 0, cool: 0 };
  function traceStorm(S, win, time, fl, passes, keep) {
    const storm = [S.storm[0], 0, S.storm[1]];
    // how many storm-buffer pixels the picture slid since the last frame
    const slide = prev ? Math.max(Math.abs((win[0] - prev.win[0]) - (storm[0] / storm[2] - prev.storm[0] / prev.storm[2])), Math.abs(win[1] - prev.win[1]), 0.2 * Math.abs(1 - prev.storm[2] / storm[2])) / (win[2] - win[0]) * sw : 0;
    const move = 0.17 * Math.min(1, slide / 1.2);
    if (slide > 0.4 && tier < 2) passes *= 2;
    gl.disable(gl.BLEND);
    for (let k = 0; k < passes; k++) {
      const sub = SUB[frame % 16]; frame++;
      into(small, sw / 4, sh / 4);
      gl.useProgram(stormP.p);
      bindTex(0, gl.TEXTURE_3D, noise);
      set(stormP, { uN: 0, uWin: win, uRes: [sw, sh], uSub: sub, uStorm: storm, uSun: SUN, uSunHi: S.sunHi, uSunLo: S.sunLo, uAmb: S.amb, uGlow: S.glow, uHaze: S.haze, uRain: S.rain, uTime: time, uShade: S.shade, uFrame: frame % 64, uFlash: [...flash.pos, fl], uSteps: opts.steps || TIERS[tier].steps });
      tri();
      const o = hist[cur], d = hist[1 - cur];
      into(d, sw, sh);
      gl.useProgram(resolveP.p);
      bindTex(0, gl.TEXTURE_2D, small); bindTex(1, gl.TEXTURE_2D, o);
      set(resolveP, { uNew: 0, uOld: 1, uRes: [sw, sh], uSub: sub, uSmall: [sw / 4, sh / 4], uWin: win, uWinOld: prev ? prev.win : win, uStorm: storm, uStormOld: prev ? prev.storm : storm, uMove: move, uKeep: valid > 0 ? (valid < 16 ? 0.0001 : keep) : 0 });
      tri();
      cur = 1 - cur; valid++; prev = { win, storm };
    }
  }

  const l = Math.hypot(-0.86, 0.1, 0.36), SUN = [-0.86 / l, 0.1 / l, 0.36 / l];
  function render(time, passes = 1, keep = 0.35, fixedFlash) {
    const S = skyAt(cam.drive);
    S.storm = [S.storm[0] * (cam.narrow ? 0.62 : 1), S.storm[1] * (cam.narrow ? 1.12 : 1)];
    // Milwaukee's clouds dull the sky, but always lift before the final exit.
    const lift = 1 - Math.min(1, Math.max(0, (cam.drive - 0.7) / 0.25)), cloud = tint.cloud * lift, cool = tint.cool * lift;
    if (cloud || cool) { S.zen = mix(S.zen, lin("#46505c"), cloud * 0.35); S.mid = mix(S.mid, lin("#6c727b"), cloud * 0.35); S.hor = mix(S.hor, lin("#c9a58c", 1.1), cloud * 0.3 + cool * 0.12); }
    const win = windowFor();
    const fl = fixedFlash ?? lightning(time, cam.drive);
    traceStorm(S, win, time, fl, passes, keep);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(viewP.p);
    bindTex(0, gl.TEXTURE_2D, hist[cur]); bindTex(1, gl.TEXTURE_3D, noise);
    const pix = [(win[2] - win[0]) / W, (win[3] - win[1]) / H];
    set(viewP, { uStormTex: 0, uN: 1, uWin: win, uPix: pix, uZen: S.zen, uMid: S.mid, uHor: S.hor, uFar: S.far, uGround: S.ground, uRoadC: S.road, uSun: SUN, uTime: time, uTravel: cam.travel % 25620, uSpeed: Math.abs(cam.speed), uStars: S.stars, uFlashSky: fl, uExposure: S.exp, uCamH: 2.1, uCamX: 1.87, uCloudy: cloud });
    tri();
    roadside(time, S, pix[1]);
    if (n) {
      gl.useProgram(objP.p);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      bindTex(0, gl.TEXTURE_2D, atlas);
      set(objP, { uAtlas: 0, uWin: win, uCam: [1.87, 2.1], uFog: aces(S.far.map((v, i) => v * 0.45 + S.ground[i] * 0.1), S.exp), uFlashSky: fl });
      gl.bindVertexArray(objVao); gl.bindBuffer(gl.ARRAY_BUFFER, objBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, verts.subarray(0, n * 10));
      gl.drawArrays(gl.TRIANGLES, 0, n);
    }
    ready = true;
  }

  return {
    gl, cam, tint, resize, render,
    init() { [noiseP, stormP, resolveP, viewP, objP].forEach(finish); buildNoise(); drawAtlas([{ tab: "", name: "" }]); resize(); },
    programsReady() { const x = gl.getExtension("KHR_parallel_shader_compile"); return !x || [noiseP, stormP, resolveP, viewP, objP].every((o) => gl.getProgramParameter(o.p, x.COMPLETION_STATUS_KHR)); },
    setSigns(list) { signs = list; drawAtlas(signs); },
    get signs() { return signs; },
    get tier() { return tier; },
    set tier(v) { tier = Math.min(TIERS.length - 1, Math.max(0, v)); resize(); },
    tiers: TIERS.length,
    get ready() { return ready && valid >= 16; },
    get filled() { return valid; },
    invalidate() { valid = 0; },
  };
}
