// Reading and writing the database. Nothing here makes a business decision.

import { ActionError } from "./checks.js";
import { buildDashboard, londonDate } from "./rules.js";

export const now = () => new Date().toISOString();
export const today = () => londonDate(Date.now());

export async function loadDashboard(db) {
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
export async function writeOne(statement, message) {
  const { meta } = await statement.run();
  if (meta.changes === 0) throw new ActionError(409, message);
  return meta;
}

export async function findOr404(db, table, id) {
  const row = await db.prepare(`SELECT * FROM ${table} WHERE id = ?`).bind(id).first();
  if (!row) throw new ActionError(404, "That record no longer exists.");
  return row;
}
