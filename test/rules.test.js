import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDashboard, emptyLossPence, londonDate } from "../src/rules.js";

const TODAY = "2027-01-20";

// Build a small portfolio: each home is { rent, endDate, charges, issues }.
function dashboard(...homes) {
  const data = { properties: [], tenancies: [], charges: [], issues: [] };
  homes.forEach((home, index) => {
    const id = index + 1;
    data.properties.push({ id, address: `Home ${id}`, rent_pence: home.rent ?? 100_000 });
    data.tenancies.push({ id, property_id: id, tenant_name: "T", start_date: "2026-01-01", end_date: home.endDate ?? null });
    for (const c of home.charges ?? []) data.charges.push({ tenancy_id: id, amount_pence: 100_000, paid_date: null, ...c });
    for (const i of home.issues ?? []) {
      data.issues.push({ property_id: id, type: "repair", description: "Tap", status: "reported", quote_pence: null, reported_at: "2027-01-10T09:00:00Z", ...i });
    }
  });
  return buildDashboard(data, TODAY);
}
const order = (d) => d.properties.filter((p) => p.rank).map((p) => p.id);
const home = (d, id = 1) => d.properties.find((p) => p.id === id);

test("rent is fine on the due day and red the day after", () => {
  const dueToday = home(dashboard({ charges: [{ due_date: "2027-01-20" }] }));
  assert.deepEqual([dueToday.pin, dueToday.atStake], ["green", 0]);
  const oneDayLate = home(dashboard({ charges: [{ due_date: "2027-01-19" }] }));
  assert.deepEqual([oneDayLate.pin, oneDayLate.atStake], ["red", 100_000]);
  assert.deepEqual(oneDayLate.reasons, ["Rent 1 day late"]);
});

test("paid rent is not at stake", () => {
  assert.equal(home(dashboard({ charges: [{ due_date: "2027-01-01", paid_date: "2027-01-02" }] })).pin, "green");
});

test("pins: urgent is red, everyday repair and empty are amber, fixed is green", () => {
  assert.equal(home(dashboard({ issues: [{ type: "no_power" }] })).pin, "red");
  assert.equal(home(dashboard({ issues: [{}] })).pin, "amber");
  assert.equal(home(dashboard({ endDate: "2027-01-10" })).pin, "amber");
  assert.equal(home(dashboard({ issues: [{ type: "no_power", status: "fixed" }] })).pin, "green");
});

test("rent lost while empty is monthly rent x 12 / 365 x days", () => {
  assert.equal(emptyLossPence(210_000, 34), 234_740);
  assert.equal(home(dashboard({ rent: 210_000, endDate: "2026-12-17" })).atStake, 234_740);
});

test("money at stake adds unpaid rent, empty days and unfixed quotes", () => {
  const p = home(
    dashboard({
      rent: 36_500,
      endDate: "2027-01-10", // 10 days at £12 a day
      charges: [{ due_date: "2027-01-01", amount_pence: 5_000 }],
      issues: [{ status: "quoted", quote_pence: 700 }, { status: "fixed", quote_pence: 9_900 }],
    }),
  );
  assert.deepEqual(p.stake, { rent: 5_000, empty: 12_000, repairs: 700 });
  assert.equal(p.atStake, 17_700);
});

test("a dead alarm beats an older major repair, which beats any amount of money", () => {
  const d = dashboard(
    { charges: [{ due_date: "2026-10-01", amount_pence: 9_000_000 }] },
    { issues: [{ type: "no_heating", reported_at: "2027-01-02T09:00:00Z" }] },
    { issues: [{ type: "alarm", reported_at: "2027-01-19T09:00:00Z" }] },
  );
  assert.deepEqual(order(d), [3, 2, 1]);
});

test("urgent issues at the same level go oldest first, even if cheaper", () => {
  const d = dashboard(
    { issues: [{ type: "no_power", reported_at: "2027-01-18T09:00:00Z", quote_pence: 90_000, status: "approved" }] },
    { issues: [{ type: "serious_leak", reported_at: "2027-01-15T09:00:00Z" }] },
  );
  assert.deepEqual(order(d), [2, 1]);
});

test("everything else goes by money at stake, and green homes are not listed", () => {
  const d = dashboard(
    { issues: [{}] },
    { charges: [{ due_date: "2027-01-19", amount_pence: 50_000 }] },
    { issues: [{ status: "quoted", quote_pence: 60_000 }] },
    {},
  );
  assert.deepEqual(order(d), [3, 2, 1]);
});

test("totals equal the sum of the properties", () => {
  const d = dashboard({ endDate: "2027-01-10" }, { charges: [{ due_date: "2027-01-19" }] }, { issues: [{ type: "alarm" }] });
  assert.equal(d.totals.atStake, d.properties.reduce((t, p) => t + p.atStake, 0));
  assert.equal(d.totals.urgent, 1);
});

test("today is the London date, including in summer time", () => {
  assert.equal(londonDate("2027-06-30T23:30:00Z"), "2027-07-01");
  assert.equal(londonDate("2027-01-20T23:30:00Z"), "2027-01-20");
});
