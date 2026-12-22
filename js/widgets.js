// The two live widgets on the dashboard. Each one stays hidden unless it has something real to show.
const make = (tag, text, cls) => { const el = document.createElement(tag); if (text != null) el.textContent = text; if (cls) el.className = cls; return el; };
const get = async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(9000) }); if (!r.ok) throw new Error(r.status); return r.status === 204 ? null : r.json(); };

// ---- Milwaukee weather, straight from the National Weather Service ----
const COVER = { CLR: 0, SKC: 0, FEW: 0.15, SCT: 0.4, BKN: 0.75, OVC: 1, VV: 1 };
const DIRS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];

export async function weather(chip, panel, setTint) {
  try {
    const list = (await get("https://api.weather.gov/stations/KMKE/observations?limit=14")).features.map((f) => f.properties).filter((p) => Date.now() - Date.parse(p.timestamp) < 2 * 36e5);
    // The reports that come every few minutes leave fields blank, so take the newest filled-in value of each.
    const newest = (fn) => { for (const p of list) { const v = fn(p); if (v != null && v !== "") return v; } return null; };
    const temp = newest((p) => p.temperature?.value), at = newest((p) => p.temperature?.value != null && p.timestamp || null);
    if (temp == null) return;
    const f = Math.round(temp * 1.8 + 32);
    const cover = newest((p) => p.cloudLayers?.length ? Math.max(...p.cloudLayers.map((l) => COVER[l.amount] ?? 0)) : null);
    const sky = newest((p) => p.textDescription) || (cover == null ? "" : cover >= 1 ? "Cloudy" : cover >= 0.75 ? "Mostly cloudy" : cover >= 0.4 ? "Partly cloudy" : cover > 0 ? "Mostly clear" : "Clear");
    if (cover != null) setTint({ cloud: cover, cool: temp < 0 ? 1 : temp < 10 ? 0.5 : 0 });

    chip.querySelector(".wx-temp").textContent = `${f}°`;
    chip.querySelector(".wx-text").textContent = "Milwaukee";

    const dl = make("dl"), row = (k, v) => dl.append(make("dt", k), make("dd", v));
    const wind = newest((p) => (p.windSpeed?.value == null ? null : p)), dew = newest((p) => p.dewpoint?.value), mph = wind && Math.round(wind.windSpeed.value * 0.621371);
    if (mph != null) row("Wind", mph === 0 ? "Calm" : `${mph} mph${wind.windDirection?.value == null ? "" : " from the " + DIRS[Math.round(wind.windDirection.value / 45) % 8]}`);
    if (dew != null) row("Dew point", `${Math.round(dew * 1.8 + 32)}°`);
    row("Reported", new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }) + " Central");
    const src = make("p", null, "src"), a = make("a", "National Weather Service");
    a.href = "https://www.weather.gov/mkx/";
    src.append("From the ", a, ", station KMKE.", cover == null ? "" : " The sky in this scene is tinted to match.");
    panel.replaceChildren(make("h2", "Milwaukee right now"), make("p", `${f}°`, "big"), ...(sky ? [make("p", sky)] : []), dl, src);
    chip.hidden = false;

    const n = (await get("https://api.weather.gov/alerts/active/count")).areas?.WI ?? 0;
    row("Wisconsin alerts", n ? `${n} active` : "None active");
  } catch { /* No weather, no widget. The sky keeps its normal colors. */ }
}

// ---- what Charlie is playing (see api/now-playing.mjs) ----
export async function nowPlaying(link) {
  async function check() {
    let d;
    try { d = await get("/api/now-playing"); } catch { return; }
    if (!d) return; // not set up yet, so don't keep asking
    link.hidden = !d.title;
    if (d.title) {
      link.querySelector("small").textContent = d.kind === "music" ? `Listening to ${d.by || "music"}` : "Playing now";
      link.querySelector("strong").textContent = d.title;
      const img = link.querySelector("img");
      img.hidden = !d.art; if (d.art) img.src = d.art;
      if (d.url) link.href = d.url; else link.removeAttribute("href");
    }
    setTimeout(function again() { if (document.hidden) document.addEventListener("visibilitychange", check, { once: true }); else check(); }, 45000);
  }
  check();
}
