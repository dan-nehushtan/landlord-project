import {
  CERTIFICATE_TYPES,
  ISSUE_TYPES,
  canApprove,
  canFix,
  certificateState,
  daysBetween,
  isUrgent,
  labelOf,
  londonDate,
} from "../src/rules.js";
import { date, days, esc, pounds } from "./format.js";
import { mapView } from "./map.js";

const PIN_LABEL = { red: "Act now", amber: "Needs attention", green: "Nothing to do" };
const STEP_LABEL = {
  reported: "Reported",
  quoted: "Waiting for owner",
  approved: "Approved",
  fixed: "Fixed",
};
const APPROVAL_LABEL = {
  owner: "approved by the owner",
  under_limit: "no approval needed, £250 or less",
  urgent: "no approval needed, urgent",
};

const chip = (colour, text) => `<span class="chip is-${colour}">${text}</span>`;
// Tables open the home's own page. The map and the Today list open it beside the map.
const homeLink = (p) =>
  `<a href="#/properties/${p.id}">${esc(p.address)}</a><small>${esc(p.area)}</small>`;
// Every button that changes something is a form. main.js sends it to the server.
const action = (path, label, done, { main = false, quiet = false, undo = "", ask = "" } = {}) =>
  `<form data-action="${path}" data-done="${done}" ${undo && `data-undo="${undo}"`} ${ask && `data-confirm="${ask}"`}>
    <button class="${quiet ? "link" : `btn ${main ? "btn-main" : ""}`}">${label}</button></form>`;
const payButton = (c, today) =>
  c.paid_date
    ? action(`/api/charges/${c.id}/undo`, "Mark unpaid", "Rent marked as unpaid", { quiet: true })
    : action(`/api/charges/${c.id}/paid`, "Mark paid", "Rent marked as paid", {
        main: c.due_date < today,
        undo: `/api/charges/${c.id}/undo`,
      });

// Forms that can add to any home ask which one first. Inside a home they do not.
const homePicker = (properties) =>
  `<label>Home<select name="home" required><option value="">Choose one</option>${properties.map((p) => `<option value="${p.id}">${esc(p.address)}</option>`).join("")}</select></label>`;

function issueForm(homeId, picker = "") {
  return `<form class="stack" data-action="/api/properties/${homeId}/issues" data-done="Issue reported">
    ${picker}
    <label>Type<select name="type" required><option value="">Choose one</option>
      ${Object.entries(ISSUE_TYPES)
        .map(
          ([key, t]) =>
            `<option value="${key}">${key === "other" ? "Something else, I will name it" : t.label}${t.level ? " (urgent)" : ""}</option>`,
        )
        .join("")}</select></label>
    <label class="custom">Name of the issue<input name="customLabel" maxlength="60" autocomplete="off" /></label>
    <label class="custom">How urgent is it?<select name="customLevel"><option value="">Everyday repair</option><option value="2">Major repair</option><option value="1">Cannot wait</option></select></label>
    <label>What is wrong?<input name="description" maxlength="200" required autocomplete="off" /></label>
    <button class="btn btn-main">Report issue</button></form>`;
}

const documentForm = (
  homeId,
  picker = "",
) => `<form class="stack" data-action="/api/properties/${homeId}/documents" data-done="Document added">
    ${picker}<label>Name of the document<input name="name" maxlength="80" required autocomplete="off" /></label>
    <button class="btn btn-main">Add document</button></form>`;

const documentButtons = (d) =>
  d.signed_on
    ? action(`/api/documents/${d.id}/undo`, "Mark unsigned", "Marked as unsigned", { quiet: true })
    : `<div class="actions">${action(`/api/documents/${d.id}/sign`, "Mark signed", "Marked as signed", { undo: `/api/documents/${d.id}/undo` })}
       ${action(`/api/documents/${d.id}/remove`, "Remove", "Document removed", { quiet: true, ask: "Remove this document?" })}</div>`;

const CERTIFICATE_LOOK = {
  expired: ["red", "Expired"],
  due: ["amber", "Due soon"],
  ok: ["green", "In date"],
};
const certificateButton = (c, today) =>
  c.previous_expires_on
    ? action(`/api/certificates/${c.id}/undo`, "Undo renewal", "Renewal undone", { quiet: true })
    : certificateState(c, today) === "ok"
      ? ""
      : action(`/api/certificates/${c.id}/renew`, "Renewed today", "Renewal recorded", {
          main: true,
          undo: `/api/certificates/${c.id}/undo`,
        });

const table = (heads, rows, empty) =>
  rows.length
    ? `<div class="scroll"><table><thead><tr>${heads.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>
       <tbody>${rows.map((cells) => `<tr>${cells.map((c, i) => `<td data-label="${heads[i]}">${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
    : `<p class="empty">${empty}</p>`;
const page = (title, intro, body) =>
  `<div class="page"><h1>${title}</h1><p class="lead">${intro}</p>${body}</div>`;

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
    ${p.handoverDone ? `<div class="actions"><p class="quiet">Cleaning and handover are done.</p>${action(`${path}/handover/undo`, "Undo", "Handover marked as not done", { quiet: true })}</div>` : action(`${path}/handover`, "Cleaning and handover done", "Handover recorded", { undo: `${path}/handover/undo` })}
    ${
      p.nextTenant
        ? ""
        : `<form class="inline let" data-action="${path}/let" data-done="Home marked as let" data-undo="${path}/let/undo">
          <label>New tenant’s name<input name="tenantName" maxlength="80" required autocomplete="off" /></label>
          <label>Move-in date<input name="moveIn" type="date" min="${today}" value="${today}" required /></label>
          <button class="btn btn-main">Mark as let</button></form>`
    }`;
}

// Parts already in storage that could fix this, so nobody makes a wasted trip.
function sparesView(issue, stock) {
  const spares = stock.filter((s) => s.issue_type === issue.type && s.quantity > 0 && isUrgent(issue));
  return spares.length
    ? `<p class="quiet">In storage: ${spares.map((s) => `${s.quantity} x ${esc(s.name.toLowerCase())}`).join(", ")}</p>`
    : "";
}

// Every step can be taken back. Undoing the first step removes the issue.
const UNDO_LABEL = { quoted: "Undo quote", approved: "Undo approval", fixed: "Mark not fixed" };
function undoIssue(issue) {
  const path = `/api/issues/${issue.id}/undo`;
  if (issue.status === "reported")
    return action(path, "Remove", "Issue removed", { quiet: true, ask: "Remove this issue?" });
  const label =
    issue.status === "approved" && issue.approval_reason !== "owner"
      ? "Undo quote"
      : UNDO_LABEL[issue.status];
  return action(path, label, "Gone back one step", { quiet: true });
}

function issueActions(issue) {
  const path = `/api/issues/${issue.id}`;
  return `<div class="actions">
    ${
      issue.status === "reported"
        ? `<form data-action="${path}/quote" data-done="Quote saved" data-undo="${path}/undo" class="inline">
          <label>Quote in pounds<input name="quotePounds" type="number" min="0.01" max="100000" step="0.01" inputmode="decimal" required /></label>
          <button class="btn">Save quote</button></form>`
        : ""
    }
    ${canApprove(issue) ? action(`${path}/approve`, "Owner approved", "Approval recorded", { main: true, undo: `${path}/undo` }) : ""}
    ${canFix(issue) ? action(`${path}/fix`, "Mark fixed", "Marked as fixed", { main: true, undo: `${path}/undo` }) : ""}
    ${undoIssue(issue)}
  </div>`;
}

function issueView(issue, stock) {
  const named = isUrgent(issue) || issue.custom_label;
  const steps = [
    `Reported ${date(issue.reported_at)}`,
    issue.quote_pence && `Quoted ${pounds(issue.quote_pence)}`,
    issue.approval_reason && `Approval: ${APPROVAL_LABEL[issue.approval_reason]}`,
    issue.fixed_at && `Fixed ${date(issue.fixed_at)}`,
  ].filter(Boolean);
  const colour = issue.status === "fixed" ? "green" : isUrgent(issue) ? "red" : "amber";
  return `<li class="issue">
    <div class="issue-head"><strong>${esc(named ? labelOf(issue) : issue.description)}</strong>${chip(colour, STEP_LABEL[issue.status])}</div>
    ${named ? `<p>${esc(issue.description)}</p>` : ""}
    ${steps.map((s) => `<p class="quiet">${s}</p>`).join("")}
    ${issue.status === "fixed" ? undoIssue(issue) : sparesView(issue, stock) + issueActions(issue)}
  </li>`;
}

function chargeState(charge, today) {
  if (charge.paid_date) return chip("green", `Paid ${date(charge.paid_date)}`);
  const late = daysBetween(charge.due_date, today);
  return late > 0 ? chip("red", `${days(late)} late`) : "Not due yet";
}

function propertyView(p, { today, stock }, back) {
  const open = p.issues.filter((i) => i.status !== "fixed");
  const past = p.issues.filter((i) => i.status === "fixed");
  return `
    ${back}
    <h1>${esc(p.address)}</h1>
    <p class="quiet">${esc(p.area)}</p>
    <p class="status">${chip(p.pin, PIN_LABEL[p.pin])}${p.atStake ? `<strong>${pounds(p.atStake)} at stake</strong>` : ""}</p>
    <dl class="facts">
      <div><dt>Tenant</dt><dd>${p.tenant ? esc(p.tenant) : "None"}</dd></div>
      <div><dt>${p.tenant ? "Since" : "Empty for"}</dt><dd>${p.tenant ? date(p.tenantSince) : days(p.daysEmpty)}</dd></div>
      <div><dt>Monthly rent</dt><dd>${pounds(p.rent_pence)}</dd></div>
    </dl>
    ${p.tenant ? "" : emptyHomeView(p, today)}
    ${p.canUndoLet ? action(`/api/properties/${p.id}/let/undo`, "Undo letting", "Letting undone", { quiet: true, ask: "Undo this letting? The new tenant, their first rent and their documents will be removed." }) : ""}

    <div class="columns"><div>
    <h2>Rent</h2>
    <ul class="lines">${p.charges
      .map(
        (c) => `<li><span>${pounds(c.amount_pence)} due ${date(c.due_date)}</span>${chargeState(c, today)}
        ${payButton(c, today)}</li>`,
      )
      .join("")}</ul>

    <h2>Maintenance</h2>
    ${open.length ? `<ul class="issues">${open.map((i) => issueView(i, stock)).join("")}</ul>` : `<p class="quiet">No open issues.</p>`}
    <details class="report"><summary class="btn">Report an issue</summary>
      ${issueForm(p.id)}</details>
    </div><div>
    <h2>Compliance</h2>
    <ul class="lines">${p.certificates
      .map(
        (c) =>
          `<li><span>${CERTIFICATE_TYPES[c.type].label}<small>Expires ${date(c.expires_on)}</small></span>${chip(...CERTIFICATE_LOOK[certificateState(c, today)])}${certificateButton(c, today)}</li>`,
      )
      .join("")}</ul>

    <h2>Documents to sign</h2>
    ${
      p.documents.length
        ? `<ul class="lines">${p.documents.map((d) => `<li><span>${esc(d.name)}</span>${d.signed_on ? chip("green", `Signed ${date(d.signed_on)}`) : chip("amber", "Not signed")}${documentButtons(d)}</li>`).join("")}</ul>`
        : `<p class="quiet">${p.tenant || p.nextTenant ? "No documents yet." : "These appear once the home is let."}</p>`
    }
    ${p.tenant || p.nextTenant ? `<details class="report"><summary class="btn">Add a document</summary>${documentForm(p.id)}</details>` : ""}

    <h2>Past issues</h2>
    ${past.length ? `<ul class="issues">${past.map((i) => issueView(i, stock)).join("")}</ul>` : `<p class="quiet">Nothing fixed here yet.</p>`}
    </div></div>`;
}

export function todayView(dashboard, openId) {
  const { properties } = dashboard;
  const open = properties.find((p) => p.id === openId);
  const side =
    openId === undefined
      ? queueView(properties)
      : open
        ? propertyView(open, dashboard, `<a class="back" href="#/">Back to the list</a>`)
        : `<p class="empty">That home does not exist. <a href="#/">Back to the list</a></p>`;
  return `${totalsView(dashboard)}<div class="today ${open ? "has-open" : ""}"><div class="left">${mapView(properties, openId)}${comingUpView(dashboard)}</div><section class="side">${side}</section></div>`;
}

// ---- The other tabs: the same facts, grouped by job ----

// One home on a page of its own, under the Properties tab.
function homePage(dashboard, id) {
  const back = `<a class="back" href="#/properties">Back to all properties</a>`;
  const home = dashboard.properties.find((p) => p.id === id);
  return `<div class="home">${home ? propertyView(home, dashboard, back) : `<p class="empty">That home does not exist.</p>${back}`}</div>`;
}

export function propertiesView(dashboard, openId) {
  if (openId !== undefined) return homePage(dashboard, openId);
  const { properties } = dashboard;
  const rows = properties.map((p) => [
    homeLink(p),
    p.tenant
      ? esc(p.tenant)
      : p.nextTenant
        ? `${esc(p.nextTenant)} from ${date(p.moveIn)}`
        : `Empty for ${days(p.daysEmpty)}`,
    pounds(p.rent_pence),
    chip(p.pin, PIN_LABEL[p.pin]),
    p.atStake ? pounds(p.atStake) : "None",
  ]);
  return page(
    "Properties",
    `${properties.length} homes, most pressing first.`,
    table(["Home", "Tenant", "Monthly rent", "Status", "At stake"], rows, "No homes yet."),
  );
}

export function maintenanceView({ properties, today }) {
  // Properties are already in priority order, so their issues are too.
  const all = properties.flatMap((p) => p.issues.map((issue) => ({ p, issue })));
  const title = (i) =>
    `${isUrgent(i) || i.custom_label ? `<strong>${esc(labelOf(i))}</strong>` : ""}<span>${esc(i.description)}</span>`;
  const open = all
    .filter(({ issue }) => issue.status !== "fixed")
    .map(({ p, issue }) => [
      homeLink(p),
      title(issue),
      days(daysBetween(londonDate(issue.reported_at), today)),
      issue.quote_pence ? pounds(issue.quote_pence) : "None yet",
      chip(isUrgent(issue) ? "red" : "amber", STEP_LABEL[issue.status]),
      issueActions(issue),
    ]);
  const fixed = all
    .filter(({ issue }) => issue.status === "fixed")
    .sort((a, b) => b.issue.fixed_at.localeCompare(a.issue.fixed_at))
    .map(({ p, issue }) => [
      homeLink(p),
      title(issue),
      issue.quote_pence ? pounds(issue.quote_pence) : "Not quoted",
      date(issue.fixed_at),
      undoIssue(issue),
    ]);
  return page(
    "Maintenance",
    "Urgent issues first. Repairs over £250 wait for the owner unless they are urgent.",
    `${table(["Home", "Issue", "Open for", "Quote", "Step", "Next"], open, "No open issues. Report one from any home.")}
     <h2>Fixed</h2>${table(["Home", "Issue", "Quote", "Fixed on", "Change"], fixed, "Nothing fixed yet.")}
     <h2>Add an issue</h2>${issueForm(":home", homePicker(properties))}`,
  );
}

export function rentView({ properties, totals, today }) {
  const all = properties.flatMap((p) => p.charges.map((c) => ({ p, c })));
  const row = ({ p, c }) => [
    homeLink(p),
    esc(p.tenant ?? p.nextTenant ?? "No tenant now"),
    pounds(c.amount_pence),
    date(c.due_date),
    chargeState(c, today),
  ];
  const unpaid = all
    .filter(({ c }) => !c.paid_date)
    .sort((a, b) => a.c.due_date.localeCompare(b.c.due_date))
    .map((item) => [...row(item), payButton(item.c, today)]);
  const paid = all
    .filter(({ c }) => c.paid_date)
    .sort((a, b) => b.c.paid_date.localeCompare(a.c.paid_date))
    .map((item) => [...row(item), payButton(item.c, today)]);
  return page(
    "Rent",
    `${pounds(totals.rent)} is overdue. Rent is late from the day after it was due.`,
    `${table(["Home", "Tenant", "Amount", "Due", "Status", "Next"], unpaid, "All rent is paid.")}
     <h2>Paid</h2>${table(["Home", "Tenant", "Amount", "Due", "Status", "Change"], paid, "No payments yet.")}`,
  );
}

export function complianceView({ properties, today }) {
  const all = properties
    .flatMap((p) => p.certificates.map((c) => ({ p, c })))
    .sort((a, b) => a.c.expires_on.localeCompare(b.c.expires_on));
  const row = ({ p, c }) => [
    homeLink(p),
    CERTIFICATE_TYPES[c.type].label,
    date(c.expires_on),
    chip(...CERTIFICATE_LOOK[certificateState(c, today)]),
    certificateButton(c, today),
  ];
  const inDate = ({ c }) => certificateState(c, today) === "ok";
  const unsigned = properties.flatMap((p) =>
    p.documents
      .filter((d) => !d.signed_on)
      .map((d) => [
        homeLink(p),
        esc(p.tenant ?? p.nextTenant),
        `<strong>${esc(d.name)}</strong>`,
        documentButtons(d),
      ]),
  );
  const withTenant = properties.filter((p) => p.tenant || p.nextTenant);
  return page(
    "Compliance",
    "Anything out of date jumps to the top of Deal with first. Due soon means within 30 days.",
    `${table(["Home", "Certificate", "Expires", "Status", "Next"], all.filter((i) => !inDate(i)).map(row), "Every certificate is in date.")}
     <h2>Documents to sign</h2>${table(["Home", "Tenant", "Document", "Next"], unsigned, "Everything is signed.")}
     <h2>In date</h2>${table(["Home", "Certificate", "Expires", "Status", "Change"], all.filter(inDate).map(row), "None in date.")}
     <h2>Add a document</h2>${documentForm(":home", homePicker(withTenant))}`,
  );
}

export function inventoryView({ stock }) {
  const low = (s) => s.quantity < s.minimum;
  const state = (s) =>
    s.quantity === 0
      ? chip("red", "None left")
      : low(s)
        ? chip("amber", "Buy more")
        : chip("green", "In stock");
  const helps = (s) => (ISSUE_TYPES[s.issue_type] ? ISSUE_TYPES[s.issue_type].label : "General");
  const buttons = (s) =>
    `<div class="actions">${s.quantity ? action(`/api/stock/${s.id}/use`, "Use one", "Taken from storage", { undo: `/api/stock/${s.id}/add` }) : ""}${action(`/api/stock/${s.id}/add`, "Add one", "Added to storage", { undo: `/api/stock/${s.id}/use` })}${action(`/api/stock/${s.id}/remove`, "Remove", "Part removed", { quiet: true, ask: "Remove this part from the list?" })}</div>`;
  const rows = [...stock]
    .sort((a, b) => low(b) - low(a))
    .map((s) => [`<strong>${esc(s.name)}</strong>`, s.quantity, s.minimum, state(s), helps(s), buttons(s)]);
  return page(
    "Inventory",
    "Spare parts in your storage area, with anything running low first.",
    table(
      ["Part", "In storage", "Keep at least", "Status", "Helps with", "Update"],
      rows,
      "No parts recorded.",
    ) +
      `<h2>Add a part</h2><form class="stack" data-action="/api/stock" data-done="Part added">
      <label>Name of the part<input name="name" maxlength="60" required autocomplete="off" /></label>
      <label>How many are in storage?<input name="quantity" type="number" min="0" max="9999" step="1" required /></label>
      <label>Keep at least<input name="minimum" type="number" min="0" max="9999" step="1" value="1" required /></label>
      <button class="btn btn-main">Add part</button></form>`,
  );
}
