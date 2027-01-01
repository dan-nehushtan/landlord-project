import { enableMap } from "./map.js";
import {
  complianceView,
  inventoryView,
  maintenanceView,
  propertiesView,
  rentView,
  todayView,
} from "./views.js";

const $ = (selector) => document.querySelector(selector);
const screen = $("#screen");
const VIEWS = {
  properties: propertiesView,
  maintenance: maintenanceView,
  rent: rentView,
  compliance: complianceView,
  inventory: inventoryView,
};
let dashboard = null;

// The address after # says what is open, so refresh, back and shared links work.
// #/properties/3 is a home's own page; #/property/3 is the same home beside the map.
function readAddress() {
  const [name, id] = location.hash.replace(/^#\/?/, "").split("/");
  const showsHome = name === "property" || name === "properties";
  return { name, homeId: showsHome && id ? Number(id) : undefined };
}

function render() {
  if (!dashboard) return;
  const { name, homeId } = readAddress();
  const view = VIEWS[name];
  screen.innerHTML = (view ?? todayView)(dashboard, homeId);
  enableMap();
  for (const tab of document.querySelectorAll("#tabs a")) {
    const current = tab.hash === (view ? `#/${name}` : "#/");
    current ? tab.setAttribute("aria-current", "page") : tab.removeAttribute("aria-current");
  }
}

let toastTimer;
function toast(text, isError = false, undo = null) {
  const box = $("#toast");
  box.textContent = text;
  if (undo) {
    const button = Object.assign(document.createElement("button"), {
      type: "button",
      className: "link",
      textContent: "Undo",
    });
    button.addEventListener("click", () => send(undo, {}, "Undone"));
    box.append(button);
  }
  box.classList.toggle("is-error", isError);
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.hidden = true), isError || undo ? 7000 : 3000);
}

async function request(path, body) {
  const response = await fetch(
    path,
    body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Object.assign(new Error(data.error ?? "Something went wrong. Please try again."), {
      status: response.status,
    });
  return data;
}

async function load() {
  try {
    dashboard = await request("/api/dashboard");
    render();
  } catch {
    if (dashboard) return;
    screen.innerHTML = `<div class="empty"><p>Your homes could not be loaded. Check your connection.</p><button class="btn" id="retry">Try again</button></div>`;
    $("#retry").addEventListener("click", load);
  }
}

async function send(path, body, done, undo) {
  try {
    dashboard = await request(path, body);
    render();
    toast(done, false, undo);
  } catch (error) {
    toast(error.status ? error.message : "Could not reach HouseLet. Nothing was saved.", true);
    if (error.status === 409 || error.status === 404) await load(); // someone else changed or removed it
  }
}

// After "Mark paid" the next row moves up under the pointer, so the second half
// of a double click would pay someone else's rent. Ignore it.
let ignoreUntil = 0;
document.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-action]");
  if (!form) return;
  event.preventDefault();
  if (performance.now() < ignoreUntil) return;
  if (form.dataset.confirm && !confirm(form.dataset.confirm)) return;
  ignoreUntil = Infinity;
  const button = form.querySelector("button");
  const { quotePounds, home, ...body } = Object.fromEntries(new FormData(form));
  if (quotePounds) body.quotePence = Math.round(Number(quotePounds) * 100);
  button.disabled = true;
  await send(form.dataset.action.replace(":home", home), body, form.dataset.done, form.dataset.undo);
  button.disabled = false;
  ignoreUntil = performance.now() + 600;
});

$("#reset").addEventListener("click", () => {
  if (confirm("Put the sample data back to how it started? This affects everyone using the demo."))
    send("/api/reset", {}, "Demo reset");
});

for (const button of document.querySelectorAll("[data-dialog]")) {
  button.addEventListener("click", () => document.getElementById(button.dataset.dialog).showModal());
}

// ---- The assistant ----
const openHome = () => dashboard?.properties.find((p) => p.id === readAddress().homeId);

$("#open-ask").addEventListener("click", () => {
  const ideas = [
    openHome() && "What is going on at this home?",
    "What do I need to know this morning?",
    "Which rent is overdue?",
  ].filter(Boolean);
  $("#ask-ideas").replaceChildren(
    ...ideas.map((text) =>
      Object.assign(document.createElement("button"), {
        type: "button",
        className: "btn",
        textContent: text,
      }),
    ),
  );
  $("#ask").showModal();
  $("#ask-form").question.focus();
});
$("#ask-ideas").addEventListener("click", (event) => {
  if (!event.target.matches("button")) return;
  $("#ask-form").question.value = event.target.textContent;
  $("#ask-form").requestSubmit();
});
$("#ask-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button");
  if (button.disabled) return;
  button.disabled = true;
  const answer = $("#answer");
  answer.hidden = false;
  answer.textContent = "Looking through your homes…";
  try {
    answer.textContent = (
      await request("/api/ask", { question: form.question.value, homeId: openHome()?.id })
    ).answer;
  } catch (error) {
    answer.textContent = error.status ? error.message : "Could not reach HouseLet. Please try again.";
  }
  button.disabled = false;
});

// Pointing at a list row lights up its pin, and the other way round.
for (const [type, on] of [
  ["mouseover", true],
  ["mouseout", false],
  ["focusin", true],
  ["focusout", false],
]) {
  document.addEventListener(type, (event) => {
    const id = event.target.closest?.("[data-home]")?.dataset.home;
    if (id)
      document.querySelectorAll(`[data-home="${id}"]`).forEach((el) => el.classList.toggle("is-hot", on));
  });
}

addEventListener("hashchange", () => {
  render();
  scrollTo(0, 0);
});
addEventListener("focus", () => dashboard && !screen.contains(document.activeElement) && load());
load();
