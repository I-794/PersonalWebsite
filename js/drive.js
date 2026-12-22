// Turns scrolling into driving. Works out where every section sits on the road, moves the
// camera between them, and decides when to draw. If the live scene can't run, or shouldn't,
// the same stops pick between three still pictures instead.
const $ = (s, r = document) => r.querySelector(s);
const root = $(".scene"), canvas = $("#drive");
const METERS = 0.16; // meters of road per pixel of scroll

// Where the camera sits at each stop. vx and vy are the vanishing point as a share of the
// screen, so the road can slide out from behind whichever side the text is on.
const RIGHT = { vx: 0.27, vy: 0.72, zoom: 1.2 }, LEFT = { vx: 0.76, vy: 0.72, zoom: 1.2 };
const PHONE = { vx: 0.44, vy: 0.75, zoom: 0.92 };
const STOPS = [
  { id: "top", drive: 0, still: "far", wide: { vx: 0.56, vy: 0.74, zoom: 1.42 }, mid: { vx: 0.44, vy: 0.8, zoom: 0.84 }, phone: { vx: 0.42, vy: 0.78, zoom: 0.62 } },
  { id: "about", drive: 0.18, still: "far", wide: LEFT, phone: PHONE },
  { id: "hook-echo", drive: 0.32, still: "far", wide: RIGHT, phone: PHONE },
  { id: "multiplex", drive: 0.45, still: "near", wide: RIGHT, phone: PHONE },
  { id: "snapshotpro", drive: 0.58, still: "near", wide: RIGHT, phone: PHONE },
  { id: "scouting", drive: 0.7, still: "near", wide: LEFT, phone: { ...PHONE, zoom: 0.76 } },
  { id: "more", drive: 0.82, still: "near", wide: RIGHT, phone: { ...PHONE, zoom: 0.66 } },
  { id: "contact", drive: 1, still: "clear", wide: { vx: 0.52, vy: 0.74, zoom: 1.1 }, phone: { vx: 0.5, vy: 0.76, zoom: 0.62 } },
];
export const HERO_STILL = {
  wide: { w: 2200, h: 1240, cam: { drive: 0, ...STOPS[0].wide, narrow: false } },
  tall: { w: 860, h: 1860, cam: { drive: 0, ...STOPS[0].phone, narrow: true } },
};

let keys = [], vh = innerHeight, vw = innerWidth;
const listeners = [];
export const state = { live: false, paused: false, y: scrollY, cam: { drive: 0, ...STOPS[0].wide, narrow: false } };
export const onMove = (fn) => listeners.push(fn);
export const milesTo = (y) => Math.max(0, (y - scrollY) * METERS) / 1609.34;

const spot = (el) => { const b = el.getBoundingClientRect(); return [b.top + scrollY, b.bottom + scrollY]; };
export function measure() {
  vh = root.clientHeight || innerHeight; vw = innerWidth;
  const end = document.documentElement.scrollHeight - innerHeight;
  keys = [];
  for (const s of STOPS) {
    const sec = document.getElementById(s.id), [top, bottom] = spot($(".mast", sec) || sec);
    const view = { drive: s.drive, still: s.still, ...(vw < 700 ? s.phone : vw < 1000 ? s.mid || s.phone : s.wide) };
    if (s.id === "top" && vw >= 1000) {
      // On squarer windows, slide the storm right until it clears the headline.
      view.zoom = Math.min(view.zoom, (0.95 * vw) / vh);
      view.vx = Math.min(0.7, Math.max(view.vx, (Math.min(72, vw * 0.05) + 590 + 0.077 * view.zoom * vh) / vw));
    }
    // On short phones, lower the horizon until the storm clears the text.
    if (s.id === "top" && vw < 1000) view.vy = Math.min(0.9, Math.max(view.vy, ($(".hero-text").offsetTop + $(".hero-text").offsetHeight) / vh + 0.3 * view.zoom));
    // Two keys per stop, so an open case study can be as long as it likes and the view holds.
    let a = top - vh * 0.42, b = bottom - vh * 0.62;
    if (s.id === "top") { a = 0; b = vh * 0.12; }
    if (s.id === "contact") { a = Math.min(a, end - 40); b = end; }
    keys.push({ y: a, ...view }, { y: Math.max(a + 1, b), ...view });
  }
}
function aim(y) {
  let i = 0;
  while (i < keys.length - 2 && y > keys[i + 1].y) i++;
  const a = keys[i], b = keys[i + 1];
  let k = Math.min(1, Math.max(0, (y - a.y) / Math.max(1, b.y - a.y)));
  k = k * k * (3 - 2 * k);
  const c = state.cam;
  for (const n of ["drive", "vx", "vy", "zoom"]) c[n] = a[n] + (b[n] - a[n]) * k;
  c.narrow = vw < 700;
  return k < 0.5 ? a.still : b.still;
}

// ---- still pictures ----
let stills = false;
export function useStills() {
  if (stills) return;
  stills = true; state.live = false;
  root.classList.remove("live");
  const show = () => {
    const name = aim(scrollY);
    if (root.dataset.show !== name) {
      const pic = $(`[data-still="${name}"]`, root);
      for (const el of pic.querySelectorAll("[data-srcset]")) { el.srcset = el.dataset.srcset; el.removeAttribute("data-srcset"); }
      for (const el of pic.querySelectorAll("[data-src]")) { el.src = el.dataset.src; el.removeAttribute("data-src"); }
      root.dataset.show = name;
    }
    listeners.forEach((f) => f());
  };
  addEventListener("scroll", show, { passive: true });
  addEventListener("resize", () => { measure(); show(); });
  show();
}

// ---- the live scene ----
let scene;
export function setTint(t) { state.tint = t; if (scene) Object.assign(scene.tint, t); }

export async function useLive({ force = false } = {}) {
  const { createScene } = await import("./scene/scene.js");
  scene = createScene(canvas, { tier: vw < 700 ? 2 : 1, force });
  if (!scene) return useStills();
  let dead = false;
  const giveUp = () => { dead = true; scene = null; useStills(); };
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); if (!dead) giveUp(); });

  // Let the shaders compile in the background instead of freezing the page.
  await document.fonts.load("700 20px Overpass").catch(() => {});
  while (!dead && !scene.programsReady()) await new Promise((r) => setTimeout(r, 40));
  if (dead) return;
  try { scene.init(); } catch (e) { console.warn("The live scene could not start, using a still picture.", e); return giveUp(); }
  if (state.tint) Object.assign(scene.tint, state.tint);

  const signs = [...document.querySelectorAll("[data-sign]")].map((el) => ({ el, tab: "EXIT " + el.dataset.exit, name: el.dataset.sign, next: el.dataset.next, at: 0 }));
  scene.setSigns(signs);
  const place = () => {
    measure();
    // Each road sign goes by just as the real one scrolls up from the bottom of the screen.
    for (const s of signs) s.at = (spot($(".sign", s.el))[0] - vh * 0.92) * METERS + 5;
    dirty = true;
  };
  let dirty = true, y = scrollY, time = 20, last = 0, lastDraw = 0, slow = 0, count = 0, triedUp = false;
  const covers = [...document.querySelectorAll(".board, .foot")];
  const covered = () => vw < 1000 && covers.some((el) => { const b = el.getBoundingClientRect(); return b.top <= 0 && b.bottom >= innerHeight && b.left <= 0 && b.right >= vw; });

  function loop(now) {
    if (dead) return;
    requestAnimationFrame(loop);
    const gap = now - last; last = now;
    const dt = Math.min(0.1, gap / 1000);
    const goal = scrollY, prev = y;
    y += (goal - y) * (1 - Math.exp(-dt * 9));
    if (Math.abs(goal - y) < 0.3) y = goal;
    const moving = y !== prev;
    if (!state.paused) time += dt;
    if (!moving && !dirty && scene.ready && (state.paused || now - lastDraw < 31)) return;
    if (scene.ready && covered()) return;
    lastDraw = now; dirty = false;
    state.y = y;
    aim(y);
    Object.assign(scene.cam, state.cam, { travel: y * METERS, speed: dt ? ((y - prev) * METERS) / dt : 0 });
    scene.render(time);
    if (scene.ready && !state.live) { state.live = true; root.classList.add("live"); document.dispatchEvent(new Event("drive:live")); }
    if (moving) listeners.forEach((f) => f());

    // Watch the frame rate while driving. Step the detail down if it can't keep up, and try
    // one step up if it is clearly comfortable.
    if (force || !moving || gap > 250) return;
    slow += gap; count++;
    if (count < 45) return;
    const avg = slow / count; slow = count = 0;
    if (avg > 23) {
      triedUp = true;
      if (scene.tier < scene.tiers - 1) scene.tier++; else if (avg > 42) giveUp();
    } else if (avg < 17.5 && !triedUp) { triedUp = true; scene.tier--; }
  }
  addEventListener("resize", () => { scene?.resize(canvas.clientWidth, canvas.clientHeight); place(); });
  new ResizeObserver(() => { if (!dead) place(); }).observe($("main"));
  scene.resize(canvas.clientWidth, canvas.clientHeight);
  place();
  requestAnimationFrame((t) => { last = t; loop(t); });
}
