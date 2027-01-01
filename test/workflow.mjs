// Walks the whole workflow against a running copy of the app.
// It resets the sample data, so run it on a local copy: npm run test:flow
import assert from "node:assert/strict";

const base = process.argv[2] ?? "http://localhost:5173";
async function call(path, body, expected = 200) {
  const response = await fetch(
    base + path,
    body === undefined ? {} : { method: "POST", body: JSON.stringify(body) },
  );
  const data = await response.json();
  assert.equal(response.status, expected, `${path}: ${JSON.stringify(data).slice(0, 200)}`);
  return data;
}
const find = (d, id) => d.properties.find((p) => p.id === id);
const sumsMatch = (d) =>
  assert.equal(
    d.totals.atStake,
    d.properties.reduce((t, p) => t + p.atStake, 0),
  );

let d = await call("/api/reset", {});
assert.deepEqual(
  d.properties.slice(0, 3).map((p) => p.id),
  [15, 2, 11],
  "expired gas certificate, dead alarm, then the oldest major repair",
);

// An everyday repair over £250: report, quote, approve, fix.
d = await call("/api/properties/12/issues", { type: "repair", description: "Broken <b>gate</b>" });
const gate = find(d, 12).issues[0];
assert.equal(find(d, 12).pin, "amber");
await call(`/api/issues/${gate.id}/fix`, {}, 409);
await call(`/api/issues/${gate.id}/approve`, {}, 409);
await call(`/api/issues/${gate.id}/quote`, { quotePence: 0 }, 400);
await call(`/api/issues/${gate.id}/quote`, { quotePence: 12.5 }, 400);
d = await call(`/api/issues/${gate.id}/quote`, { quotePence: 25_001 });
assert.deepEqual([find(d, 12).issues[0].status, find(d, 12).atStake], ["quoted", 25_001]);
sumsMatch(d);
await call(`/api/issues/${gate.id}/fix`, {}, 409);
await call(`/api/issues/${gate.id}/approve`, {});
d = await call(`/api/issues/${gate.id}/fix`, {});
assert.deepEqual([find(d, 12).pin, find(d, 12).atStake], ["green", 0]);
await call(`/api/issues/${gate.id}/fix`, {}, 409);

// An urgent issue goes above all money and can be fixed without a quote.
d = await call("/api/properties/13/issues", { type: "door_lock", description: "Front door will not lock" });
assert.equal(find(d, 13).rank, 5);
d = await call(`/api/issues/${find(d, 13).issues[0].id}/fix`, {});
assert.equal(find(d, 13).pin, "green");

// Rent: two months owed, pay one, then the other, then a double click.
let owed = find(d, 10).charges.filter((c) => !c.paid_date && c.due_date < d.today);
assert.equal(find(d, 10).atStake, 270_000);
d = await call(`/api/charges/${owed[0].id}/paid`, {});
assert.equal(find(d, 10).atStake, 135_000);
d = await call(`/api/charges/${owed[1].id}/paid`, {});
assert.equal(find(d, 10).pin, "green");
await call(`/api/charges/${owed[1].id}/paid`, {}, 409);

// Letting an empty home stops its losses, and only works once.
assert.equal(find(d, 4).rank, 5, "ready to let comes straight after the urgent homes");
await call("/api/properties/4/let", { tenantName: "  ", moveIn: d.today }, 400);
await call("/api/properties/4/let", { tenantName: "Nadia Marsh", moveIn: "2020-01-01" }, 400);
d = await call("/api/properties/4/let", { tenantName: "Nadia Marsh", moveIn: d.today });
assert.deepEqual([find(d, 4).pin, find(d, 4).atStake, find(d, 4).tenant], ["green", 0, "Nadia Marsh"]);
await call("/api/properties/4/let", { tenantName: "Someone Else", moveIn: d.today }, 409);
assert.equal(find(d, 4).charges[0].due_date, d.today, "first rent is due on move-in day");

// The other empty home becomes ready once it is repaired and cleaned.
await call(`/api/issues/${find(d, 9).issues[0].id}/approve`, {});
await call(`/api/issues/${find(d, 9).issues[0].id}/fix`, {});
d = await call("/api/properties/9/handover", {});
assert.equal(find(d, 9).readyToLet, true);
await call("/api/properties/9/handover", {}, 409);

// Stock goes down and up, and never below zero.
const part = (name) => d.stock.find((s) => s.name === name);
const { id: smokeId, quantity } = part("Smoke alarms");
d = await call(`/api/stock/${smokeId}/use`, {});
assert.equal(part("Smoke alarms").quantity, quantity - 1);
await call(`/api/stock/${part("Radiator valves").id}/use`, {}, 409);
d = await call(`/api/stock/${part("Radiator valves").id}/add`, {});
assert.equal(part("Radiator valves").quantity, 1);

// Renewing the expired gas certificate.
const gas = find(d, 15).certificates.find((c) => c.type === "gas");
assert.ok(gas.expires_on < d.today);
d = await call(`/api/certificates/${gas.id}/renew`, {});
assert.ok(find(d, 15).certificates.find((c) => c.type === "gas").expires_on > d.today);

// Undo: every action can be taken back, leaving the dashboard as it was.
d = await call("/api/reset", {});
async function roundTrip(action, body, undo) {
  const before = await call("/api/dashboard");
  const after = await call(action, body);
  assert.notDeepEqual(after, before, `${action} should change something`);
  const undone = await call(typeof undo === "function" ? undo(after) : undo, {});
  const ignoreIds = (data) =>
    JSON.parse(JSON.stringify(data, (key, value) => (key === "id" ? undefined : value)));
  assert.deepEqual(ignoreIds(undone), ignoreIds(before), `${action} should undo cleanly`);
}
const lateCharge = find(d, 3).charges.find((c) => !c.paid_date && c.due_date < d.today).id;
const leak = find(d, 11).issues[0].id;
const unsigned = find(d, 13).documents.find((x) => !x.signed_on).id;
const spare = d.stock[0].id;
await roundTrip(`/api/charges/${lateCharge}/paid`, {}, `/api/charges/${lateCharge}/undo`);
await roundTrip(`/api/issues/${leak}/fix`, {}, `/api/issues/${leak}/undo`);
await roundTrip(
  `/api/issues/${find(d, 6).issues[0].id}/approve`,
  {},
  `/api/issues/${find(d, 6).issues[0].id}/undo`,
);
await roundTrip(
  `/api/issues/${find(d, 7).issues[0].id}/quote`,
  { quotePence: 30_000 },
  `/api/issues/${find(d, 7).issues[0].id}/undo`,
);
await roundTrip(
  "/api/properties/12/issues",
  { type: "other", customLabel: "Gas smell", customLevel: "1", description: "By the meter" },
  (x) => `/api/issues/${find(x, 12).issues[0].id}/undo`,
);
await roundTrip(
  "/api/properties/4/let",
  { tenantName: "Nadia Marsh", moveIn: d.today },
  "/api/properties/4/let/undo",
);
await roundTrip("/api/properties/9/handover", {}, "/api/properties/9/handover/undo");
const gasId = find(d, 15).certificates.find((c) => c.type === "gas").id;
await roundTrip(`/api/certificates/${gasId}/renew`, {}, `/api/certificates/${gasId}/undo`);
await roundTrip(`/api/documents/${unsigned}/sign`, {}, `/api/documents/${unsigned}/undo`);
await roundTrip(
  "/api/properties/13/documents",
  { name: "Pet agreement" },
  (x) => `/api/documents/${find(x, 13).documents.at(-1).id}/remove`,
);
await roundTrip(`/api/stock/${spare}/use`, {}, `/api/stock/${spare}/add`);
await roundTrip(
  "/api/stock",
  { name: "Door handles", quantity: "3", minimum: "1" },
  (x) => `/api/stock/${x.stock.find((s) => s.name === "Door handles").id}/remove`,
);
await call("/api/properties/12/let/undo", {}, 409);
await call("/api/properties/4/documents", { name: "No tenant here" }, 409);
await call("/api/properties/12/issues", { type: "other", description: "No name given" }, 400);
await call("/api/stock", { name: "Bad", quantity: "-1", minimum: "1" }, 400);
await call("/api/stock", { name: "Bad", quantity: "", minimum: "1" }, 400);
d = await call("/api/dashboard");

await call("/api/properties/999/issues", { type: "repair", description: "x" }, 404);
await call("/api/properties/1/issues", { type: "constructor", description: "x" }, 400);
await call("/api/nothing", {}, 404);

// A refresh shows exactly what the last action returned.
sumsMatch(d);
assert.deepEqual(await call("/api/dashboard"), d);
d = await call("/api/reset", {});
assert.equal(d.totals.urgent, 4);
console.log("Workflow passed");
