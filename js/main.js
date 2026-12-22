// Everything on the page works as plain HTML. This file adds the drive and the dashboard.
import { measure, milesTo, onMove, setTint, state, useLive, useStills, HERO_STILL } from "./drive.js";
import { nowPlaying, weather } from "./widgets.js";
import { lens } from "./glass.js";

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const mode = new URLSearchParams(location.search).get("scene"); // ?scene=still or ?scene=force, for testing

// ---- links into a closed case study should open it ----
function openTarget() {
  const el = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (el?.tagName === "DETAILS") { el.open = true; requestAnimationFrame(() => el.scrollIntoView()); }
}
addEventListener("hashchange", openTarget);
openTarget();

// ---- copy the email address ----
const copy = $(".copy");
if (navigator.clipboard) {
  copy.hidden = false;
  copy.addEventListener("click", async () => {
    const out = $(".copied");
    try { await navigator.clipboard.writeText(copy.dataset.copy); out.textContent = "Copied"; }
    catch { out.textContent = "Couldn't copy it. You can select the address instead."; }
    setTimeout(() => (out.textContent = ""), 4000);
  });
}

// ---- dashboard ----
const dash = $(".dash"), next = $(".next"), canPop = "popover" in HTMLElement.prototype;
dash.hidden = false;
if (!canPop) $$("[popovertarget]", dash).forEach((b) => b.remove());
$$("#exits a").forEach((a) => a.addEventListener("click", () => $("#exits").hidePopover?.()));
const stops = ["about", "hook-echo", "multiplex", "snapshotpro", "scouting", "more", "contact"].map((id) => {
  const el = document.getElementById(id);
  return { id, sign: $(".sign", el), name: el.dataset.sign || "Rest area", label: el.dataset.exit ? "Exit " + el.dataset.exit.replace("-", " to ") : "Next stop" };
});
function distance(mi) {
  const ft = mi * 5280;
  return ft < 1000 ? `${Math.max(50, Math.round(ft / 50) * 50)} ft` : `${mi.toFixed(1)} mi`;
}
function updateNext() {
  const line = innerHeight * 0.55;
  const s = stops.find((x) => x.sign.getBoundingClientRect().top > line);
  const href = s ? "#" + s.id : "#top";
  if (next.getAttribute("href") !== href) next.setAttribute("href", href);
  const label = s ? `${s.label} in ${distance(milesTo(s.sign.getBoundingClientRect().top + scrollY - line))}` : "End of the road";
  const l = $(".next-label"), n = $("strong", next), name = s ? s.name : "Drive it again";
  if (l.textContent !== label) l.textContent = label;
  if (n.textContent !== name) n.textContent = name;
}
let queued = false;
addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; updateNext(); }); } }, { passive: true });
addEventListener("resize", updateNext);
measure(); updateNext();

const pause = $(".pause");
pause.addEventListener("click", () => {
  state.paused = !state.paused;
  pause.setAttribute("aria-pressed", state.paused);
});
document.addEventListener("drive:live", () => { pause.hidden = false; lens(dash); });

// ---- storm labels ----
const spotBtn = $(".spotter-toggle"), spots = $("#spotter"), hero = $(".hero");
let project;
function placeSpots() {
  if (spots.hidden) return;
  const w = $(".scene").clientWidth, h = $(".scene").clientHeight;
  spots.style.visibility = scrollY > innerHeight * 0.4 ? "hidden" : "";
  let map;
  if (state.live) map = (pt) => project(state.cam, w, h, pt);
  else {
    const s = w < 700 || w < h ? HERO_STILL.tall : HERO_STILL.wide, k = Math.max(w / s.w, h / s.h);
    const [ox, oy] = getComputedStyle($(".still img")).objectPosition.split(" ").map((v) => parseFloat(v) / 100);
    map = (pt) => { const p = project(s.cam, s.w, s.h, pt); return [p[0] * k + (w - s.w * k) * ox, p[1] * k + (h - s.h * k) * oy]; };
  }
  for (const li of spots.children) {
    const [x, y] = map(li.dataset.at.split(",").map(Number));
    const tag = li.firstElementChild, off = li.dataset.dir === "right" ? 34 : -10;
    if (!li.dataset.side) li.style.setProperty("--nudge", Math.min(0, w - 10 - x - off - tag.offsetWidth) + "px"); // keep it on screen
    li.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }
}
import("./scene/scene.js").then((m) => { project = m.project; spotBtn.hidden = false; });
spotBtn.addEventListener("click", () => {
  spots.hidden = !spots.hidden;
  spotBtn.setAttribute("aria-pressed", !spots.hidden);
  hero.classList.toggle("labels-on", !spots.hidden);
  placeSpots();
});
onMove(placeSpots);
document.addEventListener("drive:live", placeSpots);
addEventListener("resize", () => requestAnimationFrame(placeSpots));

// ---- the scene, once the page itself is up ----
const still = mode === "still" || (mode !== "force" && (calm.matches || navigator.connection?.saveData));
const start = () => (still ? useStills() : useLive({ force: mode === "force" }).catch((e) => { console.warn(e); useStills(); }));
const later = () => (window.requestIdleCallback ? requestIdleCallback(start, { timeout: 1200 }) : setTimeout(start, 200));
if (document.readyState === "complete") later(); else addEventListener("load", later);
calm.addEventListener("change", () => location.reload());

weather($(".wx"), $("#wx"), setTint);
nowPlaying($(".now"));
