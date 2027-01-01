const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

// Whole pounds stay short (£640), anything else shows its pence (£2,347.40).
export const pounds = (pence) => money.format(pence / 100).replace(/\.00$/, "");

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ENTITIES[c]);
