// Bends whatever is behind the dashboard at its edges, like a thick piece of glass.
// Only Chromium can run an SVG filter on a backdrop. Other browsers keep the plain blur.
export function lens(el) {
  if (!navigator.userAgentData?.brands?.some((b) => b.brand === "Chromium") || innerWidth < 700 || matchMedia("(prefers-reduced-transparency: reduce)").matches) return;
  const NS = "http://www.w3.org/2000/svg", mk = (n, a, kids = []) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e; };
  const img = mk("feImage", { result: "map", x: 0, y: 0, preserveAspectRatio: "none" });
  const filter = mk("filter", { id: "lens", x: 0, y: 0, width: "100%", height: "100%", filterUnits: "objectBoundingBox", primitiveUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB" }, [
    img, mk("feDisplacementMap", { in: "SourceGraphic", in2: "map", scale: 46, xChannelSelector: "R", yChannelSelector: "G" }),
  ]);
  const svg = mk("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute" }, [filter]);
  document.body.append(svg);
  const draw = () => {
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight), r = h / 2, rim = 17;
    if (!w || !h) return;
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d"), d = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      // distance in from the edge of the pill, and which way that edge faces
      const cx = Math.min(Math.max(x + 0.5, r), w - r), dx = x + 0.5 - cx, dy = y + 0.5 - r, l = Math.hypot(dx, dy) || 1;
      const k = Math.max(0, 1 - Math.max(0, r - l) / rim) ** 2, i = (y * w + x) * 4;
      d.data[i] = 128 - (dx / l) * k * 127; d.data[i + 1] = 128 - (dy / l) * k * 127; d.data[i + 2] = 128; d.data[i + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    img.setAttribute("href", c.toDataURL()); img.setAttribute("width", w); img.setAttribute("height", h);
  };
  new ResizeObserver(draw).observe(el);
  draw();
  document.documentElement.classList.add("lens");
}
