// A drawn, simplified London: five zones and the river. Homes keep their real
// relative positions, so the map is easy to read without being a street map.
import { esc, pounds } from "./format.js";

const WEST = -0.34, EAST = 0.11, NORTH = 51.625, SOUTH = 51.355;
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

const THAMES = [
  [-0.35, 51.44], [-0.307, 51.457], [-0.288, 51.486], [-0.25, 51.474], [-0.228, 51.487], [-0.213, 51.467], [-0.185, 51.462],
  [-0.165, 51.482], [-0.124, 51.486], [-0.121, 51.506], [-0.087, 51.509], [-0.05, 51.504], [-0.033, 51.51], [-0.028, 51.49],
  [-0.008, 51.483], [0.0, 51.494], [0.006, 51.508], [0.03, 51.498], [0.065, 51.496], [0.12, 51.508],
];
const shape = (list) => `M${points(list).join("L")}Z`;
const ZONES = {
  west: [[-0.34, 51.585], [-0.165, 51.553], [-0.165, 51.44], [-0.34, 51.44]],
  north: [[-0.34, 51.625], [-0.045, 51.625], [-0.06, 51.562], [-0.165, 51.553], [-0.34, 51.585]],
  central: [[-0.165, 51.553], [-0.06, 51.562], [-0.068, 51.47], [-0.165, 51.47]],
  east: [[-0.045, 51.625], [0.11, 51.625], [0.11, 51.47], [-0.068, 51.47], [-0.06, 51.562]],
};
const LABELS = [["North", -0.13, 51.611], ["West", -0.25, 51.53], ["Central", -0.118, 51.522], ["East", 0.056, 51.57], ["South", -0.2, 51.405]];

export function mapView(properties, selectedId) {
  const pins = [...properties].reverse().map((p) => {
    const side = `${x(p.lng) > 55 ? "to-left" : ""} ${y(p.lat) > 55 ? "to-top" : ""}`;
    return `
    <a class="pin is-${p.pin} ${p.id === selectedId ? "is-open" : ""}" href="#/property/${p.id}" data-home="${p.id}"
       style="left:${x(p.lng)}%;top:${y(p.lat)}%">
      <span class="mark" aria-hidden="true">${p.rank ?? "✓"}</span>
      <span class="peek ${side}">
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
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      ${Object.entries(ZONES).map(([name, list]) => `<path class="zone zone-${name}" d="${shape(list)}"/>`).join("")}
      <path class="zone zone-south" d="${curve(THAMES)} L100 100 L0 100Z"/>
      <path class="river" d="${curve(THAMES)}"/>
    </svg>
    ${LABELS.map(([name, lng, lat]) => `<span class="zone-name" aria-hidden="true" style="left:${x(lng)}%;top:${y(lat)}%">${name}</span>`).join("")}
    ${pins.join("")}
  </section>`;
}
