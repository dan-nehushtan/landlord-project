import { buildDashboard, londonDate } from "./rules.js";
import { resetDemo } from "./seed.js";

async function loadDashboard(db) {
  const [properties, tenancies, charges, issues] = await db.batch([
    db.prepare("SELECT * FROM properties"),
    db.prepare("SELECT * FROM tenancies"),
    db.prepare("SELECT * FROM rent_charges ORDER BY due_date DESC"),
    db.prepare("SELECT * FROM issues ORDER BY reported_at DESC"),
  ]);
  return buildDashboard(
    { properties: properties.results, tenancies: tenancies.results, charges: charges.results, issues: issues.results },
    londonDate(Date.now()),
  );
}

// Each action changes the database. The reply is always the whole dashboard,
// recalculated, so the browser never has to work out a colour or a total.
const ACTIONS = [
  ["/api/reset", (db) => resetDemo(db)],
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
          if (pathname !== pattern) continue;
          await action(env.DB);
          return Response.json(await loadDashboard(env.DB));
        }
      }
      return Response.json({ error: "Not found" }, { status: 404 });
    } catch (error) {
      console.error(error);
      return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
    }
  },
};
