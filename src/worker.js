import { DAILY_LIMIT, ask } from "./ask.js";
import { ISSUE_TYPES, STANDARD_DOCUMENTS, afterQuote, buildDashboard, canApprove, canFix, londonDate, previousStep, renewedUntil } from "./rules.js";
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
  const [properties, tenancies, charges, issues, certificates, stock, documents] = await db.batch([
    db.prepare("SELECT * FROM properties"),
    db.prepare("SELECT * FROM tenancies"),
    db.prepare("SELECT * FROM rent_charges ORDER BY due_date DESC"),
    db.prepare("SELECT * FROM issues ORDER BY reported_at DESC"),
    db.prepare("SELECT * FROM certificates ORDER BY expires_on"),
    db.prepare("SELECT * FROM stock ORDER BY name"),
    db.prepare("SELECT * FROM documents ORDER BY id"),
  ]);
  return buildDashboard(
    {
      properties: properties.results,
      tenancies: tenancies.results,
      charges: charges.results,
      issues: issues.results,
      certificates: certificates.results,
      stock: stock.results,
      documents: documents.results,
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

function cleanCount(value, label) {
  const count = value === "" ? NaN : Number(value);
  if (!Number.isInteger(count) || count < 0 || count > 9999) throw new ActionError(400, `${label} must be a whole number from 0 to 9,999.`);
  return count;
}

async function findOr404(db, table, id) {
  const row = await db.prepare(`SELECT * FROM ${table} WHERE id = ?`).bind(id).first();
  if (!row) throw new ActionError(404, "That record no longer exists.");
  return row;
}

const ALREADY_MOVED = "This issue has already moved on. The page now shows the latest.";

async function reportIssue(db, propertyId, { type, description, customLabel, customLevel }) {
  if (!Object.hasOwn(ISSUE_TYPES, type)) throw new ActionError(400, "Choose the type of issue.");
  const text = cleanText(description, 200, "The description");
  const isOther = type === "other";
  const label = isOther ? cleanText(customLabel, 60, "The name of the issue") : null;
  const level = isOther && ["1", "2"].includes(customLevel) ? Number(customLevel) : null;
  await findOr404(db, "properties", propertyId);
  await db
    .prepare("INSERT INTO issues (property_id, type, description, reported_at, custom_label, custom_level) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(propertyId, type, text, now(), label, level)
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

async function undoIssueStep(db, id) {
  const issue = await findOr404(db, "issues", id);
  const back = previousStep(issue);
  await writeOne(
    back
      ? db
          .prepare("UPDATE issues SET status = ?, quote_pence = ?, approval_reason = ?, quoted_at = ?, approved_at = ?, fixed_at = ? WHERE id = ? AND status = ?")
          .bind(back.status, back.quote_pence, back.approval_reason, back.quoted_at, back.approved_at, back.fixed_at, id, issue.status)
      : db.prepare("DELETE FROM issues WHERE id = ? AND status = 'reported'").bind(id),
    ALREADY_MOVED,
  );
}

async function unpayRent(db, id) {
  await findOr404(db, "rent_charges", id);
  await writeOne(db.prepare("UPDATE rent_charges SET paid_date = NULL WHERE id = ? AND paid_date IS NOT NULL").bind(id), "This rent is already marked as unpaid.");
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
  // The first month's rent is due on the day they move in, and there are papers to sign.
  await db.batch([
    db.prepare("INSERT INTO rent_charges (tenancy_id, due_date, amount_pence) VALUES (?, ?, ?)").bind(last_row_id, moveIn, rent_pence),
    ...STANDARD_DOCUMENTS.map((title) => db.prepare("INSERT INTO documents (tenancy_id, name) VALUES (?, ?)").bind(last_row_id, title)),
  ]);
}

async function undoLet(db, propertyId) {
  const home = (await loadDashboard(db)).properties.find((p) => p.id === propertyId);
  if (!home?.canUndoLet) throw new ActionError(409, "This letting cannot be undone, because rent has already been paid.");
  const tenancy = "(SELECT id FROM tenancies WHERE property_id = ?1 AND end_date IS NULL)";
  await db.batch([
    db.prepare(`DELETE FROM documents WHERE tenancy_id = ${tenancy}`).bind(propertyId),
    db.prepare(`DELETE FROM rent_charges WHERE tenancy_id = ${tenancy}`).bind(propertyId),
    db.prepare("DELETE FROM tenancies WHERE property_id = ?1 AND end_date IS NULL").bind(propertyId),
  ]);
}

async function undoHandover(db, propertyId) {
  await writeOne(
    db.prepare("UPDATE tenancies SET handover_done_on = NULL WHERE property_id = ? AND handover_done_on IS NOT NULL").bind(propertyId),
    "Cleaning and handover are already marked as not done.",
  );
}

async function addDocument(db, propertyId, { name }) {
  const title = cleanText(name, 80, "The document's name");
  await writeOne(
    db.prepare("INSERT INTO documents (tenancy_id, name) SELECT id, ? FROM tenancies WHERE property_id = ? AND end_date IS NULL").bind(title, propertyId),
    "This home has no tenant to sign documents yet.",
  );
}

async function signDocument(db, id) {
  await findOr404(db, "documents", id);
  await writeOne(db.prepare("UPDATE documents SET signed_on = ? WHERE id = ? AND signed_on IS NULL").bind(today(), id), "This document is already signed.");
}

async function unsignDocument(db, id) {
  await findOr404(db, "documents", id);
  await writeOne(db.prepare("UPDATE documents SET signed_on = NULL WHERE id = ? AND signed_on IS NOT NULL").bind(id), "This document is already marked as unsigned.");
}

async function removeDocument(db, id) {
  await writeOne(db.prepare("DELETE FROM documents WHERE id = ? AND signed_on IS NULL").bind(id), "Only an unsigned document can be removed.");
}

async function createStock(db, _, { name, quantity, minimum }) {
  const values = [cleanText(name, 60, "The part's name"), cleanCount(quantity, "The number in storage"), cleanCount(minimum, "The number to keep")];
  await db.prepare("INSERT INTO stock (name, quantity, minimum) VALUES (?, ?, ?)").bind(...values).run();
}

async function removeStock(db, id) {
  await writeOne(db.prepare("DELETE FROM stock WHERE id = ?").bind(id), "That part has already been removed.");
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
  await db.prepare("UPDATE certificates SET previous_expires_on = expires_on, expires_on = ? WHERE id = ?").bind(renewedUntil(type, today()), id).run();
}

async function undoRenewal(db, id) {
  await writeOne(
    db.prepare("UPDATE certificates SET expires_on = previous_expires_on, previous_expires_on = NULL WHERE id = ? AND previous_expires_on IS NOT NULL").bind(id),
    "There is no renewal to undo.",
  );
}

async function answerQuestion(env, { question, homeId }) {
  const text = cleanText(question, 300, "Your question");
  // Count first, in one step, so a burst of questions cannot slip past the limit.
  await writeOne(
    env.DB
      .prepare("INSERT INTO questions_per_day (day, count) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET count = count + 1 WHERE count < ?")
      .bind(today(), DAILY_LIMIT),
    "The assistant has reached today's limit for this demo. Please try again tomorrow.",
  );
  const dashboard = await loadDashboard(env.DB);
  try {
    return await ask(env.AI, dashboard, text, homeId);
  } catch (error) {
    console.error(error);
    throw new ActionError(503, "The assistant is not available right now. Deal with first is still up to date.");
  }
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
  [/^\/api\/issues\/(\d+)\/undo$/, undoIssueStep],
  [/^\/api\/charges\/(\d+)\/undo$/, unpayRent],
  [/^\/api\/certificates\/(\d+)\/undo$/, undoRenewal],
  [/^\/api\/properties\/(\d+)\/let\/undo$/, undoLet],
  [/^\/api\/properties\/(\d+)\/handover\/undo$/, undoHandover],
  [/^\/api\/properties\/(\d+)\/documents$/, addDocument],
  [/^\/api\/documents\/(\d+)\/sign$/, signDocument],
  [/^\/api\/documents\/(\d+)\/undo$/, unsignDocument],
  [/^\/api\/documents\/(\d+)\/remove$/, removeDocument],
  [/^\/api\/stock$/, createStock],
  [/^\/api\/stock\/(\d+)\/remove$/, removeStock],
  [/^\/api\/reset$/, (db) => resetDemo(db)],
];

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    try {
      if (request.method === "GET" && pathname === "/api/dashboard") {
        return Response.json(await loadDashboard(env.DB));
      }
      if (request.method === "POST" && pathname === "/api/ask") {
        return Response.json({ answer: await answerQuestion(env, (await request.json().catch(() => null)) ?? {}) });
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
