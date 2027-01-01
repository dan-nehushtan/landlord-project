const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Europe/London",
});

// Whole pounds stay short (£640), anything else shows its pence (£2,347.40).
export const pounds = (pence) => money.format(pence / 100).replace(/\.00$/, "");
export const date = (value) => day.format(new Date(value));
export const days = (n) => `${n} day${n === 1 ? "" : "s"}`;

// Visitors can type descriptions and names, so everything shown is escaped.
const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ENTITIES[c]);
