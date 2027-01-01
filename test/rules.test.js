import assert from "node:assert/strict";
import { test } from "node:test";
import { morningSummary } from "../src/ask.js";
import {
  afterQuote,
  buildDashboard,
  canApprove,
  canFix,
  certificateState,
  emptyLossPence,
  londonDate,
  previousStep,
  renewedUntil,
} from "../src/rules.js";

const TODAY = "2027-01-20";

// Build a small portfolio: each home is { rent, endDate, charges, issues }.
function dashboard(...homes) {
  const data = { properties: [], tenancies: [], charges: [], issues: [], certificates: [] };
  homes.forEach((home, index) => {
    const id = index + 1;
    data.properties.push({ id, address: `Home ${id}`, rent_pence: home.rent ?? 100_000 });
    data.tenancies.push({
      id,
      property_id: id,
      tenant_name: "T",
      start_date: "2026-01-01",
      end_date: home.endDate ?? null,
      handover_done_on: home.ready ? "2027-01-12" : null,
    });
    if (home.moveIn)
      data.tenancies.push({
        id: 100 + id,
        property_id: id,
        tenant_name: "New",
        start_date: home.moveIn,
        end_date: null,
      });
    for (const c of home.certificates ?? []) data.certificates.push({ property_id: id, type: "gas", ...c });
    for (const c of home.charges ?? [])
      data.charges.push({ tenancy_id: id, amount_pence: 100_000, paid_date: null, ...c });
    for (const i of home.issues ?? []) {
      data.issues.push({
        property_id: id,
        type: "repair",
        description: "Tap",
        status: "reported",
        quote_pence: null,
        reported_at: "2027-01-10T09:00:00Z",
        ...i,
      });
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
  assert.equal(
    home(dashboard({ charges: [{ due_date: "2027-01-01", paid_date: "2027-01-02" }] })).pin,
    "green",
  );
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
      issues: [
        { status: "quoted", quote_pence: 700 },
        { status: "fixed", quote_pence: 9_900 },
      ],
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
    {
      issues: [
        { type: "no_power", reported_at: "2027-01-18T09:00:00Z", quote_pence: 90_000, status: "approved" },
      ],
    },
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
  const d = dashboard(
    { endDate: "2027-01-10" },
    { charges: [{ due_date: "2027-01-19" }] },
    { issues: [{ type: "alarm" }] },
  );
  assert.equal(
    d.totals.atStake,
    d.properties.reduce((t, p) => t + p.atStake, 0),
  );
  assert.equal(d.totals.urgent, 1);
});

test("today is the London date, including in summer time", () => {
  assert.equal(londonDate("2027-06-30T23:30:00Z"), "2027-07-01");
  assert.equal(londonDate("2027-01-20T23:30:00Z"), "2027-01-20");
});

test("only everyday repairs over £250 wait for the owner", () => {
  const repair = { type: "repair", status: "reported" };
  assert.deepEqual(afterQuote(repair, 25_000), { status: "approved", approval_reason: "under_limit" });
  assert.deepEqual(afterQuote(repair, 25_001), { status: "quoted", approval_reason: null });
  assert.deepEqual(afterQuote({ type: "no_heating" }, 90_000), {
    status: "approved",
    approval_reason: "urgent",
  });
});

test("work cannot be marked fixed before approval, unless urgent", () => {
  const can = (type, status) => canFix({ type, status });
  assert.deepEqual(
    ["reported", "quoted", "approved", "fixed"].map((s) => can("repair", s)),
    [false, false, true, false],
  );
  assert.deepEqual(
    ["reported", "approved", "fixed"].map((s) => can("no_power", s)),
    [true, true, false],
  );
  assert.equal(canApprove({ status: "reported" }), false);
});

test("certificates: last day is still valid, then expired; due soon is 30 days", () => {
  const state = (expires_on) => certificateState({ expires_on }, TODAY);
  assert.deepEqual(["2027-01-19", "2027-01-20", "2027-02-19", "2027-02-20"].map(state), [
    "expired",
    "due",
    "due",
    "ok",
  ]);
  assert.equal(renewedUntil("gas", TODAY), "2028-01-20");
});

test("a home that is ready to let ranks above any late rent, but below urgent repairs", () => {
  const d = dashboard(
    { charges: [{ due_date: "2026-11-01", amount_pence: 900_000 }] },
    { endDate: "2027-01-10", ready: true },
    { issues: [{ type: "no_power" }] },
  );
  assert.deepEqual(order(d), [3, 2, 1]);
  assert.equal(home(d, 2).pin, "red");
});

test("an empty home only jumps up once it is clean, repaired and has nobody lined up", () => {
  const empty = (extra) => home(dashboard({ endDate: "2027-01-10", ready: true, ...extra })).readyToLet;
  assert.equal(empty({}), true);
  assert.equal(empty({ ready: false }), false);
  assert.equal(empty({ issues: [{}] }), false);
  assert.equal(empty({ moveIn: "2027-01-25" }), false);
});

test("a home stays empty, and keeps losing rent, until the move-in day", () => {
  const before = home(dashboard({ rent: 36_500, endDate: "2027-01-10", moveIn: "2027-01-21" }));
  assert.deepEqual(
    [before.tenant, before.nextTenant, before.pin, before.atStake],
    [null, "New", "amber", 12_000],
  );
  const onTheDay = home(dashboard({ rent: 36_500, endDate: "2027-01-10", moveIn: "2027-01-20" }));
  assert.deepEqual([onTheDay.tenant, onTheDay.pin, onTheDay.atStake], ["New", "green", 0]);
});

test("money in and out cover the last 30 days only", () => {
  const d = dashboard({
    charges: [
      { due_date: "2027-01-01", paid_date: "2027-01-02" },
      { due_date: "2026-12-01", paid_date: "2026-12-01" },
    ],
    issues: [
      { status: "fixed", quote_pence: 4_000, fixed_at: "2027-01-15T10:00:00Z" },
      { status: "fixed", quote_pence: 9_000, fixed_at: "2026-11-15T10:00:00Z" },
    ],
  });
  assert.deepEqual(d.cash, { in: 100_000, out: 4_000 });
});

test("an issue the manager names follows the level they give it", () => {
  const d = dashboard(
    { issues: [{ type: "no_power" }] },
    { issues: [{ type: "other", custom_label: "Gas smell", custom_level: 1 }] },
    { issues: [{ type: "other", custom_label: "Wasp nest", custom_level: null }] },
  );
  assert.deepEqual(order(d), [2, 1, 3]);
  assert.match(home(d, 2).reasons[0], /^Gas smell, reported/);
  assert.deepEqual([home(d, 3).pin, home(d, 3).reasons], ["amber", ["Wasp nest: needs a quote"]]);
});

test("undo goes back exactly one step", () => {
  const back = (issue) => previousStep({ quote_pence: null, approval_reason: null, ...issue });
  assert.equal(back({ status: "reported" }), null);
  assert.equal(back({ status: "fixed" }).status, "reported");
  assert.equal(back({ status: "fixed", quote_pence: 9, approval_reason: "owner" }).status, "approved");
  const unapproved = back({ status: "approved", quote_pence: 30_000, approval_reason: "owner" });
  assert.deepEqual(
    [unapproved.status, unapproved.quote_pence, unapproved.approval_reason],
    ["quoted", 30_000, null],
  );
  const unquoted = back({ status: "approved", quote_pence: 100, approval_reason: "under_limit" });
  assert.deepEqual([unquoted.status, unquoted.quote_pence], ["reported", null]);
});

test("an expired certificate jumps the list, turns the pin red and blocks letting", () => {
  const d = dashboard(
    { issues: [{ type: "no_heating", reported_at: "2026-12-01T09:00:00Z" }] },
    { certificates: [{ expires_on: "2027-01-19" }] },
    { certificates: [{ expires_on: "2027-01-20" }] },
    { endDate: "2027-01-10", ready: true, certificates: [{ expires_on: "2027-01-18" }] },
  );
  assert.deepEqual(order(d), [4, 2, 1]);
  assert.deepEqual(
    [home(d, 2).pin, home(d, 2).reasons],
    ["red", ["Gas safety certificate expired 1 day ago"]],
  );
  assert.equal(home(d, 3).pin, "green");
  assert.equal(home(d, 4).readyToLet, false);
});

test("the morning summary lists only what the rules found", () => {
  const text = morningSummary(
    dashboard(
      { charges: [{ due_date: "2027-01-11" }, { due_date: "2027-01-27" }] },
      { charges: [{ due_date: "2027-01-28" }] },
      { issues: [{ type: "no_power" }] },
    ),
  );
  assert.match(text, /2 of 3 homes need you, 1 urgently/);
  assert.match(text, /1\. Home 3: No power/);
  assert.match(text, /Overdue rent\nHome 1: £1,000, 9 days late/);
  assert.match(text, /next 7 days\nHome 1: £1,000, due in 7 days/);
  assert.doesNotMatch(text, /Home 2/);
});
