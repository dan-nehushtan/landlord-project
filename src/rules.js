// Every business rule lives here as plain functions, with no database or
// browser code, so the map, the list and the totals can never disagree.

// The urgency matrix. Level 1 cannot wait and jumps the whole list, level 2 is
// a major repair, and null is an everyday repair that is ranked by money.
export const ISSUE_TYPES = {
  alarm: { label: "Smoke or CO alarm not working", level: 1 },
  no_heating: { label: "No heating or hot water", level: 2 },
  serious_leak: { label: "Serious leak", level: 2 },
  no_power: { label: "No power", level: 2 },
  door_lock: { label: "Outside door won't lock", level: 2 },
  repair: { label: "Everyday repair", level: null },
};
// An empty home that is ready to let comes next: every day unlet is income that
// can never be recovered, while late rent is still owed. Then everything by money.
const READY_TO_LET_LEVEL = 3;
const MONEY_LEVEL = 4;
const CASH_DAYS = 30;

export const isUrgent = (issue) => ISSUE_TYPES[issue.type].level !== null;

// Repairs above this need the owner's yes before work starts, unless urgent.
export const APPROVAL_LIMIT_PENCE = 250_00;

// "quoted" always means "waiting for the owner". Anything that does not need
// the owner goes straight to "approved", with the reason kept.
export function afterQuote(issue, quotePence) {
  if (isUrgent(issue)) return { status: "approved", approval_reason: "urgent" };
  if (quotePence <= APPROVAL_LIMIT_PENCE) return { status: "approved", approval_reason: "under_limit" };
  return { status: "quoted", approval_reason: null };
}

export const canApprove = (issue) => issue.status === "quoted";
// Urgent work can be finished before anyone has written a quote.
export const canFix = (issue) => issue.status === "approved" || (isUrgent(issue) && issue.status !== "fixed");

export const CERTIFICATE_TYPES = {
  gas: { label: "Gas safety", years: 1 },
  electrical: { label: "Electrical safety", years: 5 },
  epc: { label: "Energy performance", years: 10 },
};
const DUE_SOON_DAYS = 30;

export function certificateState(certificate, today) {
  const daysLeft = daysBetween(today, certificate.expires_on);
  return daysLeft < 0 ? "expired" : daysLeft <= DUE_SOON_DAYS ? "due" : "ok";
}

export function renewedUntil(type, today) {
  const date = new Date(today);
  date.setUTCFullYear(date.getUTCFullYear() + CERTIFICATE_TYPES[type].years);
  return date.toISOString().slice(0, 10);
}

export function londonDate(when) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date(when));
}

export function daysBetween(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

export function emptyLossPence(rentPence, daysEmpty) {
  return Math.round((rentPence * 12 * daysEmpty) / 365);
}

const sum = (numbers) => numbers.reduce((total, n) => total + n, 0);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const ago = (days) => (days === 0 ? "today" : `${plural(days, "day")} ago`);

function assessProperty(property, { tenancies, charges, issues, certificates }, today) {
  const current = tenancies.find((t) => !t.end_date && t.start_date <= today) ?? null;
  const next = tenancies.find((t) => !t.end_date && t.start_date > today) ?? null;
  const last = tenancies.filter((t) => t.end_date).sort((a, b) => a.end_date.localeCompare(b.end_date)).at(-1);
  const daysEmpty = !current && last ? Math.max(0, daysBetween(last.end_date, today)) : 0;
  const handoverDone = Boolean(last?.handover_done_on);

  // Rent is overdue from the day after it was due. Debts left by a tenant who
  // has moved out still count.
  const overdue = charges
    .filter((c) => !c.paid_date && c.due_date < today)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));

  const open = issues
    .filter((i) => i.status !== "fixed")
    .sort((a, b) => a.reported_at.localeCompare(b.reported_at));
  const urgent = open.filter(isUrgent);
  const readyToLet = !current && !next && handoverDone && open.length === 0;
  const level = Math.min(readyToLet ? READY_TO_LET_LEVEL : MONEY_LEVEL, ...urgent.map((i) => ISSUE_TYPES[i.type].level));
  // The oldest issue at the level that decides this property's place.
  const deciding = open.find((i) => (ISSUE_TYPES[i.type].level ?? MONEY_LEVEL) === level);

  const stake = {
    rent: sum(overdue.map((c) => c.amount_pence)),
    empty: current ? 0 : emptyLossPence(property.rent_pence, daysEmpty),
    repairs: sum(open.map((i) => i.quote_pence ?? 0)),
  };

  const emptyReason = readyToLet
    ? `Ready to let, advertise now. Empty for ${plural(daysEmpty, "day")}`
    : next
      ? `Empty for ${plural(daysEmpty, "day")}, new tenant in ${plural(daysBetween(today, next.start_date), "day")}`
      : `Empty for ${plural(daysEmpty, "day")}, not ready to let yet`;

  const reasons = [
    ...[...urgent]
      .sort((a, b) => ISSUE_TYPES[a.type].level - ISSUE_TYPES[b.type].level)
      .map((i) => `${ISSUE_TYPES[i.type].label}, reported ${ago(daysBetween(londonDate(i.reported_at), today))}`),
    ...(overdue.length ? [`Rent ${plural(daysBetween(overdue[0].due_date, today), "day")} late`] : []),
    ...(current ? [] : [emptyReason]),
    ...open
      .filter((i) => !isUrgent(i))
      .map((i) => `${i.description}: ${{ reported: "needs a quote", quoted: "waiting for owner", approved: "approved, not fixed" }[i.status]}`),
  ];

  const pin = urgent.length || overdue.length || readyToLet ? "red" : open.length || !current ? "amber" : "green";

  return {
    ...property,
    tenant: current?.tenant_name ?? null,
    tenantSince: current?.start_date ?? null,
    nextTenant: next?.tenant_name ?? null,
    moveIn: next?.start_date ?? null,
    daysEmpty,
    handoverDone,
    readyToLet,
    pin,
    level,
    reasons,
    stake,
    atStake: stake.rent + stake.empty + stake.repairs,
    waitingSince: deciding?.reported_at ?? null,
    charges,
    issues,
    certificates,
  };
}

// Safety level first. Urgent homes then go oldest first, because a safety
// problem should not wait behind a dearer one. Ready-to-let homes, and then
// everything else, go by money at stake.
function compare(a, b) {
  const oldest = (a.waitingSince ?? "9999").localeCompare(b.waitingSince ?? "9999");
  const money = b.atStake - a.atStake;
  const tieBreakers = a.level < READY_TO_LET_LEVEL ? [oldest, money] : [money, oldest];
  return a.level - b.level || tieBreakers[0] || tieBreakers[1] || a.id - b.id;
}

export function buildDashboard({ properties, tenancies, charges, issues, certificates = [], stock = [] }, today) {
  const propertyOfTenancy = new Map(tenancies.map((t) => [t.id, t.property_id]));
  const assessed = properties.map((p) =>
    assessProperty(
      p,
      {
        tenancies: tenancies.filter((t) => t.property_id === p.id),
        charges: charges.filter((c) => propertyOfTenancy.get(c.tenancy_id) === p.id),
        issues: issues.filter((i) => i.property_id === p.id),
        certificates: certificates.filter((c) => c.property_id === p.id),
      },
      today,
    ),
  );

  const needsAction = assessed.filter((p) => p.pin !== "green").sort(compare);
  needsAction.forEach((p, index) => (p.rank = index + 1));

  return {
    today,
    properties: [...needsAction, ...assessed.filter((p) => p.pin === "green")],
    totals: {
      atStake: sum(assessed.map((p) => p.atStake)),
      rent: sum(assessed.map((p) => p.stake.rent)),
      empty: sum(assessed.map((p) => p.stake.empty)),
      repairs: sum(assessed.map((p) => p.stake.repairs)),
      urgent: assessed.filter((p) => p.level < READY_TO_LET_LEVEL).length,
    },
    cash: {
      in: sum(charges.filter((c) => c.paid_date && daysBetween(c.paid_date, today) < CASH_DAYS).map((c) => c.amount_pence)),
      out: sum(issues.filter((i) => i.fixed_at && daysBetween(londonDate(i.fixed_at), today) < CASH_DAYS).map((i) => i.quote_pence ?? 0)),
    },
    stock,
  };
}
