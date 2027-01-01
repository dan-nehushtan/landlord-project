// A drawn, simplified London: five zones and the river. Homes keep their real
// relative positions, so the map is easy to read without being a street map.
import { esc, pounds } from "./format.js";

const WEST = -0.34,
  EAST = 0.11,
  NORTH = 51.625,
  SOUTH = 51.355;
const x = (lng) => ((lng - WEST) / (EAST - WEST)) * 100;
const y = (lat) => ((NORTH - lat) / (NORTH - SOUTH)) * 100;
const points = (list) => list.map(([lng, lat]) => [x(lng), y(lat)]);

// A curve through the points: each point bends the line towards the next midpoint.
function curve(list) {
  const p = points(list);
  const middle = p.slice(1, -1).map(([px, py], i) => {
    const [nx, ny] = p[i + 2];
    return `Q${px} ${py} ${(px + nx) / 2} ${(py + ny) / 2}`;
  });
  return `M${p[0]} ${middle.join(" ")} L${p.at(-1)}`;
}

// The river and zones run well past the edges, so dragging never shows a blank.
const THAMES = [
  [-0.8, 51.4],
  [-0.35, 51.44],
  [-0.307, 51.457],
  [-0.288, 51.486],
  [-0.25, 51.474],
  [-0.228, 51.487],
  [-0.213, 51.467],
  [-0.185, 51.462],
  [-0.165, 51.482],
  [-0.124, 51.486],
  [-0.121, 51.506],
  [-0.087, 51.509],
  [-0.05, 51.504],
  [-0.033, 51.51],
  [-0.028, 51.49],
  [-0.008, 51.483],
  [0.0, 51.494],
  [0.006, 51.508],
  [0.03, 51.498],
  [0.065, 51.496],
  [0.12, 51.508],
  [0.25, 51.5],
  [0.6, 51.48],
];
const shape = (list) => `M${points(list).join("L")}Z`;
const ZONES = {
  west: [
    [-0.8, 51.669],
    [-0.165, 51.553],
    [-0.165, 51.3],
    [-0.8, 51.3],
  ],
  north: [
    [-0.8, 51.9],
    [0.0205, 51.9],
    [-0.06, 51.562],
    [-0.165, 51.553],
    [-0.8, 51.669],
  ],
  central: [
    [-0.165, 51.553],
    [-0.06, 51.562],
    [-0.068, 51.47],
    [-0.165, 51.47],
  ],
  east: [
    [0.0205, 51.9],
    [0.6, 51.9],
    [0.6, 51.44],
    [-0.068, 51.44],
    [-0.068, 51.47],
    [-0.06, 51.562],
  ],
};
const LABELS = [
  ["North", -0.13, 51.611],
  ["West", -0.25, 51.53],
  ["Central", -0.118, 51.522],
  ["East", 0.056, 51.57],
  ["South", -0.2, 51.405],
];

export function mapView(properties, selectedId) {
  const pins = [...properties].reverse().map((p) => {
    return `
    <a class="pin is-${p.pin} ${p.id === selectedId ? "is-open" : ""}" href="#/property/${p.id}" data-home="${p.id}" draggable="false"
       style="left:${x(p.lng)}%;top:${y(p.lat)}%">
      <span class="mark" aria-hidden="true">${p.rank ?? "✓"}</span>
      <span class="peek">
        <strong>${esc(p.address)}</strong>
        <span>${esc(p.area)}</span>
        <span>${p.tenant ? esc(p.tenant) : "No tenant"}, ${pounds(p.rent_pence)} a month</span>
        ${p.reasons.map((r) => `<span class="why">${esc(r)}</span>`).join("") || `<span class="why">Nothing to do</span>`}
        ${p.atStake ? `<strong>${pounds(p.atStake)} at stake</strong>` : ""}
      </span>
    </a>`;
  });
  return `
  <section class="map" aria-label="Map of homes by zone">
    <div class="world">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      ${Object.entries(ZONES)
        .map(([name, list]) => `<path class="zone zone-${name}" d="${shape(list)}"/>`)
        .join("")}
      <path class="zone zone-south" d="${curve(THAMES)} L209 300 L-102 300Z"/>
      <path class="river" d="${curve(THAMES)}"/>
    </svg>
    ${LABELS.map(([name, lng, lat]) => `<span class="zone-name" aria-hidden="true" style="left:${x(lng)}%;top:${y(lat)}%">${name}</span>`).join("")}
    ${pins.join("")}
    </div>
    <div class="zoom">
      <button type="button" class="btn" data-zoom="1.5" aria-label="Zoom in">+</button>
      <button type="button" class="btn" data-zoom="0.667" aria-label="Zoom out">−</button>
      <button type="button" class="btn" data-zoom="reset">Reset map</button>
    </div>
  </section>`;
}

// ---- Dragging and zooming ----
// The view is kept here so it survives the redraw after each action.
const MAX_ZOOM = 5;
const view = { scale: 1, x: 0, y: 0 };

export function enableMap() {
  const map = document.querySelector(".map");
  if (!map) return;
  const world = map.querySelector(".world");
  const pins = [...map.querySelectorAll(".pin")];

  function apply() {
    const { clientWidth: w, clientHeight: h } = map;
    // Let the map be pulled a little past its edges, but never lost.
    const keep = (offset, size) =>
      Math.min(size * 0.3, Math.max(size - size * view.scale - size * 0.3, offset));
    view.x = keep(view.x, w);
    view.y = keep(view.y, h);
    world.style.width = world.style.height = `${view.scale * 100}%`;
    world.style.transform = `translate(${view.x}px, ${view.y}px)`;
    map.classList.toggle("is-zoomed", view.scale > 1);
    for (const pin of pins) {
      const { px, py } = position(pin);
      pin.querySelector(".peek").classList.toggle("to-left", px > w * 0.55);
      pin.querySelector(".peek").classList.toggle("to-top", py > h * 0.55);
    }
  }
  const position = (pin) => ({
    px: view.x + (parseFloat(pin.style.left) / 100) * map.clientWidth * view.scale,
    py: view.y + (parseFloat(pin.style.top) / 100) * map.clientHeight * view.scale,
  });

  // Zoom while keeping the point (cx, cy) still.
  function zoom(factor, cx = map.clientWidth / 2, cy = map.clientHeight / 2) {
    const scale = Math.min(MAX_ZOOM, Math.max(1, view.scale * factor));
    view.x = cx - ((cx - view.x) * scale) / view.scale;
    view.y = cy - ((cy - view.y) * scale) / view.scale;
    view.scale = scale;
    apply();
  }

  map.querySelector(".zoom").addEventListener("click", (event) => {
    const by = event.target.dataset.zoom;
    if (by === "reset") Object.assign(view, { scale: 1, x: 0, y: 0 });
    if (by) by === "reset" ? apply() : zoom(Number(by));
  });
  // Trackpad pinch and Ctrl + wheel zoom. A plain wheel still scrolls the page.
  map.addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const box = map.getBoundingClientRect();
      zoom(Math.exp(-event.deltaY / 200), event.clientX - box.left, event.clientY - box.top);
    },
    { passive: false },
  );

  let drag = null;
  let dragged = false;
  map.addEventListener("pointerdown", (event) => {
    dragged = false;
    if (event.button !== 0 || event.target.closest(".zoom")) return;
    drag = { startX: event.clientX, startY: event.clientY, x: view.x, y: view.y };
  });
  map.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!dragged && Math.hypot(dx, dy) < 5) return; // a click, not a drag
    if (!dragged) map.setPointerCapture(event.pointerId);
    dragged = true;
    map.classList.add("is-dragging");
    view.x = drag.x + dx;
    view.y = drag.y + dy;
    apply();
  });
  for (const type of ["pointerup", "pointercancel"]) {
    map.addEventListener(type, () => {
      drag = null;
      map.classList.remove("is-dragging");
    });
  }
  // Letting go over a pin after a drag must not open that home.
  map.addEventListener("click", (event) => dragged && event.preventDefault(), true);
  // Keyboard users: bring a focused pin into view.
  map.addEventListener("focusin", (event) => {
    const pin = event.target.closest(".pin");
    if (!pin || drag) return;
    const { px, py } = position(pin);
    if (px > 0 && py > 0 && px < map.clientWidth && py < map.clientHeight) return;
    view.x += map.clientWidth / 2 - px;
    view.y += map.clientHeight / 2 - py;
    apply();
  });
  new ResizeObserver(apply).observe(map);
}
