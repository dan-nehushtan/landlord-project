import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { esc, pounds } from "./format.js";

const $ = (selector) => document.querySelector(selector);
let dashboard = null;

const map = L.map("map", { zoomControl: false }).setView([51.505, -0.1], 11);
L.control.zoom({ position: "bottomleft" }).addTo(map);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 18,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
}).addTo(map);
const pins = L.layerGroup().addTo(map);

async function request(path, options) {
  try {
    const response = await fetch(path, options);
    const body = await response.json();
    if (!response.ok) throw new Error(body.error);
    dashboard = body;
    showMessage("");
    render();
  } catch (error) {
    showMessage(error.message || "Could not reach HouseLet. Please try again.");
  }
}

function showMessage(text) {
  $("#message").textContent = text;
  $("#message").hidden = !text;
}

function renderTotals({ atStake, rent, empty, repairs, urgent }) {
  const items = [
    ["At stake now", pounds(atStake)],
    ["Unpaid rent", pounds(rent)],
    ["Lost while empty", pounds(empty)],
    ["Repairs to fix", pounds(repairs)],
    ["Urgent homes", urgent],
  ];
  $("#totals").innerHTML = items.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("");
}

// Pins carry their place in the list, so colour is never the only signal.
function renderPins(properties) {
  pins.clearLayers();
  for (const p of properties) {
    L.marker([p.lat, p.lng], {
      icon: L.divIcon({
        className: "",
        html: `<span class="pin ${p.pin}"><b>${p.rank ?? "✓"}</b></span>`,
        iconSize: [30, 38],
        iconAnchor: [15, 38],
        tooltipAnchor: [0, -36],
      }),
      alt: `${p.address}: ${p.reasons[0] ?? "nothing to do"}`,
      zIndexOffset: p.rank ? 1000 - p.rank : 0,
    })
      .bindTooltip(
        `<strong>${esc(p.address)}</strong><br>${esc(p.area)}<br>
         ${p.tenant ? `Tenant: ${esc(p.tenant)}` : "No tenant"}<br>Rent: ${pounds(p.rent_pence)} a month<br>
         ${p.reasons.map(esc).join("<br>") || "Nothing to do"}
         ${p.atStake ? `<br><strong>${pounds(p.atStake)} at stake</strong>` : ""}`,
        { direction: "top" },
      )
      .addTo(pins);
  }
}

function renderList(properties) {
  const rows = properties.filter((p) => p.rank);
  const fine = properties.length - rows.length;
  $("#side").innerHTML = `
    <h2>Deal with first</h2>
    <ol class="queue">
      ${rows
        .map(
          (p) => `
        <li class="row ${p.pin}">
          <span class="rank">${p.rank}</span>
          <span class="what">
            <strong>${esc(p.address)}</strong>
            ${p.reasons.map((r, i) => `<span class="${i ? "also" : "reason"}">${esc(r)}</span>`).join("")}
          </span>
          <span class="money">${p.atStake ? pounds(p.atStake) : "No cost yet"}</span>
        </li>`,
        )
        .join("")}
    </ol>
    <p class="note">${rows.length ? "" : "Nothing needs you today. "}${fine} ${fine === 1 ? "home has" : "homes have"} nothing to do.</p>`;
}

function render() {
  renderTotals(dashboard.totals);
  renderPins(dashboard.properties);
  renderList(dashboard.properties);
}

$("#reset").addEventListener("click", () => {
  if (confirm("Put the sample data back to how it started? This affects everyone using the demo.")) {
    request("/api/reset", { method: "POST" });
  }
});

request("/api/dashboard");
