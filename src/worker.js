// The front door. It finds the right action, runs it, and always replies with the
// whole recalculated dashboard, so the browser never works out a colour or a total.

import { ACTIONS } from "./actions.js";
import { answerQuestion } from "./ask.js";
import { ActionError } from "./checks.js";
import { loadDashboard } from "./database.js";

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    try {
      if (request.method === "GET" && pathname === "/api/dashboard") {
        return Response.json(await loadDashboard(env.DB));
      }
      if (request.method === "POST" && pathname === "/api/ask") {
        return Response.json({
          answer: await answerQuestion(env, (await request.json().catch(() => null)) ?? {}),
        });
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
      if (error instanceof ActionError)
        return Response.json({ error: error.message }, { status: error.status });
      console.error(error);
      return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
    }
  },
};
