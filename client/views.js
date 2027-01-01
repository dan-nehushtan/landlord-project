import { CERTIFICATE_TYPES, ISSUE_TYPES, canApprove, canFix, certificateState, daysBetween, isUrgent, londonDate } from "../src/rules.js";
import { date, days, esc, pounds } from "./format.js";
import { mapView } from "./map.js";

const PIN_LABEL = { red: "Act now", amber: "Needs attention", green: "Nothing to do" };
const STEP_LABEL = { reported: "Reported", quoted: "Waiting for owner", approved: "Approved", fixed: "Fixed" };
const APPROVAL_LABEL = { owner: "approved by the owner", under_limit: "no approval needed, £250 or less", urgent: "no approval needed, urgent" };

const chip = (colour, text) => `<span class="chip is-${colour}">${text}</span>`;
const homeLink = (p) => `<a href="#/property/${p.id}">${esc(p.address)}</a><small>${esc(p.area)}</small>`;
// Every button that changes something is a form. main.js sends it to the server.
const action = (path, label, done, main = false) =>
  `<form data-action="${path}" data-done="${done}"><button class="btn ${main ? "btn-main" : ""}">${label}</button></form>`;

const table = (heads, rows, empty) =>
  rows.length
    ? `<div class="scroll"><table><thead><tr>${heads.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>
       <tbody>${rows.map((cells) => `<tr>${cells.map((c, i) => `<td data-label="${heads[i]}">${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
    : `<p class="empty">${empty}</p>`;
const page = (title, intro, body) => `<div class="page"><h1>${title}</h1><p class="lead">${intro}</p>${body}</div>`;

// ---- Today: the map beside either the list or one open property ----

const DUE_SOON_DAYS = 14;

function totalsView({ totals, cash }) {
  const items = [
    ["Urgent homes", totals.urgent],
    ["At stake now", pounds(totals.atStake)],
    ["Overdue rent", pounds(totals.rent)],
    ["Lost while empty", pounds(totals.empty)],
    ["Repairs to fix", pounds(totals.repairs)],
    ["Money in, last 30 days", pounds(cash.in)],
    ["Money out on repairs, last 30 days", pounds(cash.out)],
  ];
  return `<dl class="totals">${items.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>`;
}

function queueView(properties) {
  const rows = properties.filter((p) => p.rank);
  const fine = properties.length - rows.length;
  return `
    <h1>Deal with first</h1>
    <ol class="queue">${rows
      .map(
        (p) => `
      <li><a href="#/property/${p.id}" data-home="${p.id}">
        <span class="mark is-${p.pin}">${p.rank}</span>
        <span class="what"><strong>${esc(p.address)}</strong>${p.reasons.map((r) => `<span>${esc(r)}</span>`).join("")}</span>
        <span class="money">${p.atStake ? pounds(p.atStake) : "No cost yet"}</span>
      </a></li>`,
      )
      .join("")}</ol>
    <p class="quiet">${rows.length ? "" : "Nothing needs you today. "}${fine} ${fine === 1 ? "home has" : "homes have"} nothing to do.</p>`;
}

function comingUpView({ properties, today }) {
  const rent = properties
    .flatMap((p) => p.charges.map((c) => ({ p, c, inDays: daysBetween(today, c.due_date) })))
    .filter(({ c, inDays }) => !c.paid_date && inDays >= 0 && inDays <= DUE_SOON_DAYS)
    .sort((a, b) => a.inDays - b.inDays);
  const moves = properties.filter((p) => p.moveIn).sort((a, b) => a.moveIn.localeCompare(b.moveIn));
  const when = (n) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${days(n)}`);
  return `<div class="coming">
    <section><h2>Rent due in the next ${DUE_SOON_DAYS} days</h2>
      ${rent.length ? `<ul class="lines">${rent.map(({ p, c, inDays }) => `<li><a href="#/property/${p.id}">${esc(p.address)}</a><span class="quiet">${when(inDays)}</span><span class="money">${pounds(c.amount_pence)}</span></li>`).join("")}</ul>` : `<p class="quiet">No rent is due soon.</p>`}
    </section>
    <section><h2>Move-ins and handovers</h2>
      ${moves.length ? `<ul class="lines">${moves.map((p) => `<li><span><a href="#/property/${p.id}">${esc(p.address)}</a><small>${esc(p.nextTenant)}, ${date(p.moveIn)}</small></span>${p.handoverDone ? chip("green", "Ready") : chip("amber", "Clean and hand over")}</li>`).join("")}</ul>` : `<p class="quiet">Nobody is due to move in.</p>`}
    </section></div>`;
}

function emptyHomeView(p, today) {
  const path = `/api/properties/${p.id}`;
  return `
    ${p.nextTenant ? `<p>${esc(p.nextTenant)} moves in on ${date(p.moveIn)}.</p>` : ""}
    ${p.handoverDone ? `<p class="quiet">Cleaning and handover are done.</p>` : action(`${path}/handover`, "Cleaning and handover done", "Handover recorded")}
    ${p.nextTenant
      ? ""
      : `<form class="inline let" data-action="${path}/let" data-done="Home marked as let">
          <label>New tenant’s name<input name="tenantName" maxlength="80" required autocomplete="off" /></label>
          <label>Move-in date<input name="moveIn" type="date" min="${today}" value="${today}" required /></label>
          <button class="btn btn-main">Mark as let</button></form>`}`;
}

// Parts already in storage that could fix this, so nobody makes a wasted trip.
function sparesView(issue, stock) {
  const spares = stock.filter((s) => s.issue_type === issue.type && s.quantity > 0 && isUrgent(issue));
  return spares.length ? `<p class="quiet">In storage: ${spares.map((s) => `${s.quantity} x ${esc(s.name.toLowerCase())}`).join(", ")}</p>` : "";
}

function issueActions(issue) {
  const path = `/api/issues/${issue.id}`;
  return `<div class="actions">
    ${issue.status === "reported"
      ? `<form data-action="${path}/quote" data-done="Quote saved" class="inline">
          <label>Quote in pounds<input name="quotePounds" type="number" min="0.01" max="100000" step="0.01" inputmode="decimal" required /></label>
          <button class="btn">Save quote</button></form>`
      : ""}
    ${canApprove(issue) ? action(`${path}/approve`, "Owner approved", "Approval recorded", true) : ""}
    ${canFix(issue) ? action(`${path}/fix`, "Mark fixed", "Marked as fixed", true) : ""}
  </div>`;
}

function issueView(issue, stock) {
  const { label } = ISSUE_TYPES[issue.type];
  const steps = [
    `Reported ${date(issue.reported_at)}`,
    issue.quote_pence && `Quoted ${pounds(issue.quote_pence)}`,
    issue.approval_reason && `Approval: ${APPROVAL_LABEL[issue.approval_reason]}`,
    issue.fixed_at && `Fixed ${date(issue.fixed_at)}`,
  ].filter(Boolean);
  const colour = issue.status === "fixed" ? "green" : isUrgent(issue) ? "red" : "amber";
  return `<li class="issue">
    <div class="issue-head"><strong>${isUrgent(issue) ? label : esc(issue.description)}</strong>${chip(colour, STEP_LABEL[issue.status])}</div>
    ${isUrgent(issue) ? `<p>${esc(issue.description)}</p>` : ""}
    ${steps.map((s) => `<p class="quiet">${s}</p>`).join("")}
    ${issue.status === "fixed" ? "" : sparesView(issue, stock) + issueActions(issue)}
  </li>`;
}

function chargeState(charge, today) {
  if (charge.paid_date) return chip("green", `Paid ${date(charge.paid_date)}`);
  const late = daysBetween(charge.due_date, today);
  return late > 0 ? chip("red", `${days(late)} late`) : `Due ${date(charge.due_date)}`;
}

function propertyView(p, today, stock) {
  const open = p.issues.filter((i) => i.status !== "fixed");
  const past = p.issues.filter((i) => i.status === "fixed");
  return `
    <a class="back" href="#/">Back to the list</a>
    <h1>${esc(p.address)}</h1>
    <p class="quiet">${esc(p.area)}</p>
    <p class="status">${chip(p.pin, PIN_LABEL[p.pin])}${p.atStake ? `<strong>${pounds(p.atStake)} at stake</strong>` : ""}</p>
    <dl class="facts">
      <div><dt>Tenant</dt><dd>${p.tenant ? esc(p.tenant) : "None"}</dd></div>
      <div><dt>${p.tenant ? "Since" : "Empty for"}</dt><dd>${p.tenant ? date(p.tenantSince) : days(p.daysEmpty)}</dd></div>
      <div><dt>Monthly rent</dt><dd>${pounds(p.rent_pence)}</dd></div>
    </dl>
    ${p.tenant ? "" : emptyHomeView(p, today)}

    <h2>Rent</h2>
    <ul class="lines">${p.charges
      .map((c) => `<li><span>${pounds(c.amount_pence)} due ${date(c.due_date)}</span>${chargeState(c, today)}
        ${c.paid_date ? "" : action(`/api/charges/${c.id}/paid`, "Mark paid", "Rent marked as paid", c.due_date < today)}</li>`)
      .join("")}</ul>

    <h2>Maintenance</h2>
    ${open.length ? `<ul class="issues">${open.map((i) => issueView(i, stock)).join("")}</ul>` : `<p class="quiet">No open issues.</p>`}
    <details class="report"><summary class="btn">Report an issue</summary>
      <form data-action="/api/properties/${p.id}/issues" data-done="Issue reported">
        <label>Type<select name="type" required><option value="">Choose one</option>
          ${Object.entries(ISSUE_TYPES).map(([key, t]) => `<option value="${key}">${t.label}${t.level ? " (urgent)" : ""}</option>`).join("")}</select></label>
        <label>What is wrong?<input name="description" maxlength="200" required autocomplete="off" /></label>
        <button class="btn btn-main">Report issue</button>
      </form></details>

    <h2>Past issues</h2>
    ${past.length ? `<ul class="issues">${past.map((i) => issueView(i, stock)).join("")}</ul>` : `<p class="quiet">Nothing fixed here yet.</p>`}`;
}

export function todayView(dashboard, openId) {
  const { properties, stock, today } = dashboard;
  const open = properties.find((p) => p.id === openId);
  const side = openId === undefined ? queueView(properties) : open ? propertyView(open, today, stock) : `<p class="empty">That home does not exist. <a href="#/">Back to the list</a></p>`;
  return `${totalsView(dashboard)}<div class="today ${open ? "has-open" : ""}"><div class="left">${mapView(properties, openId)}${comingUpView(dashboard)}</div><section class="side">${side}</section></div>`;
}

// ---- The other tabs: the same facts, grouped by job ----

export function propertiesView({ properties }) {
  const rows = properties.map((p) => [homeLink(p), p.tenant ? esc(p.tenant) : p.nextTenant ? `${esc(p.nextTenant)} from ${date(p.moveIn)}` : `Empty for ${days(p.daysEmpty)}`, pounds(p.rent_pence), chip(p.pin, PIN_LABEL[p.pin]), p.atStake ? pounds(p.atStake) : "None"]);
  return page("Properties", `${properties.length} homes, most pressing first.`, table(["Home", "Tenant", "Monthly rent", "Status", "At stake"], rows, "No homes yet."));
}

export function maintenanceView({ properties, today }) {
  // Properties are already in priority order, so their issues are too.
  const all = properties.flatMap((p) => p.issues.map((issue) => ({ p, issue })));
  const title = (i) => `${isUrgent(i) ? `<strong>${ISSUE_TYPES[i.type].label}</strong>` : ""}<span>${esc(i.description)}</span>`;
  const open = all
    .filter(({ issue }) => issue.status !== "fixed")
    .map(({ p, issue }) => [homeLink(p), title(issue), days(daysBetween(londonDate(issue.reported_at), today)), issue.quote_pence ? pounds(issue.quote_pence) : "None yet", chip(isUrgent(issue) ? "red" : "amber", STEP_LABEL[issue.status]), issueActions(issue)]);
  const fixed = all
    .filter(({ issue }) => issue.status === "fixed")
    .sort((a, b) => b.issue.fixed_at.localeCompare(a.issue.fixed_at))
    .map(({ p, issue }) => [homeLink(p), title(issue), issue.quote_pence ? pounds(issue.quote_pence) : "Not quoted", date(issue.fixed_at)]);
  return page(
    "Maintenance",
    "Urgent issues first. Repairs over £250 wait for the owner unless they are urgent.",
    `${table(["Home", "Issue", "Open for", "Quote", "Step", "Next"], open, "No open issues. Report one from any home.")}
     <h2>Fixed</h2>${table(["Home", "Issue", "Quote", "Fixed on"], fixed, "Nothing fixed yet.")}`,
  );
}

export function rentView({ properties, totals, today }) {
  const all = properties.flatMap((p) => p.charges.map((c) => ({ p, c })));
  const row = ({ p, c }) => [homeLink(p), esc(p.tenant ?? p.nextTenant ?? "No tenant now"), pounds(c.amount_pence), date(c.due_date), chargeState(c, today)];
  const unpaid = all
    .filter(({ c }) => !c.paid_date)
    .sort((a, b) => a.c.due_date.localeCompare(b.c.due_date))
    .map((item) => [...row(item), action(`/api/charges/${item.c.id}/paid`, "Mark paid", "Rent marked as paid", item.c.due_date < today)]);
  const paid = all.filter(({ c }) => c.paid_date).sort((a, b) => b.c.paid_date.localeCompare(a.c.paid_date)).map(row);
  return page(
    "Rent",
    `${pounds(totals.rent)} is overdue. Rent is late from the day after it was due.`,
    `${table(["Home", "Tenant", "Amount", "Due", "Status", "Next"], unpaid, "All rent is paid.")}
     <h2>Paid</h2>${table(["Home", "Tenant", "Amount", "Due", "Status"], paid, "No payments yet.")}`,
  );
}

export function complianceView({ properties, today }) {
  const look = { expired: ["red", "Expired"], due: ["amber", "Due soon"], ok: ["green", "In date"] };
  const all = properties.flatMap((p) => p.certificates.map((c) => ({ p, c }))).sort((a, b) => a.c.expires_on.localeCompare(b.c.expires_on));
  const row = ({ p, c }) => [homeLink(p), CERTIFICATE_TYPES[c.type].label, date(c.expires_on), chip(...look[certificateState(c, today)])];
  const inDate = ({ c }) => certificateState(c, today) === "ok";
  const renew = ({ c }) => action(`/api/certificates/${c.id}/renew`, "Renewed today", "Renewal recorded", true);
  return page(
    "Compliance",
    "Gas certificates last 1 year, electrical 5 and energy 10. Due soon means within 30 days.",
    `${table(["Home", "Certificate", "Expires", "Status", "Next"], all.filter((i) => !inDate(i)).map((i) => [...row(i), renew(i)]), "Every certificate is in date.")}
     <h2>In date</h2>${table(["Home", "Certificate", "Expires", "Status"], all.filter(inDate).map(row), "None in date.")}`,
  );
}

export function inventoryView({ stock }) {
  const low = (s) => s.quantity < s.minimum;
  const state = (s) => (s.quantity === 0 ? chip("red", "None left") : low(s) ? chip("amber", "Buy more") : chip("green", "In stock"));
  const helps = (s) => (ISSUE_TYPES[s.issue_type] ? ISSUE_TYPES[s.issue_type].label : "General");
  const buttons = (s) => `<div class="actions">${s.quantity ? action(`/api/stock/${s.id}/use`, "Use one", "Taken from storage") : ""}${action(`/api/stock/${s.id}/add`, "Add one", "Added to storage")}</div>`;
  const rows = [...stock].sort((a, b) => low(b) - low(a)).map((s) => [`<strong>${esc(s.name)}</strong>`, s.quantity, s.minimum, state(s), helps(s), buttons(s)]);
  return page("Inventory", "Spare parts in your storage area, with anything running low first.", table(["Part", "In storage", "Keep at least", "Status", "Helps with", "Update"], rows, "No parts recorded."));
}
