import { ISSUE_TYPES, afterQuote, buildDashboard, canApprove, canFix, londonDate, renewedUntil } from "./rules.js";
import { resetDemo } from "./seed.js";

class ActionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const now = () => new Date().toISOString();
const today = () => londonDate(Date.now());

async function loadDashboard(db) {
  const [properties, tenancies, charges, issues, certificates, stock] = await db.batch([
    db.prepare("SELECT * FROM properties"),
    db.prepare("SELECT * FROM tenancies"),
    db.prepare("SELECT * FROM rent_charges ORDER BY due_date DESC"),
    db.prepare("SELECT * FROM issues ORDER BY reported_at DESC"),
    db.prepare("SELECT * FROM certificates ORDER BY expires_on"),
    db.prepare("SELECT * FROM stock ORDER BY name"),
  ]);
  return buildDashboard(
    {
      properties: properties.results,
      tenancies: tenancies.results,
      charges: charges.results,
      issues: issues.results,
      certificates: certificates.results,
      stock: stock.results,
    },
    today(),
  );
}

// Run a write that must change exactly one row. If it changed nothing, someone
// else (or a double click) got there first.
async function writeOne(statement, message) {
  const { meta } = await statement.run();
  if (meta.changes === 0) throw new ActionError(409, message);
  return meta;
}

function cleanText(value, max, label) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > max) throw new ActionError(400, `${label} must be between 1 and ${max} characters.`);
  return text;
}

async function findOr404(db, table, id) {
  const row = await db.prepare(`SELECT * FROM ${table} WHERE id = ?`).bind(id).first();
  if (!row) throw new ActionError(404, "That record no longer exists.");
  return row;
}

const ALREADY_MOVED = "This issue has already moved on. The page now shows the latest.";

async function reportIssue(db, propertyId, { type, description }) {
  if (!Object.hasOwn(ISSUE_TYPES, type)) throw new ActionError(400, "Choose the type of issue.");
  const text = cleanText(description, 200, "The description");
  await findOr404(db, "properties", propertyId);
  await db
    .prepare("INSERT INTO issues (property_id, type, description, reported_at) VALUES (?, ?, ?, ?)")
    .bind(propertyId, type, text, now())
    .run();
}

async function quoteIssue(db, id, { quotePence }) {
  if (!Number.isInteger(quotePence) || quotePence < 1 || quotePence > 10_000_000) {
    throw new ActionError(400, "Enter a quote between £0.01 and £100,000.");
  }
  const issue = await findOr404(db, "issues", id);
  if (issue.status !== "reported") throw new ActionError(409, ALREADY_MOVED);
  const { status, approval_reason } = afterQuote(issue, quotePence);
  await writeOne(
    db
      .prepare("UPDATE issues SET quote_pence = ?, status = ?, approval_reason = ?, quoted_at = ?, approved_at = ? WHERE id = ? AND status = 'reported'")
      .bind(quotePence, status, approval_reason, now(), approval_reason && now(), id),
    ALREADY_MOVED,
  );
}

async function approveIssue(db, id) {
  const issue = await findOr404(db, "issues", id);
  if (!canApprove(issue)) throw new ActionError(409, ALREADY_MOVED);
  await writeOne(
    db.prepare("UPDATE issues SET status = 'approved', approval_reason = 'owner', approved_at = ? WHERE id = ? AND status = 'quoted'").bind(now(), id),
    ALREADY_MOVED,
  );
}

async function fixIssue(db, id) {
  const issue = await findOr404(db, "issues", id);
  if (issue.status === "fixed") throw new ActionError(409, ALREADY_MOVED);
  if (!canFix(issue)) throw new ActionError(409, "This repair needs a quote and approval before it can be marked fixed.");
  await writeOne(
    db.prepare("UPDATE issues SET status = 'fixed', fixed_at = ? WHERE id = ? AND status = ?").bind(now(), id, issue.status),
    ALREADY_MOVED,
  );
}

async function payRent(db, id) {
  await findOr404(db, "rent_charges", id);
  await writeOne(
    db.prepare("UPDATE rent_charges SET paid_date = ? WHERE id = ? AND paid_date IS NULL").bind(today(), id),
    "This rent is already marked as paid.",
  );
}

async function letHome(db, propertyId, { tenantName, moveIn }) {
  const name = cleanText(tenantName, 80, "The tenant's name");
  const isDate = typeof moveIn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(moveIn) && !Number.isNaN(Date.parse(moveIn));
  if (!isDate || moveIn < today()) throw new ActionError(400, "Choose a move-in date from today onwards.");
  const { rent_pence } = await findOr404(db, "properties", propertyId);
  // The one_current_tenancy index stops a home being let twice.
  const { last_row_id } = await writeOne(
    db.prepare("INSERT INTO tenancies (property_id, tenant_name, start_date) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").bind(propertyId, name, moveIn),
    "This home already has a tenant.",
  );
  // The first month's rent is due on the day they move in.
  await db.prepare("INSERT INTO rent_charges (tenancy_id, due_date, amount_pence) VALUES (?, ?, ?)").bind(last_row_id, moveIn, rent_pence).run();
}

async function finishHandover(db, propertyId) {
  await writeOne(
    db
      .prepare("UPDATE tenancies SET handover_done_on = ? WHERE property_id = ? AND end_date IS NOT NULL AND handover_done_on IS NULL")
      .bind(today(), propertyId),
    "Cleaning and handover are already done for this home.",
  );
}

async function useStock(db, id) {
  await findOr404(db, "stock", id);
  await writeOne(db.prepare("UPDATE stock SET quantity = quantity - 1 WHERE id = ? AND quantity > 0").bind(id), "There are none left in storage.");
}

async function addStock(db, id) {
  await findOr404(db, "stock", id);
  await db.prepare("UPDATE stock SET quantity = quantity + 1 WHERE id = ?").bind(id).run();
}

async function renewCertificate(db, id) {
  const { type } = await findOr404(db, "certificates", id);
  await db.prepare("UPDATE certificates SET expires_on = ? WHERE id = ?").bind(renewedUntil(type, today()), id).run();
}

// Each action changes the database. The reply is always the whole dashboard,
// recalculated, so the browser never has to work out a colour or a total.
const ACTIONS = [
  [/^\/api\/properties\/(\d+)\/issues$/, reportIssue],
  [/^\/api\/properties\/(\d+)\/let$/, letHome],
  [/^\/api\/properties\/(\d+)\/handover$/, finishHandover],
  [/^\/api\/stock\/(\d+)\/use$/, useStock],
  [/^\/api\/stock\/(\d+)\/add$/, addStock],
  [/^\/api\/issues\/(\d+)\/quote$/, quoteIssue],
  [/^\/api\/issues\/(\d+)\/approve$/, approveIssue],
  [/^\/api\/issues\/(\d+)\/fix$/, fixIssue],
  [/^\/api\/charges\/(\d+)\/paid$/, payRent],
  [/^\/api\/certificates\/(\d+)\/renew$/, renewCertificate],
  [/^\/api\/reset$/, (db) => resetDemo(db)],
];

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    try {
      if (request.method === "GET" && pathname === "/api/dashboard") {
        return Response.json(await loadDashboard(env.DB));
      }
      if (request.method === "POST") {
        for (const [pattern, action] of ACTIONS) {
          const match = pathname.match(pattern);
          if (!match) continue;
          const body = await request.json().catch(() => null);
          await action(env.DB, Number(match[1]), body ?? {});
          return Response.json(await loadDashboard(env.DB));
        }
      }
      return Response.json({ error: "Not found" }, { status: 404 });
    } catch (error) {
      if (error instanceof ActionError) return Response.json({ error: error.message }, { status: error.status });
      console.error(error);
      return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
    }
  },
};
